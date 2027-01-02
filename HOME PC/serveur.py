"""Serveur de HOME PC : montre l'application au téléphone, relie les appareils, ouvre les sites.

Les raccourcis et SEVEN n'utilisent que les actions de la liste ACTIONS.
La souris et le clavier passent par un canal à part, voir entrees.py.
Écoute : oreille.py. Conversation facultative : cerveau.py. Connexion chiffrée : certificats.py.
"""
import base64
import hashlib
import http.server
import ipaddress
import json
import os
import pathlib
import platform
import re
import secrets
import socket
import ssl
import sys
import threading
import time
import urllib.parse
import webbrowser

import accueil
import cerveau
import demarrage
import ecran
import energie
import entrees
import fichiers
import logiciels
import medias
import miseajour
import oreille
import reveil
import tele
import video
import voix

ICI = pathlib.Path(__file__).resolve().parent
APP = ICI / "app"
APPAREILS = ICI / "donnees" / "appareils.json"
VERSION = 25
PORT = 8080
PORT_SUR = 8443  # le même serveur, chiffré : obligatoire pour le micro
DUREE_CODE = 600  # un code de liaison vit dix minutes
VERROU = threading.RLock()

MOTEURS = {
    "google": "https://www.google.com/search?q=",
    "youtube": "https://www.youtube.com/results?search_query=",
}


class Refus(Exception):
    """Demande refusée : code HTTP et raison lisible."""

    def __init__(self, code, raison):
        super().__init__(raison)
        self.code = code
        self.raison = raison


# ---------- Actions autorisées ----------

def texte(valeur, maximum):
    if not isinstance(valeur, str):
        raise Refus(400, "Valeur invalide.")
    valeur = valeur.strip()
    if not valeur or len(valeur) > maximum or re.search(r"[\x00-\x1f\x7f\ud800-\udfff]", valeur):
        raise Refus(400, "Valeur invalide.")
    return valeur


def adresse_web(valeur):
    valeur = texte(valeur, 2000)
    try:
        morceaux = urllib.parse.urlsplit(valeur)
        hote = morceaux.hostname
    except ValueError:
        hote = None
    if not hote or morceaux.scheme not in ("http", "https") or re.search(r'[\s"<>\\^`{|}]', valeur):
        raise Refus(400, "Cette adresse n'est pas autorisée.")
    return valeur


def ouvrir(adresse):
    if not webbrowser.open(adresse):
        raise Refus(500, "Le navigateur du PC ne s'est pas ouvert.")


def agrandir(demande, pc, cible, essais=2):
    """Plein écran pour ce qui vient de s'ouvrir, sauf si l'appareil a coupé ce réglage."""
    if pc.plein and demande.get("plein") is not False:
        pc.plein.demander(cible, essais)


def action_ouvrir(demande, pc):
    ouvrir(adresse_web(demande.get("lien")))
    agrandir(demande, pc, accueil.cible_site)


def action_rechercher(demande, pc):
    moteur = demande.get("moteur")
    if moteur not in MOTEURS:
        raise Refus(400, "Moteur de recherche inconnu.")
    ouvrir(MOTEURS[moteur] + urllib.parse.quote(texte(demande.get("requete"), 300), safe=""))
    agrandir(demande, pc, accueil.cible_site)


def action_lecture(demande, pc):
    if demande.get("commande") not in medias.COMMANDES:
        raise Refus(400, "Commande de lecture inconnue.")
    pc.son.lecture(demande["commande"])


def action_volume(demande, pc):
    niveau, pas, muet = (demande.get(c) for c in ("niveau", "pas", "muet"))
    if type(niveau) is int and 0 <= niveau <= 100:
        pc.son.regler(niveau=niveau)
    elif type(pas) is int and pas and -100 <= pas <= 100:
        pc.son.regler(pas=pas)
    elif isinstance(muet, bool):
        pc.son.regler(muet=muet)
    else:
        raise Refus(400, "Réglage du volume invalide.")


def action_energie(demande, pc):
    commande, minutes = demande.get("commande"), demande.get("minutes", 0)
    if commande == "annuler":
        pc.energie.annuler()
    elif isinstance(commande, str) and commande in energie.COMMANDES and type(minutes) is int and 0 <= minutes <= energie.MAXIMUM:
        pc.energie.programmer(commande, minutes, demande.get("doux") is True)
    else:
        raise Refus(400, "Commande d'alimentation inconnue.")


def action_lancer(demande, pc):
    try:
        pc.logiciels.lancer(demande.get("logiciel"))  # un numéro de la liste dressée par le PC
    except logiciels.Introuvable as e:
        raise Refus(409, str(e)) from None


def film_lance(r, demande, pc):
    if r["genre"] == "video":
        agrandir(demande, pc, accueil.cible_film, 1)
    return r


def action_lire(demande, pc):
    try:
        if "chemin" in demande:
            return film_lance(pc.fichiers.lire(demande["chemin"]), demande, pc)
        genre = demande.get("genre")
        if genre not in (None, "video", "son"):
            raise Refus(400, "Genre inconnu.")
        return film_lance(pc.fichiers.lire_demande(texte(demande.get("recherche"), 200), genre), demande, pc)
    except fichiers.Introuvable as e:
        raise Refus(409, str(e)) from None


def action_video(demande, pc):
    commande, fois = demande.get("commande"), demande.get("fois", 1)
    if not isinstance(commande, str) or commande not in video.COMMANDES or type(fois) is not int or not 1 <= fois <= 30:
        raise Refus(400, "Commande vidéo inconnue.")
    try:
        lecteur, secondes = pc.video.commander(commande, fois)
    except video.Impossible as e:
        raise Refus(409, str(e)) from None
    return {"lecteur": lecteur, "secondes": secondes}


def action_accueil(demande, pc):
    if demande.get("arrivee") is True and time.monotonic() - pc.configuration < 5:
        return  # les premiers réglages sont encore à l'écran : ils ouvriront l'écran de la télé à la fin
    try:
        pc.accueil.afficher()
    except OSError:
        raise Refus(409, "Windows n'a pas pu afficher l'accueil sur le PC.") from None
    if pc.plein:
        pc.plein.demander(accueil.cible_accueil)
    pc.accueil.retours += 1  # la page du PC revient elle-même à son premier écran


