"""Gros fichiers trop lourds pour le zip : téléchargés une fois, à la demande, vérifiés, puis gardés dans « donnees »."""
import hashlib
import shutil
import tarfile
import threading
import urllib.request


class Muette(Exception):
    """La voix ou l'écoute n'est pas possible pour l'instant : la raison est lisible."""


class Paquet:
    """À compléter : ADRESSE, TAILLE, EMPREINTE, FICHIERS, PLACE (octets libres nécessaires)."""

    def __init__(self, dossier):
        self.dossier = dossier
        self.travail = threading.Lock()     # une seule installation à la fois
        self.progres = None                 # None, ou un pourcentage pendant l'installation
        self.erreur = None

    @property
    def installee(self):
        return (self.dossier / "pret").exists()

    def etat(self):
        if self.installee:
            return {"etat": "prete"}
        if self.progres is not None:
            return {"etat": "installation", "progres": self.progres}
        return {"etat": "absente", "erreur": self.erreur, "taille": self.TAILLE // 1_000_000}

    def installer(self):
        if self.installee or not self.travail.acquire(blocking=False):
            return
        self.progres, self.erreur = 0, None
        threading.Thread(target=self._installer, daemon=True).start()

    def _installer(self):
        try:
            self.dossier.mkdir(parents=True, exist_ok=True)
            if shutil.disk_usage(self.dossier).free < self.PLACE:
                raise Muette(f"Il faut environ {self.PLACE / 1e9:.1f} Go libres sur le disque pendant l'installation.".replace(".", ",", 1))
            archive = self.dossier / "modele.partiel"
            self._telecharger(archive)
            self.progres = 91
            self._extraire(archive)
            self.progres = 98
            (self.dossier / "pret").write_text(self.EMPREINTE, "utf-8")
            archive.unlink(missing_ok=True)
        except Muette as e:
            self.erreur = str(e)
        except (OSError, tarfile.TarError, EOFError) as e:
            self.erreur = f"Le téléchargement s'est arrêté. Vérifiez Internet, puis recommencez : il reprendra où il en était. ({type(e).__name__})"
        finally:
            self.progres = None
            self.travail.release()

    def _telecharger(self, archive):
        """Reprend un téléchargement interrompu."""
        for _ in range(5):
            deja = archive.stat().st_size if archive.exists() else 0
            if deja >= self.TAILLE:
                break
            demande = urllib.request.Request(self.ADRESSE, headers={"User-Agent": "HOMEPC", **({"Range": f"bytes={deja}-"} if deja else {})})
            with urllib.request.urlopen(demande, timeout=30) as r, open(archive, "ab" if deja and r.status == 206 else "wb") as f:
                recu = f.tell()
                while bloc := r.read(1 << 18):
                    f.write(bloc)
                    recu += len(bloc)
                    self.progres = min(90, recu * 90 // self.TAILLE)
        calcul = hashlib.sha256()
        with open(archive, "rb") as f:
            while bloc := f.read(1 << 20):
                calcul.update(bloc)
        if calcul.hexdigest() != self.EMPREINTE:
            incomplet = archive.stat().st_size < self.TAILLE
            if not incomplet:
                archive.unlink()
            raise Muette("Le téléchargement est incomplet. Recommencez, il reprendra." if incomplet
                         else "Le fichier reçu n'est pas celui attendu. Il a été supprimé.")

    def _extraire(self, archive):
        restants = set(self.FICHIERS)
        with tarfile.open(archive, "r|bz2") as t:
            for membre in t:
                court = membre.name.rsplit("/", 1)[-1]
                if membre.isfile() and court in restants and "/test_wavs/" not in membre.name:
                    with t.extractfile(membre) as source, open(self.dossier / court, "wb") as f:
                        shutil.copyfileobj(source, f, 1 << 20)
                    restants.discard(court)
                    self.progres = min(97, self.progres + 1)
        if restants:
            raise Muette("L'archive reçue est incomplète.")
