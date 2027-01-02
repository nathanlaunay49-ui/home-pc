"""Essaie le programme d'installation sur un vrai Windows (machine de GitHub, jetable). Ne pas lancer sur un PC utilisé."""
import ctypes
import json
import os
import pathlib
import shutil
import subprocess
import sys
import time
import urllib.request
import winreg

from PIL import ImageGrab

assert os.environ.get("GITHUB_ACTIONS") == "true", "réservé à la machine d'essai"
ICI = pathlib.Path(__file__).resolve().parent
SETUP = ICI / "sortie" / "HOME-PC-Installation.exe"
CAPTURES = ICI / "captures"
CAPTURES.mkdir(exist_ok=True)
APP = pathlib.Path(os.environ["LOCALAPPDATA"]) / "Programs" / "HOME PC"
RUN = r"Software\Microsoft\Windows\CurrentVersion\Run"
LOCAL = urllib.request.build_opener(urllib.request.ProxyHandler({}))
fautes = []


def verifier(nom, vrai, detail=""):
    print("OK   " if vrai else "FAUTE", nom, detail, flush=True)
    if not vrai:
        fautes.append(nom)


def api(chemin, corps=None, brut=None, delai=120):
    donnees = brut if brut is not None else None if corps is None else json.dumps(corps).encode()
    genre = "application/octet-stream" if brut is not None else "application/json"
    with LOCAL.open(urllib.request.Request(f"http://127.0.0.1:8080/api/{chemin}", donnees, {"Content-Type": genre}), timeout=delai) as r:
        contenu = r.read()
        return json.loads(contenu) if "json" in r.headers["Content-Type"] else contenu


def attendre(condition, secondes=60):
    fin = time.monotonic() + secondes
    while time.monotonic() < fin:
        try:
            if v := condition():
                return v
        except OSError:
            pass
        time.sleep(0.5)
    return None


def photo(nom):
    try:
        ImageGrab.grab().save(CAPTURES / f"{nom}.png")
    except OSError as e:
        print("pas de capture :", e)


def ps(commande):
    return subprocess.run(["powershell", "-NoProfile", "-Command", commande], capture_output=True, text=True).stdout.strip()


def cliquer(texte):
    """Clique sur un bouton de l'assistant d'installation, comme une souris, sans dépendre de la fenêtre active."""
    u, trouves = ctypes.WinDLL("user32"), []
    genre = ctypes.WINFUNCTYPE(ctypes.c_int, ctypes.c_void_p, ctypes.c_void_p)

    def lire(f, prendre):
        b = ctypes.create_unicode_buffer(200)
        prendre(ctypes.c_void_p(f), b, 200)
        return b.value

    def enfant(f, _):
        if "Button" in lire(f, u.GetClassNameW) and texte in lire(f, u.GetWindowTextW).replace("&", "") and u.IsWindowVisible(ctypes.c_void_p(f)):
            trouves.append(f)
        return 1

    def fenetre(f, _):
        if lire(f, u.GetClassNameW) == "TWizardForm":
            u.EnumChildWindows(ctypes.c_void_p(f), rappel, None)
        return 1

    rappel, toutes = genre(enfant), genre(fenetre)
    u.EnumWindows(toutes, None)
    for f in trouves[:1]:
        u.PostMessageW(ctypes.c_void_p(f), 0xF5, None, None)
    return bool(trouves)


def devant():
    u, b = ctypes.WinDLL("user32"), ctypes.create_unicode_buffer(300)
    u.GetForegroundWindow.restype = ctypes.c_void_p
    u.GetWindowTextW(ctypes.c_void_p(u.GetForegroundWindow()), b, 300)
    return b.value


def demarrage():
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN) as k:
            return winreg.QueryValueEx(k, "HOME PC")[0]
    except OSError:
        return None


def silencieux(*plus):
    return subprocess.run([str(SETUP), "/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART", f"/LOG={CAPTURES / 'journal.txt'}", *plus], timeout=600).returncode


def lancer(dossier=APP, *options):
    subprocess.Popen([str(dossier / "python/pythonw.exe"), "-E", "-s", "-B", "-X", "utf8", str(dossier / "lancer.py"), *options], cwd=dossier)
    return attendre(lambda: api("etat"))


def retirer(dossier=APP):
    subprocess.run([str(dossier / "unins000.exe"), "/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART"], timeout=300)
    return attendre(lambda: not (dossier / "unins000.exe").exists() and not (dossier / "python").exists(), 60)


