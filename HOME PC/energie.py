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
DOUCEUR = 20  # le son descend pendant les vingt dernières secondes d'une minuterie


def _agir(commande):
    if commande == "veille":
        ctypes.WinDLL("powrprof").SetSuspendState(0, 0, 0)
        return
    outil = pathlib.Path(os.environ.get("SystemRoot", r"C:\Windows")) / "System32" / "shutdown.exe"
    # Délai zéro : au-delà, Windows fermerait de force les logiciels ouverts.
    subprocess.run([str(outil), {"eteindre": "/s", "redemarrer": "/r"}[commande], "/t", "0"],
                   creationflags=0x08000000, timeout=20, check=False)


class Energie:
    def __init__(self, agir=_agir, son=None, pas=1.0):
        self.agir, self.son, self.pas = agir, son, pas
        self.verrou = threading.Lock()
        self.prevu = None  # (commande, fin)

    def programmer(self, commande, minutes, doux=False):
        attente = max(COMMANDES[commande], minutes * 60)
        with self.verrou:
            self.prevu = moi = (commande, time.monotonic() + attente)
        threading.Thread(target=self._attendre, args=(moi, doux and minutes > 0 and commande != "redemarrer"), daemon=True).start()

    def annuler(self):
        with self.verrou:
            avait, self.prevu = self.prevu, None
        return avait is not None

    def etat(self):
        p = self.prevu
        return {"commande": p[0], "reste": max(0, round(p[1] - time.monotonic()))} if p else None

    def _remettre(self, volume):
        for travail in (lambda: self.son.lecture("pause"), lambda: time.sleep(self.pas / 2), lambda: self.son.regler(niveau=volume)):
            try:
                travail()
            except Exception:  # rien à mettre en pause
                pass

    def _baisser(self, moi):
        """Fait descendre le son pendant les dernières secondes. Rend le volume à remettre, ou None.

        Si quelqu'un annule ou touche au volume pendant la descente, on n'insiste pas."""
        try:
            etat = self.son.etat()
            depart = attendu = etat["volume"]
            if not depart or etat["muet"]:
                return None
            for reste in range(DOUCEUR - 1, -1, -1):
                time.sleep(self.pas)
                if self.prevu is not moi:
                    self.son.regler(niveau=depart)
                    return None
                if abs(self.son.etat()["volume"] - attendu) > 1:
                    return None
                attendu = depart * reste // DOUCEUR
                self.son.regler(niveau=attendu)
            return depart
        except Exception as e:  # pas de réglage du son : l'arrêt prévu reste prioritaire
            print(f"Le son n'a pas pu baisser : {type(e).__name__}", flush=True)
            return None

    def _attendre(self, moi, doux=False):
        volume, horloge = None, time.time()
        while self.prevu is moi and time.monotonic() < moi[1]:
            if doux and moi[1] - time.monotonic() <= DOUCEUR * self.pas:
                doux, volume = False, self._baisser(moi)
                horloge = time.time()
                continue
            time.sleep(min(self.pas, max(0.05, moi[1] - time.monotonic())))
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
        if volume is not None:  # rien ne joue plus : on remet le volume habituel pour le prochain démarrage
            self._remettre(volume)
        try:
            self.agir(moi[0])
        except (OSError, subprocess.SubprocessError) as e:
            print(f"Le PC n'a pas pu s'arrêter : {e}", flush=True)
