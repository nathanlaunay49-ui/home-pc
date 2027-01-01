"""Lecture et volume du PC (Windows).

- Lecteur actif : Windows indique le titre en cours et transmet lecture, pause, suivant, précédent
  (YouTube dans le navigateur, Spotify…). Sans réponse, on simule les touches multimédias du clavier.
- Volume : réglage général de Windows.

Tout se passe dans un seul fil d'exécution, comme Windows le demande.
"""
import asyncio
import concurrent.futures
import ctypes
import datetime
import threading
import uuid

import entrees

TOUCHES = {"basculer": 0xB3, "suivant": 0xB0, "precedent": 0xB1, "muet": 0xAD, "moins": 0xAE, "plus": 0xAF}
COMMANDES = ("lecture", "pause", "basculer", "suivant", "precedent")
JOUE, EN_PAUSE = 4, 5


class Indisponible(Exception):
    """Raison lisible par l'utilisateur."""


def appuyer(nom, fois=1):
    vk = TOUCHES[nom]
    entrees._envoyer([("k", vk, 0, 1), ("k", vk, 0, 3)] * fois)


# ---------- Volume général ----------

class Volume:
    """Interface IAudioEndpointVolume de Windows, appelée directement."""

    def _methode(self, objet, rang, *types):
        table = ctypes.cast(objet, ctypes.POINTER(ctypes.POINTER(ctypes.c_void_p))).contents
        f = ctypes.WINFUNCTYPE(ctypes.HRESULT, ctypes.c_void_p, *types)(table[rang])
        return lambda *a: f(objet, *a)

    def _liberer(self, objet):
        if objet:
            table = ctypes.cast(objet, ctypes.POINTER(ctypes.POINTER(ctypes.c_void_p))).contents
            ctypes.WINFUNCTYPE(ctypes.c_ulong, ctypes.c_void_p)(table[2])(objet)

    def _avec_sortie(self, travail):
        """Ouvre la sortie audio par défaut à chaque fois : elle change si l'on branche la télé ou un casque."""
        def guid(texte):
            return ctypes.create_string_buffer(uuid.UUID(texte).bytes_le, 16)

        enumerateur, appareil, volume = ctypes.c_void_p(), ctypes.c_void_p(), ctypes.c_void_p()
        creer = ctypes.windll.ole32.CoCreateInstance
        creer.argtypes = (ctypes.c_void_p, ctypes.c_void_p, ctypes.c_ulong, ctypes.c_void_p, ctypes.c_void_p)
        creer.restype = ctypes.HRESULT
        try:
            creer(guid("BCDE0395-E52F-467C-8E3D-C4579291692E"), None, 23,
                  guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), ctypes.byref(enumerateur))
            self._methode(enumerateur, 4, ctypes.c_int, ctypes.c_int, ctypes.c_void_p)(0, 1, ctypes.byref(appareil))
            self._methode(appareil, 3, ctypes.c_void_p, ctypes.c_ulong, ctypes.c_void_p, ctypes.c_void_p)(
                guid("5CDF2C82-841E-4546-9722-0CF74078229A"), 23, None, ctypes.byref(volume))
            return travail(volume)
        finally:
            for o in (volume, appareil, enumerateur):
                self._liberer(o)

    def lire(self):
        def travail(v):
            niveau, muet = ctypes.c_float(), ctypes.c_int()
            self._methode(v, 9, ctypes.c_void_p)(ctypes.byref(niveau))
            self._methode(v, 15, ctypes.c_void_p)(ctypes.byref(muet))
            return round(niveau.value * 100), bool(muet.value)
        return self._avec_sortie(travail)

    def regler(self, niveau):
        self._avec_sortie(lambda v: self._methode(v, 7, ctypes.c_float, ctypes.c_void_p)(niveau / 100, None))

    def couper(self, muet):
        self._avec_sortie(lambda v: self._methode(v, 14, ctypes.c_int, ctypes.c_void_p)(int(muet), None))


# ---------- Lecteur actif ----------