def parcours_normal():
    print("\n== Première installation, avec les fenêtres ==")
    setup = subprocess.Popen([str(SETUP)])
    time.sleep(8)
    photo("1-installation")
    verifier("bouton Installer", attendre(lambda: cliquer("Installer"), 20))
    verifier("installation finie", attendre(lambda: (APP / "unins000.exe").exists(), 90))
    regles = attendre(lambda: ps("(Get-NetFirewallRule -DisplayName 'HOME PC' -EA SilentlyContinue | Measure-Object).Count") == "2", 90)
    verifier("pare-feu ouvert pour les deux Python", regles)
    print(ps("Get-NetFirewallRule -DisplayName 'HOME PC' | Format-Table Profile,Action,Direction -Auto; Get-NetConnectionProfile | Format-Table Name,NetworkCategory"))
    time.sleep(6)
    photo("2-fin")
    verifier("bouton Terminer", attendre(lambda: cliquer("Terminer"), 60))
    e = attendre(lambda: api("etat"))
    verifier("HOME PC s'ouvre après l'installation", e, e and f"version {e['version']}")
    setup.wait(60)
    time.sleep(12)
    photo("3-premiere-ouverture")
    verifier("premiers réglages devant", devant().startswith("HOME PC : premiers"), devant())
    pc = api("pc")
    verifier("reconnu comme installé", pc["installe"])
    verifier("adresse pour le téléphone", pc["lien"] and pc["micro"])
    print(ps("Get-CimInstance Win32_Process -Filter \"Name like 'python%'\" | Select-Object -Expand CommandLine"))
    ip = pc["adresse"]
    with LOCAL.open(ip, timeout=10) as r:
        verifier("application servie par l'adresse du réseau", b"HOME PC" in r.read())
    verifier("téléphone relié", api("lier", {"code": pc["code"], "nom": "iPhone d'essai"})["cle"])
    time.sleep(4)
    photo("4-telephone-relie")
    api("commande", {"action": "accueil", "arrivee": True})
    time.sleep(6)
    verifier("les premiers réglages restent devant", devant().startswith("HOME PC : premiers"), devant())
    api("pc/demarrage", {"actif": True, "accueil": False})
    verifier("démarrage avec Windows", "pythonw.exe" in (demarrage() or "") and str(APP) in demarrage(), demarrage())
    for lieu in (ps("[Environment]::GetFolderPath('Desktop')"), ps("[Environment]::GetFolderPath('Programs')")):
        verifier("raccourci", (pathlib.Path(lieu) / "HOME PC.lnk").is_file(), lieu)

    print("\n== Réinstaller par-dessus, HOME PC ouvert ==")
    verifier("réinstallation", silencieux() == 0)
    verifier("arrêté avant la copie", attendre(lambda: not ps("Get-Process pythonw -EA SilentlyContinue"), 10))
    verifier("relancé", lancer(APP, "--application"))
    verifier("appareil gardé", len(api("pc")["appareils"]) == 1)
    time.sleep(9)
    photo("5-ecran-tele")
    debut = time.monotonic()
    lancer(APP, "--application")
    attendre(lambda: devant().startswith("HOME PC : relier"), 25)
    print(f"réglages affichés en {time.monotonic() - debut:.1f} s", ps("Get-Process msedge,pythonw | Where MainWindowTitle | Select -Expand MainWindowTitle"))
    time.sleep(1)
    photo("6-reglages")
    verifier("réglages devant l'écran de la télé", devant().startswith("HOME PC : relier"), devant())
    time.sleep(6)
    api("commande", {"action": "accueil", "arrivee": True})
    verifier("écran de la télé affiché à l'arrivée du téléphone", attendre(lambda: devant() == "HOME PC", 25), devant())
    verifier("un seul serveur", ps("(Get-NetTCPConnection -LocalPort 8080 -State Listen | Select -Expand OwningProcess -Unique | Measure-Object).Count") == "1")

    print("\n== Ne jamais remplacer une version plus récente ==")
    serveur = APP / "serveur.py"
    avant = serveur.read_text("utf-8")
    serveur.write_text(avant.replace(f"VERSION = {e['version']}", "VERSION = 999"), "utf-8")
    verifier("ancienne installation refusée", silencieux() != 0 and "VERSION = 999" in serveur.read_text("utf-8"))

    print("\n== Désinstaller ==")
    verifier("désinstallé", retirer())
    verifier("réglages gardés", (APP / "donnees/appareils.json").is_file())
    verifier("plus de démarrage", demarrage() is None)
    verifier("plus de règle de pare-feu", ps("(Get-NetFirewallRule -DisplayName 'HOME PC' -EA SilentlyContinue | Measure-Object).Count") == "0")
    print("reste :", [p.name for p in APP.iterdir()])
    time.sleep(3)  # le désinstallateur finit de ranger
    shutil.rmtree(APP)


