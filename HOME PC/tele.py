"""La télé de la maison : ouvre YouTube dessus et le commande, sans passer par l'écran du PC.

- Trouver la télé et y lancer l'appli YouTube : protocole DIAL, celui du bouton « diffuser » des téléphones.
  Tout reste sur le réseau de la maison.
- Choisir la vidéo et la mettre en pause : par YouTube lui-même (youtube.com), comme le fait un téléphone.
  Cette partie n'est pas documentée par YouTube : elle peut cesser de marcher un jour. L'ouverture simple n'en dépend pas.

Un seul choix est gardé : la télé préférée, dans « donnees/tele.json ».
"""
import html
import http.client
import ipaddress
import json
import re
import socket
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid

import medias

SSDP = ("239.255.255.250", 1900)
SERVICE = "urn:dial-multiscreen-org:service:dial:1"
YOUTUBE = "https://www.youtube.com"
SALON = YOUTUBE + "/api/lounge"
NAVIGATEUR = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36"
LECTURE = {"lecture": "play", "pause": "pause", "suivant": "next", "precedent": "previous"}
COMMANDES = ("chercher", "choisir", "ouvrir", "video", "fermer", *LECTURE, "basculer")
SUIVI = 4 * 3600  # secondes pendant lesquelles « pause » s'adresse encore à la télé
TAILLE = 4_000_000


class Absente(medias.Indisponible):
    """Raison lisible par la personne."""


class SansRedirection(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a):
        return None  # une télé n'a pas à nous envoyer ailleurs


LOCAL = urllib.request.build_opener(urllib.request.ProxyHandler({}), SansRedirection)
DEHORS = urllib.request.build_opener(SansRedirection)


def demander(ouvreur, methode, adresse, corps=None, attente=5, **entetes):
    d = urllib.request.Request(adresse, corps.encode() if corps is not None else None, {"Origin": YOUTUBE, **entetes}, method=methode)
    try:
        with ouvreur.open(d, timeout=attente) as r:
            return r.read(TAILLE).decode("utf-8", "replace"), r.headers
    except http.client.HTTPException as e:
        raise OSError("réponse illisible") from e


def chez_nous(adresse, ip):
    """Une réponse du réseau ne peut désigner que l'appareil qui répond."""
    try:
        m = urllib.parse.urlsplit(adresse)
        m.port  # un port impossible lève une erreur
        return m.scheme == "http" and m.hostname == ip and ipaddress.ip_address(ip).is_private
    except ValueError:
        return False


def balise(nom, texte):
    m = re.search(rf"<(?:\w+:)?{nom}\b[^>]*>([^<]*)<", texte)
    return html.unescape(m[1]).strip() if m else ""


def annonces(ip_locale, duree=3.0):
    """Demande « qui sait lancer une application ? » et rend {adresse de la fiche: (identifiant, ip)}."""
    message = f'M-SEARCH * HTTP/1.1\r\nHOST: {SSDP[0]}:{SSDP[1]}\r\nMAN: "ssdp:discover"\r\nMX: 2\r\nST: {SERVICE}\r\n\r\n'.encode()
    vues = {}
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_TTL, 2)
        s.bind((ip_locale or "", 0))  # par la carte du réseau de la maison, pas celle d'un VPN
        fin, envois = time.monotonic() + duree, 0
        while (reste := fin - time.monotonic()) > 0:
            if envois < 3 and reste < duree - envois * 0.4:  # le Wi-Fi perd des messages : on demande trois fois
                s.sendto(message, SSDP)
                envois += 1
            s.settimeout(min(0.2, reste))
            try:
                brut, (ip, _) = s.recvfrom(4096)
            except TimeoutError:
                continue
            except ConnectionError:
                continue  # Windows signale ainsi un appareil qui refuse
            champs = {k.strip().lower(): v.strip() for k, _, v in (li.partition(":") for li in brut.decode("latin-1").split("\r\n")[1:])}
            lieu = champs.get("location", "")
            if champs.get("st") == SERVICE and chez_nous(lieu, ip):
                vues[lieu] = (champs.get("usn", lieu).split("::")[0][:200], ip)
    return vues


