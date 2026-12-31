"""Films, vidéos et musiques rangés sur le PC.

Un appareil ne voit que les fichiers de lecture (vidéo, son) des dossiers choisis : Vidéos, Musique et Téléchargements,
plus ceux ajoutés depuis la page du PC. Aucun autre fichier n'est montré, ni ouvert, ni modifié, et rien n'est envoyé au téléphone.
"""
import ctypes
import json
import os
import pathlib
import re
import sys
import threading
import time
import unicodedata

WINDOWS = sys.platform == "win32"
VIDEOS = {".mp4", ".mkv", ".avi", ".mov", ".wmv", ".m4v", ".webm", ".mpg", ".mpeg", ".ts", ".m2ts", ".flv", ".3gp", ".ogv"}
SONS = {".mp3", ".flac", ".m4a", ".wav", ".ogg", ".opus", ".wma", ".aac", ".aiff"}
CONNUS = {"Vidéos": "18989B1D-99B5-455B-841C-AB7C74E4DDFC", "Musique": "4BD8D571-6D19-48D3-BE97-422220080E43", "Téléchargements": "374DE290-123F-4565-9164-39C4925E467B"}
FRAICHEUR = 120  # secondes
MAXIMUM = 20_000  # fichiers
OUTILS = re.compile(r"^(le|la|les|l|un|une|des|du|de|d|et|the|a)$")


class Introuvable(Exception):
    """La raison est lisible par la personne."""


def simplifier(t):
    t = unicodedata.normalize("NFD", t.lower()).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", " ", t).strip()


def genre(nom):
    fin = os.path.splitext(nom)[1].lower()
    return "video" if fin in VIDEOS else "son" if fin in SONS else None


def titre(nom):
    """« Le.Film.2010.1080p.x264.mkv » devient « Le Film 2010 »."""
    t = re.sub(r"[._]+", " ", os.path.splitext(nom)[0]) if " " not in nom else os.path.splitext(nom)[0]
    court = re.split(r"(?i)[\s\[(]+(?:2160p|1080p|720p|480p|4k|x26[45]|h ?26[45]|hevc|bluray|bdrip|brrip|web ?dl|webrip|hdtv|dvdrip|multi|truefrench|vostfr|vff)\b", t)[0]
    return (court.strip(" -([") or t).strip()[:120]


def dossiers_connus():
    trouves = {}
    if WINDOWS:  # suit Windows, même si la personne a déplacé ces dossiers
        import uuid
        shell, ole = ctypes.WinDLL("shell32"), ctypes.WinDLL("ole32")
        shell.SHGetKnownFolderPath.argtypes = (ctypes.c_char_p, ctypes.c_uint32, ctypes.c_void_p, ctypes.POINTER(ctypes.c_void_p))
        ole.CoTaskMemFree.argtypes = (ctypes.c_void_p,)
        for nom, numero in CONNUS.items():
            p = ctypes.c_void_p()
            if shell.SHGetKnownFolderPath(uuid.UUID(numero).bytes_le, 0, None, ctypes.byref(p)) == 0 and p.value:
                trouves[nom] = pathlib.Path(ctypes.wstring_at(p.value))
            ole.CoTaskMemFree(p)
    return trouves


