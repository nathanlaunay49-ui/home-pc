"""Démarre HOME PC et affiche le QR code dans le navigateur du PC.

Avec --discret (démarrage de Windows) : ni fenêtre, ni page ouverte. Avec --accueil en plus : l'accueil s'affiche en plein écran.
Avec --application (version installée) : pas de fenêtre noire, les pages s'ouvrent comme une application. Avec --reglages en plus : toujours la page des réglages.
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
DEBUT = f"http://localhost:{PORT}/debut.html"
JOURNAL = pathlib.Path(__file__).resolve().parent / "donnees" / "journal.txt"
LOCAL = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def deja_lance():
    try:
        with LOCAL.open(f"http://127.0.0.1:{PORT}/api/etat", timeout=3) as r:
            d = json.load(r)
            return d.get("version", 0) if d.get("service") == "homepc" else None
    except (OSError, ValueError, AttributeError):
        return None


def chacun_son_tour():
    """Deux ouvertures au même moment (double-clic répété) : la seconde attend que la première réponde. Renvoie la version qui répond, ou None."""
    if sys.platform != "win32":
        return None
    k = ctypes.WinDLL("kernel32")
    k.CreateMutexW.restype, k.CreateMutexW.argtypes = ctypes.c_void_p, (ctypes.c_void_p, ctypes.c_int, ctypes.c_wchar_p)
    k.WaitForSingleObject.argtypes = (ctypes.c_void_p, ctypes.c_uint32)
    tour = k.CreateMutexW(None, 0, "HOME PC lancement")  # gardé jusqu'à la fin du programme : Windows le rend alors tout seul
    for _ in range(60):
        if not tour or k.WaitForSingleObject(tour, 500) in (0, 0x80):
            return None
        if (version := deja_lance()) is not None:
            return version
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


def prevenir(message, application):
    """Sans fenêtre noire, un problème doit quand même se voir."""
    print(message, flush=True)
    if application and sys.platform == "win32":
        ctypes.windll.user32.MessageBoxW(None, message, "HOME PC", 0x10030)  # triangle, devant les autres fenêtres


def deja_relie():
    """Un appareil est-il relié au HOME PC déjà lancé ?"""
    try:
        with LOCAL.open(f"http://127.0.0.1:{PORT}/api/pc", timeout=8) as r:
            return bool(json.load(r)["appareils"])
    except (OSError, ValueError, KeyError, TypeError):
        return True


def montrer_reglages(relie):
    """La première fois : les étapes de la configuration. Ensuite : tous les réglages."""
    try:
        accueil.ouvrir_reglages(PAGE if relie else DEBUT)
    except OSError as erreur:
        print(f"Les réglages n'ont pas pu s'afficher : {erreur}", flush=True)
        webbrowser.open(PAGE)


def montrer_accueil(serveur):
    try:
        serveur.accueil.afficher()
        serveur.plein.demander(accueil.cible_accueil)
    except OSError as erreur:
        print(f"L'accueil n'a pas pu s'afficher : {erreur}", flush=True)


def main():
    discret, plein = "--discret" in sys.argv[1:], "--accueil" in sys.argv[1:]
    application, reglages = "--application" in sys.argv[1:], "--reglages" in sys.argv[1:]
    if discret:
        se_cacher()
    elif not application:
        fenetre_sage()
    version = deja_lance()
    if version is None:
        version = chacun_son_tour()
    if version == VERSION:
        print("HOME PC est déjà lancé : j'ouvre sa page.")
        if application:
            montrer_reglages(deja_relie())
        elif not discret:
            webbrowser.open(PAGE)
        elif plein and accueil.entrees.WINDOWS:
            accueil.Accueil().afficher()
        return 0
    if version is not None:
        if discret:
            return 0
        print("Une autre version de HOME PC est ouverte : je l'arrête.", flush=True)
        if not arreter_ancienne():
            prevenir("Une autre version de HOME PC est ouverte et ne s'arrête pas. Fermez sa fenêtre noire ou redémarrez le PC, puis rouvrez HOME PC.", application)
            return 1
    if application:
        se_cacher()  # seulement maintenant : avant, ce journal appartenait peut-être à un HOME PC déjà lancé
    if repris := miseajour.reprendre():
        print(f"Vos appareils et vos réglages viennent de : {repris}", flush=True)
    try:
        serveur = Serveur()
    except OSError as erreur:
        prevenir(f"Impossible de démarrer : le port {PORT} est utilisé par un autre programme.\n({erreur})", application)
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
    if application:
        relie = bool(serveur.liaison.appareils)
        if relie and serveur.accueil and not reglages:
            threading.Thread(target=montrer_accueil, args=(serveur,), daemon=True).start()
        else:
            threading.Thread(target=montrer_reglages, args=(relie,), daemon=True).start()
    elif not discret:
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
