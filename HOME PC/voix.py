"""Voix de SEVEN fabriquée par le PC, au choix. La voix du téléphone reste disponible sans rien installer.

Deux familles, téléchargées une fois à la demande :
- Supertonic 3 (Supertone, licence OpenRAIL-M) : voix naturelles, auxquelles on ajoute un corps de métal ;
- le modèle français « upmc » de Piper (données UPMC, licence CC BY-SA 4.0), plus léger.
Aucune ne copie la voix d'un acteur. Une voix grave est une voix ralentie comme une bande, donc dite plus vite au départ.
"""
import os
import pathlib
import re
import struct
import threading
import time
import unicodedata

from paquets import Muette, Paquet

# nom, description, famille, locuteur, hauteur (1 = naturelle), effet
VOIX = {
    "ultron5": ("SEVEN", "la B5, sombre et menaçante, sans écho", "supertonic", 7, 0.84, "sombre"),
    "ultron2": ("SEVEN 2", "la B2, éraillée et moins grave", "supertonic", 7, 0.90, "eraille"),
    "ultimatum": ("Ultimatum", "essai 6, profonde, métal et robot", "supertonic", 6, 1.0, "robot"),
    "souverain": ("Souverain", "essai 5, profonde, métal léger", "supertonic", 6, 1.0, "acier"),
    "commandant": ("Commandant", "essai 7, autoritaire, métal et robot", "supertonic", 7, 1.0, "robot"),
    "sentinelle": ("Sentinelle", "essai 4, la plus robot", "piper", 1, 1.0, "sentinelle"),
    "abysse": ("Abysse", "extrêmement grave", "piper", 1, 0.60, "ampleur"),
    "titan": ("Titan", "très grave", "piper", 1, 0.68, "ampleur"),
    "ultron": ("Machine", "grave et métallique", "piper", 1, 0.76, "metal"),
    "pierre": ("Pierre", "masculine, naturelle", "piper", 1, 1.0, None),
    "jessica": ("Jessica", "féminine, naturelle", "piper", 0, 1.0, None),
}
REPOS = 900
JOUEES = {"sombre": (0.45, 0.25, 0.95, 1.8, 1.35), "eraille": (0.65, 0, 0.65, 1.8, 1.0)}  # grain, coque, clarté, saturation, silences
# débit, ombre grave, double, métal, vibration, salle
COUCHES = {
    "sombre": (0.86, 0.18, 0.45, 0.45, 0.04, 0.04),
    "eraille": (0.90, 0.10, 0.45, 0.60, 0.08, 0.08),
    "robot": (0.93, 0, 0.6, 0.75, 0.22, 0.12),
    "acier": (0.93, 0, 0.4, 0.35, 0.08, 0.13),
    "sentinelle": (0.88, 0, 0.6, 0.75, 0.22, 0.12),
}


def _transposer(np, x, f, rapport, fenetre=0.045):
    """Change la hauteur sans changer la durée : deux lectures décalées qui se relaient en fondu."""
    n, t = fenetre * f, np.arange(len(x))
    somme = np.zeros_like(x)
    for depart in (0, 0.5):
        phase = (t * (1 - rapport) / n + depart) % 1
        somme += np.interp(t - phase * n, t, x, left=0) * np.sin(np.pi * phase) ** 2
    return somme


def _adoucir(np, x, f, limite):
    noyau = np.hanning(int(2 * f / limite) | 1)
    return np.convolve(x, noyau / noyau.sum(), "same")


def _coque(np, x, f, force, tenue=0.014):
    """Résonances courtes d'une armure, à des fréquences qui ne s'accordent pas."""
    n = int(0.12 * f)
    t, h = np.arange(n) / f, np.zeros(n)
    for i, (frequence, poids) in enumerate(((412, 0.7), (683, 0.8), (1130, 1), (1787, 0.9), (2610, 0.7), (3890, 0.5))):
        h += poids * np.sin(2 * np.pi * frequence * t + i) * np.exp(-t / tenue)
    total = len(x) + n
    y = np.fft.irfft(np.fft.rfft(x - _adoucir(np, x, f, 300), total) * np.fft.rfft(h, total), total)[:len(x)]
    return x + force * y * np.sqrt(np.mean(x ** 2) / max(1e-9, float(np.mean(y ** 2))))