class Tele:
    def __init__(self, fichier, ecrire, adresse_locale):
        self.fichier, self.ecrire, self.adresse_locale = fichier, ecrire, adresse_locale
        self.verrou = threading.Lock()  # une demande à la fois : deux lancements se gêneraient
        self.connue = None  # dernière télé jointe : {"id", "nom", "base"}
        self.lancee, self.joue = None, True
        try:
            self.choix = json.loads(fichier.read_text("utf-8"))["id"]
        except (OSError, ValueError, KeyError, TypeError):
            self.choix = None

    # ----- Trouver la télé -----

    def chercher(self):
        """Les appareils qui ont YouTube."""
        try:
            vues = annonces(self.adresse_locale())
        except OSError:
            raise Absente("Le PC n'est pas relié au réseau de la maison.") from None
        trouvees = {}
        for lieu, (numero, ip) in vues.items():
            try:
                fiche, entetes = demander(LOCAL, "GET", lieu)
                base = (entetes.get("Application-URL") or "").strip().rstrip("/")
                if not chez_nous(base, ip):
                    continue
                tele = {"id": numero, "nom": (balise("friendlyName", fiche) or "Télé")[:60], "base": base}
                self.fiche(tele)
                trouvees[numero] = tele
            except (OSError, ValueError):
                continue  # pas de YouTube sur cet appareil
        return sorted(trouvees.values(), key=lambda t: t["nom"])

    def fiche(self, tele):
        """État de YouTube sur la télé : (en marche, numéro d'écran)."""
        texte, _ = demander(LOCAL, "GET", tele["base"] + "/YouTube")
        return balise("state", texte).lower() == "running", balise("screenId", texte)

    def trouver(self):
        if self.connue:
            try:
                self.fiche(self.connue)
                return self.connue
            except (OSError, ValueError):
                self.connue = None  # éteinte, ou la box lui a donné une autre adresse
        liste = self.chercher()
        tele = next((t for t in liste if t["id"] == self.choix), None)
        if not tele and self.choix is None and len(liste) == 1:
            tele = liste[0]
        if not tele:
            if self.choix is None and liste:
                raise Absente("Je vois plusieurs télés. Choisissez la vôtre dans Réglages, puis Télé.")
            raise Absente("Je ne trouve pas la télé. Vérifiez qu'elle est allumée et sur le même réseau que le PC.")
        self.connue = tele
        return tele

    def choisir(self, numero):
        if numero is not None and (not isinstance(numero, str) or not 0 < len(numero) <= 200):
            raise Absente("Télé inconnue.")
        self.choix, self.connue = numero, None
        self.ecrire(self.fichier, {"id": numero})

    # ----- YouTube sur la télé -----

    def lancer(self, tele, corps=""):
        demander(LOCAL, "POST", tele["base"] + "/YouTube", corps, 10, **{"Content-Type": "text/plain; charset=utf-8"})

    def ouvrir(self, tele):
        self.lancer(tele)

    def video(self, tele, requete):
        videos = rechercher(requete)
        numeros = [v for v, _ in videos[:15]]
        marche, ecran = self.fiche(tele)
        fait = False
        if marche and ecran:
            try:
                self.dire(ecran, "setPlaylist", videoId=numeros[0], videoIds=",".join(numeros), currentIndex=0, currentTime=0)
                fait = True
            except (OSError, ValueError):
                pass  # on relance alors l'appli directement sur la vidéo
        if not fait:
            self.lancer(tele, urllib.parse.urlencode({"v": numeros[0], "t": 0}))
        return videos[0][1]

    def fermer(self, tele):
        texte, _ = demander(LOCAL, "GET", tele["base"] + "/YouTube")
        if balise("state", texte).lower() != "running":
            return
        m = re.search(r"<(?:\w+:)?link\b[^>]*\bhref=[\"']([^\"']+)", texte)
        fin = m[1].rstrip("/").rsplit("/", 1)[-1] if m else "run"
        if not re.fullmatch(r"[\w-]{1,80}", fin):
            fin = "run"
        demander(LOCAL, "DELETE", f"{tele['base']}/YouTube/{fin}")

    def dire(self, ecran, ordre, **valeurs):
        """Envoie un ordre à l'écran, comme un téléphone qui diffuse."""
        forme = {"Content-Type": "application/x-www-form-urlencoded", "User-Agent": NAVIGATEUR}

        def poster(chemin, adresse, corps):
            return demander(DEHORS, "POST", f"{SALON}/{chemin}{'?' + urllib.parse.urlencode(adresse) if adresse else ''}", urllib.parse.urlencode(corps), 10, **forme)[0]

        try:
            jeton = json.loads(poster("pairing/get_lounge_token_batch", None, {"screen_ids": ecran}))["screens"][0]["loungeToken"]
            commun = {"CVER": 1, "VER": 8, "loungeIdToken": jeton}
            accueil = poster("bc/bind", {**commun, "RID": 1, "app": "youtube-desktop", "device": "REMOTE_CONTROL", "id": "homepc", "name": "HOME PC"}, {})
            codes = {e[1][0]: e[1][1] for e in json.loads(accueil[accueil.index("["):]) if len(e) > 1 and len(e[1]) > 1}
            poster("bc/bind", {**commun, "RID": 2, "SID": codes["c"], "gsessionid": codes["S"]},
                   {"count": 1, "req0__sc": ordre, **{f"req0_{k}": v for k, v in valeurs.items()}})
        except (KeyError, IndexError, TypeError) as e:
            raise ValueError("réponse de YouTube inattendue") from e

    # ----- Ce que demandent les appareils -----

    @property
    def active(self):
        """La dernière chose lancée l'a été sur la télé : « pause » s'adresse donc à elle."""
        return self.lancee is not None and time.monotonic() - self.lancee < SUIVI

    def oublier(self):
        self.lancee = None

    def commander(self, commande, requete=None, numero=None):
        with self.verrou:
            if commande == "chercher":
                return {"teles": [{"id": t["id"], "nom": t["nom"]} for t in self.chercher()], "choix": self.choix}
            if commande == "choisir":
                self.choisir(numero)
                return {}
            tele = self.trouver()
            suite = {"tele": tele["nom"]}
            try:
                if commande == "ouvrir":
                    self.ouvrir(tele)
                elif commande == "video":
                    suite["titre"] = self.video(tele, requete)
                elif commande == "fermer":
                    self.fermer(tele)
                    self.oublier()
                    return suite
                else:
                    marche, ecran = self.fiche(tele)
                    if not marche or not ecran:
                        self.oublier()
                        raise Absente("YouTube n'est pas ouvert sur la télé.")
                    if commande == "basculer":
                        commande = "pause" if self.joue else "lecture"
                    self.dire(ecran, LECTURE[commande])
                    self.joue = commande != "pause"
                    return suite
            except (OSError, ValueError) as e:
                raise Absente("La télé n'a pas accepté la demande." if commande in ("ouvrir", "fermer") else "La télé ou YouTube n'a pas répondu. Réessayez.") from e
            self.lancee, self.joue = time.monotonic(), True
            return suite