def reprise_du_zip():
    print("\n== Reprendre un ancien dossier zip, en marche ==")
    for tour in range(4):  # plusieurs fois : une première version échouait de temps en temps
        ancien = pathlib.Path(f"C:/Essai{tour}/Mes affaires/HOME PC")
        shutil.copytree(ICI.parent / "HOME PC", ancien)
        s = ancien / "serveur.py"
        s.write_text(s.read_text("utf-8").replace("VERSION = 25", "VERSION = 24"), "utf-8")
        subprocess.Popen([str(ancien / "python/python.exe"), "-E", "-s", "-B", "-X", "utf8", str(ancien / "lancer.py"), "--discret"], cwd=ancien, creationflags=0x08000000)
        verifier("ancien lancé", attendre(lambda: api("etat")))
        api("lier", {"code": api("pc")["code"], "nom": "Mon iPhone"})
        api("pc/demarrage", {"actif": True, "accueil": True})
        verifier("installation", silencieux() == 0)
        garde = (ancien / "donnees/appareils.json").read_text("utf-8")
        for _ in range(2):  # trois ouvertures presque en même temps, comme un double-clic répété
            subprocess.Popen([str(APP / "python/pythonw.exe"), "-E", "-s", "-B", "-X", "utf8", str(APP / "lancer.py"), "--application"], cwd=APP)
        verifier("nouveau lancé", (lancer(APP, "--application", "--reglages") or {}).get("version") == 25)
        pc = api("pc")
        verifier("appareil repris", [a["nom"] for a in pc["appareils"]] == ["Mon iPhone"], f"ancien : {garde} neuf : {(APP / 'donnees/appareils.json').read_text('utf-8')}")
        time.sleep(5)
        verifier("un seul HOME PC ouvert", attendre(lambda: ps("(Get-Process pythonw | Measure-Object).Count") == "1", 30))
        journal = (APP / "donnees/journal.txt").read_text("utf-8", "replace")
        verifier("journal propre", "viennent de" in journal and "Impossible" not in journal, journal)
        verifier("démarrage déplacé vers la nouvelle installation", str(APP) in demarrage() and "--accueil" in demarrage(), demarrage())
        verifier("désinstallé", retirer())
        shutil.rmtree(APP, ignore_errors=True)


def nom_accentue():
    print("\n== Nom d'utilisateur avec accents, voix et écoute ==")
    dossier = pathlib.Path("C:/Essai/Léa & Zoé d'Été/HOME PC")
    verifier("installation", silencieux(f"/DIR={dossier}") == 0)
    print("pare-feu :", ps("Get-NetFirewallRule -DisplayName 'HOME PC' | Get-NetFirewallApplicationFilter | Select -Expand Program"))
    verifier("lancé", lancer(dossier, "--application", "--reglages"))
    api("voix/installer", {"voix": "pierre"})
    api("pc/ecoute", {"ok": True})
    verifier("voix téléchargée", attendre(lambda: next(v for v in api("voix")["voix"] if v["id"] == "pierre")["etat"] == "prete", 300))
    verifier("écoute téléchargée", attendre(lambda: api("pc")["ecoute"]["etat"] == "prete", 600), api("pc")["ecoute"])
    try:
        son = api("parler", {"texte": "Ouvre YouTube sur la télé.", "voix": "pierre"})
        verifier("la voix parle", son[:4] == b"RIFF", len(son))
        import io, wave
        import numpy
        with wave.open(io.BytesIO(son)) as w:
            f, x = w.getframerate(), numpy.frombuffer(w.readframes(w.getnframes()), "<i2").astype(float)
        x = numpy.interp(numpy.arange(0, len(x) / f, 1 / 16000), numpy.arange(len(x)) / f, x).astype("<i2")
        entendu = api("ecouter", brut=x.tobytes())["texte"]
        verifier("l'écoute comprend", "youtube" in entendu.lower().replace(" ", ""), entendu)
    except OSError as e:
        verifier("voix et écoute", False, f"{e} {getattr(e, 'read', bytes)()!r}")
        print((dossier / "donnees/journal.txt").read_text("utf-8", "replace"))
    print(api("pc/diagnostic")["texte"])
    verifier("désinstallé", retirer(dossier))


for partie in (parcours_normal, reprise_du_zip, nom_accentue):
    if partie.__name__ not in sys.argv[1:]:
        continue
    try:
        partie()
    except Exception as e:
        photo(f"faute-{partie.__name__}")
        verifier(partie.__name__, False, repr(e))
        try:
            api("pc/arreter", {"ok": True})
            time.sleep(3)
        except OSError:
            pass
print("\nFautes :", fautes or "aucune")
sys.exit(bool(fautes))
