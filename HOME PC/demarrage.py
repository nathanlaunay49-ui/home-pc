"""Démarrage avec Windows : une seule ligne dans la liste « Applications de démarrage » de cette personne.

Rien n'est installé ailleurs, aucun droit administrateur. Tout s'enlève depuis la page du PC,
ou depuis le Gestionnaire des tâches de Windows.
"""
import pathlib
import sys

try:
    import winreg
except ImportError:
    winreg = None

NOM = "HOME PC"
CLE = r"Software\Microsoft\Windows\CurrentVersion\Run"
APPROUVE = r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run"
ICI = pathlib.Path(__file__).resolve().parent


class Impossible(Exception):
    """La raison est lisible par la personne."""


def commande(accueil=False):
    return f'"{sys.executable}" -E -s -B -X utf8 "{ICI / "lancer.py"}" --discret{" --accueil" if accueil else " --sans-accueil"}'


def lire(cle):
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, cle) as k:
            return winreg.QueryValueEx(k, NOM)[0]
    except OSError:
        return None


def effacer(cle):
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, cle, 0, winreg.KEY_SET_VALUE) as k:
            winreg.DeleteValue(k, NOM)
    except FileNotFoundError:
        pass


def etat():
    if not winreg:
        return {"possible": False, "actif": False, "accueil": True}
    bloque = lire(APPROUVE)  # premier octet impair : désactivé dans le Gestionnaire des tâches
    arrete = isinstance(bloque, bytes) and bool(bloque) and bool(bloque[0] & 1)
    ligne = lire(CLE)
    return {"possible": True, "actif": ligne is not None and not arrete, "accueil": "--sans-accueil" not in (ligne or "")}


def regler(actif, accueil=False):
    if not winreg:
        raise Impossible("Le démarrage automatique n'existe que sous Windows pour l'instant.")
    try:
        if actif:
            if len(commande(accueil)) > 260:
                raise Impossible("Le chemin du dossier HOME PC est trop long. Placez-le par exemple dans Documents.")
            with winreg.CreateKey(winreg.HKEY_CURRENT_USER, CLE) as k:
                winreg.SetValueEx(k, NOM, 0, winreg.REG_SZ, commande(accueil))
        else:
            effacer(CLE)
        effacer(APPROUVE)
    except OSError:
        raise Impossible("Windows a refusé ce réglage.") from None


def suivre_dossier():
    """Après une mise à jour, le démarrage automatique doit lancer la nouvelle version, pas l'ancienne."""
    e = etat()
    if winreg and e["actif"] and lire(CLE) != commande(e["accueil"]):
        regler(True, e["accueil"])