def action_scene(demande, pc):
    """Joue une scène enregistrée sur le PC : l'appareil n'envoie que son numéro."""
    tous = {r["id"]: r for r in pc.raccourcis.courants()["liste"] or []}
    numero = demande.get("raccourci")
    scene = tous.get(numero) if isinstance(numero, str) else None
    if not scene or scene["type"] != "scene":
        raise Refus(409, "Cette scène n'est plus sur le PC.")
    etapes = [{"action": "lecture", "commande": "pause"}] if scene["pause"] else []
    if scene["volume"] is not None:
        etapes += [{"action": "volume", "muet": False}, {"action": "volume", "niveau": scene["volume"]}]
    absents, plein = 0, demande.get("plein") is not False
    for r in (tous.get(i) for i in scene["ouvrir"]):
        if not r or r["type"] == "scene":
            absents += 1
        else:
            etapes.append({"action": "ouvrir", "lien": r["url"]} if r["type"] == "site" else {"action": "lancer", "logiciel": r["logiciel"]}
                          if r["type"] == "logiciel" else {"action": "rechercher", "requete": r["requete"], "moteur": r["moteur"]})
    if scene["fin"]:
        etapes.append({"action": "energie", **scene["fin"], "doux": demande.get("doux") is True})
    soucis = ["Un raccourci de cette scène a été supprimé."] if absents else []
    for i, etape in enumerate(etapes):  # une étape ratée n'empêche pas les suivantes
        try:
            executer({**etape, "plein": plein}, pc)
        except Refus as e:
            if etape.get("commande") != "pause":  # rien à mettre en pause : ce n'est pas un souci
                soucis.append(e.raison)
        if etape["action"] in ("ouvrir", "lancer", "rechercher") and i + 1 < len(etapes):
            time.sleep(0.8)
    if soucis:
        raise Refus(409, " ".join(dict.fromkeys(soucis)))


def action_tele(demande, pc):
    """YouTube sur la télé elle-même, sans passer par l'écran du PC."""
    commande = demande.get("commande")
    if not isinstance(commande, str) or commande not in tele.COMMANDES:
        raise Refus(400, "Commande inconnue pour la télé.")
    return pc.tele.commander(commande, texte(demande.get("requete"), 300) if commande == "video" else None, demande.get("tele"))


ACTIONS = {"tele": action_tele, "ouvrir": action_ouvrir, "rechercher": action_rechercher, "lecture": action_lecture, "volume": action_volume,
           "energie": action_energie, "lancer": action_lancer,
           "lire": action_lire, "scene": action_scene, "video": action_video, "accueil": action_accueil}


def executer(demande, pc):
    nom = demande.get("action")
    if not isinstance(nom, str) or nom not in ACTIONS:
        raise Refus(400, "Action non autorisée.")
    if nom == "lecture" and pc.tele.active and demande.get("commande") in medias.COMMANDES:
        return pc.tele.commander(demande["commande"]) | {"surTele": True}  # la dernière vidéo lancée est sur la télé
    if nom in ("ouvrir", "rechercher", "lancer", "lire", "scene"):
        pc.tele.oublier()
    if nom in ("lecture", "volume") and not pc.son:
        raise Refus(501, "La lecture et le volume ne marchent que sous Windows pour l'instant.")
    if nom == "energie" and not pc.energie:
        raise Refus(501, "La veille et l'arrêt ne marchent que sous Windows pour l'instant.")
    if nom == "lancer" and not pc.logiciels:
        raise Refus(501, "Les logiciels ne s'ouvrent que sous Windows pour l'instant.")
    if nom == "accueil" and not pc.accueil:
        raise Refus(501, "L'accueil ne s'affiche sur le PC que sous Windows pour l'instant.")
    if nom == "video" and not pc.video:
        raise Refus(501, "La télécommande vidéo ne marche que sous Windows pour l'instant.")
    if nom == "lire" and not pc.fichiers:
        raise Refus(501, "Vos films et musiques ne s'ouvrent que sous Windows pour l'instant.")
    if pc.accueil and nom in ("ouvrir", "rechercher", "lancer", "lire"):
        try:
            pc.accueil.laisser_place(nom in ("ouvrir", "rechercher"))
        except OSError:
            pass  # au pire, le logiciel s'ouvre derrière
    try:
        return ACTIONS[nom](demande, pc)
    except medias.Indisponible as e:
        raise Refus(409, str(e)) from None


# ---------- Raccourcis partagés entre les appareils ----------

def ecrire_fichier(fichier, donnees):
    """Écrit d'un seul coup : une coupure de courant ne peut pas laisser un fichier à moitié écrit."""
    fichier.parent.mkdir(exist_ok=True)
    provisoire = fichier.with_suffix(".tmp")
    with open(provisoire, "w", encoding="utf-8") as f:
        json.dump(donnees, f, ensure_ascii=False, indent=1)
        f.flush()
        os.fsync(f.fileno())  # vraiment sur le disque avant de remplacer l'ancien
    provisoire.replace(fichier)


