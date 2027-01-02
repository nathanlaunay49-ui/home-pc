"""Écrit sortie/version.json : la liste des fichiers installés, lue par la prochaine mise à jour pour retirer ceux qui ne servent plus."""
import json
import pathlib
import re
import sys

ici = pathlib.Path(__file__).resolve().parent
source = ici.parent / "HOME PC"
version = int(re.search(r"^VERSION = (\d+)", (source / "serveur.py").read_text("utf-8"), re.M)[1])
noms = [f.relative_to(source).as_posix() for f in sorted(source.rglob("*")) if f.is_file()]
noms = [n for n in noms if not n.startswith("donnees/") and "__pycache__" not in n and n != "version.json"]
(ici / "sortie").mkdir(exist_ok=True)
(ici / "sortie" / "version.json").write_text(json.dumps({"version": version, "fichiers": {n: None for n in noms}}, ensure_ascii=False), "utf-8")
sys.stdout.write(str(version))
