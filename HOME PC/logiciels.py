"""Logiciels et jeux installés sur le PC (Windows).

Le PC dresse lui-même la liste : menu Démarrer, Steam et Epic Games. Un appareil ne peut qu'y choisir une ligne,
par son numéro ; il n'envoie jamais de chemin, de commande ni d'option.
Les terminaux et les outils qui modifient Windows en profondeur sont écartés.
"""
import base64
import ctypes
import hashlib
import io
import json
import os
import pathlib
import platform
import re
import struct
import subprocess
import threading
import time
import unicodedata

WINDOWS = platform.system() == "Windows"
FRAICHEUR = 3600  # secondes avant de relire la liste ; le formulaire « Logiciel » demande toujours une liste fraîche
PLANCHER = 15  # mais pas plus souvent que cela
MENU = ("[Console]::OutputEncoding=[Text.Encoding]::UTF8;"
        "Get-StartApps | Select-Object Name,AppID | ConvertTo-Json -Compress")  # texte fixe
ECARTES = re.compile(
    r"^(terminal|console|executer|run|idle|proton( \d.*| experimental| hotfix)?)$|"
    r"\b(uninstall\w*|desinstall\w*|uninst\w*|unins\d*|cmd|invite de commandes?|command prompt|powershell\w*|pwsh|windowsterminal\w*|terminal preview|"
    r"regedit|editeur du registre|registry editor|wsl|bash|ubuntu|debian|kali|python|node js|"
    r"wscript|cscript|mshta|rundll32|anaconda prompt|developer prompt|readme|lisez moi|release notes|documentation|"
    r"gestion de l ordinateur|services de composants|configuration du systeme|dism|steamworks common redistributables|steam linux runtime.*)\b")


class Introuvable(Exception):
    """Le logiciel ne peut pas être lancé : la raison est lisible."""


def simplifier(t):
    t = unicodedata.normalize("NFD", t.lower()).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", " ", t).strip()


def _entree(nom, cible, source):
    nom = re.sub(r"[\x00-\x1f\x7f®™©]", "", str(nom)).strip()[:80]
    if not nom or ECARTES.search(simplifier(nom)) or ECARTES.search(simplifier(cible.rsplit("\\", 1)[-1])):
        return None
    return {"id": hashlib.sha256(cible.lower().encode()).hexdigest()[:16], "nom": nom, "cible": cible, "source": source}


# ---------- Où chercher ----------

def du_menu():
    """Tout le menu Démarrer, y compris les applications du Microsoft Store."""
    outil = pathlib.Path(os.environ.get("SystemRoot", r"C:\Windows")) / "System32/WindowsPowerShell/v1.0/powershell.exe"
    r = subprocess.run([str(outil), "-NoProfile", "-NonInteractive", "-Command", MENU], capture_output=True, timeout=40,
                       stdin=subprocess.DEVNULL, creationflags=0x08000000, check=True)
    return lire_menu(r.stdout.decode("utf-8-sig"))


def lire_menu(sortie):
    lignes = json.loads(sortie)
    trouves = []
    for a in lignes if isinstance(lignes, list) else [lignes]:
        nom, numero = a.get("Name"), a.get("AppID")
        if not isinstance(nom, str) or not isinstance(numero, str) or re.search(r'[\x00-\x1f"<>|]', numero):
            continue
        if re.fullmatch(r"steam://rungameid/\d+", numero):
            trouves.append(_entree(nom, numero, "Steam"))
        elif "://" not in numero and not re.search(r"\.(chm|txt|pdf|html?|url|bat|cmd|ps1|msc)$", numero, re.I):
            trouves.append(_entree(nom, "shell:AppsFolder\\" + numero, "PC"))
    return trouves


def des_raccourcis():
    """Secours si la première méthode échoue : les raccourcis du menu Démarrer."""
    trouves = []
    for variable in ("ProgramData", "APPDATA"):
        racine = pathlib.Path(os.environ.get(variable, "")) / "Microsoft/Windows/Start Menu/Programs"
        if os.environ.get(variable) and racine.is_dir():
            trouves += [_entree(f.stem, str(f), "PC") for f in racine.rglob("*.lnk")]
    return trouves