def _blindage(np, x, f, ombre, double, metal, vibration, salle, clarte=0.7, saturation=1.5):
    """Corps de métal : la voix reste devant et claire, les couches se glissent derrière."""
    def retard(y, ms, force):
        n = int(f * ms / 1000)
        z = np.zeros_like(y)
        if n < len(y):
            z[n:] = y[:-n] * force
        return z

    x = np.concatenate([x, np.zeros(int(f * 0.3), dtype=x.dtype)])  # laisse la résonance s'éteindre
    x = x - _adoucir(np, x, f, 110)  # le grave brouillon gêne la compréhension
    aigus, milieu = x - _adoucir(np, x, f, 1800), x - _adoucir(np, x, f, 500)
    corps = sum(retard(milieu, ms * k, 0.68 ** k * signe) for ms, signe in ((2.3, 1), (3.7, -1), (5.9, 1)) for k in range(1, 8))
    y = x + clarte * aigus + double * _transposer(np, x, f, 0.97, 0.03) + metal * corps
    y = y * (1 - vibration + vibration * np.sin(2 * np.pi * 70 * np.arange(len(x)) / f))
    y = np.tanh(saturation * y / max(1e-4, float(np.abs(y).max())))
    if ombre:
        y = y + ombre * _adoucir(np, _transposer(np, x, f, 0.5), f, 700)
    return y + salle * (retard(y, 27, 0.5) + retard(y, 49, 0.35) + retard(y, 83, 0.22))


def _couper(texte):
    """Découpe en groupes de souffle : [(texte, vitesse, hauteur, silence après)]. La fin d'une phrase tombe, plus lente et plus basse."""
    morceaux = []
    for phrase in re.findall(r"[^.!?…]+[.!?…]*(?:\s|$)|\S+", texte):
        bouts = [""]
        for bout in re.split(r"(?<=[,;:])\s+", phrase.strip()):
            if bouts[-1] and len(bouts[-1]) >= 14 and len(bout) >= 8:
                bouts.append(bout)
            else:
                bouts[-1] = (bouts[-1] + " " + bout).strip()
        for i, bout in enumerate(bouts):
            if re.search(r"\w", bout):
                morceaux.append((bout, 0.94, 0.97, 0.38) if i == len(bouts) - 1 else (bout, 1.06, 1.02, 0.14))
    return [(t, v, h, 0 if i == len(morceaux) - 1 else p) for i, (t, v, h, p) in enumerate(morceaux)]


def _enrouer(np, x, f, force):
    """Grain de gorge : tremblement irrégulier du bas de la voix."""
    n = len(x)
    spectre = np.fft.rfft(np.random.default_rng(5).normal(0, 1, n))
    spectre[(np.fft.rfftfreq(n, 1 / f) < 25) | (np.fft.rfftfreq(n, 1 / f) > 80)] = 0
    tremble = np.fft.irfft(spectre, n)
    return x + force * 2.2 * tremble / max(1e-9, float(np.abs(tremble).max())) * _adoucir(np, x, f, 1400)


