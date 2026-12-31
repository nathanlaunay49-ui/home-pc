"""Souris et clavier du PC, commandés par un appareil relié (Windows).

Chaque message est vérifié : seuls les gestes et les touches listés ici existent.
Ce canal est réservé aux doigts de l'utilisateur : ULTRON n'y a pas accès.
"""
import ctypes
import platform

import ecran

WINDOWS = platform.system() == "Windows"

TOUCHES = {
    "entree": 0x0D, "effacer": 0x08, "suppr": 0x2E, "echap": 0x1B, "tab": 0x09, "espace": 0x20,
    "gauche": 0x25, "haut": 0x26, "droite": 0x27, "bas": 0x28,
    "debut": 0x24, "fin": 0x23, "f4": 0x73, "f5": 0x74, "f11": 0x7A,
}
ETENDUES = {0x2E, 0x25, 0x26, 0x27, 0x28, 0x24, 0x23}
MODIFICATEURS = {"ctrl": 0x11, "alt": 0x12, "maj": 0x10}
BOUTONS = {"gauche": (0x0002, 0x0004), "droit": (0x0008, 0x0010)}


class Invalide(Exception):
    pass


def nombre(valeur, limite):
    if isinstance(valeur, bool) or not isinstance(valeur, (int, float)) or valeur != valeur:
        raise Invalide
    return int(max(-limite, min(limite, valeur)))


_bureau = None

if WINDOWS:
    from ctypes import wintypes

    class _Souris(ctypes.Structure):
        _fields_ = [("dx", wintypes.LONG), ("dy", wintypes.LONG), ("donnee", wintypes.DWORD),
                    ("options", wintypes.DWORD), ("temps", wintypes.DWORD), ("extra", ctypes.c_size_t)]

    class _Clavier(ctypes.Structure):
        _fields_ = [("touche", wintypes.WORD), ("code", wintypes.WORD), ("options", wintypes.DWORD),
                    ("temps", wintypes.DWORD), ("extra", ctypes.c_size_t)]

    class _Union(ctypes.Union):
        _fields_ = [("souris", _Souris), ("clavier", _Clavier)]

    class _Entree(ctypes.Structure):
        _fields_ = [("type", wintypes.DWORD), ("u", _Union)]

    _user32 = ctypes.WinDLL("user32", use_last_error=True)
    _user32.SendInput.argtypes = (wintypes.UINT, ctypes.POINTER(_Entree), ctypes.c_int)
    _user32.SendInput.restype = wintypes.UINT
    def _bureau():
        """Rectangle de tous les écrans réunis."""
        return tuple(_user32.GetSystemMetrics(n) for n in (76, 77, 78, 79))

    _user32.VkKeyScanW.argtypes = (wintypes.WCHAR,)
    _user32.VkKeyScanW.restype = ctypes.c_short


def _envoyer(evenements):
    """evenements : ("s", options, dx, dy, donnee) pour la souris, ("k", touche, code, options) pour le clavier."""
    if not evenements:
        return
    tableau = (_Entree * len(evenements))()
    for e, v in zip(tableau, evenements):
        if v[0] == "s":
            e.type, e.u.souris = 0, _Souris(v[2], v[3], v[4] & 0xFFFFFFFF, v[1], 0, 0)
        else:
            e.type, e.u.clavier = 1, _Clavier(v[1], v[2], v[3], 0, 0)
    _user32.SendInput(len(evenements), tableau, ctypes.sizeof(_Entree))


def _lettre(caractere):
    """Touche physique d'un caractère, selon la disposition du clavier du PC (pour Ctrl + C, par exemple)."""
    code = _user32.VkKeyScanW(caractere)
    if code == -1:
        raise Invalide
    return code & 0xFF


