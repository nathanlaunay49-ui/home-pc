/* L'écran de la télé : l'heure et la sphère. Rien à toucher, aucun son : tout se commande depuis le téléphone. */
(() => {
  const $ = (s) => document.querySelector(s);
  let version = null;

  /* Chaque seconde : juste aussi après une veille. */
  const horloge = () => {
    const d = new Date(), h = $('#heure'), texte = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    if (h.textContent === texte) return;
    h.textContent = h.dateTime = texte;
    /* L'image se décale un peu chaque minute : une télé OLED garde la marque d'un dessin immobile. */
    const t = d.getHours() * 60 + d.getMinutes();
    $('main').style.translate = `${(Math.sin(t / 7) * 1.5).toFixed(2)}vw ${(Math.cos(t / 11) * 1.5).toFixed(2)}vh`;
  };

  /* La sphère s'assombrit si HOME PC est arrêté. Après une mise à jour, la page se recharge. */
  const surveiller = async () => {
    try {
      const r = await (await fetch('api/etat', { cache: 'no-store', signal: AbortSignal.timeout(5000) })).json();
      if (version !== null && r.version !== version) { location.reload(); return; }
      version = r.version;
      HP.connexion.etat = 'relie';
    } catch { HP.connexion.etat = 'absent'; }
    setTimeout(surveiller, 15000);
  };

  HP.connexion = { etat: 'test', horsLigne: () => false };
  addEventListener('contextmenu', (e) => e.preventDefault());
  horloge();
  setInterval(horloge, 1000);
  HP.sphere.demarrer($('#sphere canvas'));
  surveiller();
})();