def raccourci_valide(r):
    if not isinstance(r, dict) or r.get("type") not in ("site", "recherche", "logiciel", "scene"):
        raise Refus(400, "Raccourci invalide.")
    propre = {
        "id": texte(r.get("id"), 40), "nom": texte(r.get("nom"), 24), "type": r["type"],
        "icone": texte(r.get("icone"), 30), "couleur": texte(r.get("couleur"), 7),
    }
    if not re.fullmatch(r"[\w-]+", propre["id"]) or not re.fullmatch(r"#[0-9a-fA-F]{6}", propre["couleur"]):
        raise Refus(400, "Raccourci invalide.")
    if r["type"] == "site":
        propre["url"] = adresse_web(r.get("url"))
    elif r["type"] == "logiciel":
        propre["logiciel"] = texte(r.get("logiciel"), 16)
        if not re.fullmatch(r"[0-9a-f]{16}", propre["logiciel"]):
            raise Refus(400, "Logiciel inconnu.")
    elif r["type"] == "scene":
        cibles, volume, pause, fin = r.get("ouvrir"), r.get("volume"), r.get("pause"), r.get("fin")
        if not isinstance(cibles, list) or len(cibles) > 5 or any(not isinstance(c, str) or not re.fullmatch(r"[\w-]{1,40}", c) for c in cibles) \
                or not (volume is None or type(volume) is int and 0 <= volume <= 100) or not isinstance(pause, bool):
            raise Refus(400, "Scène invalide.")
        if fin is not None:
            if not isinstance(fin, dict) or fin.get("commande") not in ("veille", "eteindre") or type(fin.get("minutes")) is not int or not 1 <= fin["minutes"] <= energie.MAXIMUM:
                raise Refus(400, "Scène invalide.")
            fin = {"commande": fin["commande"], "minutes": fin["minutes"]}
        propre.update(ouvrir=cibles, volume=volume, pause=pause, fin=fin)
    else:
        propre["requete"] = texte(r.get("requete"), 300)
        if r.get("moteur") not in MOTEURS:
            raise Refus(400, "Moteur de recherche inconnu.")
        propre["moteur"] = r["moteur"]
    if r.get("image"):
        image = texte(r["image"], 300_000)
        if not re.fullmatch(r"data:image/(png|webp|jpeg);base64,[A-Za-z0-9+/=]+", image):
            raise Refus(400, "Image invalide.")
        propre["image"] = image
    return propre


class Raccourcis:
    def __init__(self, fichier):
        self.fichier = fichier
        try:
            d = json.loads(fichier.read_text("utf-8"))
            self.revision, self.liste = int(d["revision"]), list(d["liste"])
        except (OSError, ValueError, KeyError, TypeError):
            self.revision, self.liste = 0, None

    def courants(self):
        with VERROU:
            return {"revision": self.revision, "liste": self.liste}

    def remplacer(self, demande):
        liste = demande.get("liste")
        if not isinstance(liste, list) or len(liste) > 100:
            raise Refus(400, "Liste invalide.")
        propre = [raccourci_valide(r) for r in liste]
        if len({r["id"] for r in propre}) != len(propre):
            raise Refus(400, "Liste invalide.")
        with VERROU:
            if demande.get("revision") != self.revision:
                raise Refus(409, "Les raccourcis ont changé sur un autre appareil.")
            ecrire_fichier(self.fichier, {"revision": self.revision + 1, "liste": propre})
            self.revision, self.liste = self.revision + 1, propre
            return {"revision": self.revision}


# ---------- Liaison des appareils ----------

class Liaison:
    """Codes à usage unique et liste des appareils reliés. Seule l'empreinte des clés est gardée."""

    def __init__(self, fichier=APPAREILS):
        self.fichier = fichier
        self.echecs = 0
        try:
            self.appareils = json.loads(fichier.read_text("utf-8"))
        except (OSError, ValueError):
            self.appareils = {}
        self.passages = {}
        self.renouveler()

    def renouveler(self):
        self.secret = secrets.token_urlsafe(18)
        self.code = f"{secrets.randbelow(10**6):06d}"
        self.expire = time.monotonic() + DUREE_CODE
        self.echecs = 0

    def actuel(self):
        with VERROU:
            if time.monotonic() > self.expire:
                self.renouveler()
            return self.secret, self.code

    def passage(self):
        """Code à usage unique pour qu'un appareil déjà relié passe à l'adresse chiffrée."""
        with VERROU:
            maintenant = time.monotonic()
            self.passages = {c: t for c, t in self.passages.items() if t > maintenant}
            code = secrets.token_urlsafe(18)
            self.passages[code] = maintenant + DUREE_CODE
            return code

    def relier(self, propose, nom):
        with VERROU:
            valides = self.actuel()
            propose = texte(propose, 64).encode()
            passe = self.passages.pop(propose.decode(), 0) > time.monotonic()
            if not passe and not any(secrets.compare_digest(propose, v.encode()) for v in valides):
                self.echecs += 1
                if self.echecs >= 5:  # cinq erreurs : le code change
                    self.renouveler()
                time.sleep(0.5)
                raise Refus(403, "Ce code n'est plus valable. Utilisez celui affiché sur le PC.")
            cle = secrets.token_urlsafe(32)
            self.appareils[secrets.token_hex(6)] = {
                "nom": texte(nom, 40), "empreinte": self.empreinte(cle), "depuis": int(time.time()),
            }
            self.enregistrer()
            if not passe:
                self.renouveler()
            return cle

    def connait(self, cle):
        e = self.empreinte(cle)
        with VERROU:
            return any(secrets.compare_digest(e, a["empreinte"]) for a in self.appareils.values())

    def retirer(self, numero):
        with VERROU:
            if self.appareils.pop(numero, None):
                self.enregistrer()

    def enregistrer(self):
        ecrire_fichier(self.fichier, self.appareils)

    @staticmethod
    def empreinte(cle):
        return hashlib.sha256(cle.encode()).hexdigest()


def adresse_locale():
    """Adresse de ce PC sur le réseau de la maison (aucune donnée n'est envoyée)."""
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        try:
            s.connect(("192.168.1.1", 9))
            return s.getsockname()[0]
        except OSError:
            return None


class Appels:
    """Téléphone et tablette entendent le même « SEVEN » : un seul doit obéir, sinon la vidéo saute deux fois ou s'ouvre en double."""
    ECART = 2.5  # secondes

    def __init__(self):
        self.dernier = None  # (appareil, moment où l'appel a été entendu)

    def prendre(self, appareil, age, force=False):
        """age : secondes écoulées depuis la phrase. Le calcul de la voix peut finir bien plus tard sur le second appareil."""
        entendu = time.monotonic() - age
        with VERROU:
            if not force and self.dernier and self.dernier[0] != appareil and abs(entendu - self.dernier[1]) < self.ECART:
                return False
            self.dernier = (appareil, entendu)
            return True


# ---------- Pages et API ----------

