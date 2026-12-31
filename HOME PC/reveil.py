"""Ce qu'il faut savoir pour allumer ce PC à distance : l'adresse physique de sa carte réseau.

HOME PC ne peut pas envoyer le signal lui-même, puisqu'il est arrêté avec le PC : une application du téléphone s'en charge.
"""
import ctypes
import platform


class _Adresse(ctypes.Structure):
    _fields_ = [("suivante", ctypes.c_void_p), ("ip", ctypes.c_char * 16), ("masque", ctypes.c_char * 16), ("contexte", ctypes.c_uint32)]


class _Carte(ctypes.Structure):
    _fields_ = [("suivante", ctypes.c_void_p), ("rang", ctypes.c_uint32), ("nom", ctypes.c_char * 260), ("description", ctypes.c_char * 132),
                ("longueur", ctypes.c_uint32), ("physique", ctypes.c_ubyte * 8), ("index", ctypes.c_uint32), ("genre", ctypes.c_uint32),
                ("dhcp", ctypes.c_uint32), ("courante", ctypes.c_void_p), ("adresses", _Adresse), ("passerelles", _Adresse), ("serveurs", _Adresse),
                ("wins", ctypes.c_int), ("wins1", _Adresse), ("wins2", _Adresse), ("obtenu", ctypes.c_int64), ("expire", ctypes.c_int64)]


def carte(ip):
    """{"adresse": "AA:BB:…", "filaire": bool} pour la carte qui porte cette adresse IP, ou None."""
    if platform.system() != "Windows" or not ip:
        return None
    lire = ctypes.WinDLL("iphlpapi").GetAdaptersInfo
    taille = ctypes.c_uint32(0)
    lire(None, ctypes.byref(taille))
    if not taille.value:
        return None
    zone = ctypes.create_string_buffer(taille.value)
    if lire(zone, ctypes.byref(taille)):
        return None
    place = ctypes.addressof(zone)
    while place:
        c = _Carte.from_address(place)
        a = c.adresses
        while True:
            if a.ip.decode("ascii", "ignore") == ip:
                return {"adresse": ":".join(f"{o:02X}" for o in c.physique[:6]), "filaire": c.genre == 6}
            if not a.suivante:
                break
            a = _Adresse.from_address(a.suivante)
        place = c.suivante
    return None
