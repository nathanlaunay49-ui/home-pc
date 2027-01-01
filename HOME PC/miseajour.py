"""Mises à jour de HOME PC.

Le PC lit une petite fiche en ligne : numéro de version et empreinte de chaque fichier. Elle est signée :
sans la bonne signature, rien n'est téléchargé, même si le compte qui l'héberge était piraté.
Seuls les fichiers changés sont pris. Ils sont tous vérifiés avant de remplacer quoi que ce soit.
Si la nouvelle version ne démarre pas, l'ancienne est remise. Le dossier « donnees » n'est jamais touché.

Appelé avec --appliquer par HOME PC lui-même, ce fichier fait l'échange pendant que le serveur est arrêté.
"""
import base64
import ctypes
import hashlib
import json
import os
import pathlib
import re
import shutil
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

ICI = pathlib.Path(__file__).resolve().parent
ADRESSE = "https://raw.githubusercontent.com/nathanlaunay49-ui/home-pc/"  # dépôt public de HOME PC
CLE_PUBLIQUE = "60knCfKcmxJKfpxnY5CFi6JeVmU/a3U2LrgvZtHm+h8="
MAXIMUM = 600_000_000  # octets, pour toute la version
PAUSE = 6 * 3600  # secondes entre deux vérifications
WINDOWS = sys.platform == "win32"
LOCAL = urllib.request.build_opener(urllib.request.ProxyHandler({}))


class Echec(Exception):
    """La raison est lisible par la personne."""


# ---------- La fiche signée ----------

def chemin_permis(nom):
    """Un chemin simple, dans le dossier de HOME PC, jamais dans « donnees »."""
    if not isinstance(nom, str) or not 0 < len(nom) <= 200 or not re.fullmatch(r"[\w .!+@()/-]+", nom, re.A):
        return False
    morceaux = nom.split("/")
    reserves = re.compile(r"(con|prn|aux|nul|com\d|lpt\d)(\..*)?", re.I)
    return morceaux[0].lower().rstrip(". ") != "donnees" and all(
        m and m == m.strip(" ") and not m.endswith(".") and m not in (".", "..") and not reserves.fullmatch(m) for m in morceaux)


def lire_fiche(brut, signature):
    from cryptography.exceptions import InvalidSignature
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
    try:
        Ed25519PublicKey.from_public_bytes(base64.b64decode(CLE_PUBLIQUE)).verify(base64.b64decode(signature), brut)
    except (InvalidSignature, ValueError):
        raise Echec("La mise à jour reçue n'est pas authentique. Elle a été refusée.") from None
    try:
        f = json.loads(brut)
        version, etiquette, fichiers = f["version"], f["etiquette"], f["fichiers"]
        notes = [str(n)[:200] for n in f.get("notes", [])][:8]
        if type(version) is not int or not re.fullmatch(r"[0-9a-f]{40}", etiquette) or not isinstance(fichiers, dict) or "lancer.py" not in fichiers:
            raise ValueError
        if len({n.lower() for n in fichiers}) != len(fichiers):
            raise ValueError
        for nom, (empreinte, taille) in fichiers.items():
            if not chemin_permis(nom) or not re.fullmatch(r"[0-9a-f]{64}", empreinte) or type(taille) is not int or taille < 0:
                raise ValueError
        if sum(t for _, t in fichiers.values()) > MAXIMUM:
            raise ValueError
    except (KeyError, TypeError, ValueError, AttributeError):
        raise Echec("La fiche de mise à jour est illisible.") from None
    return {"version": version, "etiquette": etiquette, "fichiers": fichiers, "notes": notes}


def empreinte(fichier):
    h = hashlib.sha256()
    with open(fichier, "rb") as f:
        while bloc := f.read(1 << 20):
            h.update(bloc)
    return h.hexdigest()


def a_prendre(fiche, racine):
    """Les fichiers absents ou différents ici."""
    liste = []
    for nom, (attendue, taille) in fiche["fichiers"].items():
        ici = racine / nom
        try:
            pareil = ici.stat().st_size == taille and empreinte(ici) == attendue
        except OSError:
            pareil = False
        if not pareil:
            liste.append(nom)
    return liste


