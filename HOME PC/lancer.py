"""Démarre HOME PC et affiche le QR code dans le navigateur du PC.

Avec --discret (démarrage de Windows) : ni fenêtre, ni page ouverte. Avec --accueil en plus : l'accueil s'affiche en plein écran.
"""
import ctypes
import json
import pathlib
import sys
import threading
import time
import urllib.request
import webbrowser

import miseajour

if __name__ == "__main__":
    miseajour.reparer()  # avant de charger le reste, si une mise à jour a été coupée

import accueil
import demarrage
from serveur import PORT, VERSION, Serveur, adresse_locale

PAGE = f"http://localhost:{PORT}/pc.html"
JOURNAL = pathlib.Path(__file__).resolve().parent / "donnees" / "journal.txt"
LOCAL = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def deja_lance():
    try:
        with LOCAL.open(f"http://127.0.0.1:{PORT}/api/etat", timeout=3) as r:
            d = json.load(r)
            return d.get("version", 0) if d.get("service") == "homepc" else None
    except (OSError, ValueError, AttributeError):
        return None


def arreter_ancienne():
    """Demande à l'autre version de HOME PC de s'arrêter, comme le bouton de sa page."""
    demande = urllib.request.Request(f"http://127.0.0.1:{PORT}/api/pc/arreter", b'{"ok":true}', {"Content-Type": "application/json"})
    try:
        LOCAL.open(demande, timeout=5).close()
    except OSError:
        return False
    for _ in range(20):
        time.sleep(0.5)
        if deja_lance() is None:
            time.sleep(1)
            return True
    return False


def se_cacher():
    """Quitte la fenêtre noire. Les messages vont dans un petit fichier, vidé à chaque démarrage."""
    JOURNAL.parent.mkdir(exist_ok=True)
    sys.stdout = sys.stderr = open(JOURNAL, "w", encoding="utf-8", buffering=1)
    if sys.platform == "win32":
        ctypes.windll.kernel32.FreeConsole()


def fenetre_sage():
    """Un clic dans la fenêtre noire de Windows met normalement le programme en attente : on enlève ce piège."""
    if sys.platform == "win32":
        k, mode = ctypes.WinDLL("kernel32"), ctypes.c_uint32()
        k.GetStdHandle.restype = ctypes.c_void_p
        entree = ctypes.c_void_p(k.GetStdHandle(-10))
        if k.GetConsoleMode(entree, ctypes.byref(mode)):
            k.SetConsoleMode(entree, (mode.value | 0x80) & ~0x40)


def montrer_accueil(serveur):
    try:
        serveur.accueil.afficher()
        serveur.plein.demander(accueil.cible_accueil)
    except OSError as erreur:
        print(f"L'accueil n'a pas pu s'afficher : {erreur}", flush=True)


def main():
    discret, plein = "--discret" in sys.argv[1:], "--accueil" in sys.argv[1:]
    if discret:
        se_cacher()
    else:
        fenetre_sage()
    version = deja_lance()
    if version == VERSION:
        print("HOME PC est déjà lancé : j'ouvre sa page.")
        if not discret:
            webbrowser.open(PAGE)
        elif plein and accueil.entrees.WINDOWS:
            accueil.Accueil().afficher()
        return 0
    if version is not None:
        if discret:
            return 0
        print("Une autre version de HOME PC est ouverte : je l'arrête.", flush=True)
        if not arreter_ancienne():
            print("Elle ne s'arrête pas. Fermez sa fenêtre noire, puis relancez celle-ci.")
            return 1
    if repris := miseajour.reprendre():
        print(f"Vos appareils et vos réglages viennent de : {repris}", flush=True)
    try:
        serveur = Serveur()
    except OSError as erreur:
        print(f"Impossible de démarrer : le port {PORT} est utilisé par un autre programme.\n({erreur})")
        return 1
    try:
        demarrage.suivre_dossier()
    except demarrage.Impossible as erreur:
        print(erreur)
    serveur.suivre_reseau()
    serveur.miseajour.surveiller()
    ip = adresse_locale()
    print("\n  HOME PC est lancé." + ("" if discret else " Gardez cette fenêtre ouverte (vous pouvez la réduire).") + "\n")
    print(f"  QR code, sur ce PC : {PAGE}")
    print(f"  Téléphone          : {f'http://{ip}:{PORT}' if ip else 'aucun réseau trouvé, vérifiez le Wi-Fi'}")
    if not discret:
        print("\n  Pour arrêter : fermez cette fenêtre.\n", flush=True)
        if serveur.accueil and serveur.liaison.appareils:  # déjà relié : pas besoin du QR code, l'écran de la télé s'ouvre en plein écran
            print("  Pour revoir le QR code et les réglages de ce PC : double-cliquez encore sur « Lancer HOME PC ».\n", flush=True)
            threading.Thread(target=montrer_accueil, args=(serveur,), daemon=True).start()
        else:
            webbrowser.open(PAGE)
    elif plein and serveur.accueil:
        threading.Thread(target=montrer_accueil, args=(serveur,), daemon=True).start()
    try:
        serveur.serve_forever()
    except KeyboardInterrupt:
        pass
    print("HOME PC est arrêté.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
