/* L'écran de la télé : l'heure, la date et la sphère. Rien à toucher, aucun son : tout se commande depuis le téléphone. */
(() => {
  const $ = (s) => document.querySelector(s);
  let version = null, rates = 0;

  /* 0 le jour, 1 en pleine nuit : baisse de 20 h 30 à 23 h 30, remonte de 6 h à 7 h 30. */
  const nuit = (h) => (h >= 12 ? Math.min(1, Math.max(0, (h - 20.5) / 3)) : Math.min(1, Math.max(0, (7.5 - h) / 1.5)));

  /* Chaque seconde : juste aussi après une veille. */
  const horloge = () => {
    const d = new Date(), deux = (n) => String(n).padStart(2, '0'), heures = deux(d.getHours()), minutes = deux(d.getMinutes());
    const jour = d.toLocaleDateString('fr-FR', { weekday: 'long' }), mois = d.toLocaleDateString('fr-FR', { month: 'long' });
    const instant = `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}T${heures}:${minutes}`;
    if ($('#moment').dateTime === instant) return;
    $('#moment').dateTime = instant;
    const [h, m] = document.querySelectorAll('#heure b');
    h.textContent = heures;
    m.textContent = minutes;
    $('#date').textContent = `${jour[0].toUpperCase()}${jour.slice(1)} ${d.getDate() === 1 ? '1er' : d.getDate()} ${mois}`;
    const n = nuit(d.getHours() + d.getMinutes() / 60);
    document.body.style.setProperty('--nuit', n.toFixed(3));
    HP.sphere.nuit(n);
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
      rates = 0;
    } catch { if (++rates > 1) HP.connexion.etat = 'absent'; } /* un seul raté : le PC est peut-être juste occupé */
    setTimeout(surveiller, rates ? 4000 : 15000);
  };

  HP.connexion = { etat: 'test', horsLigne: () => false };
  addEventListener('contextmenu', (e) => e.preventDefault());
  horloge();
  setInterval(horloge, 1000);
  HP.sphere.demarrer($('#sphere canvas'));
  surveiller();

  /* À l'ouverture, la sphère s'assemble, puis l'heure apparaît. Pas après une mise à jour : la page se recharge seulement. */
  let vue = false;
  try { vue = !!sessionStorage.getItem('reveil'); sessionStorage.setItem('reveil', '1'); } catch { /* sans mémoire, le réveil se rejoue */ }
  if (!vue && !document.querySelector('.sans-webgl')) {
    const lever = () => document.body.classList.remove('dort');
    document.body.classList.add('dort');
    HP.sphere.reveiller(lever);
    setTimeout(lever, 12000); /* l'heure ne doit jamais manquer, même si la sphère est lente */
  }
})();