def telecharger(adresse, maximum, suivi=None):
    demande = urllib.request.Request(adresse, headers={"User-Agent": "HOMEPC"})
    with urllib.request.urlopen(demande, timeout=30) as r:
        morceaux, recu = [], 0
        while bloc := r.read(1 << 17):
            recu += len(bloc)
            if recu > maximum:
                raise Echec("Un fichier reçu est plus gros que prévu. La mise à jour est refusée.")
            morceaux.append(bloc)
            if suivi:
                suivi(len(bloc))
    return b"".join(morceaux)


# ---------- Vérifier et préparer, pendant que HOME PC tourne ----------

class MiseAJour:
    def __init__(self, version, donnees, arreter, racine=ICI, adresse=None):
        self.version, self.racine, self.arreter = version, racine, arreter
        self.adresse = ADRESSE if adresse is None else adresse
        self.atelier = donnees / "miseajour"
        self.verrou = threading.Lock()
        self.fiche = None
        self.poids = 0
        self.progres = None
        self.erreur = None
        self.vu = None  # heure de la dernière vérification réussie
        try:
            self.dernier = json.loads((self.atelier / "resultat.json").read_text("utf-8"))
        except (OSError, ValueError):
            self.dernier = None

    def surveiller(self):
        def boucle():
            time.sleep(20)
            while True:
                try:
                    self.verifier()
                except Echec:
                    pass  # affiché seulement quand la personne demande une vérification
                time.sleep(PAUSE)
        if self.adresse:
            threading.Thread(target=boucle, daemon=True).start()

    def etat(self):
        f = self.fiche
        return {"possible": bool(self.adresse), "version": self.version, "vu": self.vu, "erreur": self.erreur, "progres": self.progres,
                "nouvelle": f and {"version": f["version"], "notes": f["notes"], "poids": self.poids}, "dernier": self.dernier}

    def _fiche(self):
        try:
            # Signature sur la première ligne, fiche ensuite : un seul fichier, donc jamais dépareillés.
            signature, _, brut = telecharger(self.adresse + "main/fiche.txt", 4_000_000).partition(b"\n")
        except (OSError, ValueError):
            raise Echec("Impossible de vérifier les mises à jour. Le PC a-t-il Internet ?") from None
        return brut, lire_fiche(brut, signature)

    def verifier(self):
        if not self.adresse:
            raise Echec("Les mises à jour en ligne ne sont pas encore branchées.")
        if self.progres is not None:
            return
        _, fiche = self._fiche()
        self.vu = int(time.time())
        if fiche["version"] > self.version:  # jamais de retour vers une version plus ancienne
            self.poids = sum(fiche["fichiers"][n][1] for n in a_prendre(fiche, self.racine))
            self.fiche = fiche
        else:
            self.fiche = None

    def installer(self):
        if not self.fiche:
            raise Echec("HOME PC est déjà à jour.")
        if not self.verrou.acquire(blocking=False):
            return
        self.progres, self.erreur = 0, None
        threading.Thread(target=self._installer, daemon=True).start()

    def _installer(self):
        reussi = False
        try:
            brut, fiche = self._fiche()
            if fiche["version"] <= self.version:
                raise Echec("HOME PC est déjà à jour.")
            self._preparer(brut, fiche)
            lancer_echange(self.racine, self.atelier)
            self.progres = 100
            reussi = True
            time.sleep(1.5)  # laisse les écrans apprendre que l'installation commence
            self.arreter()
        except Echec as e:
            self.erreur = str(e)
        except (OSError, ValueError) as e:
            self.erreur = f"La mise à jour s'est arrêtée. Rien n'a changé : vous pouvez recommencer. ({type(e).__name__})"
        finally:
            if not reussi:
                self.progres = None
                self.verrou.release()

    def _preparer(self, brut, fiche):
        neuf = self.atelier / "neuf"
        neuf.mkdir(parents=True, exist_ok=True)
        noms = a_prendre(fiche, self.racine)
        total, recu = sum(fiche["fichiers"][n][1] for n in noms) or 1, 0
        if shutil.disk_usage(self.atelier).free < 2 * total + 50_000_000:
            raise Echec("Il n'y a pas assez de place sur le disque du PC.")

        def suivi(n):
            nonlocal recu
            recu += n
            self.progres = min(95, recu * 95 // total)

        for nom in noms:
            attendue, taille = fiche["fichiers"][nom]
            place = neuf / nom
            if place.exists() and place.stat().st_size == taille and empreinte(place) == attendue:
                suivi(taille)  # déjà pris avant une coupure
                continue
            place.parent.mkdir(parents=True, exist_ok=True)
            adresse = f"{self.adresse}{fiche['etiquette']}/HOME%20PC/{urllib.parse.quote(nom)}"
            for essai in range(4):
                try:
                    contenu = telecharger(adresse, taille, suivi)
                    break
                except OSError as e:
                    if essai == 3 or isinstance(e, urllib.error.HTTPError) and e.code == 404:
                        raise Echec("Le téléchargement s'est arrêté. Rien n'a changé : recommencez, il reprendra.") from None
                    time.sleep(2 * (essai + 1))
            if hashlib.sha256(contenu).hexdigest() != attendue:
                raise Echec("Un fichier reçu est abîmé. Rien n'a changé : recommencez dans quelques minutes.")
            place.write_bytes(contenu)
        try:
            anciens = json.loads((self.racine / "version.json").read_text("utf-8"))["fichiers"]
        except (OSError, ValueError, KeyError):
            anciens = {}
        (neuf / "version.json").write_bytes(brut)
        ecrire(self.atelier / "plan.json", {
            "etat": "pret", "version": fiche["version"], "avant": self.version, "serveur": os.getpid(),
            "prendre": {**{n: fiche["fichiers"][n][0] for n in noms}, "version.json": hashlib.sha256(brut).hexdigest()},
            "retirer": [n for n in anciens if n not in fiche["fichiers"] and chemin_permis(n) and (self.racine / n).is_file()]})


def ecrire(fichier, donnees):
    provisoire = fichier.with_suffix(".tmp")
    with open(provisoire, "w", encoding="utf-8") as f:
        json.dump(donnees, f)
        f.flush()
        os.fsync(f.fileno())
    os.replace(provisoire, fichier)


def options_cachees():
    return {"creationflags": 0x08000000 | 0x00000200} if WINDOWS else {"start_new_session": True}  # sans fenêtre, à part


def lancer_echange(racine, atelier):
    with open(atelier / "journal.txt", "w", encoding="utf-8") as journal:
        subprocess.Popen([sys.executable, "-E", "-s", "-B", "-X", "utf8", str(racine / "miseajour.py"), "--appliquer"],
                         cwd=str(racine), stdin=subprocess.DEVNULL, stdout=journal, stderr=journal, **options_cachees())


# ---------- L'échange, serveur arrêté ----------

def vivant(numero):
    if WINDOWS:
        k = ctypes.WinDLL("kernel32")
        k.OpenProcess.restype, k.OpenProcess.argtypes = ctypes.c_void_p, (ctypes.c_uint32, ctypes.c_int, ctypes.c_uint32)
        k.WaitForSingleObject.argtypes, k.CloseHandle.argtypes = (ctypes.c_void_p, ctypes.c_uint32), (ctypes.c_void_p,)
        p = k.OpenProcess(0x00100000, 0, numero)
        if not p:
            return False
        attend = k.WaitForSingleObject(p, 0) == 0x102
        k.CloseHandle(p)
        return attend
    try:
        os.kill(numero, 0)
        return pathlib.Path(f"/proc/{numero}/stat").read_text().rsplit(")", 1)[1].split()[0] != "Z"
    except (OSError, IndexError):
        return False


def attendre_fin(numero, secondes):
    fin = time.monotonic() + secondes
    while vivant(numero):
        if time.monotonic() > fin:
            return False
        time.sleep(0.3)
    return True


def poser(source, cible, debarras):
    """Met source à la place de cible. Un fichier que Windows utilise encore se laisse renommer, pas écraser."""
    cible.parent.mkdir(parents=True, exist_ok=True)
    for essai in range(8):
        try:
            os.replace(source, cible)
            return
        except PermissionError:
            try:
                debarras.mkdir(parents=True, exist_ok=True)
                if cible.exists():
                    os.replace(cible, debarras / f"{time.time_ns()}.vieux")
                    os.replace(source, cible)
                    return
            except PermissionError:
                pass
            if essai == 7:
                raise
            time.sleep(0.5)  # souvent l'antivirus, qui relit le fichier


def ranger(racine, atelier, plan):
    """Copie ce qui va changer, avant de toucher à quoi que ce soit."""
    ancienne = atelier / "ancienne"
    shutil.rmtree(ancienne, ignore_errors=True)
    for nom in [*plan["prendre"], *plan["retirer"]]:
        if (racine / nom).is_file():
            (ancienne / nom).parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(racine / nom, ancienne / nom)
            if empreinte(ancienne / nom) != empreinte(racine / nom):
                raise OSError("copie de secours incomplète")


def echanger(racine, atelier, plan):
    for nom, attendue in plan["prendre"].items():
        if not (chemin_permis(nom) and empreinte(atelier / "neuf" / nom) == attendue):
            raise Echec("Un fichier préparé a changé. La mise à jour est annulée.")
    ranger(racine, atelier, plan)
    ecrire(atelier / "plan.json", {**plan, "etat": "echange", "echangeur": os.getpid()})
    for nom in plan["prendre"]:
        poser(atelier / "neuf" / nom, racine / nom, atelier / "debarras")
    for nom in plan["retirer"]:
        try:
            (racine / nom).unlink(missing_ok=True)
        except PermissionError:
            pass  # un vieux fichier inutile de plus ne gêne pas
    ecrire(atelier / "plan.json", {**plan, "etat": "essai", "echangeur": os.getpid()})


def revenir(racine, atelier, plan):
    ancienne = atelier / "ancienne"
    for nom in [*plan["prendre"], *plan["retirer"]]:
        garde = ancienne / nom
        if garde.is_file():
            copie = garde.with_name(garde.name + ".retour")
            shutil.copyfile(garde, copie)
            poser(copie, racine / nom, atelier / "debarras")
        elif nom in plan["prendre"]:
            try:
                (racine / nom).unlink(missing_ok=True)
            except PermissionError:
                pass


def finir(atelier, ok, plan, raison=None):
    ecrire(atelier / "resultat.json", {"ok": ok, "version": plan["version"], "avant": plan["avant"], "raison": raison, "quand": int(time.time())})
    (atelier / "plan.json").unlink(missing_ok=True)
    for dossier in ("neuf", "ancienne", "debarras"):
        shutil.rmtree(atelier / dossier, ignore_errors=True)


def demarrer(racine):
    return subprocess.Popen([sys.executable, "-E", "-s", "-B", "-X", "utf8", str(racine / "lancer.py"), "--discret"],
                            cwd=str(racine), stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, **options_cachees())


def repond(version, processus, secondes, port=8080):
    """Vrai quand la version attendue répond."""
    fin = time.monotonic() + secondes
    while time.monotonic() < fin:
        try:
            with LOCAL.open(f"http://127.0.0.1:{port}/api/etat", timeout=3) as r:
                if json.load(r).get("version") == version:
                    return True
        except (OSError, ValueError, AttributeError):
            pass
        if processus.poll() is not None:
            return False
        time.sleep(0.5)
    return False


def appliquer(racine=ICI, patience=90):
    atelier = racine / "donnees" / "miseajour"
    plan = json.loads((atelier / "plan.json").read_text("utf-8"))
    if not attendre_fin(plan["serveur"], 40):
        os.kill(plan["serveur"], 9)  # notre propre serveur, resté bloqué
        attendre_fin(plan["serveur"], 10)
    raison = None
    try:
        echanger(racine, atelier, plan)
        nouveau = demarrer(racine)
        if repond(plan["version"], nouveau, patience):
            finir(atelier, True, plan)
            return True
        raison = "La nouvelle version n'a pas démarré."
        if nouveau.poll() is None:
            nouveau.kill()
            nouveau.wait(15)
    except Echec as e:
        raison = str(e)
    except (OSError, ValueError, subprocess.SubprocessError) as e:
        raison = f"Windows a refusé de remplacer un fichier. ({type(e).__name__})"
    print(raison, flush=True)
    if (atelier / "ancienne").exists():
        revenir(racine, atelier, plan)
    finir(atelier, False, plan, raison)
    demarrer(racine)
    return False


# ---------- Au lancement ----------

def reparer(racine=ICI):
    """Une coupure de courant pendant l'échange : on remet l'ancienne version."""
    atelier = racine / "donnees" / "miseajour"
    try:
        plan = json.loads((atelier / "plan.json").read_text("utf-8"))
    except (OSError, ValueError):
        shutil.rmtree(atelier / "debarras", ignore_errors=True)
        return
    if plan.get("etat") == "echange":
        if attendre_fin(plan["echangeur"], 60) and not (atelier / "plan.json").exists():
            return
        print("La mise à jour a été interrompue : je remets l'ancienne version.", flush=True)
        revenir(racine, atelier, plan)
        finir(atelier, False, plan, "Le PC s'est éteint pendant la mise à jour.")
    elif plan.get("etat") == "essai" and not vivant(plan["echangeur"]):
        finir(atelier, True, plan)


def dossier_au_demarrage():
    """Le dossier HOME PC que Windows lance à l'ouverture de la session, où qu'il soit rangé."""
    import demarrage
    ligne = demarrage.lire(demarrage.CLE) if demarrage.winreg else None
    trouve = re.search(r'"([^"]+)[\\/]lancer\.py"', ligne or "")
    try:
        return pathlib.Path(trouve[1]).resolve() if trouve else None
    except OSError:
        return None


def anciens_dossiers(racine):
    """Les autres dossiers HOME PC de cette personne, aux endroits habituels."""
    maison = pathlib.Path.home()
    lieux = [racine.parent, racine.parent.parent]
    for base in (maison, maison / "OneDrive"):
        lieux += [base / n for n in ("Downloads", "Desktop", "Documents", "Bureau")]
    trouves = {}
    demarre = dossier_au_demarrage()
    if demarre and demarre != racine and (demarre / "donnees" / "appareils.json").is_file() and (demarre / "serveur.py").is_file():
        trouves[demarre] = float("inf")  # celui que Windows lance est celui qui sert vraiment
    for lieu in lieux:
        for motif in ("*/donnees/appareils.json", "*/*/donnees/appareils.json"):
            try:
                for f in lieu.glob(motif):
                    dossier = f.parent.parent.resolve()
                    if dossier != racine and (dossier / "lancer.py").is_file() and (dossier / "serveur.py").is_file():
                        trouves.setdefault(dossier, f.stat().st_mtime)
            except OSError:
                continue
    return sorted(trouves, key=trouves.get, reverse=True)


def attendre_lisible(chemins, secondes=10):
    """L'antivirus garde parfois un instant un fichier tout neuf : le lire trop tôt ferait croire qu'aucun appareil n'est relié."""
    fin = time.monotonic() + secondes
    for f in chemins:
        while True:
            try:
                f.read_bytes()
                break
            except PermissionError as e:
                print(f"{f.name} est occupé, nouvel essai. ({e.winerror if WINDOWS else e.errno})", flush=True)
                if time.monotonic() > fin:
                    break
                time.sleep(0.2)


def reprendre(racine=ICI, dossiers=None):
    """Première ouverture d'un nouveau dossier : reprend les appareils, réglages, voix et certificat du dernier HOME PC."""
    ici = racine / "donnees"
    if (ici / "appareils.json").exists():
        return None
    for ancien in anciens_dossiers(racine) if dossiers is None else dossiers:
        source, passage = ancien / "donnees", racine / "donnees.reprise"
        try:
            shutil.rmtree(passage, ignore_errors=True)
            for f in source.rglob("*"):
                r = f.relative_to(source)
                if r.parts[0] in ("miseajour", "navigateur") or not f.is_file() or f.suffix in (".tmp", ".partiel") or f.name == "journal.txt":
                    continue
                (passage / r).parent.mkdir(parents=True, exist_ok=True)
                if f.stat().st_size > 5_000_000:  # gros modèles : même fichier sur le disque, sans place en plus
                    try:
                        os.link(f, passage / r)
                        continue
                    except OSError:
                        pass
                shutil.copyfile(f, passage / r)
            ici.mkdir(exist_ok=True)
            for f in sorted((x for x in passage.rglob("*") if x.is_file()), key=lambda x: x.name == "appareils.json"):
                (ici / f.relative_to(passage)).parent.mkdir(parents=True, exist_ok=True)
                os.replace(f, ici / f.relative_to(passage))
            attendre_lisible([f for f in ici.glob("*") if f.is_file() and f.name != "journal.txt"])
            return ancien
        except OSError as e:
            print(f"Les réglages de {ancien} n'ont pas pu être repris : {e}", flush=True)
        finally:
            shutil.rmtree(passage, ignore_errors=True)
    return None


if __name__ == "__main__" and "--appliquer" in sys.argv[1:]:
    # Tout ce qui sert plus tard est chargé avant l'échange : Python lui-même peut être remplacé.
    import encodings.idna  # noqa: F401
    import http.client  # noqa: F401
    sys.exit(0 if appliquer() else 1)
