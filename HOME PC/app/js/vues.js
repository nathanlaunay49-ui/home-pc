/* La zone centrale : accueil, conversation et panneaux de la barre du bas. */
(() => {
  const { el, icone } = HP;
  const zone = () => HP.$('#vue');
  let courante = 'accueil';

  /* ---------- Accueil ---------- */
  const horloge = () => {
    const m = new Date();
    return [el('time', {}, m.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })),
      el('p', {}, m.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }))];
  };
  const accueil = () => {
    const h = HP.commandes.historique();
    const recents = h.filter((c) => ['ouvrir', 'lancer', 'scene'].includes(c.action) && HP.raccourcis.trouver(c.raccourci)).slice(0, 4);
    const recherches = h.filter((c) => c.action === 'rechercher').slice(0, 4);
    return [
      el('div', { class: 'horloge' }, horloge()),
      el('h2', { class: recents.length ? null : 'si-vide' }, 'Derniers raccourcis'),
      recents.length
        ? el('div', { class: 'recents' }, recents.map((c) => {
          const r = HP.raccourcis.trouver(c.raccourci);
          return el('button', { type: 'button', onclick: () => HP.commandes.ouvrir(r) }, HP.raccourcis.pastille(r), el('span', {}, r.nom));
        }))
        : el('p', { class: 'vide si-vide' }, 'Touchez une application : elle restera ici, à portée de main.'),
      el('h2', { class: recherches.length ? null : 'si-vide' }, 'Dernières recherches'),
      recherches.length
        ? el('ul', { class: 'recherches' }, recherches.map((c) => el('li', {}, el('button', { type: 'button', onclick: () => HP.commandes.rechercher(c.requete, c.moteur) },
          icone('recherche'), el('span', {}, c.requete), el('small', {}, HP.commandes.MOTEURS[c.moteur].nom)))))
        : el('p', { class: 'vide si-vide' }, 'Vos recherches s’afficheront ici pour les relancer d’un geste.'),
    ];
  };

  /* ---------- Conversation ---------- */
  const EXEMPLES = ['Ouvre YouTube', 'Recherche des films de science-fiction', 'Que sais-tu faire ?'];
  const bulles = () => (HP.ultron.fil.length
    ? HP.ultron.fil.map((m) => el('div', { class: 'bulle ' + m.qui }, el('p', {}, m.texte),
      m.lien && el('a', { href: m.lien, target: '_blank', rel: 'noopener' }, icone('externe'), 'Ouvrir sur cet appareil')))
    : [el('p', { class: 'vide' }, 'Touchez le micro et parlez, ou écrivez votre demande.'),
      el('div', { class: 'exemples' }, EXEMPLES.map((t) => el('button', { type: 'button', onclick: () => HP.ultron.demander(t) }, t)))]);
  const conversation = () => {
    const saisie = el('input', { id: 'saisie', autocomplete: 'off', enterkeyhint: 'send', placeholder: 'Écrire à SEVEN', 'aria-label': 'Écrire à SEVEN',
      onfocus: () => { HP.ecoute.abandonner(); if (!HP.ecoute.veille() && document.body.dataset.ultron === 'repos') HP.sphere.etat('ecoute'); },
      onblur: () => { if (document.body.dataset.ultron === 'ecoute' && !HP.ecoute.actif()) HP.sphere.etat('repos'); } });
    return [
      el('div', { class: 'fil', role: 'log' }, bulles()),
      el('form', { class: 'saisie', onsubmit: (e) => {
        e.preventDefault();
        const t = saisie.value.trim();
        if (t) { saisie.value = ''; HP.ultron.demander(t); }
      } }, saisie, el('button', { type: 'submit', 'aria-label': 'Envoyer' }, icone('envoyer'))),
    ];
  };
  document.addEventListener('fil', () => {
    const f = document.querySelector('.fil');
    if (f) { f.replaceChildren(...bulles()); f.scrollTop = f.scrollHeight; }
  });

  /* ---------- Souris et clavier : manette.js. Audio : medias.js. Écran : ecran.js ---------- */
  const { souris, clavier } = HP.manette;
  const audio = () => HP.medias.audio();
  const fichiers = () => HP.fichiers.vue();
  const ecran = () => HP.ecran.vue();
  const film = () => HP.film.vue();

  /* ---------- Plus ---------- */
  const alimentation = () => {
    const quand = el('select', { id: 'quand' }, [[0, 'Maintenant'], [15, 'Dans 15 minutes'], [30, 'Dans 30 minutes'], [45, 'Dans 45 minutes'], [60, 'Dans 1 heure'], [90, 'Dans 1 h 30'], [120, 'Dans 2 heures']]
      .map(([v, t]) => el('option', { value: v }, t)));
    const b = (nom, ic, commande) => el('button', { type: 'button', onclick: async () => { const r = await HP.commandes.energie(commande, Number(quand.value)); if (!r.envoyee) HP.message(r.raison); } }, icone(ic), nom);
    return [el('label', { class: 'rangee' }, el('span', {}, 'Quand'), quand),
      el('div', { class: 'tuiles' }, b('Veille', 'lune', 'veille'), b('Éteindre', 'marche', 'eteindre'), b('Redémarrer', 'defaut', 'redemarrer'))];
  };
  const rangee = (ic, nom, faire) => el('button', { type: 'button', class: 'rangee', onclick: faire }, icone(ic), el('span', {}, nom), icone('suite'));

  const plus = () => [
    el('h2', {}, 'Éteindre le PC'),
    ...alimentation(),
    el('p', { class: 'note' }, 'Vous aurez toujours quelques secondes pour annuler. Pour pouvoir rallumer le PC à distance, préférez la veille.'),
    el('label', { class: 'bascule' }, el('span', {}, 'Baisser le son en douceur avant la fin d’une minuterie'), el('input', { id: 'reg-doux', type: 'checkbox', role: 'switch', checked: HP.reglages.doux, onchange: (e) => HP.changerReglage('doux', e.target.checked) })),
    el('h2', {}, 'Sur le PC'),
    el('div', { class: 'rangees' },
      rangee('accueil', 'Afficher l’accueil', async () => { const r = await HP.commandes.accueil(); HP.message(r.envoyee ? 'L’accueil est affiché sur le PC.' : r.raison); }),
      rangee('dossier', 'Mes films et musiques', () => HP.vues.aller('fichiers')),
      rangee('marche', 'Allumer à distance', HP.allumage.regler)),
    el('h2', {}, 'Application'),
    el('div', { class: 'rangees' },
      rangee('ajouter', 'Ajouter un raccourci', () => HP.editeur.raccourci()),
      rangee('ajouter', 'Créer une scène', () => HP.editeur.raccourci({ type: 'scene' })),
      rangee('reglages', 'Réglages', () => HP.editeur.reglages()),
      document.fullscreenEnabled && rangee('plein', 'Plein écran', () => {
        const p = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
        p.catch(() => HP.message('Ce navigateur refuse le plein écran.'));
      })),
    el('h2', {}, 'États de SEVEN'),
    el('div', { class: 'etats' }, Object.entries(HP.sphere.ETATS).map(([cle, e]) => el('button', { type: 'button', 'data-etat': cle, onclick: () => {
      if (!document.querySelector('#ultron').offsetHeight) HP.vues.aller('accueil'); /* sur téléphone, la sphère est sur l'accueil */
      HP.ultron.montrer(cle);
    } }, e.nom))),
  ];

  const VUES = { accueil, conversation, souris, clavier, audio, film, ecran, plus, fichiers };
  const dessiner = () => zone().replaceChildren(...VUES[courante]().filter(Boolean));

  HP.vues = {
    courante: () => courante,
    aller(vue) {
      if (vue !== courante && document.body.dataset.ultron === 'ecoute' && !HP.ecoute.actif()) HP.sphere.etat('repos');
      courante = vue;
      document.body.dataset.vue = vue;
      dessiner();
      document.querySelector('main').scrollTop = 0;
      zone().scrollTop = 0;
      document.dispatchEvent(new Event('vue'));
    },
  };
  for (const e of ['commande', 'raccourcis', 'historique']) {
    document.addEventListener(e, () => { if (courante === 'accueil') dessiner(); });
  }
  setInterval(() => document.querySelector('.horloge')?.replaceChildren(...horloge()), 5000);
})();