class Fichiers:
    def __init__(self, reglage, ecrire, connus=None, demarrer=None):
        self.reglage, self.ecrire = reglage, ecrire
        self.connus = dossiers_connus() if connus is None else connus
        self.demarrer = demarrer or (lambda chemin: os.startfile(chemin))
        self.verrou = threading.Lock()
        self.index, self.lu = [], None
        try:
            self.ajoutes = [d for d in json.loads(reglage.read_text("utf-8")) if isinstance(d, str)]
        except (OSError, ValueError, TypeError):
            self.ajoutes = []

    # ----- Dossiers choisis -----

    def racines(self):
        """[(nom affiché, dossier)]. Un disque débranché disparaît simplement de la liste."""
        r = [(n, d) for n, d in self.connus.items()] + [(pathlib.Path(d).name or d, pathlib.Path(d)) for d in self.ajoutes]
        vues, bonnes = set(), []
        for nom, d in r:
            try:
                reel = d.resolve()
                if reel.is_dir() and reel not in vues:
                    vues.add(reel)
                    bonnes.append((nom, reel))
            except OSError:
                continue
        return bonnes

    def ajouter(self, chemin):
        if not isinstance(chemin, str) or not 0 < len(chemin.strip()) <= 400 or re.search(r"[\x00-\x1f]", chemin):
            raise Introuvable("Ce dossier n'est pas valable.")
        d = pathlib.Path(chemin.strip().strip('"'))
        try:
            bon = d.is_absolute() and d.is_dir()
        except OSError:
            bon = False
        if not bon:
            raise Introuvable("Ce dossier n'existe pas sur ce PC. Copiez son adresse depuis l'Explorateur de fichiers.")
        if len(self.ajoutes) >= 20:
            raise Introuvable("Vingt dossiers au maximum.")
        if str(d) not in self.ajoutes:
            self._garder([*self.ajoutes, str(d)])

    def enlever(self, chemin):
        self._garder([d for d in self.ajoutes if d != chemin])

    def _garder(self, liste):
        self.ecrire(self.reglage, liste)
        self.ajoutes, self.lu = liste, None

    # ----- Parcourir -----

    def _resoudre(self, chemin):
        """« 0/Films/x.mkv » : numéro du dossier choisi, puis chemin à l'intérieur. Rien ne permet d'en sortir."""
        if not isinstance(chemin, str) or len(chemin) > 1000 or re.search(r'[\x00-\x1f\\:*?"<>|]', chemin):
            raise Introuvable("Ce fichier n'est pas dans vos dossiers.")
        numero, _, reste = chemin.partition("/")
        racines = self.racines()
        if not re.fullmatch(r"\d{1,2}", numero, re.A) or int(numero) >= len(racines) or any(m in ("", ".", "..") for m in reste.split("/") if reste):
            raise Introuvable("Ce fichier n'est pas dans vos dossiers.")
        racine = racines[int(numero)][1]
        try:
            vrai = (racine / reste).resolve()  # suit les liens : leur cible doit aussi être dans le dossier
        except OSError:
            raise Introuvable("Ce fichier est introuvable.") from None
        if vrai != racine and racine not in vrai.parents:
            raise Introuvable("Ce fichier n'est pas dans vos dossiers.")
        return racine, vrai

    def ouvrir_dossier(self, chemin=""):
        if not chemin:
            return {"chemin": "", "nom": "Mes fichiers", "elements": [{"chemin": str(i), "nom": n, "genre": "dossier"} for i, (n, _) in enumerate(self.racines())]}
        _, d = self._resoudre(chemin)
        dossiers, medias = [], []
        try:
            for e in os.scandir(d):
                if e.name.startswith((".", "$")) or e.is_symlink() or e.is_junction() or re.search(r"[\x00-\x1f]", e.name):
                    continue
                if e.is_dir():
                    dossiers.append({"chemin": f"{chemin}/{e.name}", "nom": e.name, "genre": "dossier"})
                elif g := genre(e.name):
                    medias.append({"chemin": f"{chemin}/{e.name}", "nom": titre(e.name), "genre": g})
        except OSError:
            raise Introuvable("Ce dossier ne peut pas être lu.") from None
        ordre = lambda e: [int(m) if m.isdigit() else m for m in re.split(r"(\d+)", simplifier(e["nom"]))]
        cle = lambda e: [(0, m, "") if isinstance(m, int) else (1, 0, m) for m in ordre(e)]
        return {"chemin": chemin, "nom": d.name, "elements": (sorted(dossiers, key=cle) + sorted(medias, key=cle))[:1500]}

    def _index(self):
        with self.verrou:
            if self.lu is None or time.monotonic() - self.lu > FRAICHEUR:
                tous = []
                for i, (_, racine) in enumerate(self.racines()):
                    for dossier, sous, noms in os.walk(racine):  # ne suit pas les liens
                        sous[:] = [s for s in sous if not s.startswith((".", "$"))][:500]
                        base = pathlib.Path(dossier).relative_to(racine).as_posix()
                        for n in noms:
                            if (g := genre(n)) and not n.startswith(".") and not os.path.islink(os.path.join(dossier, n)):
                                tous.append({"chemin": "/".join(p for p in (str(i), "" if base == "." else base, n) if p), "nom": titre(n), "genre": g,
                                             "mots": f" {simplifier(titre(n))} ", "autour": f" {simplifier(base)} "})
                        if len(tous) >= MAXIMUM:
                            break
                self.index, self.lu = tous, time.monotonic()
            return self.index

    def chercher_tout(self):
        return self._index()

    def chercher(self, demande, voulu=None, maximum=60):
        mots = [m for m in simplifier(demande).split() if not OUTILS.match(m)] or simplifier(demande).split()
        if not mots:
            return []
        phrase, notes = " ".join(simplifier(demande).split()), []
        for f in self._index():
            if voulu and f["genre"] != voulu:
                continue
            ici = [f" {m} " in f["mots"] or (len(m) > 3 and f" {m}" in f["mots"]) for m in mots]
            ailleurs = [a or f" {m} " in f["autour"] for a, m in zip(ici, mots)]  # artiste ou série dans le nom du dossier
            if not all(ailleurs) or not any(ici) and voulu != "son":
                continue
            notes.append((-(f["mots"].strip() == phrase) * 4 - (f" {phrase} " in f["mots"]) * 2 - sum(ici) / len(mots), len(f["mots"]), f["mots"], f))
        return [{c: f[c] for c in ("chemin", "nom", "genre")} for *_, f in sorted(notes, key=lambda n: n[:3])[:maximum]]

    # ----- Lancer -----

    def lire(self, chemin):
        _, f = self._resoudre(chemin)
        if not genre(f.name) or not f.is_file():
            raise Introuvable("Ce fichier n'est plus sur le PC.")
        try:
            self.demarrer(str(f))
        except OSError:
            raise Introuvable("Windows n'a pas de lecteur pour ce fichier. VLC, gratuit, les lit presque tous.") from None
        return {"titre": titre(f.name), "chemin": chemin, "genre": genre(f.name)}

    def lire_demande(self, demande, voulu=None):
        trouves = self.chercher(demande, voulu, 1)
        if not trouves:
            raise Introuvable("Je ne trouve pas ce titre dans vos dossiers.")
        return self.lire(trouves[0]["chemin"])