class Lecteur:
    def __init__(self):
        self.gestionnaire = None

    async def _session(self):
        if self.gestionnaire is None:
            from winrt.windows.media.control import GlobalSystemMediaTransportControlsSessionManager as Gestionnaire
            self.gestionnaire = await Gestionnaire.request_async()
        return self.gestionnaire.get_current_session()

    async def lire(self):
        s = await self._session()
        if not s:
            return None
        titre = artiste = ""
        try:
            p = await s.try_get_media_properties_async()
            if p:
                titre, artiste = p.title or "", p.artist or ""
        except Exception:
            pass  # certains lecteurs ne donnent pas de titre
        etat = s.get_playback_info().playback_status
        return {"titre": titre[:200], "artiste": artiste[:200], "joue": etat == JOUE, **self._temps(s, etat == JOUE)}

    @staticmethod
    def _temps(s, joue):
        """Où en est la vidéo, en secondes. Vide si le lecteur ne le dit pas."""
        try:
            t = s.get_timeline_properties()
            debut, duree = t.start_time.total_seconds(), (t.end_time - t.start_time).total_seconds()
            if not 1 < duree < 360000:
                return {}
            position = t.position.total_seconds() - debut
            if joue:  # Windows donne la position au dernier changement : on ajoute le temps passé depuis
                ecart = (datetime.datetime.now(datetime.timezone.utc) - t.last_updated_time).total_seconds()
                position += ecart if 0 < ecart < duree else 0
            return {"position": round(max(0, min(duree, position))), "duree": round(duree)}
        except Exception:
            return {}

    async def commander(self, nom):
        s = await self._session()
        if not s:
            raise Indisponible("Aucune vidéo ni musique n'est ouverte sur le PC.")
        joue = s.get_playback_info().playback_status == JOUE
        if nom == "basculer":
            nom = "pause" if joue else "lecture"
        if (nom == "pause" and not joue) or (nom == "lecture" and joue):
            return  # déjà fait
        fait = await {"lecture": s.try_play_async, "pause": s.try_pause_async,
                      "suivant": s.try_skip_next_async, "precedent": s.try_skip_previous_async}[nom]()
        if not fait:
            raise Indisponible("Le lecteur ouvert sur le PC n'accepte pas cette commande.")


class Medias:
    def __init__(self, lecteur=None, volume=None, appuyer=appuyer):
        self.lecteur, self.volume, self.appuyer = lecteur or Lecteur(), volume or Volume(), appuyer
        self.lecteur_ok = True
        self.boucle = None

    def demarrer(self):
        pret = threading.Event()

        def fil():
            if entrees.WINDOWS:
                ctypes.windll.ole32.CoInitializeEx(None, 0)
            self.boucle = asyncio.new_event_loop()
            self.boucle.call_soon(pret.set)
            self.boucle.run_forever()

        threading.Thread(target=fil, daemon=True).start()
        pret.wait(5)
        return self

    def _faire(self, tache):
        futur = asyncio.run_coroutine_threadsafe(tache, self.boucle)
        try:
            return futur.result(5)
        except concurrent.futures.TimeoutError:
            futur.cancel()
            raise Indisponible("Windows ne répond pas pour le son.") from None

    def etat(self):
        return self._faire(self._etat())

    async def _etat(self):
        r = {"lecteur": None, "suivi": self.lecteur_ok, "volume": None, "muet": None}
        if self.lecteur_ok:
            try:
                r["lecteur"] = await asyncio.wait_for(self.lecteur.lire(), 2)
            except ImportError:
                r["suivi"] = self.lecteur_ok = False
            except Exception:  # Windows trop ancien ou lecteur fermé entre-temps : on continue sans titre
                r["suivi"], self.lecteur.gestionnaire = False, None
        try:
            r["volume"], r["muet"] = self.volume.lire()
        except OSError:
            pass  # aucune sortie audio, ou réglage inaccessible
        return r

    def lecture(self, nom):
        self._faire(self._lecture(nom))

    async def _lecture(self, nom):
        if self.lecteur_ok:
            try:
                return await asyncio.wait_for(self.lecteur.commander(nom), 3)
            except Indisponible:
                raise
            except Exception:  # Windows ne sait pas répondre : on passe par les touches
                self.lecteur.gestionnaire = None
        # Les touches multimédias ne distinguent pas lecture et pause.
        self.appuyer("basculer" if nom in ("lecture", "pause") else nom)

    def regler(self, niveau=None, pas=None, muet=None):
        self._faire(self._regler(niveau, pas, muet))

    async def _regler(self, niveau, pas, muet):
        try:
            actuel, coupe = self.volume.lire()
            if muet is not None:
                self.volume.couper(muet)
                return
            cible = max(0, min(100, niveau if niveau is not None else actuel + pas))
            self.volume.regler(cible)
            if coupe and (niveau or (pas or 0) > 0):
                self.volume.couper(False)
            if abs(self.volume.lire()[0] - cible) > 10:  # certaines sorties HDMI acceptent la demande sans rien changer
                raise Indisponible("Windows n'a pas changé le volume de cette sortie audio. Réglez-le sur la télé.")
        except OSError:
            if niveau is not None:
                raise Indisponible("Ce PC n'accepte pas un volume précis. Utilisez les boutons plus et moins.") from None
            if muet is not None:
                self.appuyer("muet")
            else:
                self.appuyer("plus" if pas > 0 else "moins", max(1, abs(pas) // 2))
