"""Conversation libre, facultative. ULTRON marche sans elle pour toutes les commandes.

Deux sortes de services : Ollama (gratuit, sur ce PC) ou un service en ligne au format
« chat/completions », que proposent Mistral et beaucoup d'autres.
Le modèle ne touche jamais au PC : il rend une phrase et, au plus, une action de la liste ci-dessous.
Tout le reste est jeté.
"""
import ipaddress
import json
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

OLLAMA = "http://127.0.0.1:11434"
MODELE_OLLAMA = "gemma3:4b"
MISTRAL = "https://api.mistral.ai/v1"
ATTENTE = 120

CONSIGNE = """Tu es ULTRON, l'assistant vocal de HOME PC, qui pilote un ordinateur relié à une télévision.
Personnalité : calme, posé, intelligent, courtois, avec une pointe d'esprit. Tu vouvoies.
Tes réponses sont lues à voix haute : une à trois phrases en français courant, sans liste, sans mise en forme, sans émoji.
Tu n'as pas accès à Internet. Si tu ne sais pas, ou si la réponse a pu changer récemment, dis-le simplement.
La demande vient d'une reconnaissance vocale : corrige de toi-même les mots mal entendus.

Réponds uniquement par un objet JSON : {"reponse": "ta phrase", "action": null}
N'emploie "action" que si la personne demande clairement d'agir. Une seule action, parmi :
{"type":"ouvrir","nom":"<un nom exact de la liste des raccourcis>"}
{"type":"rechercher","requete":"<texte>","moteur":"google" ou "youtube"}
{"type":"lecture","commande":"lecture" ou "pause" ou "suivant" ou "precedent"}
{"type":"volume","niveau":<0 à 100>} ou {"type":"volume","pas":<-100 à 100>} ou {"type":"volume","muet":true ou false}
Si ce qui est demandé n'est pas dans cette liste, dis que vous ne pouvez pas encore le faire. N'affirme jamais avoir fait autre chose.
Raccourcis : """


class Absent(Exception):
    """Pas de réponse possible : la raison est lisible par la personne."""


class SansRedirection(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a):
        return None  # la clé ne doit pas suivre une redirection


LOCAL = urllib.request.build_opener(urllib.request.ProxyHandler({}), SansRedirection)
DEHORS = urllib.request.build_opener(SansRedirection)


def adresse_valide(url):
    m = urllib.parse.urlsplit(url)
    if m.username or m.query or m.fragment or not m.hostname:
        return False
    if m.scheme == "https":
        return True
    try:  # http simple : seulement chez soi
        ip = ipaddress.ip_address("127.0.0.1" if m.hostname == "localhost" else m.hostname)
        return m.scheme == "http" and (ip.is_private or ip.is_loopback)
    except ValueError:
        return False


def envoyer(url, corps=None, cle="", attente=ATTENTE):
    entetes = {"Content-Type": "application/json", "User-Agent": "HOMEPC"}
    if cle:
        entetes["Authorization"] = "Bearer " + cle
    demande = urllib.request.Request(url, json.dumps(corps).encode() if corps is not None else None, entetes)
    ouvreur = LOCAL if url.startswith("http://") else DEHORS
    return ouvreur.open(demande, timeout=attente)


def action_valide(a, noms):
    """Ne garde que ce qui est exactement permis."""
    if not isinstance(a, dict):
        return None
    genre = a.get("type")
    if genre == "ouvrir" and isinstance(a.get("nom"), str):
        nom = next((n for n in noms if n.casefold() == a["nom"].strip().casefold()), None)
        return {"type": "ouvrir", "nom": nom} if nom else None
    if genre == "rechercher" and isinstance(a.get("requete"), str):
        requete = re.sub(r"[\x00-\x1f\x7f]+", " ", a["requete"]).strip()[:300]
        moteur = a.get("moteur") if a.get("moteur") in ("google", "youtube") else "google"
        return {"type": "rechercher", "requete": requete, "moteur": moteur} if requete else None
    if genre == "lecture" and a.get("commande") in ("lecture", "pause", "suivant", "precedent"):
        return {"type": "lecture", "commande": a["commande"]}
    if genre == "volume":
        if type(a.get("niveau")) is int and 0 <= a["niveau"] <= 100:
            return {"type": "volume", "niveau": a["niveau"]}
        if type(a.get("pas")) is int and a["pas"] and -100 <= a["pas"] <= 100:
            return {"type": "volume", "pas": a["pas"]}
        if isinstance(a.get("muet"), bool):
            return {"type": "volume", "muet": a["muet"]}
    return None


