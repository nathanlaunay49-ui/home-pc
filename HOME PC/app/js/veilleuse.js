/* La veilleuse : SEVEN garde l'écran allumé pour entendre. Après une minute sans y toucher, l'écran passe au noir, avec l'heure et une petite sphère.
   Ce fichier décide aussi où se pose la sphère : accueil, page Film ou veilleuse. */
(() => {
  const { $ } = HP;
  const ATTENTE = 60000, zone = $('#veilleuse');
  let touche = performance.now(), sombre = false;
  const film = () => HP.vues.courante() === 'film';

  const heure = () => {
    const d = new Date(), deux = (n) => String(n).padStart(2, '0'), jour = d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).replace(/ 1 /, ' 1er ');
    zone.querySelector('.heure').textContent = `${deux(d.getHours())}:${deux(d.getMinutes())}`;
    zone.querySelector('.jour').textContent = jour[0].toUpperCase() + jour.slice(1);
    /* Un dessin immobile marque les écrans OLED : il se décale un peu chaque minute. */
    const t = d.getHours() * 60 + d.getMinutes();
    zone.querySelector('.contenu').style.translate = `${(Math.sin(t / 7) * 8).toFixed(1)}px ${(Math.cos(t / 11) * 14).toFixed(1)}px`;
  };
  /* Quand SEVEN écoute, réfléchit ou parle, la sphère retrouve sa lumière. */
  const suivre = () => {
    const actif = document.body.dataset.ultron !== 'repos';
    HP.sphere.nuit(sombre && !actif ? 1 : 0);
    zone.classList.toggle('la', actif);
    zone.querySelector('.dit').textContent = actif && $('#entendu').textContent || $('#etat').textContent;
  };
  const ranger = () => {
    const montre = sombre && !film(); /* la page Film garde ses gestes : elle s'assombrit seulement */
    zone.hidden = !montre;
    document.body.classList.toggle('film-sombre', sombre && film());
    HP.sphere.placer(montre ? zone.querySelector('.place') : film() ? document.querySelector('.film .place') : $('#sphere'));
    if (montre) heure();
    suivre();
  };
  const changer = (oui) => { if (sombre !== oui) { sombre = oui; ranger(); } };

  const peut = () => HP.reglages.veilleuse && HP.ecoute.etatVeille() === 'active' && !document.hidden && document.body.dataset.ultron === 'repos'
    && HP.vues.courante() !== 'ecran' && !document.querySelector('dialog[open]') && !HP.miseajour.enCours() && !HP.connexion.local;
  setInterval(() => {
    if (sombre) { if (!zone.hidden) heure(); } else if (performance.now() - touche > ATTENTE && peut()) changer(true);
  }, 2000);

  for (const t of ['pointerdown', 'keydown']) document.addEventListener(t, () => { touche = performance.now(); if (zone.hidden || t === 'keydown') changer(false); }, true);
  zone.onclick = () => changer(false); /* cet appui rallume l'écran, sans rien lancer dessous */
  document.addEventListener('visibilitychange', () => { touche = performance.now(); changer(false); });
  document.addEventListener('vue', () => { touche = performance.now(); ranger(); });
  for (const t of ['etat-ultron', 'micro', 'connexion', 'fil']) document.addEventListener(t, () => { if (sombre) queueMicrotask(suivre); });
  /* Un arrêt du PC est annoncé : on le montre, pour pouvoir l'annuler. */
  let prevu = false;
  document.addEventListener('extinction', () => { const e = !!HP.connexion.extinction; if (e && !prevu) { touche = performance.now(); changer(false); } prevu = e; });
})();
