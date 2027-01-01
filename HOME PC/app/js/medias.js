/* Page Lecteur et commande rapide au-dessus de la barre : lecture et volume du PC. */
(() => {
  const { el, icone } = HP;
  let etat = null, recuA = 0, geste = 0, demande = 0;

  const envoyer = async (c) => {
    if (navigator.vibrate) navigator.vibrate(12);
    const r = await HP.commandes.medias(c);
    if (!r.envoyee) HP.message(r.raison);
  };
  const lecture = (commande) => envoyer({ action: 'lecture', commande });

  const actualiser = async (bientot) => {
    if (HP.connexion.etat !== 'relie') { if (etat) { etat = null; dessiner(); } return; }
    if (bientot) await new Promise((r) => setTimeout(r, 350)); /* le lecteur met un instant à réagir */
    const moi = ++demande;
    try {
      const recu = await HP.connexion.appeler('api/medias');
      if (moi !== demande) return;
      const utile = (e) => JSON.stringify(e, (cle, v) => (cle === 'position' ? undefined : v)); /* la position avance tout le temps */
      const change = utile(recu) !== utile(etat);
      etat = recu; recuA = Date.now();
      if (change) dessiner();
      document.dispatchEvent(new Event('medias'));
    } catch { /* le voyant de connexion signale déjà la coupure */ }
  };

  const video = (nom, ic, commande) => el('button', { type: 'button', onclick: async () => {
    if (navigator.vibrate) navigator.vibrate(12);
    const r = await HP.commandes.video(commande);
    if (!r.envoyee) HP.message(r.raison); else if (r.secondes > 10) HP.message(`${r.lecteur} avance de ${r.secondes} secondes.`);
  } }, icone(ic), el('span', {}, nom));

  const contenu = () => {
    const l = etat && etat.lecteur, relie = HP.connexion.etat === 'relie';
    const titre = !relie ? 'Reliez cet appareil au PC' : l ? l.titre || 'Lecture en cours' : etat && etat.suivi ? 'Aucune lecture en cours' : 'Commandes du PC';
    const sous = HP.connexion.horsLigne() ? 'Le PC ne répond pas.' : !relie ? 'Touchez le voyant en haut de l’écran.' : l ? l.artiste || (l.joue ? 'En lecture' : 'En pause')
      : etat && etat.suivi ? 'Lancez une vidéo ou une musique sur le PC.' : 'Lecture, pause et volume.';
    const b = (nom, ic, action, classe) => el('button', { type: 'button', class: classe, 'aria-label': nom, onclick: action }, icone(ic));
    const muet = Boolean(etat && etat.muet), niveau = etat ? etat.volume : null;
    const valeur = (v) => (muet ? 'Son coupé' : 'Volume : ' + v + ' %');
    const affiche = el('p', { class: 'niveau' }, niveau == null ? 'Volume' : valeur(niveau));
    return [
      el('div', { class: 'titre' }, el('strong', {}, titre), el('span', {}, sous)),
      el('div', { class: 'transport' }, b('Précédent', 'precedent', () => lecture('precedent')),
        b(l && l.joue ? 'Pause' : 'Lecture', l && l.joue ? 'pause' : l ? 'lecture' : 'lecturepause', () => lecture(l ? (l.joue ? 'pause' : 'lecture') : 'basculer'), 'principal'),
        b('Suivant', 'suivant', () => lecture('suivant'))),
      el('div', { class: 'volume' },
        el('button', { type: 'button', 'aria-label': 'Couper le son', 'aria-pressed': String(muet), onclick: () => envoyer({ action: 'volume', muet: !muet }) }, icone('muet')),
        b('Baisser le volume', 'moins', () => envoyer({ action: 'volume', pas: -5 })),
        niveau != null && el('input', { id: 'niveau', type: 'range', min: 0, max: 100, value: niveau, 'aria-label': 'Volume du PC',
          oninput: (e) => { geste = Date.now(); affiche.textContent = 'Volume : ' + e.target.value + ' %'; regler(Number(e.target.value)); },
          onchange: () => { geste = 0; } }),
        b('Monter le volume', 'audio', () => envoyer({ action: 'volume', pas: 5 }))),
      affiche,
      relie && el('div', { class: 'video' }, video('Reculer', 'recul', 'reculer'), video('Avancer', 'avance', 'avancer'), video('Sous-titres', 'soustitres', 'sous_titres'), video('Plein écran', 'plein', 'plein_ecran')),
    ];
  };

  /* Pendant qu'on glisse le curseur : une demande à la fois, la dernière valeur gagne. */
  let voulu = null, enRoute = false;
  const regler = async (v) => {
    voulu = v;
    if (enRoute) return;
    enRoute = true;
    while (voulu != null) {
      const x = voulu;
      voulu = null;
      const r = await HP.commandes.medias({ action: 'volume', niveau: x });
      if (!r.envoyee) { HP.message(r.raison); voulu = null; }
    }
    enRoute = false;
  };

  /* Commande rapide : titre, pause et volume sous le pouce, sur toutes les pages où ils servent. */
  const AVEC_RAPIDE = ['accueil', 'souris', 'clavier', 'ecran', 'fichiers'];
  /* Les boutons restent en place, seuls les textes changent : des appuis rapprochés sur le volume comptent tous. */
  const nomRapide = el('strong'), sonRapide = el('small'), touche = (nom, ic, action, classe = '') => el('button', { type: 'button', class: 'rond ' + classe, 'aria-label': nom, onclick: action }, ic && icone(ic));
  const jouer = touche('Lecture ou pause', null, () => { const l = etat && etat.lecteur; lecture(l ? (l.joue ? 'pause' : 'lecture') : 'basculer'); }, 'principal');
  HP.$('#en-cours').append(el('button', { type: 'button', class: 'titre-rapide', onclick: () => HP.vues.aller('audio') }, nomRapide, sonRapide),
    touche('Baisser le volume', 'moinsfin', () => envoyer({ action: 'volume', pas: -5 })), touche('Monter le volume', 'ajouter', () => envoyer({ action: 'volume', pas: 5 })), jouer);
  const rapide = () => {
    const l = etat && etat.lecteur, montre = !!etat && AVEC_RAPIDE.includes(HP.vues.courante());
    HP.$('#en-cours').hidden = !montre;
    if (!montre) return;
    nomRapide.textContent = l ? l.titre || 'Lecture sur le PC' : 'Son du PC';
    sonRapide.textContent = etat.muet ? 'Son coupé' : etat.volume != null ? `Volume ${etat.volume} %` : l && l.joue ? 'En lecture' : 'En pause';
    const ic = l ? (l.joue ? 'pause' : 'lecture') : 'lecturepause';
    if (jouer.dataset.ic === ic) return;
    jouer.dataset.ic = ic;
    jouer.setAttribute('aria-label', { pause: 'Pause', lecture: 'Lecture', lecturepause: 'Lecture ou pause' }[ic]);
    jouer.replaceChildren(icone(ic));
  };

  const dessiner = () => {
    const z = document.querySelector('.lecteur');
    if (z && Date.now() - geste > 1500) z.replaceChildren(...contenu().filter(Boolean));
    rapide();
  };

  let pas = 0;
  const boucle = (regulier) => {
    const vue = HP.vues.courante();
    if (document.hidden || (!['audio', 'film'].includes(vue) && !AVEC_RAPIDE.includes(vue))) return;
    /* Hors de la page Lecteur, sans lecture en cours, une demande sur quatre suffit : le Wi-Fi du téléphone se repose. */
    if (regulier === true && !['audio', 'film'].includes(vue) && !etat?.lecteur && ++pas % 4) return;
    actualiser();
  };
  setInterval(() => boucle(true), 2500);
  document.addEventListener('vue', () => { rapide(); boucle(); });
  document.addEventListener('connexion', () => { if (HP.connexion.etat === 'relie') boucle(); else { etat = null; dessiner(); document.dispatchEvent(new Event('medias')); } });

  HP.medias = { audio: () => [el('div', { class: 'lecteur' }, contenu())], actualiser, regler, etat: () => etat,
    /* Sans attendre la réponse du PC : deux appuis rapprochés font bien pause, puis lecture. */
    supposer(joue) { const p = HP.medias.position(); if (!etat?.lecteur) return; etat = { ...etat, lecteur: { ...etat.lecteur, joue, ...(p != null && { position: p }) } }; recuA = Date.now(); document.dispatchEvent(new Event('medias')); },
    /* Secondes écoulées dans la vidéo, ou null si le lecteur ne les donne pas. */
    position() { const l = etat?.lecteur; return l?.duree ? Math.min(l.duree, l.position + (l.joue ? (Date.now() - recuA) / 1000 : 0)) : null; } };
})();