def comprendre(brut, noms):
    """Lit la réponse du modèle, même s'il a oublié le format demandé."""
    brut = re.sub(r"<think>.*?</think>", "", brut, flags=re.S).strip()
    morceau = re.search(r"\{.*\}", brut, re.S)
    try:
        d = json.loads(morceau.group()) if morceau else None
    except ValueError:
        d = None
    demandee = d.get("action") if isinstance(d, dict) else None
    phrase = d.get("reponse") if isinstance(d, dict) else (None if morceau else brut)
    phrase = re.sub(r"[*_#`]+", "", phrase) if isinstance(phrase, str) else ""
    phrase = re.sub(r"\s+", " ", phrase).strip()[:1200]
    action = action_valide(demandee, noms)
    if demandee and not action:
        phrase = "Je ne peux pas faire cela pour l'instant."
    if not phrase and not action:
        raise Absent("Le modèle a répondu de façon incompréhensible. Reformulez votre demande.")
    return {"reponse": phrase or "C'est entendu.", "action": action}


class Cerveau:
    def __init__(self, fichier, ecrire):
        self.fichier, self.ecrire = fichier, ecrire
        self.verrou = threading.Lock()
        self.progres = None
        self.erreur = None
        self.vus, self.vu_a, self.regard = None, -60, threading.Lock()
        try:
            self.reglage = json.loads(fichier.read_text("utf-8"))
            assert self.reglage["type"] in ("aucun", "ollama", "ligne")
        except (OSError, ValueError, KeyError, TypeError, AssertionError):
            self.reglage = {"type": "aucun"}

    @property
    def actif(self):
        return self.reglage["type"] != "aucun"

    def etat(self):
        """Pour la page du PC. La clé n'est jamais renvoyée."""
        r = self.reglage
        return {"type": r["type"], "modele": r.get("modele"), "url": r.get("url"),
                "progres": self.progres, "erreur": self.erreur, "conseille": MODELE_OLLAMA}

    def modeles_ollama(self):
        """Modèles déjà présents, ou None si Ollama n'est pas lancé."""
        try:
            with envoyer(OLLAMA + "/api/tags", attente=2) as r:
                return [str(m["name"]) for m in json.load(r).get("models", [])][:50]
        except (OSError, ValueError, KeyError, TypeError):
            return None

    def ollama_vu(self):
        """Dernière liste connue, rafraîchie à part : la page du PC n'attend jamais Ollama."""
        if time.monotonic() - self.vu_a > 5 and self.regard.acquire(blocking=False):
            def regarder():
                try:
                    self.vus = self.modeles_ollama()
                    self.vu_a = time.monotonic()
                finally:
                    self.regard.release()
            threading.Thread(target=regarder, daemon=True).start()
        return self.vus

    def garder(self, reglage):
        self.ecrire(self.fichier, reglage)
        self.reglage, self.erreur = reglage, None

    def choisir(self, d):
        genre = d.get("type")
        if genre == "aucun":
            self.garder({"type": "aucun"})
        elif genre == "ollama":
            presents = self.modeles_ollama()
            if presents is None:
                raise Absent("Ollama n'est pas lancé sur ce PC. Installez-le, ouvrez-le, puis réessayez.")
            modele = d.get("modele") or MODELE_OLLAMA
            if modele in presents:
                self.garder({"type": "ollama", "modele": modele})
            elif modele == MODELE_OLLAMA:
                self.telecharger()
            else:
                raise Absent("Ce modèle n'est pas installé dans Ollama.")
        elif genre == "ligne":
            url, modele, cle = (d.get(c).strip() if isinstance(d.get(c), str) else "" for c in ("url", "modele", "cle"))
            url = url.rstrip("/") or MISTRAL
            if len(url) > 300 or not adresse_valide(url):
                raise Absent("L'adresse du service doit commencer par https.")
            if not re.fullmatch(r"[\w./:@+-]{1,100}", modele) or not re.fullmatch(r"[\x21-\x7e]{0,300}", cle):
                raise Absent("Le nom du modèle ou la clé contient des caractères inattendus.")
            reglage = {"type": "ligne", "url": url, "modele": modele, "cle": cle}
            self.interroger(reglage, [{"role": "user", "content": "Dites bonjour."}], [])  # essai avant de garder
            self.garder(reglage)
        else:
            raise Absent("Choix inconnu.")

    def telecharger(self):
        if self.progres is None:
            self.progres, self.erreur = 0, None
            threading.Thread(target=self._telecharger, daemon=True).start()

    def _telecharger(self):
        try:
            with envoyer(OLLAMA + "/api/pull", {"model": MODELE_OLLAMA}) as r:
                fini = False
                for ligne in r:
                    e = json.loads(ligne)
                    if e.get("error"):
                        raise ValueError(e["error"])
                    if e.get("total"):
                        self.progres = max(self.progres, min(99, e.get("completed", 0) * 100 // e["total"])) if e["total"] > 10**8 else self.progres
                    fini = e.get("status") == "success"
            if not fini:
                raise ValueError("interrompu")
            self.garder({"type": "ollama", "modele": MODELE_OLLAMA})
        except (OSError, ValueError) as e:
            self.erreur = "Ollama n'a pas pu télécharger le modèle. Vérifiez Internet et la place libre, puis réessayez."
            print(f"Ollama : {e}", flush=True)
        finally:
            self.progres = None

    def interroger(self, reglage, messages, noms):
        messages = [{"role": "system", "content": CONSIGNE + (", ".join(noms) or "aucun")}] + messages
        try:
            if reglage["type"] == "ollama":
                with envoyer(OLLAMA + "/api/chat", {"model": reglage["modele"], "messages": messages, "stream": False,
                                                    "format": "json", "options": {"num_predict": 400}, "keep_alive": "10m"}) as r:
                    brut = json.load(r)["message"]["content"]
            else:
                with envoyer(reglage["url"] + "/chat/completions", {"model": reglage["modele"], "messages": messages, "max_tokens": 400,
                                                                    "response_format": {"type": "json_object"}}, reglage["cle"]) as r:
                    brut = json.load(r)["choices"][0]["message"]["content"]
            return comprendre(str(brut), noms)
        except urllib.error.HTTPError as e:
            raise Absent({401: "Le service de conversation refuse la clé.", 403: "Le service de conversation refuse la clé.",
                          404: "Le modèle de conversation est introuvable.", 429: "La limite d'utilisation du service est atteinte. Réessayez plus tard."}
                         .get(e.code, f"Le service de conversation a répondu par une erreur ({e.code}).")) from None
        except (OSError, ValueError, KeyError, IndexError, TypeError):
            raise Absent("Le service de conversation ne répond pas." if reglage["type"] != "ollama"
                         else "Ollama ne répond pas. Vérifiez qu'il est lancé sur le PC.") from None

    def converser(self, tours, noms):
        if not self.actif:
            raise Absent("Aucune conversation libre n'est branchée.")
        if not isinstance(tours, list) or not 0 < len(tours) <= 12:
            raise Absent("Conversation illisible.")
        messages = []
        for t in tours:
            if not isinstance(t, dict) or t.get("qui") not in ("vous", "ultron") or not isinstance(t.get("texte"), str):
                raise Absent("Conversation illisible.")
            messages.append({"role": "user" if t["qui"] == "vous" else "assistant", "content": t["texte"][:1200]})
        if not self.verrou.acquire(timeout=5):
            raise Absent("Je réfléchis encore à la demande précédente.")
        try:
            return self.interroger(self.reglage, messages, noms)
        finally:
            self.verrou.release()
