"""Écoute : transforme une phrase parlée en texte, entièrement sur ce PC.

Le modèle (Parakeet TDT 0.6B v3, NVIDIA, licence CC-BY 4.0) est trop gros pour le zip :
il est téléchargé une fois, à la demande, puis tout marche sans Internet.
Le son reçu n'est jamais écrit sur le disque.
"""
import os
import threading
import time

from paquets import Muette, Paquet

ADRESSE = ("https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/"
           "sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8.tar.bz2")
TAILLE = 488140948
EMPREINTE = "45894326b0394a80b928be7f80dad937e94275acd0ebbd8de356c95f4d539f9d"
FICHIERS = ("encoder.int8.onnx", "encoder.int8.weights", "decoder.int8.onnx", "joiner.int8.onnx", "tokens.txt")
FREQUENCE = 16000
DUREE_MAX = 30
REPOS = 900  # sans demande pendant quinze minutes, la mémoire est rendue au PC


class Oreille(Paquet):
    ADRESSE, TAILLE, EMPREINTE, FICHIERS, PLACE = ADRESSE, TAILLE, EMPREINTE, FICHIERS, 2_000_000_000

    def __init__(self, donnees):
        super().__init__(donnees / "voix")
        self.verrou = threading.Lock()      # une seule phrase à la fois
        self.moteur = None
        self.dernier = 0

    # ---------- Écoute ----------

    def preparer(self):
        """Charge le modèle pendant que la personne parle : la réponse vient plus vite."""
        self.dernier = time.monotonic()  # un appareil écoute : on garde le modèle en mémoire
        if self.installee and not self.moteur:
            threading.Thread(target=self._preparer, daemon=True).start()

    def _preparer(self):
        try:
            with self.verrou:
                self._charger()
        except Muette:
            pass  # la même erreur sera dite au moment de transcrire

    def _charger(self):
        self.dernier = time.monotonic()
        if self.moteur:
            return
        try:
            import sherpa_onnx
            d = {n: str(self.dossier / n) for n in FICHIERS}
            self.moteur = sherpa_onnx.OfflineRecognizer.from_transducer(
                encoder=d["encoder.int8.onnx"], decoder=d["decoder.int8.onnx"], joiner=d["joiner.int8.onnx"],
                tokens=d["tokens.txt"], model_type="nemo_transducer",
                num_threads=max(1, min(4, (os.cpu_count() or 2) // 2)))
        except Exception as e:
            print(f"L'écoute n'a pas pu démarrer : {e}", flush=True)
            raise Muette("L'écoute n'a pas pu démarrer sur ce PC. Le détail est dans la fenêtre noire, ou dans donnees\\journal.txt.") from None
        threading.Thread(target=self._surveiller, daemon=True).start()

    def _surveiller(self):
        while True:
            time.sleep(60)
            with self.verrou:
                if time.monotonic() - self.dernier > REPOS:
                    self.moteur = None
                    return

    def transcrire(self, son):
        """son : 16 bits signés, petit-boutiste, une voie, 16 kHz."""
        if not self.installee:
            raise Muette("L'écoute n'est pas encore installée sur le PC.")
        import numpy
        ondes = numpy.frombuffer(son, dtype="<i2").astype("float32") / 32768
        if len(ondes) < FREQUENCE // 4 or numpy.abs(ondes).max() < 0.004:
            return ""
        with self.verrou:
            self._charger()
            flux = self.moteur.create_stream()
            # Un peu de silence autour : les phrases très courtes sont mieux comprises.
            vide = numpy.zeros(FREQUENCE // 3, dtype="float32")
            flux.accept_waveform(FREQUENCE, numpy.concatenate([vide, ondes, vide]))
            self.moteur.decode_stream(flux)
            self.dernier = time.monotonic()
            return flux.result.text.replace("<unk>", "").strip()[:500]