class Serveur(http.server.ThreadingHTTPServer):
    daemon_threads = True
    request_queue_size = 64  # avec les 5 places habituelles, Windows refuse des connexions quand le PC est chargé
    manette = None  # remplacées pendant les essais
    vue = None
    regards = threading.BoundedSemaphore(3)  # trois appareils au plus regardent l'écran
    allow_reuse_address = platform.system() != "Windows"  # sous Windows, deux copies pourraient partager le port

    def __init__(self, port=PORT, liaison=None, son=None):
        self.son = son or (medias.Medias().demarrer() if entrees.WINDOWS else None)
        self.energie = energie.Energie(son=self.son) if entrees.WINDOWS else None
        self.accueil = accueil.Accueil() if entrees.WINDOWS else None
        self.plein = accueil.PleinEcran() if entrees.WINDOWS else None
        self.video = video.Video() if entrees.WINDOWS else None
        self.logiciels = logiciels.Logiciels() if entrees.WINDOWS else None
        self.liaison = liaison or Liaison()
        self.fichiers = fichiers.Fichiers(self.liaison.fichier.with_name("dossiers.json"), ecrire_fichier) if entrees.WINDOWS else None
        self.raccourcis = Raccourcis(self.liaison.fichier.with_name("raccourcis.json"))
        dossier = self.liaison.fichier.parent
        self.oreille = oreille.Oreille(dossier)
        self.appels = Appels()
        self.parole = voix.Parole(dossier)
        self.cerveau = cerveau.Cerveau(dossier / "conversation.json", ecrire_fichier)
        self.tele = tele.Tele(dossier / "tele.json", ecrire_fichier, adresse_locale)
        self.miseajour = miseajour.MiseAJour(VERSION, dossier, self.shutdown)
        self.configuration = -60  # dernière nouvelle de la page des premiers réglages
        self.autorite = None  # certificat public, quand la connexion chiffrée est prête
        self.sur = None
        super().__init__(("0.0.0.0", port), Page)

    def handle_error(self, request, client_address):
        erreur = sys.exception()
        if not isinstance(erreur, (ConnectionError, TimeoutError)):  # un appareil parti n'est pas un problème
            print(f"Une demande a échoué : {type(erreur).__name__}", flush=True)

    def securiser(self, ip, port=PORT_SUR):
        """Ouvre aussi l'adresse chiffrée. Sans elle, tout marche sauf le micro du téléphone."""
        import certificats
        fichier, autorite = certificats.preparer(self.liaison.fichier.parent, ip)
        contexte = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        contexte.minimum_version = ssl.TLSVersion.TLSv1_2
        contexte.load_cert_chain(fichier)
        self.autorite = autorite
        if self.sur:
            self.sur.contexte = contexte  # l'adresse du PC a changé : les prochaines connexions prennent le nouveau certificat
        else:
            self.sur = ServeurSur(self, contexte, port)
            threading.Thread(target=self.sur.serve_forever, daemon=True).start()

    def suivre_reseau(self, pause=15):
        """Au démarrage de Windows, le Wi-Fi arrive parfois après nous ; la box peut aussi changer l'adresse du PC."""
        def essayer(connue):
            ip = adresse_locale()
            if not ip or ip == connue:
                return connue
            try:
                self.securiser(ip)
            except Exception as erreur:  # HOME PC reste utilisable sans le micro du téléphone
                print(f"La connexion sécurisée n'a pas démarré : le micro du téléphone ne marchera pas. ({erreur})", flush=True)
            return ip

        def surveiller(connue):
            while True:
                time.sleep(pause)
                connue = essayer(connue)

        threading.Thread(target=surveiller, args=(essayer(None),), daemon=True).start()


class ServeurSur(http.server.ThreadingHTTPServer):
    """La même application, à travers une connexion chiffrée."""
    daemon_threads = True
    request_queue_size = Serveur.request_queue_size
    allow_reuse_address = Serveur.allow_reuse_address

    def __init__(self, principal, contexte, port):
        self.principal, self.contexte = principal, contexte
        super().__init__(("0.0.0.0", port), Page)

    def __getattr__(self, nom):  # liaison, son, raccourcis, manette…
        if nom == "principal":
            raise AttributeError(nom)
        return getattr(self.principal, nom)

    def finish_request(self, request, client_address):
        # Dans le fil de la connexion : un appareil lent ne bloque pas les autres.
        request.settimeout(15)
        try:
            with self.contexte.wrap_socket(request, server_side=True) as protege:
                super().finish_request(protege, client_address)
        except OSError:
            pass  # certificat pas encore accepté, ou appareil parti

    def handle_error(self, request, client_address):
        pass


