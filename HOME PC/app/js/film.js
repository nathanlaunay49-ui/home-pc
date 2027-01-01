/* Page Film : tout l'écran est une télécommande, à utiliser sans la regarder.
   Toucher : pause ou lecture. Glisser à gauche ou à droite : 10 secondes. Glisser vers le haut ou le bas : volume. */
(() => {
  const { el, icone } = HP;
  const duree = (s) => { const d = (n) => String(Math.floor(n)).padStart(2, '0'); return s >= 3600 ? `${Math.floor(s / 3600)} h ${d(s / 60 % 60)} min ${d(s % 60)}` : `${Math.floor(s / 60)} min ${d(s % 60)}`; };
  let titre, source, temps, pisteTemps, son, pisteSon, reponse, cache, volume = null, geste = null;
  const ouverte = () => HP.vues.courante() === 'film';

  const dire = (texte) => {
    reponse.textContent = texte;
    reponse.classList.add('vu');
    clearTimeout(cache);
    cache = setTimeout(() => reponse.classList.remove('vu'), 1000);
  };
  const dessiner = () => {
    if (!ouverte() || !titre) return;
    const e = HP.medias.etat(), l = e?.lecteur, p = HP.medias.position(), v = volume ?? e?.volume;
    const relie = HP.connexion.etat === 'relie';
    titre.textContent = !relie ? (HP.connexion.horsLigne() ? 'Le PC ne répond pas' : 'PC non relié') : l ? l.titre || 'Lecture en cours' : 'Aucune lecture en cours';
    source.textContent = l ? l.artiste || (l.joue ? 'En lecture' : 'En pause') : relie ? 'Lancez une vidéo sur le PC.' : '';
    temps.parentElement.hidden = p == null;
    if (p != null) { temps.textContent = duree(p); pisteTemps.style.width = p / l.duree * 100 + '%'; }
    son.parentElement.hidden = v == null;
    if (v != null) { son.textContent = e?.muet && volume == null ? 'Son coupé' : `Volume ${v} %`; pisteSon.style.width = v + '%'; }
    document.querySelector('.film').classList.toggle('arret', !!l && !l.joue);
  };

  const vibrer = () => navigator.vibrate?.(12);
  const pause = async () => {
    vibrer();
    const l = HP.medias.etat()?.lecteur, commande = l ? (l.joue ? 'pause' : 'lecture') : 'basculer';
    if (l) HP.medias.supposer(!l.joue);
    const r = await HP.commandes.medias({ action: 'lecture', commande });
    if (!r.envoyee) { HP.message(r.raison); HP.medias.actualiser(true); } else dire({ pause: 'Pause', lecture: 'Lecture' }[commande] || 'Lecture ou pause');
  };
  const sauter = async (commande) => {
    vibrer();
    const r = await HP.commandes.video(commande);
    if (!r.envoyee) { HP.message(r.raison); return; }
    dire(`${commande === 'avancer' ? '+' : '−'}${r.secondes} s`);
    HP.medias.actualiser(true);
  };
  const regler = (v) => {
    volume = Math.max(0, Math.min(100, Math.round(v)));
    HP.medias.regler(volume);
    dire(volume + ' %');
    dessiner();
  };
  let oubli;
  const lacher = () => { clearTimeout(oubli); oubli = setTimeout(() => { volume = null; dessiner(); }, 1500); }; /* le PC redonne ensuite le vrai volume */

  const poser = (e) => {
    if (geste || e.target.closest('button')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    clearTimeout(oubli);
    geste = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, mode: '', son: volume ?? HP.medias.etat()?.volume };
  };
  const glisser = (e) => {
    if (geste?.id !== e.pointerId) return;
    const x = geste.dx = e.clientX - geste.x, y = e.clientY - geste.y;
    if (!geste.mode && Math.hypot(x, y) > 16) {
      geste.mode = Math.abs(x) > Math.abs(y) ? 'temps' : 'son';
      if (geste.mode === 'son') geste.y = e.clientY; /* le volume part d'où il est, sans saut */
    } else if (geste.mode === 'son' && geste.son != null) { const v = geste.son - y / 4; if (Math.round(v) !== volume) regler(v); }
  };
  const lever = (e) => {
    if (geste?.id !== e.pointerId) return;
    const g = geste;
    geste = null;
    lacher();
    if (e.type !== 'pointerup') return;
    if (!g.mode) pause();
    else if (g.mode === 'temps' && Math.abs(g.dx) > 40) sauter(g.dx > 0 ? 'avancer' : 'reculer');
    else if (g.mode === 'son' && g.son == null) HP.message('Le PC ne donne pas son volume. Utilisez la page En cours.');
  };
  const clavier = (e) => {
    const v = volume ?? HP.medias.etat()?.volume;
    const faire = { ' ': pause, ArrowRight: () => sauter('avancer'), ArrowLeft: () => sauter('reculer'), ArrowUp: () => v != null && regler(v + 5), ArrowDown: () => v != null && regler(v - 5) }[e.key];
    if (!faire || e.target.closest('button')) return;
    e.preventDefault(); faire(); lacher();
  };

  HP.film = {
    vue() {
      geste = volume = null;
      const jauge = (texte, piste) => el('div', { hidden: true }, texte, el('div', { class: 'piste' }, piste));
      titre = el('strong'); source = el('span'); reponse = el('div', { class: 'reponse', role: 'status' });
      temps = el('span'); pisteTemps = el('i'); son = el('span'); pisteSon = el('i');
      return [el('div', { class: 'film', role: 'application', tabindex: 0, 'aria-label': 'Télécommande de film. Espace : pause. Flèches : avancer, reculer, volume.',
        onpointerdown: poser, onpointermove: glisser, onpointerup: lever, onpointercancel: lever, onkeydown: clavier, oncontextmenu: (e) => e.preventDefault() },
      el('button', { type: 'button', class: 'rond', 'aria-label': 'Quitter la page Film', onclick: () => HP.vues.aller('audio') }, icone('fermer')),
      el('div', { class: 'titre' }, titre, source),
      el('div', { class: 'place' }), reponse,
      el('p', { class: 'gestes' }, 'Touchez : pause. Glissez : avancer, reculer, volume.'),
      el('div', { class: 'jauges' }, jauge(temps, pisteTemps), jauge(son, pisteSon)))];
    },
  };
  for (const t of ['medias', 'vue', 'connexion']) document.addEventListener(t, dessiner);
  setInterval(() => { if (!document.hidden && HP.medias.etat()?.lecteur?.joue) dessiner(); }, 1000);
})();
