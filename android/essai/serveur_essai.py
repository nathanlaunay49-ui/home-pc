"""Le vrai serveur de HOME PC, avec un dossier de données jetable et une carte réseau inventée : serveur_essai.py <dossier>"""
import pathlib
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[2] / "HOME PC"))
import reveil
import serveur

reveil.carte = lambda ip: {"adresse": "AA:BB:CC:DD:EE:0F", "filaire": True}
dossier = pathlib.Path(sys.argv[1])
dossier.mkdir(parents=True, exist_ok=True)
s = serveur.Serveur(liaison=serveur.Liaison(dossier / "appareils.json"))
s.suivre_reseau()
print("prêt", serveur.adresse_locale(), flush=True)
s.serve_forever()