class Page(http.server.SimpleHTTPRequestHandler):
    server_version = "HOMEPC"
    sys_version = ""
    timeout = 15
    marque = None
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
        ".webmanifest": "application/manifest+json", ".woff2": "font/woff2",
    }

    def __init__(self, *args, **kw):
        super().__init__(*args, directory=str(APP), **kw)

    def log_message(self, *args):
        pass

    empreintes = {}

    TELES = re.compile(r"smart-?tv|hbbtv|vestel|opera tv|titanos|web0s|tizen|netcast", re.I)

    def send_head(self):
        page = urllib.parse.urlsplit(self.path).path
        if page == "/tv" or page in ("/", "/index.html") and self.TELES.search(self.headers.get("User-Agent", "")):
            self.path = "/tv.html"  # le navigateur de la télé : l'heure et la sphère, en version légère
        if self.sur_ce_pc and self.headers.get("Host", "").rsplit(":", 1)[0] in ("localhost", "127.0.0.1") and urllib.parse.urlsplit(self.path).path in ("/", "/index.html"):
            self.send_response(302)  # l'écran du PC montre seulement l'heure et la sphère ; l'application est pour le téléphone
            self.send_header("Location", "/tele.html")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return None
        """Compare le contenu des pages, pas leur date : après une mise à jour ou un retour en arrière, une date peut tromper le téléphone."""
        chemin = pathlib.Path(self.translate_path(self.path))
        if chemin.is_dir():
            chemin /= "index.html"
        try:
            s = chemin.stat()
            cle = (str(chemin), s.st_mtime_ns, s.st_size)
            if cle not in self.empreintes:
                self.empreintes[cle] = '"' + hashlib.sha256(chemin.read_bytes()).hexdigest()[:20] + '"'
            self.marque = self.empreintes[cle]
        except OSError:
            self.marque = None
        if self.marque and self.headers.get("If-None-Match", "").removeprefix("W/") == self.marque:
            self.send_response(304)
            self.end_headers()
            return None
        del self.headers["If-Modified-Since"]
        return super().send_head()

    def send_response(self, *a):
        self.corps_envoye = True
        super().send_response(*a)

    def list_directory(self, path):
        self.send_error(404)

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        if self.marque:
            self.send_header("ETag", self.marque)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        super().end_headers()

    @property
    def chiffree(self):
        return isinstance(self.connection, ssl.SSLSocket)

    @property
    def sur_ce_pc(self):
        return ipaddress.ip_address(self.client_address[0]).is_loopback

    def verifier_origine(self):
        """Refuse Internet, et les sites web qui tenteraient de parler au serveur à travers le navigateur."""
        ip = ipaddress.ip_address(self.client_address[0])
        if not (ip.is_private or ip.is_loopback or ip.is_link_local):
            raise Refus(403, "Accès réservé au réseau de la maison.")
        hote = self.headers.get("Host", "")
        nom = hote.rsplit(":", 1)[0]
        if nom != "localhost":
            try:
                ipaddress.ip_address(nom)
            except ValueError:
                raise Refus(403, "Adresse inattendue.") from None
        origine = self.headers.get("Origin")
        protocole = "https://" if self.chiffree else "http://"
        if origine and origine != protocole + hote:
            raise Refus(403, "Origine refusée.")

    def exiger_pc(self):
        if not self.sur_ce_pc:
            raise Refus(403, "Cette page ne fonctionne que sur le PC.")

    def est_relie(self):
        if self.sur_ce_pc:
            return True
        entete = self.headers.get("Authorization", "")
        return entete.startswith("Bearer ") and self.server.liaison.connait(entete[7:])

    def repondre(self, donnees, code=200):
        corps = json.dumps(donnees, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(corps)))
        self.end_headers()
        self.wfile.write(corps)

    def traiter(self, routes, sinon=None):
        chemin = urllib.parse.urlsplit(self.path).path
        try:
            self.verifier_origine()
            if chemin in routes:
                reponse = routes[chemin]()
                if reponse is not None:
                    self.repondre(reponse)
            elif sinon:
                sinon()
            else:
                raise Refus(404, "Inconnu.")
        except Refus as r:
            self.close_connection = True
            self.vider()
            self.repondre({"erreur": r.raison}, r.code)
        except (ConnectionError, TimeoutError, ssl.SSLError):
            raise  # appareil parti : personne à qui répondre
        except Exception as e:  # un défaut imprévu doit se voir, au lieu de ressembler à une panne du Wi-Fi
            print(f"Erreur imprévue pour {chemin} : {type(e).__name__} : {e}", flush=True)
            self.close_connection = True
            if not self.corps_envoye:
                self.vider()
                self.repondre({"erreur": f"Le PC a rencontré un problème imprévu ({type(e).__name__})."}, 500)

    corps_lu = corps_envoye = False

    def vider(self):
        """Finit de recevoir une demande refusée : sinon le téléphone ne voit qu'une coupure, sans la raison."""
        taille = self.headers.get("Content-Length", "")
        if self.command == "POST" and not self.corps_lu and taille.isdigit() and int(taille) <= 1_000_000:
            self.corps_lu = True
            self.rfile.read(int(taille))

    def do_GET(self):
        self.traiter({
            "/api/etat": self.etat, "/api/pc": self.pc, "/api/pc/diagnostic": self.diagnostic,
            "/api/raccourcis": self.lire_raccourcis, "/api/direct": self.direct, "/api/ecran": self.ecran,
            "/api/medias": self.medias, "/certificat.cer": self.certificat, "/api/voix": self.lister_voix,
            "/api/logiciels": self.lister_logiciels, "/api/miseajour": self.etat_miseajour, "/api/reveil": self.reveil,
        }, super().do_GET)

    def do_POST(self):
        self.traiter({
            "/api/lier": self.lier, "/api/commande": self.commande, "/api/raccourcis": self.ecrire_raccourcis,
            "/api/passage": self.passage, "/api/ecoute/preparer": self.preparer_ecoute, "/api/ecouter": self.ecouter, "/api/ecoute/appel": self.appel,
            "/api/converser": self.converser, "/api/parler": self.parler, "/api/fichiers": self.parcourir, "/api/pc/dossiers": self.choisir_dossier, "/api/miseajour": self.mettre_a_jour, "/api/logiciels/icone": self.icone, "/api/voix/installer": self.installer_voix, "/api/pc/ecoute": self.installer_ecoute, "/api/pc/conversation": self.choisir_conversation,
            "/api/pc/demarrage": self.regler_demarrage,
            "/api/pc/retirer": self.retirer, "/api/pc/arreter": self.arreter,
        })

    def lire_corps(self, maximum):
        if self.headers.get("Content-Type", "").split(";")[0] != "application/json":
            raise Refus(415, "Format inattendu.")
        try:
            taille = int(self.headers.get("Content-Length", ""))
            if not 0 < taille <= maximum:
                raise ValueError
            self.corps_lu = True
            donnees = json.loads(self.rfile.read(taille))
        except ValueError:
            raise Refus(400, "Demande illisible.") from None
        if not isinstance(donnees, dict):
            raise Refus(400, "Demande illisible.")
        return donnees

    def lire(self):
        return self.lire_corps(8192)

    def etat(self):
        relie = self.est_relie()
        return {"service": "homepc", "version": VERSION, "relie": relie, **({
            "nom": platform.node(), "raccourcis": self.server.raccourcis.revision, "retours": self.server.accueil.retours if self.server.accueil else 0,
            "ecoute": self.server.oreille.etat()["etat"], "conversation": self.server.cerveau.actif,
            "sur": self.adresse_sure(), "energie": self.server.energie and self.server.energie.etat(), "miseajour": self.server.miseajour.etat(),
        } if relie else {})}

    def lier(self):
        d = self.lire()
        cle = self.server.liaison.relier(d.get("code"), d.get("nom"))
        return {"cle": cle, "nom": platform.node()}

    def exiger_liaison(self):
        if not self.est_relie():
            raise Refus(401, "Cet appareil n'est pas relié au PC.")

    def lire_raccourcis(self):
        self.exiger_liaison()
        return self.server.raccourcis.courants()

    def ecrire_raccourcis(self):
        self.exiger_liaison()
        return self.server.raccourcis.remplacer(self.lire_corps(8_000_000))

    # ----- Souris et clavier : liaison continue (WebSocket) -----

    def direct(self):
        """Souris et clavier."""
        self.prise(self.server.manette or (entrees.Telecommande if entrees.WINDOWS else None),
                   "La souris et le clavier ne marchent que sous Windows pour l'instant.", self.commander)

    def ecran(self):
        """Images de l'écran."""
        if not self.server.regards.acquire(blocking=False):
            raise Refus(503, "Trop d'appareils regardent déjà l'écran.")
        try:
            self.prise(self.server.vue or (ecran.Vue if ecran.WINDOWS else None),
                       "L'écran du PC ne peut être montré que sous Windows pour l'instant.", self.montrer)
        finally:
            self.server.regards.release()

    def prise(self, fabrique, absence, servir):
        jeton = self.headers.get("Sec-WebSocket-Key", "")
        if self.headers.get("Upgrade", "").lower() != "websocket" or not jeton or not self.headers.get("Origin"):
            raise Refus(400, "Liaison directe attendue.")
        accord = hashlib.sha1((jeton + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode()).digest()
        self.close_connection = self.corps_envoye = True
        self.wfile.write(("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                          f"Sec-WebSocket-Accept: {base64.b64encode(accord).decode()}\r\n\r\n").encode())
        self.connection.settimeout(45)  # le téléphone donne signe de vie toutes les 15 secondes
        self.connection.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        outil = None
        try:
            cle = (self.trame() or {}).get("cle")

            def permis():
                return self.sur_ce_pc or (isinstance(cle, str) and self.server.liaison.connait(cle))

            if not permis():
                self.dire({"erreur": "Cet appareil n'est pas relié au PC."})
                return
            if not fabrique:
                self.dire({"erreur": absence})
                return
            outil = fabrique()
            self.dire({"pret": True})
            while (m := self.trame()) is not None:
                if not permis():
                    self.dire({"erreur": "Cet appareil a été retiré sur le PC."})
                    return
                if m.get("t") == "vie":
                    self.dire({"vie": True})
                else:
                    servir(outil, m)
        except (OSError, ValueError):
            pass  # téléphone éteint, hors du Wi-Fi, ou message illisible : on raccroche
        finally:
            if outil:
                outil.fermer()

    @staticmethod
    def commander(manette, m):
        try:
            manette.traiter(m)
        except entrees.Invalide:
            pass  # geste inconnu : ignoré

    def montrer(self, vue, m):
        numero, largeur, qualite = m.get("ecran", 0), m.get("largeur"), m.get("qualite")
        if m.get("t") != "image" or any(type(v) is not int for v in (numero, largeur, qualite)):
            raise ValueError("demande inattendue")
        try:
            image, (x, y), combien = vue.suivante(max(0, min(15, numero)), max(320, min(2560, largeur)), max(30, min(90, qualite)))
        except ecran.Voile:
            time.sleep(0.5)
            self.dire({"voile": True})
            return
        if image is None:
            self.dire({"x": x, "y": y})
        else:  # curseur (4 octets), nombre d'écrans (1 octet), puis l'image JPEG
            self.envoyer_trame(0x82, x.to_bytes(2, "big") + y.to_bytes(2, "big") + bytes([combien]) + image)

    def trame(self):
        """Lit un message JSON court. Rend None quand le téléphone raccroche."""
        entete = self.rfile.read(2)
        if len(entete) < 2 or entete[0] & 0x0F == 8:
            return None
        if entete[0] != 0x81 or not entete[1] & 0x80:
            raise ValueError("trame inattendue")
        taille = entete[1] & 0x7F
        if taille == 126:
            taille = int.from_bytes(self.rfile.read(2), "big")
        if taille == 127 or taille > 8192:
            raise ValueError("message trop long")
        masque = self.rfile.read(4)
        brut = self.rfile.read(taille)
        if len(masque) < 4 or len(brut) < taille:
            return None
        m = json.loads(bytes(o ^ masque[i % 4] for i, o in enumerate(brut)))
        if not isinstance(m, dict):
            raise ValueError("message inattendu")
        return m

    def dire(self, donnees):
        self.envoyer_trame(0x81, json.dumps(donnees).encode())

    def envoyer_trame(self, genre, corps):
        n = len(corps)
        taille = bytes([n]) if n < 126 else b"\x7e" + n.to_bytes(2, "big") if n < 65536 else b"\x7f" + n.to_bytes(8, "big")
        self.wfile.write(bytes([genre]) + taille + corps)

    def commande(self):
        self.exiger_liaison()
        suite = executer(self.lire(), self.server) or {}
        return {"fait": True, **suite, "energie": self.server.energie and self.server.energie.etat()}

    # ----- Micro et conversation -----

    def certificat(self):
        if not self.server.autorite:
            raise Refus(404, "La connexion sécurisée n'est pas disponible.")
        self.send_response(200)
        self.send_header("Content-Type", "application/x-x509-ca-cert")
        self.send_header("Content-Disposition", 'attachment; filename="HOME-PC.cer"')
        self.send_header("Content-Length", str(len(self.server.autorite)))
        self.end_headers()
        self.wfile.write(self.server.autorite)

    def adresse_sure(self):
        ip = adresse_locale()
        return f"https://{ip}:{self.server.sur.server_port}/" if ip and self.server.sur else None

    def passage(self):
        self.exiger_liaison()
        self.lire()
        base = self.adresse_sure()
        if not base:
            raise Refus(503, "La connexion sécurisée n'est pas disponible sur ce PC.")
        return {"lien": f"{base}#lier={self.server.liaison.passage()}"}

    def preparer_ecoute(self):
        self.exiger_liaison()
        d = self.lire()
        self.server.oreille.preparer()
        qui, debit = d.get("voix"), d.get("debit", 1)
        if isinstance(qui, str) and qui in voix.VOIX and type(debit) in (int, float) and 0.5 <= debit <= 1.6:
            self.server.parole.preparer(qui, debit)
        return {"fait": True}

    def appel(self):
        """Un appareil a entendu « SEVEN » : est-ce à lui de répondre ?"""
        self.exiger_liaison()
        d = self.lire()
        age, force = d.get("age"), d.get("force", False)
        if type(age) not in (int, float) or not 0 <= age <= 60 or not isinstance(force, bool):
            raise Refus(400, "Demande illisible.")
        appareil = self.server.liaison.empreinte(self.headers.get("Authorization", "") or self.client_address[0])
        return {"repondre": self.server.appels.prendre(appareil, age, force)}

    def ecouter(self):
        self.exiger_liaison()
        if self.headers.get("Content-Type") != "application/octet-stream":
            raise Refus(415, "Format inattendu.")
        try:
            taille = int(self.headers.get("Content-Length", ""))
        except ValueError:
            taille = 0
        if not 0 < taille <= oreille.FREQUENCE * 2 * oreille.DUREE_MAX or taille % 2:
            raise Refus(400, "Enregistrement trop long ou illisible.")
        self.corps_lu = True
        son = self.rfile.read(taille)
        if len(son) != taille:
            raise Refus(400, "Enregistrement incomplet.")
        try:
            return {"texte": self.server.oreille.transcrire(son)}
        except oreille.Muette as e:
            raise Refus(409, str(e)) from None

    def parcourir(self):
        self.exiger_liaison()
        d = self.lire()
        if not self.server.fichiers:
            raise Refus(501, "Vos films et musiques ne s'ouvrent que sous Windows pour l'instant.")
        try:
            if "recherche" in d:
                return {"elements": self.server.fichiers.chercher(texte(d["recherche"], 200))}
            return self.server.fichiers.ouvrir_dossier(d.get("chemin", ""))
        except fichiers.Introuvable as e:
            raise Refus(409, str(e)) from None

    def choisir_dossier(self):
        """Seul le PC peut décider quels dossiers sont visibles."""
        self.exiger_pc()
        d = self.lire()
        if not self.server.fichiers:
            raise Refus(501, "Disponible seulement sous Windows pour l'instant.")
        try:
            if "ajouter" in d:
                self.server.fichiers.ajouter(d["ajouter"])
            else:
                self.server.fichiers.enlever(d.get("enlever"))
        except fichiers.Introuvable as e:
            raise Refus(409, str(e)) from None
        return self.dossiers()

    def dossiers(self):
        f = self.server.fichiers
        return {"possible": bool(f), "fixes": [str(d) for d in f.connus.values()] if f else [], "ajoutes": f.ajoutes if f else []}

    def reveil(self):
        self.exiger_liaison()
        return {"carte": reveil.carte(adresse_locale()), "nom": platform.node()}

    def diagnostic(self):
        """Essaie chaque partie du programme et rend un texte à copier, sans nom, adresse ni titre."""
        self.exiger_pc()
        s, lignes = self.server, []

        def essai(nom, travail):
            debut = time.monotonic()
            try:
                r = travail()
            except Exception as e:  # le but est justement de montrer ce qui ne marche pas
                r = f"NON ({type(e).__name__}{', ' + str(e.winerror) if getattr(e, 'winerror', None) else ''})"
            lignes.append(f"{nom} : {r} [{time.monotonic() - debut:.1f} s]")

        def ecran_lu():
            vue = (s.vue or ecran.Vue)()
            try:
                image, _, combien = vue.suivante(0, 640, 50)
            finally:
                vue.fermer()
            return f"oui, {combien} écran(s), {len(image) // 1024} Ko"

        def logiciels_lus():
            sources = [x["source"] for x in s.logiciels.lister()]
            return ", ".join(f"{n} {sources.count(n)}" for n in sorted(set(sources))) or "aucun"

        def icone_lue():
            liste = s.logiciels.lister()[:12]
            return f"{sum(bool(s.logiciels.icone(x['id'])) for x in liste)} sur {len(liste)}"

        lignes.append(f"HOME PC {VERSION}, Python {platform.python_version()}, {platform.system()} {platform.version()}, {platform.machine()}, {os.cpu_count()} processeurs")
        lignes.append(f"Appareils reliés : {len(s.liaison.appareils)}, connexion sécurisée : {'oui' if s.sur else 'non'}")
        if s.son:
            essai("Son", lambda: "oui" if s.son.etat()["volume"] is not None else "volume illisible")
            essai("Télécommande vidéo", lambda: video.reconnaitre(*video.au_premier_plan()) or "aucun lecteur connu au premier plan") if entrees.WINDOWS else None
            essai("Titre en cours", lambda: "suivi par Windows" if s.son.etat()["suivi"] else "non suivi")
        if entrees.WINDOWS:
            essai("Accueil", lambda: ("affiché" if any(accueil.est_accueil(f) for f in accueil.fenetres()) else "pas affiché") + (", Edge trouvé" if accueil.edge() else ", Edge absent"))
            essai("Carte réseau", lambda: (lambda c: "inconnue" if not c else "câble" if c["filaire"] else "Wi-Fi")(reveil.carte(adresse_locale())))
        if entrees.WINDOWS or s.logiciels:
            essai("Écran", ecran_lu)
        if s.logiciels:
            essai("Logiciels", logiciels_lus)
            essai("Icônes", icone_lue)
        if s.fichiers:
            essai("Dossiers", lambda: f"{len(s.fichiers.racines())} lisibles, {len(s.fichiers.chercher_tout())} films et musiques")
        essai("Écoute", lambda: s.oreille.etat()["etat"])
        essai("Voix", lambda: ", ".join(f"{n} {f.etat()['etat']}" for n, f in s.parole.familles.items()))
        if s.parole.famille("ultron5").installee:
            essai("Voix SEVEN", lambda: f"oui, {len(s.parole.dire('Bonjour.', 'ultron5')) // 1024} Ko")
        essai("Télé", lambda: f"{len(s.tele.chercher())} avec YouTube")
        essai("Mise à jour", lambda: (lambda m: m["erreur"] or ("nouvelle version prête" if m["nouvelle"] else "à jour" if m["vu"] else "pas encore vérifiée"))(s.miseajour.etat()))
        return {"texte": "\n".join(lignes)}

    def etat_miseajour(self):
        self.exiger_liaison()
        return self.server.miseajour.etat()

    def mettre_a_jour(self):
        """L'appareil demande seulement « vérifier » ou « installer » : l'adresse et la clé sont fixées dans miseajour.py."""
        self.exiger_liaison()
        demande = self.lire().get("commande")
        try:
            if demande == "verifier":
                self.server.miseajour.verifier()
            elif demande == "installer":
                self.server.miseajour.installer()
            else:
                raise Refus(400, "Commande inconnue.")
        except miseajour.Echec as e:
            raise Refus(409, str(e)) from None
        return self.server.miseajour.etat()

    def lister_logiciels(self):
        self.exiger_liaison()
        return {"liste": self.server.logiciels.lister(forcer="frais" in urllib.parse.urlsplit(self.path).query) if self.server.logiciels else []}

    def icone(self):
        self.exiger_liaison()
        d = self.lire()
        try:
            return {"image": self.server.logiciels.icone(d.get("logiciel")) if self.server.logiciels else None}
        except logiciels.Introuvable as e:
            raise Refus(409, str(e)) from None

    def lister_voix(self):
        self.exiger_liaison()
        return {"voix": self.server.parole.lister()}

    def installer_voix(self):
        self.exiger_liaison()
        qui = self.lire().get("voix")
        if not isinstance(qui, str) or qui not in voix.VOIX:
            raise Refus(400, "Voix inconnue.")
        self.server.parole.famille(qui).installer()  # adresse et empreinte fixées dans voix.py
        return self.server.parole.famille(qui).etat()

    def parler(self):
        self.exiger_liaison()
        d = self.lire()
        phrase, qui, debit = d.get("texte"), d.get("voix"), d.get("debit", 1)
        if not isinstance(phrase, str) or not 0 < len(phrase) <= 1500 or not isinstance(qui, str) or qui not in voix.VOIX \
                or type(debit) not in (int, float) or not 0.5 <= debit <= 1.6:
            raise Refus(400, "Voix ou texte invalide.")
        try:
            son = self.server.parole.dire(re.sub(r"[\x00-\x1f\x7f]+", " ", phrase), qui, debit)
        except voix.Muette as e:
            raise Refus(409, str(e)) from None
        self.send_response(200)
        self.send_header("Content-Type", "audio/wav")
        self.send_header("Content-Length", str(len(son)))
        self.end_headers()
        self.wfile.write(son)

    def converser(self):
        self.exiger_liaison()
        d = self.lire_corps(40_000)
        noms = [r["nom"] for r in self.server.raccourcis.courants()["liste"] or [] if not r.get("fin")]  # jamais une scène qui éteint le PC
        try:
            return self.server.cerveau.converser(d.get("tours"), noms)
        except cerveau.Absent as e:
            raise Refus(409, str(e)) from None

    def installer_ecoute(self):
        self.exiger_pc()
        self.lire()
        self.server.oreille.installer()
        return self.server.oreille.etat()

    def regler_demarrage(self):
        self.exiger_pc()
        d = self.lire()
        actif, plein = d.get("actif"), d.get("accueil", False)
        if not isinstance(actif, bool) or not isinstance(plein, bool):
            raise Refus(400, "Demande illisible.")
        try:
            demarrage.regler(actif, plein)
        except demarrage.Impossible as e:
            raise Refus(409, str(e)) from None
        return demarrage.etat()

    def choisir_conversation(self):
        self.exiger_pc()
        try:
            self.server.cerveau.choisir(self.lire())
        except cerveau.Absent as e:
            raise Refus(409, str(e)) from None
        return self.server.cerveau.etat()

    def medias(self):
        self.exiger_liaison()
        if not self.server.son:
            return {"lecteur": None, "suivi": False, "volume": None, "muet": None}
        try:
            return self.server.son.etat()
        except medias.Indisponible as e:
            raise Refus(503, str(e)) from None

    def pc(self):
        self.exiger_pc()
        if urllib.parse.urlsplit(self.path).query == "premiers-reglages":
            self.server.configuration = time.monotonic()
        liaison = self.server.liaison
        secret, code = liaison.actuel()
        ip = adresse_locale()
        base = f"http://{ip}:{self.server.server_port}/" if ip else None
        with VERROU:
            appareils = [{"id": i, "nom": a["nom"], "depuis": a["depuis"]} for i, a in liaison.appareils.items()]
        return {"nom": platform.node(), "adresse": base, "lien": base and f"{base}#lier={secret}", "code": code, "appareils": appareils,
                "micro": base and self.server.sur and f"{base}micro.html#lier={secret}",
                "ecoute": self.server.oreille.etat(), "miseajour": self.server.miseajour.etat(), "dossiers": self.dossiers(), "demarrage": demarrage.etat(), "installe": (ICI / "unins000.exe").is_file(),
                "conversation": {**self.server.cerveau.etat(), "ollama": self.server.cerveau.ollama_vu()}}

    def retirer(self):
        self.exiger_pc()
        self.server.liaison.retirer(texte(self.lire().get("id"), 20))
        return {"fait": True}

    def arreter(self):
        self.exiger_pc()
        self.lire()
        threading.Timer(0.5, getattr(self.server, 'principal', self.server).shutdown).start()
        return {"fait": True}
