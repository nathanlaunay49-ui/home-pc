/* Démarrage : relie les boutons de l'écran aux fonctions. */
(() => {
  const { $, el, icone } = HP;

  /* ---------- Colonne des applications ---------- */
  const dessinerApps = () => $('#apps').replaceChildren(
    ...HP.raccourcis.tous().map((r) => {
      let minuteur, long = false;
      const annuler = () => clearTimeout(minuteur);
      return el('button', { type: 'button', class: 'app', style: '--c:' + (/^#[0-9a-f]{6}$/i.test(r.couleur) ? r.couleur : '#1478ff'),
        onpointerdown: () => { long = false; minuteur = setTimeout(() => { long = true; HP.editeur.raccourci(r); }, 600); },
        onpointerup: annuler, onpointerleave: annuler, onpointercancel: annuler,
        oncontextmenu: (e) => { e.preventDefault(); annuler(); if (!long) { long = true; HP.editeur.raccourci(r); } },
        onclick: () => { if (!long) HP.commandes.ouvrir(r); long = false; } },
      HP.raccourcis.pastille(r), el('span', {}, r.nom));
    }),
    el('button', { type: 'button', class: 'app nouvelle', 'aria-label': 'Ajouter une application', onclick: () => HP.editeur.raccourci() },
      el('span', { class: 'pastille' }, icone('ajouter')), el('span', {}, 'Ajouter')),
  );
  document.addEventListener('raccourcis', dessinerApps);

  /* ---------- Barre du bas ---------- */
  /* Chaque onglet réunit une ou plusieurs pages ; il rouvre la dernière utilisée. */
  const ONGLETS = {
    accueil: { nom: 'Accueil', pages: { accueil: 'Accueil' } },
    controle: { nom: 'Contrôle', pages: { souris: 'Souris', clavier: 'Clavier', ecran: 'Écran' } },
    lecteur: { nom: 'Lecteur', pages: { audio: 'En cours', film: 'Film', fichiers: 'Mes fichiers' } },
    plus: { nom: 'Plus', pages: { plus: 'Plus' } },
  };
  const dernieres = HP.stockage.lire('pages', {}) || {};
  const ouvrirOnglet = (cle) => {
    const pages = Object.keys(ONGLETS[cle].pages);
    if (!pages.includes(HP.vues.courante())) HP.vues.aller(pages.includes(dernieres[cle]) ? dernieres[cle] : pages[0]);
  };
  const boutons = Object.entries(ONGLETS).map(([cle, o]) =>
    el('button', { type: 'button', 'data-onglet': cle, onclick: () => ouvrirOnglet(cle) }, icone(cle), el('span', {}, o.nom)));
  /* Le micro est au milieu de la barre, sous le pouce. En paysage, c'est celui du haut qui sert. */
  boutons.splice(2, 0, el('button', { type: 'button', class: 'micro', 'aria-label': 'Parler à SEVEN', 'aria-pressed': 'false' }));
  $('#barre').append(...boutons);
  document.addEventListener('vue', () => {
    const vue = HP.vues.courante(), [cle, onglet] = Object.entries(ONGLETS).find(([, o]) => vue in o.pages) || [];
    for (const b of $('#barre').children) if (b.dataset.onglet) b.toggleAttribute('aria-current', b.dataset.onglet === cle);
    const pages = onglet ? Object.entries(onglet.pages) : [];
    if (pages.length > 1 && dernieres[cle] !== vue) { dernieres[cle] = vue; HP.stockage.ecrire('pages', dernieres); }
    $('#onglets').hidden = pages.length < 2;
    $('#onglets').replaceChildren(...(pages.length < 2 ? [] : pages.map(([p, nom]) => el('button', { type: 'button', 'aria-current': p === vue && 'page', onclick: () => HP.vues.aller(p) }, nom))));
    fermerCommande();
  });

  /* ---------- Barre supérieure ---------- */
  $('#valider').append(icone('recherche'));
  for (const b of document.querySelectorAll('.micro')) b.append(icone('micro'));
  $('#reglages').append(icone('reglages'));
  $('#reglages').onclick = HP.editeur.reglages;
  $('#connexion').onclick = () => (HP.connexion.etat === 'relie' || HP.connexion.horsLigne() ? HP.editeur.reglages() : HP.editeur.liaison());

  const dessinerMoteur = () => {
    const m = HP.reglages.moteur, b = $('#moteur');
    b.innerHTML = HP.bibliotheque[m].svg;
    b.dataset.moteur = m;
    b.title = 'Recherche ' + HP.commandes.MOTEURS[m].nom;
    $('#requete').placeholder = 'Rechercher';
  };
  $('#moteur').onclick = () => { HP.changerReglage('moteur', HP.reglages.moteur === 'google' ? 'youtube' : 'google'); dessinerMoteur(); };
  document.addEventListener('moteur', dessinerMoteur);

  $('#recherche').onsubmit = (e) => {
    e.preventDefault();
    const q = $('#requete').value.trim();
    if (!q) { $('#requete').focus(); return; }
    $('#requete').value = '';
    $('#requete').blur();
    HP.commandes.rechercher(q);
  };

  const dessinerConnexion = () => {
    const nom = { test: 'Test…', relie: 'Relié', arelier: 'À relier', absent: HP.connexion.horsLigne() ? 'Hors ligne' : 'Non relié' }[HP.connexion.etat];
    $('#connexion').dataset.etat = HP.connexion.etat;
    $('#connexion span').textContent = nom;
    $('#connexion').setAttribute('aria-label', 'Connexion : ' + nom);
  };
  document.addEventListener('connexion', dessinerConnexion);

  /* ---------- SEVEN ---------- */
  const converser = () => {
    if (HP.vues.courante() !== 'conversation') HP.vues.aller('conversation');
    $('#saisie').focus();
  };
  $('#sphere').onclick = () => (HP.vues.courante() === 'conversation' ? HP.vues.aller('accueil') : converser());
  $('#ecrire').onclick = converser;
  for (const b of document.querySelectorAll('.micro')) b.onclick = () => {
    if (!HP.ecoute.actif()) document.activeElement?.blur();
    HP.ecoute.basculer();
  };
  $('#mains-libres').onclick = () => HP.ecoute.changerVeille();
  document.addEventListener('micro', () => {
    const actif = HP.ecoute.actif();
    for (const b of document.querySelectorAll('.micro')) {
      b.setAttribute('aria-pressed', actif);
      b.setAttribute('aria-label', actif ? 'Terminer la phrase' : 'Parler à SEVEN');
    }
    nommerMicro();
    nommerEtat();
    if (actif && !['accueil', 'conversation'].includes(HP.vues.courante())) HP.vues.aller('conversation');
  });
  document.addEventListener('resultat', (e) => HP.sphere.eclat(e.detail));
  const nommerEtat = () => { $('#etat').textContent = HP.ecoute.actif() ? 'Je vous écoute' : HP.ecoute.etatVeille() === 'appui' ? 'Touchez l’écran une fois pour que je vous écoute' : HP.ecoute.veille() && document.body.dataset.ultron === 'repos' ? 'Dites « SEVEN »' : HP.sphere.nomEtat(); };
  const nommerMicro = () => {
    const e = HP.ecoute.etatVeille();
    $('#mains-libres').textContent = { coupee: 'Micro coupé', impossible: 'Activer l’écoute', appui: 'Activer l’écoute' }[e] || 'Micro activé';
    $('#mains-libres').setAttribute('aria-pressed', !['coupee', 'impossible', 'appui'].includes(e));
  };
  document.addEventListener('etat-ultron', nommerEtat);
  document.addEventListener('connexion', () => { nommerEtat(); nommerMicro(); });
  /* Hors de la conversation, la phrase entendue et la réponse s'affichent sous la sphère. */
  document.addEventListener('fil', () => { const m = HP.ultron.fil.at(-1); $('#entendu').textContent = m ? m.texte : ''; });

  /* ---------- Résultat d'une commande ---------- */
  const fermerCommande = () => { $('#commande').hidden = true; };
  let eclat, disparait;
  document.addEventListener('commande', ({ detail: c }) => {
    if (HP.vues.courante() === 'conversation') return; /* la réponse est déjà dans la conversation */
    if (document.body.dataset.ultron === 'repos') {
      HP.sphere.etat('execution');
      clearTimeout(eclat);
      eclat = setTimeout(() => { if (document.body.dataset.ultron === 'execution') HP.sphere.etat('repos'); }, 1100);
    }
    $('#commande').replaceChildren(...[
      el('div', {}, el('strong', {}, { lancer: 'Lancer ' + c.titre, ouvrir: 'Ouvrir ' + c.titre, lire: c.titre, scene: c.titre, tele: c.titre }[c.action] || `Rechercher «\u00a0${c.titre}\u00a0»`),
        el('p', {}, c.envoyee ? (c.action === 'scene' ? 'Scène lancée sur ' : 'Ouvert sur ') + (c.action === 'tele' ? c.tele : HP.connexion.pc) + '.' : c.raison)),
      !c.envoyee && c.lien && el('a', { class: 'bouton discret', href: c.lien, target: '_blank', rel: 'noopener', onclick: () => setTimeout(fermerCommande, 300) }, 'Ouvrir ici', icone('externe')),
      !c.envoyee && HP.connexion.horsLigne() && el('button', { type: 'button', class: 'bouton plein', onclick: () => { fermerCommande(); HP.allumage.lancer(); } }, 'Allumer le PC'),
      !c.envoyee && HP.connexion.etat !== 'relie' && !HP.connexion.horsLigne() && el('button', { type: 'button', class: 'bouton plein', onclick: () => { fermerCommande(); HP.editeur.liaison(); } }, 'Relier'),
      el('button', { type: 'button', class: 'rond', 'aria-label': 'Fermer', onclick: fermerCommande }, icone('fermer'))].filter(Boolean));
    $('#commande').hidden = false;
    clearTimeout(disparait);
    if (c.envoyee) disparait = setTimeout(fermerCommande, 3000);
  });

  /* ---------- Arrêt prévu : compte à rebours et annulation ---------- */
  const compter = () => {
    const e = HP.connexion.extinction, reste = e ? Math.round((e.fin - Date.now()) / 1000) : -1;
    $('#extinction').hidden = reste < 0;
    document.body.classList.toggle('arret-prevu', reste >= 0);
    if (reste < 0) return;
    const quoi = { veille: 'Mise en veille du PC', eteindre: 'Arrêt du PC', redemarrer: 'Redémarrage du PC' }[e.commande];
    const temps = reste >= 3600 ? `${Math.floor(reste / 3600)} h ${String(Math.floor(reste / 60) % 60).padStart(2, '0')}` : reste >= 60 ? `${Math.floor(reste / 60)} min ${String(reste % 60).padStart(2, '0')}` : reste + ' s';
    $('#extinction span').textContent = `${quoi} dans ${temps}`;
  };
  $('#extinction button').onclick = async () => { const r = await HP.commandes.energie('annuler'); HP.message(r.envoyee ? 'Annulé.' : r.raison); };
  document.addEventListener('extinction', compter);
  setInterval(compter, 1000);

  /* ---------- Fenêtre : fermer en touchant à côté ---------- */
  $('#fenetre').addEventListener('click', (e) => { if (e.target === e.currentTarget && !e.currentTarget.querySelector('form')) e.currentTarget.close(); });
  $('#fenetre').addEventListener('close', () => document.body.append($('#message')));

  /* Les messages du bas se posent juste au-dessus de la barre, quelle que soit sa hauteur. */
  new ResizeObserver(() => document.documentElement.style.setProperty('--pied', document.querySelector('footer').offsetHeight + 'px')).observe(document.querySelector('footer'));

  /* ---------- Clavier du téléphone : garder la saisie visible (surtout sur iOS) ---------- */
  const vv = window.visualViewport;
  if (vv) {
    const ajuster = () => {
      const ouvert = vv.scale < 1.05 && window.innerHeight - vv.height > 120;
      document.documentElement.style.setProperty('--hauteur', ouvert ? vv.height + 'px' : '100dvh');
      document.body.classList.toggle('clavier-ouvert', ouvert);
      if (ouvert) window.scrollTo(0, 0);
    };
    vv.addEventListener('resize', ajuster);
  }

  dessinerApps(); dessinerMoteur(); dessinerConnexion(); nommerMicro();
  HP.sphere.demarrer($('#sphere canvas'));
  HP.vues.aller('accueil');
  /* Arrivée par le QR code : l'adresse se termine par #lier=code. */
  const arrivee = async () => {
    const code = (location.hash.match(/^#lier=([\w-]+)$/) || [])[1];
    if (code) history.replaceState(null, '', location.pathname);
    const deja = await HP.connexion.tester() === 'relie';
    if (!code) return;
    if (deja) { HP.connexion.accueillir(); return; }
    try {
      const nom = await HP.connexion.relier(code);
      HP.connexion.accueillir();
      HP.message(`Relié à ${nom}. Touchez une application pour l’ouvrir sur le PC.`);
    } catch (e) { HP.editeur.liaison(); HP.message(e.message); }
  };
  arrivee();
  addEventListener('hashchange', arrivee);
  /* Un PC qui se rallume est retrouvé vite ; relié, on regarde moins souvent. */
  const surveiller = () => setTimeout(async () => { if (!document.hidden) await HP.connexion.tester(); surveiller(); },
    HP.connexion.local ? 2000 : HP.connexion.etat === 'absent' ? 5000 : 15000);
  surveiller();
  if (HP.connexion.local) addEventListener('focus', () => HP.connexion.tester()); /* ramené devant à la demande du téléphone */
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { HP.ecoute.abandonner(); HP.ecoute.arreterVeille(); HP.voix.taire(); } else HP.connexion.tester();
  });
})();