def de_steam(racine=None):
    if racine is None:
        import winreg
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Valve\Steam") as cle:
            racine = winreg.QueryValueEx(cle, "SteamPath")[0]
    dossiers = {pathlib.Path(racine)}
    index = pathlib.Path(racine) / "steamapps/libraryfolders.vdf"
    if index.exists():
        dossiers |= {pathlib.Path(c.replace("\\\\", "\\")) for c in re.findall(r'"path"\s+"([^"]+)"', index.read_text("utf-8", "replace"))}
    trouves = []
    for d in dossiers:
        for f in (d / "steamapps").glob("appmanifest_*.acf"):
            t = f.read_text("utf-8", "replace")
            numero, nom = re.search(r'"appid"\s+"(\d+)"', t), re.search(r'"name"\s+"([^"]+)"', t)
            if numero and nom:
                trouves.append(_entree(nom[1], "steam://rungameid/" + numero[1], "Steam"))
    return trouves


def d_epic(dossier=None):
    dossier = dossier or pathlib.Path(os.environ.get("ProgramData", "")) / "Epic/EpicGamesLauncher/Data/Manifests"
    trouves = []
    for f in dossier.glob("*.item"):
        try:
            d = json.loads(f.read_text("utf-8-sig"))
            jeton = [d["CatalogNamespace"], d["CatalogItemId"], d["AppName"]]
            if d.get("bIsApplication", True) and all(re.fullmatch(r"[\w-]+", j, re.A) for j in jeton):
                trouves.append(_entree(d["DisplayName"], f"com.epicgames.launcher://apps/{'%3A'.join(jeton)}?action=launch&silent=true", "Epic"))
        except (OSError, ValueError, KeyError, TypeError):
            continue
    return trouves


# ---------- La liste et le lancement ----------

class Logiciels:
    def __init__(self, sources=None, demarrer=None):
        self.sources = sources or (self._menu, de_steam, d_epic)
        self.demarrer = demarrer or (lambda cible: os.startfile(cible))
        self.verrou = threading.Lock()
        self.connus = {}
        self.lu = None
        self.icones = {}

    @staticmethod
    def _menu():
        try:
            return du_menu()
        except (OSError, ValueError, subprocess.SubprocessError):
            return des_raccourcis()

    def lister(self, forcer=False):
        with self.verrou:
            if self.lu is None or forcer and time.monotonic() - self.lu > PLANCHER or time.monotonic() - self.lu > FRAICHEUR:
                tous, noms = {}, set()
                for source in self.sources:
                    try:
                        trouves = source()
                    except (OSError, ImportError):
                        continue  # Steam ou Epic absent
                    except Exception as e:  # une liste abîmée ne doit pas cacher les autres
                        print(f"Une liste de logiciels est illisible : {type(e).__name__}", flush=True)
                        continue
                    for e in trouves:
                        if e and simplifier(e["nom"]) not in noms:
                            noms.add(simplifier(e["nom"]))
                            tous[e["id"]] = e
                self.connus, self.lu = tous, time.monotonic()
            return sorted(({c: e[c] for c in ("id", "nom", "source")} for e in self.connus.values()), key=lambda e: simplifier(e["nom"]))

    def _trouver(self, numero):
        if not isinstance(numero, str) or not re.fullmatch(r"[0-9a-f]{16}", numero):
            raise Introuvable("Logiciel inconnu.")
        if numero not in self.connus:
            self.lister(forcer=self.lu is not None and time.monotonic() - self.lu > 10)
        if numero not in self.connus:
            raise Introuvable("Ce logiciel n'est plus sur le PC.")
        return self.connus[numero]

    def lancer(self, numero):
        e = self._trouver(numero)
        try:
            self.demarrer(e["cible"])
        except OSError:
            raise Introuvable(f"Windows n'a pas pu ouvrir {e['nom']}.") from None

    def icone(self, numero):
        """Icône PNG en adresse « data: », ou None."""
        e = self._trouver(numero)
        with self.verrou:
            if numero not in self.icones:
                try:
                    self.icones[numero] = _icone(e["cible"]) if "://" not in e["cible"] else None
                except (OSError, ValueError, AttributeError):
                    self.icones[numero] = None
            return self.icones[numero]


# ---------- Icône d'un logiciel ----------

