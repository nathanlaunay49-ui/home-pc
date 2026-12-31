"""Télécommande vidéo : plein écran, sous-titres, avancer et reculer.

Ces commandes n'existent pas dans Windows : chaque lecteur a ses propres touches. HOME PC regarde quel lecteur est au premier plan
et n'appuie que sur les touches connues de la table ci-dessous. Ailleurs, il refuse au lieu de taper une lettre au hasard.
Sources : aides de Netflix, YouTube et Prime Video, wiki de VLC.
"""
import ctypes
import re

import entrees

COMMANDES = {"plein_ecran": "le plein écran", "sous_titres": "les sous-titres", "avancer": "l'avance rapide", "reculer": "le retour en arrière"}
F, C, V, J, L, F11, GAUCHE, DROITE, CTRL, ALT = 0x46, 0x43, 0x56, 0x4A, 0x4C, 0x7A, 0x25, 0x27, 0x11, 0x12
FLECHES = {"avancer": ((DROITE,), 10), "reculer": ((GAUCHE,), 10)}
# nom -> commande -> (touches, durée du saut en secondes)
LECTEURS = {
    "YouTube": {"plein_ecran": ((F,), 0), "sous_titres": ((C,), 0), "avancer": ((L,), 10), "reculer": ((J,), 10)},
    "Netflix": {"plein_ecran": ((F,), 0), **FLECHES},
    "Disney+": {"plein_ecran": ((F,), 0), **FLECHES},
    "Prime Video": {"plein_ecran": ((F,), 0), "sous_titres": ((C,), 0), **FLECHES},
    "VLC": {"plein_ecran": ((F,), 0), "sous_titres": ((V,), 0), "avancer": ((ALT, DROITE), 10), "reculer": ((ALT, GAUCHE), 10)},
    "Lecteur multimédia": {"plein_ecran": ((F11,), 0), "avancer": ((CTRL, DROITE), 30), "reculer": ((CTRL, GAUCHE), 10)},
}
NAVIGATEURS = {"chrome.exe", "msedge.exe", "firefox.exe", "brave.exe", "opera.exe", "vivaldi.exe"}
SITES = (("YouTube", r"\byoutube\b"), ("Netflix", r"\bnetflix\b"), ("Disney+", r"\bdisney\+"), ("Prime Video", r"\bprime video\b"))


class Impossible(Exception):
    """La raison est lisible par la personne."""


def reconnaitre(programme, titre):
    """Quel lecteur se cache derrière cette fenêtre ? None si on ne le connaît pas."""
    programme, titre = programme.lower(), titre.lower()
    if programme == "vlc.exe":
        return "VLC"
    if programme == "microsoft.media.player.exe" or programme == "applicationframehost.exe" and re.search(r"^(lecteur multimédia|media player)$|\W(lecteur multimédia|media player)$", titre):
        return "Lecteur multimédia"
    if programme in NAVIGATEURS and not re.search(r"recherche google|google search|\bbing\b", titre):
        return next((nom for nom, motif in SITES if re.search(motif, titre)), None)
    return None


def au_premier_plan():
    """(programme, titre) de la fenêtre active de Windows."""
    u = ctypes.WinDLL("user32")
    u.GetForegroundWindow.restype = ctypes.c_void_p
    fenetre = u.GetForegroundWindow()
    return decrire(fenetre) if fenetre else ("", "")


def decrire(fenetre):
    """(programme, titre) d'une fenêtre."""
    from ctypes import wintypes
    u, k = ctypes.WinDLL("user32"), ctypes.WinDLL("kernel32")
    u.GetWindowTextW.argtypes = (wintypes.HWND, wintypes.LPWSTR, ctypes.c_int)
    u.GetWindowThreadProcessId.argtypes = (wintypes.HWND, ctypes.POINTER(wintypes.DWORD))
    k.OpenProcess.argtypes, k.OpenProcess.restype = (wintypes.DWORD, wintypes.BOOL, wintypes.DWORD), wintypes.HANDLE
    k.QueryFullProcessImageNameW.argtypes = (wintypes.HANDLE, wintypes.DWORD, wintypes.LPWSTR, ctypes.POINTER(wintypes.DWORD))
    k.CloseHandle.argtypes = (wintypes.HANDLE,)
    titre, numero = ctypes.create_unicode_buffer(500), wintypes.DWORD()
    u.GetWindowTextW(fenetre, titre, 500)
    u.GetWindowThreadProcessId(fenetre, ctypes.byref(numero))
    p = k.OpenProcess(0x1000, False, numero)
    if not p:
        return "", titre.value
    try:
        chemin, taille = ctypes.create_unicode_buffer(1024), wintypes.DWORD(1024)
        k.QueryFullProcessImageNameW(p, 0, chemin, ctypes.byref(taille))
        return chemin.value.rsplit("\\", 1)[-1], titre.value
    finally:
        k.CloseHandle(p)


class Video:
    def __init__(self, fenetre=au_premier_plan, envoyer=entrees._envoyer):
        self.fenetre, self.envoyer = fenetre, envoyer

    def commander(self, nom, fois=1):
        """Rend (lecteur, secondes sautées)."""
        lecteur = reconnaitre(*self.fenetre())
        if not lecteur:
            raise Impossible("Mettez d'abord la vidéo au premier plan sur le PC. Je connais YouTube, Netflix, Disney+, Prime Video, VLC et le Lecteur multimédia.")
        if nom not in LECTEURS[lecteur]:
            raise Impossible(f"{lecteur} n'a pas de touche pour {COMMANDES[nom]}. Utilisez la page Écran.")
        touches, saut = LECTEURS[lecteur][nom]
        ext = [1 if t in entrees.ETENDUES else 0 for t in touches]
        appui = [("k", t, 0, x) for t, x in zip(touches, ext)] + [("k", t, 0, x | 2) for t, x in reversed(list(zip(touches, ext)))]
        self.envoyer(appui * (fois if saut else 1))
        return lecteur, saut * fois
