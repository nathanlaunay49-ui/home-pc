"""Le vrai serveur de HOME PC, avec un dossier de données jetable et une carte réseau inventée : serveur_essai.py <dossier>"""
import pathlib
import sys
import time
import unittest.mock

sys.dont_write_bytecode = True
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[2] / "HOME PC"))
import reveil
import serveur

reveil.carte = lambda ip: {"adresse": "AA:BB:CC:DD:EE:0F", "filaire": True}
_repondre = serveur.Page.send_response


def repondre(page, code, *suite):  # chaque réponse est notée, pour comprendre un essai raté
    print(f"  {time.strftime('%T')} {page.client_address[0]} {page.command} {page.path.split('?')[0]} {code}", file=sys.stderr, flush=True)
    _repondre(page, code, *suite)


serveur.Page.send_response = repondre
dossier = pathlib.Path(sys.argv[1])
dossier.mkdir(parents=True, exist_ok=True)
s = serveur.Serveur(liaison=serveur.Liaison(dossier / "appareils.json"))
s.manette = lambda: unittest.mock.MagicMock()  # une fausse souris : les ordres sont reçus et oubliés
s.suivre_reseau()
print("prêt", serveur.adresse_locale(), flush=True)
s.serve_forever()