class Famille(Paquet):
    """Un moteur de voix, chargé à la première phrase et rendu à la mémoire après un long silence."""
    SOUS_DOSSIER = ""

    def __init__(self, donnees):
        super().__init__(donnees / self.SOUS_DOSSIER)
        self.verrou = threading.Lock()
        self.moteur = None
        self.dernier = 0

    def _charger(self):
        self.dernier = time.monotonic()
        if self.moteur:
            return
        try:
            import sherpa_onnx
            self.reglage = sherpa_onnx.GenerationConfig
            self.moteur = sherpa_onnx.OfflineTts(sherpa_onnx.OfflineTtsConfig(model=sherpa_onnx.OfflineTtsModelConfig(
                num_threads=max(1, min(4, (os.cpu_count() or 2) // 2)), **self._modele(sherpa_onnx))))
        except Exception as e:
            self.moteur = None
            print(f"La voix du PC n'a pas pu démarrer : {e}", flush=True)
            raise Muette("La voix du PC n'a pas pu démarrer.") from None
        threading.Thread(target=self._surveiller, daemon=True).start()

    def _surveiller(self):
        while True:
            time.sleep(60)
            with self.verrou:
                if time.monotonic() - self.dernier > REPOS:
                    self.moteur = None
                    return

    def generer(self, texte, locuteur, vitesse):
        with self.verrou:
            self._charger()
            g = self.reglage()
            g.sid, g.speed = locuteur, vitesse
            r = self._dire(texte, g)
            self.dernier = time.monotonic()
            return r


class Piper(Famille):
    SOUS_DOSSIER = "parole"
    ADRESSE = "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-fr_FR-upmc-medium.tar.bz2"
    TAILLE = 80422639
    EMPREINTE = "e9830a331a16f6cc5ef3116a287065e015d3495c3f56b974889a266da7f89a7f"
    FICHIERS = ("fr_FR-upmc-medium.onnx", "tokens.txt")
    PLACE = 400_000_000

    def _modele(self, sherpa_onnx):
        try:
            import espeak_piper as piper
        except ImportError:  # hors du paquet Windows
            import piper_tts as piper
        from importlib import import_module
        self.phonetique = import_module(piper.__name__ + ".espeakbridge")
        self.phonetique.initialize(str(pathlib.Path(piper.__file__).parent / "espeak-ng-data"))
        self.phonetique.set_voice("fr")
        return {"vits": sherpa_onnx.OfflineTtsVitsModelConfig(model=str(self.dossier / self.FICHIERS[0]), tokens=str(self.dossier / "tokens.txt"))}

    def _phonemes(self, texte):
        phrases, courante = [], []
        for sons, ponctuation, fin in self.phonetique.get_phonemes(texte):
            sons = re.sub(r"\([^)]+\)", "", sons) + ponctuation + ("" if fin else " ")
            courante += [ord(c) for c in unicodedata.normalize("NFD", sons)]
            if fin:
                phrases.append(courante)
                courante = []
        return phrases + ([courante] if courante else [])

    def _dire(self, texte, g):
        g.phoneme_codepoints = self._phonemes(texte)
        if not g.phoneme_codepoints:
            raise Muette("Il n'y a rien à dire.")
        return self.moteur.generate("", g)


class Supertonic(Famille):
    SOUS_DOSSIER = "supertonic"
    ADRESSE = "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/sherpa-onnx-supertonic-3-tts-int8-2026-05-11.tar.bz2"
    TAILLE = 128774318
    EMPREINTE = "82fa96f91c4ef8abaae3a14a3f4153facf88bed821d1f7331cec2700f432c427"
    ROLES = {"duration_predictor": "duration_predictor.int8.onnx", "text_encoder": "text_encoder.int8.onnx",
             "vector_estimator": "vector_estimator.int8.onnx", "vocoder": "vocoder.int8.onnx", "tts_json": "tts.json",
             "unicode_indexer": "unicode_indexer.bin", "voice_style": "voice.bin"}
    FICHIERS = tuple(ROLES.values())
    PLACE = 600_000_000

    def _modele(self, sherpa_onnx):
        return {"supertonic": sherpa_onnx.OfflineTtsSupertonicModelConfig(**{r: str(self.dossier / f) for r, f in self.ROLES.items()})}

    def _dire(self, texte, g):
        g.num_steps, g.extra = 8, {"lang": "fr"}
        return self.moteur.generate(texte, g)


class Parole:
    GARDEES = 80  # phrases courtes déjà dites, environ 16 Mo : « Oui ? » ou « Je mets en pause. » partent sans attendre
    COURANTES = ("Oui ?", "Je mets en pause.", "Je reprends la lecture.", "Je monte le volume.", "Je baisse le volume.", "Je passe au suivant.",
                 "Je coupe le son.", "Je remets le son.", "C’est fait.", *(f"Volume à {n} pour cent." for n in (50, 30, 20, 40, 60, 70, 80, 100)))

    def __init__(self, donnees):
        self.dites, self.verrou, self.avance = {}, threading.Lock(), threading.Lock()
        self.familles = {"piper": Piper(donnees), "supertonic": Supertonic(donnees)}

    def famille(self, voix):
        return self.familles[VOIX[voix][2]]

    def lister(self):
        return [{"id": i, "nom": v[0], "description": v[1], **self.famille(i).etat()} for i, v in VOIX.items()]

    def preparer(self, voix, debit):
        """Un appareil écoute : charge la voix et fabrique d'avance les réponses courantes, une par une, sans accaparer le PC."""
        famille = self.famille(voix)
        famille.dernier = time.monotonic()
        if not famille.installee or not self.avance.acquire(blocking=False):
            return

        def fil():
            try:
                for texte in self.COURANTES:
                    if (texte, voix, debit) not in self.dites:
                        self.dire(texte, voix, debit)
                        time.sleep(1)
            except Exception as e:  # la voix sera fabriquée à la demande
                print(f"La voix n'a pas pu être préparée : {e}", flush=True)
            finally:
                self.avance.release()

        threading.Thread(target=fil, daemon=True).start()

    def dire(self, texte, voix, debit=1.0):
        """Rend un fichier WAV."""
        famille = self.famille(voix)
        if not famille.installee:
            raise Muette("Cette voix n'est pas encore installée sur le PC.")
        cle = (texte, voix, debit)
        with self.verrou:
            if cle in self.dites:
                self.dites[cle] = self.dites.pop(cle)  # la plus récente à la fin
                return self.dites[cle]
        son = self._fabriquer(famille, texte, voix, debit)
        if len(texte) <= 60:
            with self.verrou:
                self.dites[cle] = son
                while len(self.dites) > self.GARDEES:
                    del self.dites[next(iter(self.dites))]
        return son

    def _fabriquer(self, famille, texte, voix, debit):
        import numpy as np
        _, _, _, locuteur, hauteur, effet = VOIX[voix]
        propre = re.sub(r"[«»\"“”()]", " ", texte)
        groupes = _couper(propre) if effet in JOUEES else [(propre, 1, 1, 0)]
        suite, f = [], 1
        for morceau, allure, ton, silence in groupes:
            h = hauteur * ton
            r = famille.generer(morceau, locuteur, debit * allure * COUCHES.get(effet, (1,))[0] / h)
            f, x = r.sample_rate, np.array(r.samples, dtype="float32")
            if len(x) < 2:
                continue
            if h != 1:
                x = np.interp(np.arange(0, len(x) - 1, h), np.arange(len(x)), x)
            if len(groupes) > 1:  # mêmes niveaux et vrais silences entre les groupes
                forts = np.nonzero(np.abs(x) > 0.012)[0]
                if not len(forts):
                    continue
                x = x[max(0, forts[0] - int(0.02 * f)):forts[-1] + int(0.07 * f)]
                fondu = min(len(x), int(0.03 * f))
                x[-fondu:] = x[-fondu:] * np.linspace(1, 0, fondu)
                x = x / max(1e-4, float(np.sqrt(np.mean(x ** 2))))
            suite += [x, np.zeros(int(silence * JOUEES[effet][4] * f / debit) if silence else 0, dtype="float32")]
        if not suite:
            raise Muette("La voix du PC n'a rien produit.")
        x = np.concatenate(suite)
        x = x / max(1e-4, float(np.abs(x).max()))

        def retard(ms, force):
            n = int(f * ms / 1000)
            y = np.zeros_like(x)
            y[n:] = x[:-n] * force
            return y

        if effet == "ampleur":  # les petits haut-parleurs rendent mal le grave : la saturation le fait entendre quand même
            x = np.tanh(2.2 * x) + 0.18 * retard(23, 1) + 0.10 * retard(41, 1)
        elif effet == "metal":
            x = x + 0.45 * retard(6.5, 1) + 0.28 * retard(11.3, -1)
            x = np.tanh(1.6 * x * (0.84 + 0.16 * np.sin(2 * np.pi * 52 * np.arange(len(x)) / f)))
        elif effet in COUCHES:
            grain, coque, clarte, saturation, _ = JOUEES.get(effet, (0, 0, 0.7, 1.5, 1))
            if grain:
                x = _enrouer(np, x, f, grain)
            if coque:
                x = _coque(np, x, f, coque)
            x = _blindage(np, x, f, *COUCHES[effet][1:], clarte, saturation)
        pcm = (x / max(1e-4, float(np.abs(x).max())) * 0.89 * 32767).astype("<i2").tobytes()
        return b"RIFF" + struct.pack("<I4s4sIHHIIHH4sI", 36 + len(pcm), b"WAVE", b"fmt ", 16, 1, 1, f, f * 2, 2, 16, b"data", len(pcm)) + pcm