class Telecommande:
    """Une connexion d'un appareil. Relâche les boutons si la connexion se coupe."""

    def __init__(self, envoyer=_envoyer, lettre=_lettre, ecrans=ecran.ecrans, bureau=None):
        self.ecrans = ecrans
        self.bureau = bureau or _bureau
        self.envoyer = envoyer
        self.lettre = lettre
        self.tenus = set()

    def fermer(self):
        for b in list(self.tenus):
            self.envoyer([("s", BOUTONS[b][1], 0, 0, 0)])
        self.tenus.clear()

    def traiter(self, m):
        genre = m.get("t")
        action = {"bouger": self.bouger, "placer": self.placer, "clic": self.clic, "defiler": self.defiler,
                  "texte": self.texte, "touche": self.touche}.get(genre) if isinstance(genre, str) else None
        if not action:
            raise Invalide
        action(m)

    def bouger(self, m):
        self.envoyer([("s", 0x0001, nombre(m.get("x"), 3000), nombre(m.get("y"), 3000), 0)])

    def placer(self, m):
        """Pose la souris sur un point de l'écran montré au téléphone (x et y de 0 à 1)."""
        x, y, numero = m.get("x"), m.get("y"), m.get("ecran", 0)
        if type(numero) is not int or not 0 <= numero < 16 or not all(type(v) in (int, float) and 0 <= v <= 1 for v in (x, y)):
            raise Invalide
        tous = self.ecrans()
        g, h, l, t = tous[min(numero, len(tous) - 1)]
        bx, by, bl, bh = self.bureau()
        px, py = g + min(l - 1, int(x * l)) - bx, h + min(t - 1, int(y * t)) - by
        # Coordonnées absolues sur l'ensemble des écrans
        self.envoyer([("s", 0xC001, (px * 65536 + 32768) // max(1, bl), (py * 65536 + 32768) // max(1, bh), 0)])

    def clic(self, m):
        bouton, mode = m.get("b"), m.get("e")
        if bouton not in ("gauche", "droit"):
            raise Invalide
        bas, haut = (("s", o, 0, 0, 0) for o in BOUTONS[bouton])
        if mode == "clic":
            self.envoyer([bas, haut])
        elif mode == "double":
            self.envoyer([bas, haut, bas, haut])
        elif mode == "bas":
            self.tenus.add(bouton)
            self.envoyer([bas])
        elif mode == "haut":
            if bouton in self.tenus:
                self.tenus.discard(bouton)
                self.envoyer([haut])
        else:
            raise Invalide

    def defiler(self, m):
        x, y = nombre(m.get("x", 0), 1200), nombre(m.get("y", 0), 1200)
        self.envoyer([e for e in (("s", 0x0800, 0, 0, y), ("s", 0x1000, 0, 0, x)) if e[4]])

    def texte(self, m):
        s = m.get("s")
        if not isinstance(s, str) or not 0 < len(s) <= 1000:
            raise Invalide
        ev = []
        for c in s.replace("\r\n", "\n"):
            if c == "\n":
                ev += [("k", 0x0D, 0, 0), ("k", 0x0D, 0, 2)]
            elif c == "\t":
                ev += [("k", 0x09, 0, 0), ("k", 0x09, 0, 2)]
            elif ord(c) >= 32 and ord(c) != 127 and not 0xD800 <= ord(c) <= 0xDFFF:
                brut = c.encode("utf-16-le")
                for i in range(0, len(brut), 2):
                    u = int.from_bytes(brut[i:i + 2], "little")
                    ev += [("k", 0, u, 4), ("k", 0, u, 6)]
        self.envoyer(ev)

    def touche(self, m):
        nom, mods = m.get("k"), m.get("m", [])
        if not isinstance(nom, str) or not isinstance(mods, list) or len(mods) > 3 or not all(isinstance(x, str) and x in MODIFICATEURS for x in mods):
            raise Invalide
        if nom in TOUCHES:
            vk = TOUCHES[nom]
        elif len(nom) == 1 and nom.isprintable():
            vk = self.lettre(nom)
        else:
            raise Invalide
        ext = 1 if vk in ETENDUES else 0
        tenues = [MODIFICATEURS[x] for x in dict.fromkeys(mods)]
        self.envoyer([("k", v, 0, 0) for v in tenues] + [("k", vk, 0, ext), ("k", vk, 0, ext | 2)]
                     + [("k", v, 0, 2) for v in reversed(tenues)])
