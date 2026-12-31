"""Veille, arrêt et redémarrage du PC, tout de suite ou plus tard.

Trois commandes, fixées ici. Un délai laisse toujours le temps d'annuler.
Windows garde la main : un logiciel qui a un travail non enregistré peut retenir l'arrêt.
"""
import ctypes
import os
import pathlib
import platform
import subprocess
import threading
import time

WINDOWS = platform.system() == "Windows"
COMMANDES = {"veille": 5, "eteindre": 30, "redemarrer": 30}  # délai minimal, en secondes
MAXIMUM = 720  # minutes


def _agir(commande):
    if commande == "veille":
        ctypes.WinDLL("powrprof").SetSuspendState(0, 0, 0)
        return
    outil = pathlib.Path(os.environ.get("SystemRoot", r"C:\Windows")) / "System32" / "shutdown.exe"
    # Délai zéro : au-delà, Windows fermerait de force les logiciels ouverts.
    subprocess.run([str(outil), {"eteindre": "/s", "redemarrer": "/r"}[commande], "/t", "0"],
                   creationflags=0x08000000, timeout=20, check=False)


class Energie:
    def __init__(self, agir=_agir):
        self.agir = agir
        self.verrou = threading.Lock()
        self.prevu = None  # (commande, fin)

    def programmer(self, commande, minutes):
        attente = max(COMMANDES[commande], minutes * 60)
        with self.verrou:
            self.prevu = moi = (commande, time.monotonic() + attente)
        threading.Thread(target=self._attendre, args=(moi,), daemon=True).start()

    def annuler(self):
        with self.verrou:
            avait, self.prevu = self.prevu, None
        return avait is not None

    def etat(self):
        p = self.prevu
        return {"commande": p[0], "reste": max(0, round(p[1] - time.monotonic()))} if p else None

    def _attendre(self, moi):
        horloge = time.time()
        while self.prevu is moi and time.monotonic() < moi[1]:
            time.sleep(min(1, max(0.05, moi[1] - time.monotonic())))
            avant, horloge = horloge, time.time()
            if horloge - avant > 60:  # le PC a dormi entre-temps : l'arrêt prévu n'a plus de sens
                with self.verrou:
                    if self.prevu is moi:
                        self.prevu = None
                return
        with self.verrou:
            if self.prevu is not moi:
                return
            self.prevu = None
        try:
            self.agir(moi[0])
        except (OSError, subprocess.SubprocessError) as e:
            print(f"Le PC n'a pas pu s'arrêter : {e}", flush=True)
