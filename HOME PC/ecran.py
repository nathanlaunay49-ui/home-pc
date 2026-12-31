"""Écran du PC, envoyé en images à un appareil relié (Windows).

L'appareil demande chaque image : rien n'est capturé quand personne ne regarde, et rien n'est enregistré.
Un écran qui n'a pas changé n'est pas renvoyé.
"""
import ctypes
import io
import platform
import time

WINDOWS = platform.system() == "Windows"
SANS_CURSEUR = 0xFFFF


class Voile(Exception):
    """Windows ne laisse pas voir l'écran (session verrouillée, demande d'administrateur)."""


if WINDOWS:
    from ctypes import wintypes

    _u = ctypes.WinDLL("user32", use_last_error=True)
    _g = ctypes.WinDLL("gdi32", use_last_error=True)
    try:  # vraies dimensions, même si Windows agrandit l'affichage
        _u.SetProcessDpiAwarenessContext.argtypes = (ctypes.c_void_p,)
        if not _u.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4)):
            _u.SetProcessDPIAware()
    except AttributeError:
        _u.SetProcessDPIAware()

    class _Infos(ctypes.Structure):
        _fields_ = [("taille", wintypes.DWORD), ("ecran", wintypes.RECT), ("travail", wintypes.RECT), ("options", wintypes.DWORD)]

    class _Entete(ctypes.Structure):
        _fields_ = [("taille", wintypes.DWORD), ("largeur", wintypes.LONG), ("hauteur", wintypes.LONG), ("plans", wintypes.WORD),
                    ("bits", wintypes.WORD), ("compression", wintypes.DWORD), ("poids", wintypes.DWORD), ("rx", wintypes.LONG),
                    ("ry", wintypes.LONG), ("couleurs", wintypes.DWORD), ("utiles", wintypes.DWORD)]

    _RAPPEL = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HMONITOR, wintypes.HDC, ctypes.POINTER(wintypes.RECT), wintypes.LPARAM)
    _u.EnumDisplayMonitors.argtypes = (wintypes.HDC, ctypes.c_void_p, _RAPPEL, wintypes.LPARAM)
    _u.GetMonitorInfoW.argtypes = (wintypes.HMONITOR, ctypes.POINTER(_Infos))
    _u.GetDC.argtypes, _u.GetDC.restype = (wintypes.HWND,), wintypes.HDC
    _u.ReleaseDC.argtypes = (wintypes.HWND, wintypes.HDC)
    _u.GetCursorPos.argtypes = (ctypes.POINTER(wintypes.POINT),)
    _g.CreateCompatibleDC.argtypes, _g.CreateCompatibleDC.restype = (wintypes.HDC,), wintypes.HDC
    _g.CreateDIBSection.argtypes = (wintypes.HDC, ctypes.POINTER(_Entete), wintypes.UINT, ctypes.POINTER(ctypes.c_void_p), wintypes.HANDLE, wintypes.DWORD)
    _g.CreateDIBSection.restype = wintypes.HBITMAP
    _g.SelectObject.argtypes, _g.SelectObject.restype = (wintypes.HDC, wintypes.HGDIOBJ), wintypes.HGDIOBJ
    _g.DeleteObject.argtypes = (wintypes.HGDIOBJ,)
    _g.DeleteDC.argtypes = (wintypes.HDC,)
    _g.BitBlt.argtypes = (wintypes.HDC, *(ctypes.c_int,) * 4, wintypes.HDC, ctypes.c_int, ctypes.c_int, wintypes.DWORD)


def ecrans():
    """[(gauche, haut, largeur, hauteur)], l'écran principal en premier."""
    trouves = []

    def voir(moniteur, *_):
        i = _Infos(taille=ctypes.sizeof(_Infos))
        if _u.GetMonitorInfoW(moniteur, ctypes.byref(i)):
            r = i.ecran
            trouves.append((not i.options & 1, r.left, r.top, r.right - r.left, r.bottom - r.top))
        return True

    _u.EnumDisplayMonitors(None, None, _RAPPEL(voir), 0)
    return [t[1:] for t in sorted(trouves)] or [(0, 0, _u.GetSystemMetrics(0), _u.GetSystemMetrics(1))]


class Capture:
    """À n'utiliser que depuis un seul fil."""

    def __init__(self):
        self.zone = self.dc = self.image = None

    def fermer(self):
        if self.image:
            _g.SelectObject(self.dc, self.ancien)
            _g.DeleteObject(self.image)
        if self.dc:
            _g.DeleteDC(self.dc)
        self.zone = self.dc = self.image = None

    def preparer(self, bureau, zone):
        self.fermer()
        _, _, l, h = zone
        self.dc = _g.CreateCompatibleDC(bureau)
        entete = _Entete(taille=ctypes.sizeof(_Entete), largeur=l, hauteur=-h, plans=1, bits=32)
        adresse = ctypes.c_void_p()
        self.image = _g.CreateDIBSection(bureau, ctypes.byref(entete), 0, ctypes.byref(adresse), None, 0)
        if not self.image:
            raise Voile
        self.ancien = _g.SelectObject(self.dc, self.image)
        self.points = (ctypes.c_char * (l * h * 4)).from_address(adresse.value)
        self.zone = zone

    def photographier(self, numero):
        """Rend (image, curseur, nombre d'écrans) ; curseur de 0 à 65534, ou SANS_CURSEUR."""
        from PIL import Image
        tous = ecrans()
        zone = tous[min(numero, len(tous) - 1)]
        x, y, l, h = zone
        bureau = _u.GetDC(None)
        try:
            if zone != self.zone:
                self.preparer(bureau, zone)
            if not _g.BitBlt(self.dc, 0, 0, l, h, bureau, x, y, 0x00CC0020 | 0x40000000):
                raise Voile
        finally:
            _u.ReleaseDC(None, bureau)
        p = wintypes.POINT()
        curseur = (SANS_CURSEUR, SANS_CURSEUR)
        if _u.GetCursorPos(ctypes.byref(p)) and x <= p.x < x + l and y <= p.y < y + h:
            curseur = ((p.x - x) * 65534 // l, (p.y - y) * 65534 // h)
        return Image.frombuffer("RGB", (l, h), self.points, "raw", "BGRX", 0, 1), curseur, len(tous)


class Vue:
    """Ce que regarde un appareil : n'envoie que ce qui a changé."""

    def __init__(self, capture=None):
        self.capture = capture or Capture()
        self.avant = self.curseur = self.format = None

    def fermer(self):
        self.capture.fermer()

    def suivante(self, numero, largeur, qualite, patience=0.8):
        """Rend (jpeg ou None, curseur, nombre d'écrans). Attend un changement, mais pas plus que « patience »."""
        fin, pause = time.monotonic() + patience, 0.03
        while True:
            image, curseur, combien = self.capture.photographier(numero)
            l = min(largeur, image.width)
            if l < image.width:
                image = image.resize((l, max(1, round(image.height * l / image.width))), 2, reducing_gap=1.0)
            brut, forme = image.tobytes(), (numero, image.size, qualite)
            if brut != self.avant or forme != self.format:
                self.avant, self.format, self.curseur = brut, forme, curseur
                sortie = io.BytesIO()
                image.save(sortie, "JPEG", quality=qualite, subsampling=2 if qualite < 75 else 0)
                return sortie.getvalue(), curseur, combien
            if curseur != self.curseur or time.monotonic() >= fin:
                self.curseur = curseur
                return None, curseur, combien
            time.sleep(pause)
            pause = min(0.12, pause * 1.3)  # écran immobile : on regarde moins souvent