def _icone(cible, cote=128):
    from ctypes import wintypes
    from PIL import Image

    class Guide(ctypes.Structure):
        _fields_ = [("a", ctypes.c_uint32), ("b", ctypes.c_uint16), ("c", ctypes.c_uint16), ("d", ctypes.c_ubyte * 8)]

    class Taille(ctypes.Structure):
        _fields_ = [("l", ctypes.c_long), ("h", ctypes.c_long)]

    class Image32(ctypes.Structure):
        _fields_ = [("type", ctypes.c_long), ("largeur", ctypes.c_long), ("hauteur", ctypes.c_long), ("ligne", ctypes.c_long),
                    ("plans", ctypes.c_ushort), ("bits", ctypes.c_ushort), ("points", ctypes.c_void_p)]

    ole, shell, gdi = ctypes.OleDLL("ole32"), ctypes.WinDLL("shell32"), ctypes.WinDLL("gdi32")
    gdi.GetObjectW.argtypes = (wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p)
    gdi.DeleteObject.argtypes = (wintypes.HANDLE,)
    gdi.CreateCompatibleDC.argtypes, gdi.CreateCompatibleDC.restype = (wintypes.HDC,), wintypes.HDC
    gdi.DeleteDC.argtypes = (wintypes.HDC,)
    gdi.GetDIBits.argtypes = (wintypes.HDC, wintypes.HANDLE, wintypes.UINT, wintypes.UINT, ctypes.c_void_p, ctypes.c_void_p, wintypes.UINT)
    creer = shell.SHCreateItemFromParsingName
    creer.argtypes, creer.restype = (ctypes.c_wchar_p, ctypes.c_void_p, ctypes.POINTER(Guide), ctypes.POINTER(ctypes.c_void_p)), ctypes.c_long
    fabrique = Guide(0xBCC18B79, 0xBA16, 0x442F, (ctypes.c_ubyte * 8)(0x80, 0xC4, 0x8A, 0x59, 0xC3, 0x0C, 0x46, 0x3B))  # IShellItemImageFactory
    ouvert = ctypes.WinDLL("ole32").CoInitializeEx(None, 2) >= 0
    objet, image = ctypes.c_void_p(), wintypes.HANDLE()
    try:
        if creer(cible, None, ctypes.byref(fabrique), ctypes.byref(objet)) < 0 or not objet:
            return None
        table = ctypes.cast(ctypes.cast(objet, ctypes.POINTER(ctypes.c_void_p))[0], ctypes.POINTER(ctypes.c_void_p))
        obtenir = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, Taille, ctypes.c_int, ctypes.POINTER(wintypes.HANDLE))(table[3])
        rendre = ctypes.WINFUNCTYPE(ctypes.c_ulong, ctypes.c_void_p)(table[2])
        try:
            if obtenir(objet, Taille(cote, cote), 0x4, ctypes.byref(image)) < 0 or not image:  # 4 : l'icône, pas un aperçu
                return None
        finally:
            rendre(objet)
        b = Image32()
        if not gdi.GetObjectW(image, ctypes.sizeof(b), ctypes.byref(b)) or b.bits != 32 or not 16 <= b.largeur <= 512 or not 16 <= b.hauteur <= 512:
            return None
        entete = struct.pack("<IiiHHIIiiII", 40, b.largeur, -b.hauteur, 1, 32, 0, 0, 0, 0, 0, 0)  # hauteur négative : de haut en bas
        points = ctypes.create_string_buffer(b.largeur * b.hauteur * 4)
        dc = gdi.CreateCompatibleDC(None)
        try:
            if gdi.GetDIBits(dc, image, 0, b.hauteur, points, ctypes.create_string_buffer(entete, 44), 0) != b.hauteur:
                return None
        finally:
            gdi.DeleteDC(dc)
        i = Image.frombuffer("RGBa", (b.largeur, b.hauteur), points.raw, "raw", "BGRa", 0, 1).convert("RGBA")
        if not i.getbbox() or i.getextrema()[3][1] == 0:
            return None
        sortie = io.BytesIO()
        i.save(sortie, "PNG")
        return "data:image/png;base64," + base64.b64encode(sortie.getvalue()).decode()
    finally:
        if image:
            gdi.DeleteObject(image)
        if ouvert:
            ole.CoUninitialize()
