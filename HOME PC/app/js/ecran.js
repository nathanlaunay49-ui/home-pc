/* L'écran du PC sur l'appareil : images reçues l'une après l'autre, gestes envoyés par le canal de la souris.
   Un doigt : cliquer ou faire défiler. Deux doigts : agrandir et déplacer l'image. Appui long : clic droit, ou glisser. */
(() => {
  const { el, icone } = HP;
  const LARGEURS = [800, 1100, 1440, 1920];
  let prise = null, voulue = false, relance, garde, essais = 0, raison = '';
  let numero = 0, combien = 1, niveau = 2, lent = 0, vite = 0, envoiA = 0, recu = 0;
  let image = null, curseur = null, zoom = 1, cx = 0.5, cy = 0.5; /* cx, cy : point de l'image au centre */
  let toile, etatZone;

  /* ---------- Réception ---------- */
  const annoncer = (t) => { raison = t; if (etatZone) { etatZone.textContent = t; etatZone.hidden = !t; } };
  const demander = () => {
    if (!prise || prise.readyState !== 1) return;
    const points = (toile?.width || 800) * zoom;
    const largeur = Math.min(LARGEURS[niveau], Math.max(640, Math.ceil(points / 160) * 160));
    envoiA = performance.now();
    prise.send(JSON.stringify({ t: 'image', ecran: numero, largeur, qualite: niveau >= 2 ? 65 : 50 }));
  };
  /* Règle la finesse sur la vitesse du Wi-Fi et du PC. */
  const doser = (ms) => {
    if (ms > 260) { lent++; vite = 0; } else if (ms < 110) { vite++; lent = 0; } else lent = vite = 0;
    if (lent > 6 && niveau > 0) { niveau--; lent = 0; }
    if (vite > 90 && niveau < LARGEURS.length - 1) { niveau++; vite = 0; }
  };
  const connecter = () => {
    clearTimeout(relance);
    if (!voulue || prise || document.hidden) return;
    if (HP.connexion.etat !== 'relie') { annoncer(HP.connexion.etat === 'absent' ? 'Le PC ne répond pas. Nouvel essai…' : 'Reliez d’abord cet appareil au PC.'); return; }
    if (!image) annoncer('Connexion à l’écran…');
    const p = prise = new WebSocket(location.origin.replace(/^http/, 'ws') + '/api/ecran');
    p.binaryType = 'arraybuffer';
    let refus = '';
    const perdre = () => {
      if (prise !== p) return;
      prise = null;
      clearTimeout(garde);
      annoncer(refus || 'Image perdue. Nouvel essai…');
      if (!refus) relance = setTimeout(connecter, Math.min(5000, 500 * 2 ** essais++));
    };
    const vivant = () => { if (prise !== p) return; clearTimeout(garde); garde = setTimeout(() => { perdre(); p.close(); }, 10000); }; /* un réseau coupé ne prévient pas */
    vivant();
    p.onopen = () => { vivant(); p.send(JSON.stringify({ cle: HP.stockage.lire('cle', '') })); };
    p.onmessage = async (e) => {
      vivant();
      if (typeof e.data === 'string') {
        const m = JSON.parse(e.data);
        if (m.erreur) { refus = m.erreur; return; }
        if (m.pret) essais = 0;
        if (m.voile) annoncer('Windows cache cet écran : session verrouillée ou demande d’autorisation.');
        if (m.x != null) { curseur = [m.x, m.y]; dessiner(); if (raison) annoncer(''); }
        demander();
        return;
      }
      const v = new DataView(e.data);
      curseur = [v.getUint16(0), v.getUint16(2)];
      if (v.getUint8(4) !== combien) { combien = v.getUint8(4); outils(); }
      try {
        const neuve = await createImageBitmap(new Blob([new Uint8Array(e.data, 5)], { type: 'image/jpeg' }));
        if (prise !== p) { neuve.close(); return; }
        image?.close();
        image = neuve; recu++;
        if (raison) annoncer('');
        dessiner();
      } catch { /* image abîmée : la suivante arrive */ }
      doser(performance.now() - envoiA);
      demander();
    };
    p.onclose = perdre;
  };
  const couper = () => {
    voulue = false;
    clearTimeout(relance); clearTimeout(garde);
    const p = prise;
    prise = null; image?.close(); image = curseur = null;
    p?.close();
    plein(false);
  };

  /* ---------- Dessin ---------- */
  const cadre = () => {
    const k = Math.min(toile.width / image.width, toile.height / image.height) * zoom, l = image.width * k, h = image.height * k;
    /* L'image reste au centre si elle est plus petite que la zone, et ne peut pas sortir sinon. */
    const bord = (c, taille, dispo) => (taille <= dispo ? 0.5 : Math.min(1 - dispo / 2 / taille, Math.max(dispo / 2 / taille, c)));
    cx = bord(cx, l, toile.width); cy = bord(cy, h, toile.height);
    return { l, h, x: toile.width / 2 - cx * l, y: toile.height / 2 - cy * h };
  };
  const dessiner = () => {
    if (!toile?.isConnected || !image) return;
    const c = toile.getContext('2d'), f = cadre();
    c.clearRect(0, 0, toile.width, toile.height);
    c.imageSmoothingQuality = 'high';
    c.drawImage(image, f.x, f.y, f.l, f.h);
    if (curseur && curseur[0] !== 65535) {
      const t = Math.min(devicePixelRatio || 1, 3) * 1.1;
      c.save();
      c.translate(f.x + curseur[0] / 65534 * f.l, f.y + curseur[1] / 65534 * f.h);
      c.scale(t, t);
      c.beginPath();
      for (const [x, y] of [[0, 0], [0, 15], [3.6, 11.6], [6.2, 17.4], [8.6, 16.4], [6, 10.8], [10.8, 10.8]]) c.lineTo(x, y);
      c.closePath();
      c.fillStyle = '#fff'; c.strokeStyle = '#04122c'; c.lineWidth = 1.2; c.fill(); c.stroke();
      c.restore();
    }
  };
  const mesurer = () => {
    if (!toile?.isConnected) return;
    const d = Math.min(devicePixelRatio || 1, 3), l = Math.round(toile.clientWidth * d), h = Math.round(toile.clientHeight * d);
    if (l && h && (l !== toile.width || h !== toile.height)) { toile.width = l; toile.height = h; }
    dessiner();
  };
  const taille = new ResizeObserver(mesurer);

  /* ---------- Gestes ---------- */
  /* Point touché, de 0 à 1 sur l'écran du PC, ou null à côté de l'image. */
  const viser = (px, py) => {
    if (!image) return null;
    const r = toile.getBoundingClientRect(), f = cadre(), k = toile.width / r.width;
    const x = ((px - r.left) * k - f.x) / f.l, y = ((py - r.top) * k - f.y) / f.h;
    return x >= 0 && x <= 1 && y >= 0 && y <= 1 ? { x, y } : null;
  };
  const placer = (p) => HP.manette.envoyer({ t: 'placer', x: p.x, y: p.y, ecran: numero });
  const clic = (b, e = 'clic') => HP.manette.envoyer({ t: 'clic', b, e });
  const vibrer = () => navigator.vibrate?.(12);

  const gestes = () => {
    const doigts = new Map();
    let depart = null, mode = '', minuteur, avant = null, dx = 0, dy = 0, prevu = false, dernier = null, pince = null, fin = null;
    const vider = () => {
      prevu = false;
      const x = Math.trunc(dx), y = Math.trunc(dy);
      if (x || y) { HP.manette.envoyer({ t: 'defiler', x: -x, y }); dx -= x; dy -= y; }
      if (fin) { placer(fin); fin = null; }
    };
    const planifier = () => { if (!prevu) { prevu = true; requestAnimationFrame(vider); } };
    const ecart = () => {
      const [a, b] = [...doigts.values()];
      return { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 };
    };
    const poser = (e) => {
      e.preventDefault();
      if (document.activeElement?.id === 'ecrire-ecran') document.activeElement.blur();
      toile.setPointerCapture(e.pointerId);
      doigts.set(e.pointerId, [e.clientX, e.clientY]);
      clearTimeout(minuteur);
      if (doigts.size === 1) {
        depart = { x: e.clientX, y: e.clientY, t: e.timeStamp, p: viser(e.clientX, e.clientY) };
        avant = [e.clientX, e.clientY];
        mode = e.button === 2 ? 'droit' : 'attente';
        if (mode === 'attente') minuteur = setTimeout(() => { if (mode === 'attente' && depart.p) { mode = 'long'; vibrer(); } }, 480);
      } else if (doigts.size === 2) {
        if (mode === 'glisse') { vider(); clic('gauche', 'haut'); }
        mode = 'pince'; pince = ecart();
      }
    };
    const glisser = (e) => {
      if (!doigts.has(e.pointerId)) return;
      doigts.set(e.pointerId, [e.clientX, e.clientY]);
      if (mode === 'pince' && doigts.size === 2 && image) {
        const n = ecart(), p = viserLibre(n.x, n.y, pince);
        zoom = Math.min(6, Math.max(1, zoom * n.d / pince.d));
        /* Le point de l'image sous les doigts reste sous les doigts. */
        const r = toile.getBoundingClientRect(), k = toile.width / r.width, f = cadre();
        cx = p.x - ((n.x - r.left) * k - toile.width / 2) / f.l;
        cy = p.y - ((n.y - r.top) * k - toile.height / 2) / f.h;
        pince = n;
        dessiner();
        return;
      }
      if (!depart?.p) return;
      const loin = Math.hypot(e.clientX - depart.x, e.clientY - depart.y);
      if (mode === 'attente' && loin > 9) { clearTimeout(minuteur); mode = 'defile'; placer(depart.p); }
      if (mode === 'long' && loin > 9) { mode = 'glisse'; placer(depart.p); clic('gauche', 'bas'); }
      if (mode === 'defile') { dx += (e.clientX - avant[0]) * 4; dy += (e.clientY - avant[1]) * 4; planifier(); }
      if (mode === 'glisse') { const p = viser(e.clientX, e.clientY); if (p) { fin = p; planifier(); } }
      avant = [e.clientX, e.clientY];
    };
    /* Point de l'image sous le milieu des doigts au pas précédent. */
    const viserLibre = (x, y, p) => {
      const r = toile.getBoundingClientRect(), f = cadre(), k = toile.width / r.width;
      return { x: ((p.x - r.left) * k - f.x) / f.l, y: ((p.y - r.top) * k - f.y) / f.h };
    };
    const lever = (e) => {
      if (!doigts.delete(e.pointerId) || doigts.size) return;
      clearTimeout(minuteur);
      const annule = e.type !== 'pointerup', p = depart?.p;
      if (mode === 'glisse') { vider(); clic('gauche', 'haut'); }
      if (!annule && p && (mode === 'long' || mode === 'droit')) { placer(p); clic('droit'); }
      if (!annule && p && mode === 'attente') {
        /* Double-clic : le second appui vise exactement le même point que le premier. */
        const double = dernier && e.timeStamp - dernier.t < 400 && Math.hypot(e.clientX - dernier.x, e.clientY - dernier.y) < 28;
        placer(double ? dernier.p : p);
        clic('gauche');
        vibrer();
        dernier = double ? null : { t: e.timeStamp, x: e.clientX, y: e.clientY, p };
      }
      mode = '';
    };
    toile.addEventListener('pointerdown', poser);
    toile.addEventListener('pointermove', glisser);
    for (const t of ['pointerup', 'pointercancel']) toile.addEventListener(t, lever);
    toile.addEventListener('contextmenu', (e) => e.preventDefault());
    toile.addEventListener('wheel', (e) => { e.preventDefault(); const p = viser(e.clientX, e.clientY); if (p) { placer(p); HP.manette.envoyer({ t: 'defiler', y: -e.deltaY }); } }, { passive: false });
  };

  /* ---------- Affichage ---------- */
  const plein = (oui) => { document.body.classList.toggle('ecran-plein', oui); outils(); };
  let ecrit = false;
  const outils = () => {
    const z = document.querySelector('#outils-ecran');
    if (!z) return;
    const grand = document.body.classList.contains('ecran-plein');
    const b = (nom, ic, faire, actif) => el('button', { type: 'button', class: 'bouton discret', 'aria-pressed': actif == null ? null : String(actif), onclick: faire }, ic && icone(ic), nom);
    z.replaceChildren(...[
      b(grand ? 'Réduire' : 'Agrandir', grand ? 'fermer' : 'photo', () => plein(!grand)),
      b('Écrire', 'clavier', () => { ecrit = !ecrit; outils(); if (ecrit) HP.$('#ecrire-ecran').focus(); }, ecrit),
      combien > 1 && b(`Écran ${numero + 1} sur ${combien}`, 'ecran', () => { numero = (numero + 1) % combien; zoom = 1; outils(); }),
    ].filter(Boolean));
    document.querySelector('#clavier-ecran').hidden = !ecrit;
  };
  const clavier = () => {
    const saisie = el('input', { id: 'ecrire-ecran', autocomplete: 'off', enterkeyhint: 'send', maxlength: 1000, placeholder: 'Texte à écrire sur le PC', 'aria-label': 'Texte à écrire sur le PC' });
    const t = (nom, k) => el('button', { type: 'button', class: 'bouton discret', onclick: () => HP.manette.envoyer({ t: 'touche', k, m: [] }) }, nom);
    return el('div', { id: 'clavier-ecran', hidden: true },
      el('form', { class: 'saisie', onsubmit: (e) => {
        e.preventDefault();
        if (saisie.value && HP.manette.prete()) { HP.manette.envoyer({ t: 'texte', s: saisie.value }); saisie.value = ''; }
      } }, saisie, el('button', { type: 'submit', 'aria-label': 'Envoyer au PC' }, icone('envoyer'))),
      el('div', { class: 'ligne' }, t('Entrée', 'entree'), t('Effacer', 'effacer'), t('Échap', 'echap'), t('Tab', 'tab')));
  };
  const vue = () => {
    taille.disconnect();
    toile = el('canvas', { role: 'application', 'aria-label': 'Écran du PC' });
    etatZone = el('p', { class: 'voile', role: 'status' });
    zoom = 1; ecrit = false;
    gestes();
    taille.observe(toile);
    queueMicrotask(() => { outils(); annoncer(raison); });
    return [el('div', { id: 'ecran-pc' }, el('div', { class: 'moniteur' }, toile, etatZone), clavier(), el('div', { id: 'outils-ecran', class: 'ligne' })),
      el('details', { class: 'aide-ecran' }, el('summary', {}, 'Les gestes'),
        el('ul', {}, ['Un appui : clic. Deux appuis : double-clic.', 'Un doigt qui glisse : faire défiler.', 'Appui long : clic droit. Appui long puis glisser : déplacer ou sélectionner.', 'Deux doigts : agrandir et déplacer l’image.'].map((x) => el('li', {}, x))),
        el('p', {}, 'Le son reste sur le PC. Les films protégés, comme ceux de Netflix, peuvent apparaître en noir ici.'))];
  };

  const suivre = () => { if (HP.vues.courante() === 'ecran') { voulue = true; connecter(); } else if (voulue) couper(); };
  document.addEventListener('vue', suivre);
  document.addEventListener('connexion', () => { if (voulue) connecter(); });
  document.addEventListener('visibilitychange', () => {
    if (!voulue) return;
    if (document.hidden) { const p = prise; prise = null; clearTimeout(garde); p?.close(); } else connecter();
  });
  /* Téléphone couché : l'écran du PC prend toute la place. */
  matchMedia('(orientation: landscape) and (max-height: 500px)').addEventListener('change', (e) => { if (voulue) plein(e.matches); });

  HP.ecran = { vue, images: () => recu, cadre: () => ({ ...cadre(), zoom, l0: toile.width, k: toile.width / toile.clientWidth }) };
})();
