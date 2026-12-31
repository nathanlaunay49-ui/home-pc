"""L'accueil de HOME PC sur l'écran du PC : l'ouvrir en plein écran, et le ramener devant les autres fenêtres.

Edge, présent sur tout Windows, l'affiche sans onglets, avec un petit profil à part rangé dans « donnees ».
"""
import ctypes
import os
import pathlib
import re
import subprocess
import threading
import time
import webbrowser

import entrees
import video

PAGE = "http://localhost:8080/index.html"
TITRE = re.compile(r"^HOME PC(?!.*(Recherche|Search))( (et|and) \d+ .*)?($| [-–—] )")  # fenêtre seule, ou onglet d'un navigateur
PROFIL = pathlib.Path(__file__).resolve().parent / "donnees" / "navigateur"


def _user32():
    from ctypes import wintypes
    u = ctypes.WinDLL("user32")
    for nom in ("IsWindowVisible", "IsIconic", "SetForegroundWindow", "BringWindowToTop"):
        getattr(u, nom).argtypes = (wintypes.HWND,)
    u.ShowWindow.argtypes = (wintypes.HWND, ctypes.c_int)
    u.GetWindow.argtypes, u.GetWindow.restype = (wintypes.HWND, wintypes.UINT), wintypes.HWND
    u.GetWindowTextLengthW.argtypes = (wintypes.HWND,)
    u.GetForegroundWindow.restype = wintypes.HWND
    u.SetWindowPos.argtypes = (wintypes.HWND, wintypes.HWND, *(ctypes.c_int,) * 4, wintypes.UINT)
    return u


def fenetres():
    """Fenêtres visibles, de la plus en avant à la plus en arrière : [(numéro, programme, titre)]."""
    from ctypes import wintypes
    u, trouvees = _user32(), []
    rappel = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)

    def voir(f, _):
        if u.IsWindowVisible(f) and u.GetWindowTextLengthW(f) and not u.GetWindow(f, 4):  # 4 : pas les boîtes de dialogue d'une autre
            trouvees.append((f, *video.decrire(f)))
        return True

    u.EnumWindows.argtypes = (rappel, wintypes.LPARAM)
    u.EnumWindows(rappel(voir), 0)
    return trouvees


def est_accueil(f):
    return f[1].lower() in video.NAVIGATEURS and bool(TITRE.match(f[2]))


def permettre():
    """Windows réserve le premier plan au programme utilisé en dernier. Un mouvement de souris nul nous rend ce droit, que l'on prête au logiciel lancé."""
    if entrees.WINDOWS:
        entrees._envoyer([("s", 0x0001, 0, 0, 0)])
        ctypes.WinDLL("user32").AllowSetForegroundWindow(0xFFFFFFFF)


def avancer(numero):
    u = _user32()
    permettre()
    if u.IsIconic(numero):
        u.ShowWindow(numero, 9)
    u.SetForegroundWindow(numero)
    if u.GetForegroundWindow() != numero:  # sinon : devant toutes les autres un instant, puis fenêtre normale
        u.SetWindowPos(numero, -1, 0, 0, 0, 0, 0x43)
        u.SetWindowPos(numero, -2, 0, 0, 0, 0, 0x43)
        u.BringWindowToTop(numero)
    return u.GetForegroundWindow() == numero


def edge():
    import winreg
    for racine in (winreg.HKEY_LOCAL_MACHINE, winreg.HKEY_CURRENT_USER):
        try:
            chemin = winreg.QueryValue(racine, r"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe")
            if pathlib.Path(chemin).is_file():
                return chemin
        except OSError:
            continue
    for variable in ("ProgramFiles(x86)", "ProgramFiles"):
        chemin = pathlib.Path(os.environ.get(variable, "")) / "Microsoft/Edge/Application/msedge.exe"
        if os.environ.get(variable) and chemin.is_file():
            return str(chemin)
    return None


def ouvrir():
    programme = edge()
    permettre()
    if not programme:
        webbrowser.open(PAGE)
        return
    PROFIL.mkdir(parents=True, exist_ok=True)
    subprocess.Popen([programme, f"--app={PAGE}", "--start-fullscreen", f"--user-data-dir={PROFIL}", "--no-first-run", "--no-default-browser-check", "--hide-crash-restore-bubble"],
                     stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, close_fds=True)


class Accueil:
    def __init__(self):
        self.verrou = threading.Lock()
        self.retours = 0  # demandes venues des appareils, lues par la page du PC
        self.ouvert = 0  # évite deux fenêtres si l'on demande deux fois pendant l'ouverture

    def afficher(self):
        with self.verrou:
            f = next((f for f in fenetres() if est_accueil(f)), None)
            if f:
                avancer(f[0])
            elif time.monotonic() - self.ouvert > 8 or not self.ouvert:
                self.ouvert = time.monotonic()
                ouvrir()

    def laisser_place(self, web):
        """À appeler avant d'ouvrir autre chose : l'accueil en plein écran ne doit pas cacher ce qui s'ouvre."""
        permettre()
        toutes = fenetres()
        if toutes and est_accueil(toutes[0]):
            threading.Thread(target=self._ceder, args=({f[0] for f in toutes}, web), daemon=True).start()

    def _ceder(self, avant, web):
        debut = time.monotonic()
        while (passe := time.monotonic() - debut) < 15:
            time.sleep(0.4)
            toutes = fenetres()
            if not toutes or not est_accueil(toutes[0]):
                return  # Windows a déjà mis le bon programme devant
            neuve = next((f for f in toutes if f[0] not in avant and not est_accueil(f)), None)
            if not neuve and web and passe > 2:  # nouvel onglet dans un navigateur déjà ouvert
                neuve = next((f for f in toutes if f[1].lower() in video.NAVIGATEURS and not est_accueil(f)), None)
            if neuve:
                avancer(neuve[0])
                return
