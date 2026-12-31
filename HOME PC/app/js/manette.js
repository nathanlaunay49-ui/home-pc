/* Souris et clavier : liaison continue avec le PC, pavé tactile, touches AZERTY. */
(() => {
  const { el, icone } = HP;

  /* ---------- Liaison ---------- */
  let prise = null, prete = false, raison = '', voulue = false, relance, vie, garde, verifier = () => {}, essais = 0;
  const annoncer = (ok, texte) => {
    prete = ok; raison = texte;
    document.body.classList.toggle('direct', ok);
    const z = document.querySelector('#etat-direct');
    if (z) z.replaceWith(etatDirect());
  };
  const connecter = () => {
    clearTimeout(relance);
    if (!voulue || prise) return;
    if (HP.connexion.etat !== 'relie') { annoncer(false, HP.connexion.etat === 'absent' ? 'Le PC ne répond pas. Nouvel essai…' : 'Reliez d’abord cet appareil au PC.'); return; }
    annoncer(false, 'Connexion…');
    const p = new WebSocket(location.origin.replace(/^http/, 'ws') + '/api/direct');
    let refus = '';
    prise = p;
    p.onopen = () => p.send(JSON.stringify({ cle: HP.stockage.lire('cle', '') }));
    const perdre = () => {
      if (prise !== p) return;
      prise = null;
      clearInterval(vie); clearTimeout(garde);
      annoncer(false, refus || 'Connexion perdue. Nouvel essai…');
      if (!refus) relance = setTimeout(connecter, Math.min(5000, 500 * 2 ** essais++));
    };
    /* Sans réponse en 4 secondes, la liaison est morte (téléphone verrouillé, Wi-Fi changé) : on recommence sans attendre. */
    verifier = () => { envoyer({ t: 'vie' }); clearTimeout(garde); garde = setTimeout(() => { perdre(); p.close(); }, 4000); };
    garde = setTimeout(() => { perdre(); p.close(); }, 8000);
    p.onmessage = (e) => {
      clearTimeout(garde);
      const m = JSON.parse(e.data);
      if (m.pret) { essais = 0; annoncer(true, ''); clearInterval(vie); vie = setInterval(() => { if (!document.hidden) verifier(); else envoyer({ t: 'vie' }); }, 15000); }
      if (m.erreur) refus = m.erreur;
    };
    p.onclose = perdre;
  };
  const couper = () => {
    voulue = false;
    clearTimeout(relance); clearInterval(vie); clearTimeout(garde);
    const p = prise;
    prise = null; annoncer(false, '');
    if (p) p.close();
  };
  const envoyer = (m) => { if (prete && prise && prise.readyState === 1) prise.send(JSON.stringify(m)); };
  document.addEventListener('vue', () => {
    if (['souris', 'clavier', 'ecran'].includes(HP.vues.courante())) { voulue = true; connecter(); } else couper();
  });
  document.addEventListener('connexion', connecter);
  document.addEventListener('visibilitychange', () => { if (document.hidden) { clearTimeout(garde); return; } if (prise && prete) verifier(); else connecter(); });

  const etatDirect = () => {
    const aRelier = HP.connexion.etat === 'arelier';
    return el('p', { id: 'etat-direct', class: prete ? 'direct-ok' : 'bientot' }, el('span', {}, prete ? 'Vous commandez ' + HP.connexion.pc : raison || 'Connexion…'),
      !prete && aRelier && el('button', { type: 'button', class: 'bouton plein', onclick: () => HP.editeur.liaison() }, 'Relier'));
  };
  const vibrer = () => navigator.vibrate && navigator.vibrate(12);

  /* ---------- Souris ----------
     Un doigt : déplacer. Appui bref : clic gauche. Deux doigts : défiler, ou clic droit si bref.
     Appui long puis glisser : tenir le clic gauche (déplacer une fenêtre, sélectionner). */
  const paveTactile = () => {
    const doigts = new Map();
    let bouge = 0, debut = 0, maxi = 0, tenu = false, minuteur, dx = 0, dy = 0, roue = 0, prevu = false;
    const vider = () => {
      prevu = false;
      const x = Math.trunc(dx), y = Math.trunc(dy), r = Math.trunc(roue);
      if (x || y) { envoyer({ t: 'bouger', x, y }); dx -= x; dy -= y; }
      if (r) { envoyer({ t: 'defiler', y: r }); roue -= r; }
    };
    const planifier = () => { if (!prevu) { prevu = true; requestAnimationFrame(vider); } };
    const zone = el('div', { class: 'surface', role: 'application', 'aria-label': 'Pavé tactile' }, el('span', {}, 'Glissez pour déplacer la souris'));
    const poser = (e) => {
      zone.setPointerCapture(e.pointerId);
      doigts.set(e.pointerId, [e.clientX, e.clientY]);
      zone.classList.add('utilise');
      clearTimeout(minuteur);
      if (doigts.size === 1) {
        bouge = 0; maxi = 1; debut = e.timeStamp;
        minuteur = setTimeout(() => { if (bouge < 8 && doigts.size === 1) { tenu = true; vibrer(); zone.classList.add('tenu'); envoyer({ t: 'clic', b: 'gauche', e: 'bas' }); } }, 450);
      } else maxi = Math.max(maxi, doigts.size);
    };
    const glisser = (e) => {
      const avant = doigts.get(e.pointerId);
      if (!avant) return;
      const x = e.clientX - avant[0], y = e.clientY - avant[1];
      doigts.set(e.pointerId, [e.clientX, e.clientY]);
      const deja = bouge >= 8;
      bouge += Math.hypot(x, y);
      if (bouge < 8 && !tenu) return; /* un doigt posé tremble toujours un peu */
      if (!tenu) clearTimeout(minuteur);
      if (maxi >= 2 && !tenu) roue += (y / doigts.size) * 4;
      else if (deja || tenu) { dx += x * HP.reglages.souris; dy += y * HP.reglages.souris; }
      planifier();
    };
    const lever = (e) => {
      if (!doigts.delete(e.pointerId) || doigts.size) return;
      clearTimeout(minuteur);
      if (tenu) { vider(); tenu = false; zone.classList.remove('tenu'); envoyer({ t: 'clic', b: 'gauche', e: 'haut' }); } else if (e.type === 'pointerup' && bouge < 8 && e.timeStamp - debut < 450) {
        vibrer();
        envoyer({ t: 'clic', b: maxi >= 2 ? 'droit' : 'gauche', e: 'clic' });
      }
    };
    zone.addEventListener('pointerdown', poser);
    zone.addEventListener('pointermove', glisser);
    for (const t of ['pointerup', 'pointercancel']) zone.addEventListener(t, lever);
    zone.addEventListener('contextmenu', (e) => e.preventDefault());

    let dernier = null;
    const bande = el('div', { class: 'defiler', role: 'application', 'aria-label': 'Défilement' }, icone('monter'), icone('descendre'));
    bande.addEventListener('pointerdown', (e) => { bande.setPointerCapture(e.pointerId); dernier = e.clientY; });
    bande.addEventListener('pointermove', (e) => { if (dernier != null) { roue += (e.clientY - dernier) * 5; dernier = e.clientY; planifier(); } });
    for (const t of ['pointerup', 'pointercancel']) bande.addEventListener(t, () => { dernier = null; });

    const bouton = (nom, b) => {
      const k = el('button', { type: 'button', class: 'touche' }, nom);
      k.addEventListener('pointerdown', (e) => { k.setPointerCapture(e.pointerId); vibrer(); envoyer({ t: 'clic', b, e: 'bas' }); });
      for (const t of ['pointerup', 'pointercancel']) k.addEventListener(t, () => envoyer({ t: 'clic', b, e: 'haut' }));
      k.addEventListener('contextmenu', (e) => e.preventDefault());
      return k;
    };
    return el('div', { class: 'pave' }, zone, bande, el('div', { class: 'clics' }, bouton('Clic gauche', 'gauche'),
      el('button', { type: 'button', class: 'touche', onclick: () => envoyer({ t: 'clic', b: 'gauche', e: 'double' }) }, 'Double-clic'), bouton('Clic droit', 'droit')));
  };

  /* ---------- Clavier AZERTY ---------- */
  const PAGES = {
    lettres: [[...'&é"\'(-è_çà'], [...'azertyuiop'], [...'qsdfghjklm'], ['#maj', ...'wxcvbnù', '#effacer']],
    signes: [[...'1234567890'], [...'êëîïôûœ€@#'], [...'+=*/%°$£§|'], [...'?!:[]{}<>', '#effacer']],
  };
  const SPECIALES = { '#maj': ['Maj', 1.5], '#effacer': ['⌫', 1.5], '#ctrl': ['Ctrl', 1.3], '#alt': ['Alt', 1.3], '#espace': ['Espace', 4], '#entree': ['Entrée', 1.9],
    '#echap': ['Échap', 1.3], '#tab': ['Tab', 1], '#gauche': ['←', 1], '#haut': ['↑', 1], '#bas': ['↓', 1], '#droite': ['→', 1], '#suppr': ['Suppr', 1.3], '#f5': ['F5', 1], '#f11': ['F11', 1] };
  const REPETE = ['effacer', 'suppr', 'gauche', 'haut', 'bas', 'droite'];
  let page = 'lettres';
  const actifs = new Set(); /* Maj, Ctrl, Alt : actifs pour la touche suivante */

  const taper = (t) => {
    const nom = t.startsWith('#') && t.length > 1 ? t.slice(1) : null;
    if (['maj', 'ctrl', 'alt'].includes(nom)) { if (!actifs.delete(nom)) actifs.add(nom); redessiner(); return; }
    if (nom === 'page') { page = page === 'lettres' ? 'signes' : 'lettres'; redessiner(); return; }
    const combine = actifs.has('ctrl') || actifs.has('alt');
    if (nom) envoyer({ t: 'touche', k: nom, m: [...actifs] });
    else if (combine) envoyer({ t: 'touche', k: t, m: [...actifs] });
    else envoyer({ t: 'texte', s: actifs.has('maj') ? majuscule(t) : t });
    if (actifs.size) { actifs.clear(); redessiner(); }
  };
  const majuscule = (t) => { const i = PAGES.lettres[0].indexOf(t); return i >= 0 && page === 'lettres' ? PAGES.signes[0][i] : t.toUpperCase(); };

  const touche = (t) => {
    const s = t === '#page' ? [page === 'lettres' ? '?123' : 'ABC', 1.3] : SPECIALES[t];
    const nom = s && t.slice(1);
    const k = el('button', { type: 'button', class: 'touche' + (s ? ' speciale' : ''), style: 'flex-grow:' + (s ? s[1] : 1), 'aria-label': nom === 'effacer' ? 'Effacer' : null,
      'aria-pressed': ['maj', 'ctrl', 'alt'].includes(nom) ? String(actifs.has(nom)) : null }, s ? s[0] : actifs.has('maj') ? majuscule(t) : t);
    let attente, repetition;
    const fin = () => { clearTimeout(attente); clearInterval(repetition); };
    k.addEventListener('pointerdown', (e) => {
      e.preventDefault(); /* garde le clavier du téléphone fermé et évite le double envoi */
      vibrer(); taper(t);
      if (REPETE.includes(nom)) attente = setTimeout(() => { repetition = setInterval(() => (k.isConnected && prete ? taper(t) : fin()), 60); }, 400);
    });
    for (const x of ['pointerup', 'pointercancel', 'pointerleave']) k.addEventListener(x, fin);
    k.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); taper(t); } });
    k.addEventListener('contextmenu', (e) => e.preventDefault());
    return k;
  };
  const rangees = () => [['#echap', '#tab', '#gauche', '#haut', '#bas', '#droite', '#suppr'], ...PAGES[page],
    page === 'lettres' ? ['#page', '#ctrl', '#alt', '#espace', ',', '.', '#entree'] : ['#page', '#ctrl', '#f5', '#f11', '#espace', ';', '\\', '#entree']]
    .map((l) => el('div', {}, l.map(touche)));
  const redessiner = () => document.querySelector('.touches')?.replaceChildren(...rangees());

  const clavierPC = () => {
    const saisie = el('input', { id: 'texte-pc', autocomplete: 'off', enterkeyhint: 'send', maxlength: 1000, placeholder: 'Écrire ou dicter une phrase', 'aria-label': 'Texte à écrire sur le PC' });
    return [el('form', { class: 'saisie', onsubmit: (e) => {
      e.preventDefault();
      if (!saisie.value) return;
      if (!prete) { HP.message(raison || 'Le PC n’est pas prêt.'); return; }
      envoyer({ t: 'texte', s: saisie.value });
      saisie.value = '';
    } }, saisie, el('button', { type: 'submit', 'aria-label': 'Envoyer au PC' }, icone('envoyer'))), el('div', { class: 'touches' }, rangees())];
  };

  HP.manette = {
    souris: () => [etatDirect(), paveTactile()],
    clavier: () => { actifs.clear(); page = 'lettres'; return [etatDirect(), ...clavierPC()]; },
    envoyer, prete: () => prete,
  };
})();