def rechercher(requete):
    """Les vidéos trouvées par YouTube : [(numéro, titre)]."""
    # SOCS=CAI : réponse « tout refuser » à la page sur les cookies, qui remplacerait sinon les résultats.
    adresse = f"{YOUTUBE}/results?" + urllib.parse.urlencode({"search_query": requete, "sp": "EgIQAQ==", "hl": "fr"})
    try:
        page, _ = demander(DEHORS, "GET", adresse, attente=10, **{"User-Agent": NAVIGATEUR, "Accept-Language": "fr-FR,fr;q=0.9", "Cookie": "SOCS=CAI"})
    except OSError:
        raise Absente("YouTube ne répond pas. Vérifiez la connexion à Internet du PC.") from None
    videos = {}
    for morceau in page.split('"videoRenderer":{')[1:]:
        m = re.match(r'"videoId":"([\w-]{11})"', morceau)
        if m and m[1] not in videos:
            t = re.search(r'"title":\{"runs":\[\{"text":("(?:[^"\\]|\\.)*")', morceau)
            try:
                videos[m[1]] = re.sub(r"\s+", " ", json.loads(t[1])).strip()[:150] if t else requete
            except ValueError:
                videos[m[1]] = requete
    if not videos:
        raise Absente(f"Je ne trouve pas de vidéo pour « {requete[:80]} ».")
    return list(videos.items())
