/* Les fenêtres : formulaire d'un raccourci et réglages. */
(() => {
  const { el, icone } = HP;
  const fenetre = () => HP.$('#fenetre');

  const ouvrir = (titre, ...contenu) => {
    const f = fenetre();
    document.body.append(HP.$('#message')); /* sinon il serait effacé avec l'ancien contenu */
    f.replaceChildren(
      el('div', { class: 'tete' }, el('h2', { id: 'titre-fenetre' }, titre),
        el('button', { type: 'button', class: 'rond', 'aria-label': 'Fermer', onclick: () => f.close() }, icone('fermer'))),
      el('div', { class: 'corps' }, ...contenu),
    );
    if (!f.open) f.showModal();
    f.querySelector('.corps').scrollTop = 0;
  };
  const champ = (nom, controle, aide) => el('label', { class: 'champ' }, el('span', {}, nom), controle, aide && el('small', {}, aide));
  const choix = (nom, options, valeur, change) => el('div', { class: 'segments', role: 'radiogroup' },
    Object.entries(options).map(([v, texte]) => el('label', {},
      el('input', { type: 'radio', name: nom, value: v, checked: v === valeur, onchange: () => change(v) }), el('span', {}, texte))));

  /* Réduit une photo à 192 pixels pour qu'elle tienne dans la sauvegarde. */
  const reduire = (fichier) => new Promise((ok, non) => {
    const url = URL.createObjectURL(fichier), img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas'), n = 192, k = Math.max(n / img.width, n / img.height);
      c.width = c.height = n;
      c.getContext('2d').drawImage(img, (n - img.width * k) / 2, (n - img.height * k) / 2, img.width * k, img.height * k);
      URL.revokeObjectURL(url);
      ok(c.toDataURL('image/webp', 0.85));
    };
    img.onerror = () => { URL.revokeObjectURL(url); non(new Error('image illisible')); };
    img.src = url;
  });

  /* Scènes toutes prêtes. Les raccourcis absents de la liste sont simplement ignorés. */
  const SCENES = {
    'Soirée film': { icone: 'films', ouvrir: ['netflix'], volume: 60, pause: true, fin: null },
    'Ambiance musique': { icone: 'musique', ouvrir: ['spotify'], volume: 35, pause: false, fin: null },
    'Bonne nuit': { icone: 'lune', ouvrir: [], volume: null, pause: true, fin: { commande: 'eteindre', minutes: 15 } },
  };
  const modeleScene = (nom) => ({ type: 'scene', nom, ...SCENES[nom], couleur: HP.bibliotheque[SCENES[nom].icone].couleur, ouvrir: SCENES[nom].ouvrir.filter(HP.raccourcis.trouver) });
  const dansCombien = (m) => (m < 60 ? `dans ${m} min` : `dans ${Math.floor(m / 60)} h${m % 60 ? ' ' + (m % 60) : ''}`);
  const resumeScene = (r) => [...r.ouvrir.map((i) => HP.raccourcis.trouver(i)?.nom).filter(Boolean), r.pause && 'pause', r.volume != null && `volume ${r.volume} %`,
    r.fin && `${r.fin.commande === 'veille' ? 'veille' : 'arrêt'} ${dansCombien(r.fin.minutes)}`].filter(Boolean).join(', ');

  /* Avec un identifiant : modification. Sans : nouveau raccourci, éventuellement prérempli. */
  const raccourci = (depart, apres) => {
    const existant = depart?.id ? depart : null;
    const b = { type: 'site', icone: 'globe', couleur: '#1478ff', moteur: 'google', nom: '', url: '', requete: '', ouvrir: [], volume: null, pause: false, fin: null, ...(depart?.type === 'scene' && { icone: 'scene', couleur: HP.bibliotheque.scene.couleur }), ...depart };
    const nom = el('input', { id: 'r-nom', maxlength: 24, value: b.nom, placeholder: 'Exemple : Arte', autocomplete: 'off' });
    const url = el('input', { id: 'r-url', value: b.url || '', placeholder: 'www.arte.tv', inputmode: 'url', autocapitalize: 'none', autocomplete: 'off', spellcheck: 'false' });
    const requete = el('input', { id: 'r-requete', value: b.requete || '', placeholder: 'Exemple : documentaires sur l’espace', autocomplete: 'off' });
    const couleur = el('input', { id: 'r-couleur', type: 'color', value: b.couleur, 'aria-label': 'Couleur de fond', oninput: () => { b.couleur = couleur.value; apercu(); } });
    const erreur = el('p', { class: 'erreur', role: 'alert' });
    const zoneApercu = el('div', { class: 'apercu' });
    const apercu = () => zoneApercu.replaceChildren(HP.raccourcis.pastille(b), el('strong', {}, nom.value || (b.type === 'scene' ? 'Nouvelle scène' : 'Nouveau raccourci')));
    nom.addEventListener('input', apercu);

    const grille = el('div', { class: 'grille-icones' });
    const dessinerGrille = () => grille.replaceChildren(...Object.entries(HP.bibliotheque).map(([cle, i]) => {
      const bouton = el('button', { type: 'button', 'aria-label': i.nom, 'aria-pressed': String(!b.image && b.icone === cle), onclick: () => {
        b.icone = cle; b.couleur = i.couleur; delete b.image; couleur.value = i.couleur; dessinerGrille(); apercu();
      } });
      bouton.append(HP.raccourcis.pastille({ icone: cle, couleur: i.couleur }));
      return bouton;
    }));
    const photo = el('input', { type: 'file', id: 'r-photo', accept: 'image/*', onchange: async () => {
      if (!photo.files[0]) return;
      try { b.image = await reduire(photo.files[0]); dessinerGrille(); apercu(); } catch { erreur.textContent = 'Cette image ne peut pas être lue. Essayez un fichier JPG ou PNG.'; }
    } });

    const siSite = champ('Adresse Internet', url);
    const siRecherche = el('div', { class: 'groupe' }, champ('Mots recherchés', requete),
      el('div', { class: 'champ' }, el('span', {}, 'Moteur'), choix('r-moteur', { google: 'Google', youtube: 'YouTube' }, b.moteur, (v) => { b.moteur = v; })));
    /* Logiciel : la liste vient du PC, on ne peut qu'y choisir. */
    const filtre = el('input', { id: 'r-filtre', placeholder: 'Filtrer : VLC, Steam…', autocomplete: 'off', oninput: () => dessinerLogiciels() });
    const lignes = el('div', { class: 'logiciels', role: 'listbox', 'aria-label': 'Logiciels du PC' });
    const siLogiciel = el('div', { class: 'groupe' }, champ('Logiciel du PC', filtre), lignes);
    let demande = 0;
    const choisir = async (l) => {
      const ancien = HP.connexion.logiciels.find((x) => x.id === b.logiciel);
      if (!nom.value.trim() || nom.value === ancien?.nom.slice(0, 24)) nom.value = l.nom.slice(0, 24).trim();
      b.logiciel = l.id; erreur.textContent = ''; dessinerLogiciels(); apercu();
      const moi = ++demande;
      const r = await HP.connexion.appeler('api/logiciels/icone', { logiciel: l.id }, 12000).catch(() => null);
      if (r?.image && moi === demande) { b.image = r.image; b.couleur = couleur.value = '#0c234f'; dessinerGrille(); apercu(); }
    };
    const dessinerLogiciels = () => {
      const cherche = HP.normaliser(filtre.value);
      const vus = HP.connexion.logiciels.filter((l) => HP.normaliser(l.nom).includes(cherche));
      lignes.replaceChildren(...(vus.length ? vus.map((l) => el('button', { type: 'button', role: 'option', 'aria-selected': String(l.id === b.logiciel), onclick: () => choisir(l) },
        l.nom, l.source !== 'PC' && el('small', {}, l.source))) : [el('p', { class: 'note' }, HP.connexion.logiciels.length ? 'Aucun logiciel ne porte ce nom.' : 'Aucun logiciel reçu du PC.')]));
    };
    const chargerLogiciels = async () => {
      dessinerLogiciels();
      if (HP.connexion.etat !== 'relie') { lignes.replaceChildren(el('p', { class: 'note' }, 'Reliez d’abord cet appareil au PC pour voir ses logiciels.')); return; }
      if (!HP.connexion.logiciels.length) lignes.replaceChildren(el('p', { class: 'note' }, 'Le PC prépare la liste…'));
      try { await HP.connexion.lireLogiciels(true); dessinerLogiciels(); } catch (e) { lignes.replaceChildren(el('p', { class: 'erreur' }, e.message)); }
    };
    /* Scène : des cases à cocher, rien à écrire. */
    const zoneScene = el('div', { class: 'groupe' });
    const dessinerScene = () => {
      const cibles = HP.raccourcis.tous().filter((r) => r.type !== 'scene');
      const cocher = (texte, coche, change) => el('label', { class: 'bascule' }, el('span', {}, texte), el('input', { type: 'checkbox', role: 'switch', checked: coche, onchange: (e) => change(e.target.checked) }));
      const niveau = el('output', {}, (b.volume ?? 50) + ' %');
      const fins = { '': 'Laisser le PC allumé', veille: 'Mettre en veille', eteindre: 'Éteindre' }, durees = [...new Set([1, 15, 30, 60, 90, 120, 180, ...(b.fin ? [b.fin.minutes] : [])])].sort((x, y) => x - y);
      zoneScene.replaceChildren(...[
        !existant && el('div', { class: 'etats' }, Object.keys(SCENES).map((m) => el('button', { type: 'button', 'aria-pressed': String(nom.value === m), onclick: () => {
          delete b.image; Object.assign(b, modeleScene(m)); nom.value = m; couleur.value = b.couleur; dessinerScene(); dessinerGrille(); apercu();
        } }, m))),
        el('div', { class: 'champ' }, el('span', {}, 'Ouvrir, dans cet ordre'), el('div', { class: 'etats' }, cibles.map((r) => {
          const rang = b.ouvrir.indexOf(r.id);
          return el('button', { type: 'button', 'aria-pressed': String(rang >= 0), onclick: () => {
            if (rang >= 0) b.ouvrir = b.ouvrir.filter((i) => i !== r.id); else if (b.ouvrir.length < 5) b.ouvrir = [...b.ouvrir, r.id]; else { erreur.textContent = 'Cinq ouvertures au maximum.'; return; }
            dessinerScene();
          } }, rang >= 0 && b.ouvrir.length > 1 ? `${rang + 1}. ${r.nom}` : r.nom);
        }))),
        cocher('Mettre en pause ce qui joue', b.pause, (v) => { b.pause = v; }),
        cocher('Régler le volume du PC', b.volume != null, (v) => { b.volume = v ? 50 : null; dessinerScene(); }),
        b.volume != null && el('div', { class: 'curseur' }, el('input', { id: 's-volume', type: 'range', min: 0, max: 100, step: 5, value: b.volume, 'aria-label': 'Volume du PC', oninput: (e) => { b.volume = Number(e.target.value); niveau.textContent = b.volume + ' %'; } }), niveau),
        el('div', { class: 'champ' }, el('span', {}, 'À la fin'), choix('s-fin', fins, b.fin?.commande || '', (v) => { b.fin = v ? { commande: v, minutes: b.fin?.minutes || 120 } : null; dessinerScene(); })),
        b.fin && el('select', { id: 's-minutes', 'aria-label': 'Délai', onchange: (e) => { b.fin.minutes = Number(e.target.value); } }, durees.map((m) => el('option', { value: m, selected: m === b.fin.minutes }, dansCombien(m)))),
      ].filter(Boolean));
    };
    const afficherType = () => {
      zoneScene.hidden = b.type !== 'scene';
      if (b.type === 'scene') { if (b.icone === 'globe') { b.icone = 'scene'; b.couleur = couleur.value = HP.bibliotheque.scene.couleur; dessinerGrille(); apercu(); } dessinerScene(); }
      nom.placeholder = b.type === 'scene' ? 'Exemple : Soirée film' : 'Exemple : Arte';
      siLogiciel.hidden = b.type !== 'logiciel'; if (b.type === 'logiciel') chargerLogiciels(); siSite.hidden = b.type !== 'site'; siRecherche.hidden = b.type !== 'recherche'; };

    const formulaire = el('form', { novalidate: true, oninput: () => { erreur.textContent = ''; }, onsubmit: (e) => {
      e.preventDefault();
      const r = { id: b.id || 'r' + Date.now().toString(36), nom: nom.value.trim(), icone: b.icone, couleur: b.couleur, type: b.type };
      if (b.image) r.image = b.image;
      if (!r.nom) { erreur.textContent = b.type === 'scene' ? 'Donnez un nom à la scène.' : 'Donnez un nom au raccourci.'; nom.focus(); return; }
      const double = HP.raccourcis.tous().some((x) => x.id !== r.id && HP.normaliser(x.nom) === HP.normaliser(r.nom));
      if (double) { erreur.textContent = 'Ce nom existe déjà. SEVEN a besoin d’un nom différent pour chaque raccourci.'; nom.focus(); return; }
      if (b.type === 'site') {
        r.url = HP.raccourcis.adresse(url.value);
        if (!r.url) { erreur.textContent = 'Cette adresse n’est pas valable. Exemple : www.arte.tv'; url.focus(); return; }
      } else if (b.type === 'logiciel') {
        r.logiciel = b.logiciel;
        if (!r.logiciel) { erreur.textContent = 'Choisissez un logiciel dans la liste.'; return; }
      } else if (b.type === 'scene') {
        Object.assign(r, { ouvrir: b.ouvrir.filter(HP.raccourcis.trouver), volume: b.volume, pause: b.pause, fin: b.fin });
        if (!r.ouvrir.length && r.volume == null && !r.pause && !r.fin) { erreur.textContent = 'Choisissez au moins une chose à faire.'; return; }
      } else {
        r.requete = requete.value.trim(); r.moteur = b.moteur;
        if (!r.requete) { erreur.textContent = 'Écrivez les mots à rechercher.'; requete.focus(); return; }
      }
      if (!HP.raccourcis.sauver(r)) return;
      if (apres) apres(); else fenetre().close();
      HP.message(r.type === 'scene' ? `Scène enregistrée. Dites « SEVEN, ${r.nom.toLowerCase()} ».` : existant ? `${r.nom} est modifié.` : `${r.nom} est ajouté.`);
    } },
    zoneApercu,
    champ('Nom', nom),
    el('div', { class: 'champ' }, el('span', {}, 'Action'), choix('r-type', { site: 'Site', logiciel: 'Logiciel', recherche: 'Recherche', scene: 'Scène' }, b.type, (v) => { b.type = v; afficherType(); })),
    siSite, siLogiciel, siRecherche, zoneScene,
    el('div', { class: 'champ' }, el('span', {}, 'Icône'), grille),
    el('div', { class: 'ligne' }, el('label', { class: 'bouton discret', for: 'r-photo' }, icone('ajouter'), 'Mon image'), photo,
      el('label', { class: 'couleur' }, couleur, 'Couleur de fond')),
    erreur,
    el('div', { class: 'pied' },
      existant && el('button', { type: 'button', class: 'bouton danger', onclick: () => { if (apres) apres(); else fenetre().close(); HP.raccourcis.supprimer(b.id); } }, icone('supprimer'), 'Supprimer'),
      el('button', { type: 'submit', class: 'bouton plein' }, 'Enregistrer')));

    ouvrir(existant ? (b.type === 'scene' ? 'Modifier la scène' : 'Modifier le raccourci') : b.type === 'scene' ? 'Nouvelle scène' : 'Nouveau raccourci', formulaire);
    dessinerGrille(); afficherType(); apercu();
    if (!existant && !(b.type === 'scene')) nom.focus();
  };

  /* ---------- Réglages ---------- */
  const listeRaccourcis = () => el('ul', { class: 'liste', id: 'liste-raccourcis' }, HP.raccourcis.tous().map((r, i, t) => el('li', {},
    HP.raccourcis.pastille(r),
    el('div', { class: 'infos' }, el('strong', {}, r.nom), el('small', {}, r.type === 'recherche' ? 'Recherche : ' + r.requete : r.type === 'logiciel' ? 'Logiciel du PC' : r.type === 'scene' ? 'Scène : ' + resumeScene(r) : r.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''))),
    el('button', { type: 'button', class: 'rond', 'aria-label': 'Monter ' + r.nom, disabled: i === 0, onclick: () => HP.raccourcis.deplacer(r.id, -1) }, icone('monter')),
    el('button', { type: 'button', class: 'rond', 'aria-label': 'Descendre ' + r.nom, disabled: i === t.length - 1, onclick: () => HP.raccourcis.deplacer(r.id, 1) }, icone('descendre')),
    el('button', { type: 'button', class: 'rond', 'aria-label': 'Modifier ' + r.nom, onclick: () => raccourci(r, reglages) }, icone('modifier')),
    el('button', { type: 'button', class: 'rond', 'aria-label': 'Supprimer ' + r.nom, onclick: () => HP.raccourcis.supprimer(r.id) }, icone('supprimer')))));
  document.addEventListener('raccourcis', () => HP.$('#liste-raccourcis')?.replaceWith(listeRaccourcis()));

  const etatServeur = () => ({
    test: ['Test en cours…', 'L’application interroge le PC.'],
    relie: ['Relié à ' + HP.connexion.pc, 'Vos raccourcis et recherches s’ouvrent sur ce PC.'],
    arelier: ['PC trouvé, pas encore relié', 'Scannez le QR code affiché sur le PC.'],
    absent: ['Le PC ne répond pas', HP.connexion.horsLigne() ? 'Il est éteint, en veille ou sur un autre réseau. HOME PC se reconnecte tout seul. Si le PC est allumé, scannez à nouveau son QR code.' : 'Vérifiez que HOME PC est lancé et que l’appareil est sur le même Wi-Fi.'],
  }[HP.connexion.etat]);
  const blocServeur = () => el('div', { id: 'bloc-serveur', class: 'serveur', 'data-etat': HP.connexion.etat }, el('i'),
    el('div', { class: 'infos' }, el('strong', {}, etatServeur()[0]), el('small', {}, etatServeur()[1])),
    HP.connexion.etat === 'relie'
      ? el('button', { type: 'button', class: 'bouton discret', onclick: async () => { await HP.connexion.tester(); HP.message(HP.connexion.etat === 'relie' ? 'La liaison fonctionne.' : 'Le PC ne répond plus.'); } }, 'Tester')
      : el('button', { type: 'button', class: 'bouton plein', onclick: () => liaison() }, 'Relier'));
  document.addEventListener('connexion', () => HP.$('#bloc-serveur')?.replaceWith(blocServeur()));

  const curseur = (nom, cle, min, max, texte) => {
    const sortie = el('output', {}, texte(HP.reglages[cle]));
    return champ(nom, el('div', { class: 'curseur' }, el('input', { id: 'reg-' + cle, type: 'range', min, max, step: 0.05, value: HP.reglages[cle], oninput: (e) => {
      HP.changerReglage(cle, Number(e.target.value)); sortie.textContent = texte(HP.reglages[cle]);
    } }), sortie));
  };
  const choixVoix = () => {
    const voix = HP.voix.disponibles();
    const option = (valeur, nom) => el('option', { value: valeur, selected: valeur === HP.reglages.voix }, nom);
    return el('select', { id: 'choix-voix', 'aria-label': 'Voix', onchange: (e) => { HP.changerReglage('voix', e.target.value); HP.voix.taire(); suivreVoix(); } },
      voixPC && el('optgroup', { label: 'Voix du PC' }, voixPC.voix.map((v) => option('pc:' + v.id, `${v.nom}, ${v.description}`))),
      el('optgroup', { label: 'Voix de cet appareil' }, option('', 'Voix française par défaut'), voix.map((v) => option(v.voiceURI, v.name))));
  };
  /* Les voix du PC demandent un téléchargement, fait une seule fois par le PC. */
  let voixPC = null, attenteVoix;
  const etatChoisi = () => voixPC?.voix.find((v) => v.id === HP.voix.choixPC());
  const etatVoix = () => {
    const pc = HP.voix.choixPC(), e = etatChoisi();
    return el('div', { id: 'etat-voix', class: 'groupe', hidden: !pc || !e || e.etat === 'prete' }, !pc || !e ? '' : e.etat === 'installation'
      ? [el('p', { class: 'note' }, `Installation sur le PC : ${e.progres} %`), el('progress', { max: 100, value: e.progres })]
      : [el('p', { class: e.erreur ? 'erreur' : 'note' }, e.erreur || `Cette voix s’installe une seule fois (${e.taille} Mo). En attendant, SEVEN garde la voix de cet appareil.`),
        el('button', { type: 'button', class: 'bouton plein', onclick: () => HP.connexion.appeler('api/voix/installer', { voix: pc }).then(suivreVoix, (x) => HP.message(x.message)) }, 'Installer la voix sur le PC')]);
  };
  const suivreVoix = async () => {
    clearTimeout(attenteVoix);
    if (!HP.$('#choix-voix')) return;
    const avant = voixPC, etatAvant = etatChoisi();
    if (HP.connexion.etat === 'relie') { try { voixPC = await HP.connexion.appeler('api/voix'); } catch { /* le voyant signale déjà la coupure */ } }
    if (voixPC && !avant) HP.$('#choix-voix')?.replaceWith(choixVoix());
    HP.$('#etat-voix')?.replaceWith(etatVoix());
    HP.$('#hauteur-voix')?.toggleAttribute('hidden', !!HP.voix.choixPC());
    if (etatAvant?.etat === 'installation' && etatChoisi()?.etat === 'prete') HP.message('La voix est prête. Touchez « Essayer la voix ».');
    if (etatChoisi()?.etat === 'installation') attenteVoix = setTimeout(suivreVoix, 1200);
  };
  if (window.speechSynthesis) speechSynthesis.addEventListener?.('voiceschanged', () => HP.$('#choix-voix')?.replaceWith(choixVoix()));

  /* Sections repliées : on ne voit d'abord que l'essentiel. Celle qu'on a ouverte le reste jusqu'à la fermeture de l'application. */
  const ouvertes = new Set(['PC', 'Mise à jour']);
  const section = (titre, ...contenu) => el('details', { class: 'section', open: ouvertes.has(titre), ontoggle: (e) => { if (e.target === e.currentTarget) ouvertes[e.currentTarget.open ? 'add' : 'delete'](titre); } },
    el('summary', {}, el('h3', {}, titre), icone('suite')), el('div', {}, ...contenu));
  /* YouTube sur la télé : le PC la trouve sur le réseau, comme le bouton « diffuser » d'un téléphone. */
  const blocTele = () => {
    const liste = el('div', { id: 'teles', class: 'ligne', role: 'status', style: 'margin-top: 10px' });
    const montrer = ({ teles, choix }) => liste.replaceChildren(...(teles.length ? teles.map((t) => el('button', { type: 'button', class: 'bouton discret', 'aria-pressed': String(t.id === choix), onclick: async () => {
      try {
        await HP.connexion.appeler('api/commande', { action: 'tele', commande: 'choisir', tele: t.id });
        montrer({ teles, choix: t.id });
        HP.message(`${t.nom} est choisie.`);
      } catch (e) { HP.message(e.message); }
    } }, (t.id === choix ? '✓ ' : '') + t.nom)) : [el('p', { class: 'note' }, 'Aucune télé trouvée. Allumez-la et vérifiez qu’elle est sur le même réseau que le PC.')]));
    return el('div', {},
      el('label', { class: 'bascule' }, el('span', {}, 'Ouvrir YouTube sur la télé'), el('input', { id: 'reg-tele', type: 'checkbox', role: 'switch', checked: HP.reglages.tele, onchange: (e) => HP.changerReglage('tele', e.target.checked) })),
      el('p', { class: 'note' }, 'Dans l’appli YouTube de la télé, et non sur l’écran du PC. Le PC doit rester allumé. Le volume se règle avec la télécommande.'),
      el('div', { class: 'ligne' }, el('button', { type: 'button', class: 'bouton discret', onclick: async (e) => {
        const b = e.currentTarget;
        b.disabled = true;
        liste.replaceChildren(el('p', { class: 'note' }, 'Je cherche…'));
        try { montrer(await HP.connexion.appeler('api/commande', { action: 'tele', commande: 'chercher' }, 45000)); } catch (x) { liste.replaceChildren(el('p', { class: 'note' }, x.message)); }
        b.disabled = false;
      } }, 'Chercher ma télé')), liste);
  };
  const reglages = () => { ouvrir('Réglages',
    section('PC', blocServeur()),
    section('Mise à jour', HP.miseajour.bloc()),
    section('Allumage du PC', el('p', { class: 'texte' }, 'Préparez un bouton pour allumer le PC depuis cet appareil.'), el('div', { class: 'ligne' }, el('button', { type: 'button', class: 'bouton discret', onclick: HP.allumage.regler }, 'Préparer l’allumage'))),
    section('Raccourcis et scènes', listeRaccourcis(),
      el('div', { class: 'ligne' },
        el('button', { type: 'button', class: 'bouton plein', onclick: () => raccourci(null, reglages) }, icone('ajouter'), 'Ajouter'),
        el('button', { type: 'button', class: 'bouton discret', onclick: () => raccourci({ type: 'scene' }, reglages) }, icone('ajouter'), 'Créer une scène'),
        el('button', { type: 'button', class: 'bouton discret', onclick: HP.raccourcis.reinitialiser }, icone('defaut'), 'Raccourcis d’origine'))),
    section('Plein écran',
      el('label', { class: 'bascule' }, el('span', {}, 'Ouvrir en plein écran sur le PC'), el('input', { id: 'reg-plein', type: 'checkbox', role: 'switch', checked: HP.reglages.plein, onchange: (e) => HP.changerReglage('plein', e.target.checked) })),
      el('p', { class: 'note' }, 'Pour les sites, les recherches et les films lancés depuis cet appareil. Comme la touche F11 : elle permet aussi d’en sortir, sur le PC ou depuis la page Clavier.')),
    section('Télé', blocTele()),
    section('Souris', curseur('Vitesse', 'souris', 0.4, 3, (v) => '× ' + v.toFixed(2).replace('.', ','))),
    section('Recherche',
      el('div', { class: 'champ' }, el('span', {}, 'Moteur habituel'), choix('reg-moteur', { google: 'Google', youtube: 'YouTube' }, HP.reglages.moteur, (v) => { HP.changerReglage('moteur', v); document.dispatchEvent(new Event('moteur')); }))),
    section('Écoute',
      el('label', { class: 'bascule' }, el('span', {}, 'Toujours à l’écoute'), el('input', { id: 'reg-veille', type: 'checkbox', role: 'switch', checked: HP.reglages.veille, onchange: () => HP.ecoute.changerVeille() })),
      el('p', { class: 'note' }, 'Dites « SEVEN », puis votre demande, quand l’application est ouverte. L’écran reste allumé pendant ce temps.'),
      el('label', { class: 'bascule' }, el('span', {}, 'Veilleuse après une minute'), el('input', { id: 'reg-veilleuse', type: 'checkbox', role: 'switch', checked: HP.reglages.veilleuse, onchange: (e) => HP.changerReglage('veilleuse', e.target.checked) })),
      el('p', { class: 'note' }, 'Pendant l’écoute, l’écran passe au noir avec l’heure et une petite sphère. Touchez-le pour revenir.')),
    section('Voix de SEVEN',
      el('label', { class: 'bascule' }, el('span', {}, 'Répondre à voix haute'), el('input', { id: 'reg-parle', type: 'checkbox', role: 'switch', checked: HP.reglages.parle, onchange: (e) => { HP.changerReglage('parle', e.target.checked); if (!e.target.checked) HP.voix.taire(); } })),
      el('div', { class: 'champ' }, el('span', {}, 'Voix'), choixVoix()),
      etatVoix(),
      el('div', { id: 'hauteur-voix', hidden: !!HP.voix.choixPC() }, curseur('Hauteur : à gauche, plus grave', 'hauteur', 0.1, 1.5, (v) => '× ' + v.toFixed(2).replace('.', ','))),
      curseur('Volume de la voix', 'volume', 0, 1, (v) => Math.round(v * 100) + ' %'),
      curseur('Vitesse', 'debit', 0.6, 1.4, (v) => '× ' + v.toFixed(2).replace('.', ',')),
      el('div', { class: 'ligne' }, el('button', { type: 'button', class: 'bouton discret', onclick: () => {
        if (!HP.reglages.parle) HP.message('Activez d’abord « Répondre à voix haute ».'); else HP.ultron.montrer('parole');
      } }, icone('audio'), 'Essayer la voix'))),
    section('Historique',
      el('div', { class: 'ligne' }, el('button', { type: 'button', class: 'bouton discret', onclick: () => { HP.commandes.effacer(); HP.message('Historique effacé.'); } }, icone('supprimer'), 'Effacer l’historique')))); suivreVoix(); };

  /* ---------- Relier au PC ---------- */
  /* Lit une photo du QR code. La caméra en direct est interdite sur une adresse http locale ; une photo est permise. */
  const lirePhoto = async (fichier) => {
    if (!window.jsQR) {
      await new Promise((ok, non) => document.head.append(el('script', { src: 'js/lib/jsQR.js', onload: ok, onerror: () => non(new Error('Le lecteur de QR code n’a pas pu se charger.')) })));
    }
    const url = URL.createObjectURL(fichier), img = new Image();
    try {
      img.src = url;
      await img.decode();
      for (const taille of [1000, 1600, 600]) {
        const k = Math.min(1, taille / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
        c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
        const x = c.getContext('2d', { willReadFrequently: true });
        x.drawImage(img, 0, 0, c.width, c.height);
        const r = window.jsQR(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
        if (r && r.data) return r.data;
      }
    } catch { /* image illisible : même réponse que « pas de QR code » */ } finally { URL.revokeObjectURL(url); }
    throw new Error('Aucun QR code trouvé sur cette photo. Rapprochez-vous de l’écran et recommencez.');
  };

  const liaison = () => {
    const erreur = el('p', { class: 'erreur', role: 'alert' });
    const essayer = async (travail) => {
      erreur.textContent = '';
      try { await travail(); } catch (e) { erreur.textContent = e.message; }
    };
    const relier = async (code, avecMicro) => {
      const nom = await HP.connexion.relier(code);
      fenetre().close();
      if (avecMicro && location.protocol === 'http:' && !navigator.standalone && HP.connexion.sur) { location.href = 'micro.html'; return; }
      HP.connexion.accueillir();
      HP.message('Relié à ' + nom + '.');
    };
    const photo = el('input', { type: 'file', id: 'l-photo', class: 'cache', accept: 'image/*', capture: 'environment', onchange: () => essayer(async () => {
      const f = photo.files[0];
      photo.value = '';
      if (!f) return;
      const lu = await lirePhoto(f);
      const m = lu.match(/^https?:\/\/([0-9.]+)(?::\d+)?\/(?:micro\.html)?#lier=([\w-]+)$/);
      if (!m) throw new Error('Ce QR code n’est pas celui de HOME PC.');
      if (m[1] === location.hostname) { await relier(m[2], lu.includes('/micro.html#')); return; }
      /* Le PC a une autre adresse : on y va, la liaison se fait à l'ouverture. */
      erreur.replaceChildren(el('a', { class: 'bouton plein', href: lu, target: self === top ? '_top' : '_blank', rel: 'noopener' }, 'Ouvrir HOME PC sur ce PC'));
    }) });
    const code = el('input', { id: 'l-code', inputmode: 'numeric', autocomplete: 'off', maxlength: 7, placeholder: '000 000', 'aria-label': 'Code à six chiffres' });
    ouvrir('Relier au PC',
      el('p', { class: 'texte' }, 'Lancez HOME PC sur l’ordinateur. Un QR code s’affiche sur son écran.'),
      el('div', { class: 'relier' },
        photo, el('label', { class: 'bouton plein grand', for: 'l-photo' }, icone('photo'), 'Photographier le QR code'),
        HP.connexion.etat !== 'absent' && el('p', { class: 'note' }, 'Ou tapez les six chiffres affichés sous le QR code :'),
        HP.connexion.etat !== 'absent' && el('form', { class: 'saisie', onsubmit: (e) => {
          e.preventDefault();
          essayer(async () => {
            const c = code.value.replace(/\D/g, '');
            if (c.length !== 6) throw new Error('Le code contient six chiffres.');
            await relier(c);
          });
        } }, code, el('button', { type: 'submit', 'aria-label': 'Valider le code' }, icone('envoyer'))),
        erreur));
  };

  /* ---------- Ce qui manque pour parler ---------- */
  const micro = (manque) => {
    const page = 'http://' + location.hostname + ':8080/micro.html';
    ouvrir('Parler à SEVEN', manque === 'ecoute'
      ? el('div', { class: 'groupe' }, el('p', { class: 'texte' }, 'L’écoute s’installe une seule fois, sur le PC.'),
        el('ol', { class: 'etapes' }, el('li', {}, 'Sur le PC, ouvrez la page du QR code de HOME PC.'), el('li', {}, 'Dans « Écoute », choisissez « Installer l’écoute ».'), el('li', {}, 'Attendez la fin du téléchargement, puis touchez à nouveau le micro ici.')))
      : el('div', { class: 'groupe' }, el('p', { class: 'texte' }, 'Les téléphones n’autorisent le micro que sur une connexion sécurisée. Il faut la préparer une seule fois.'),
        el('ol', { class: 'etapes' }, el('li', {}, 'Sur le PC, rouvrez HOME PC pour afficher le QR code.'), el('li', {}, 'Visez-le avec l’appareil photo.'), el('li', {}, 'Suivez les étapes affichées.')),
        !navigator.standalone && location.protocol === 'http:' && el('div', { class: 'ligne' }, el('a', { class: 'bouton plein', href: page }, 'Préparer cet appareil'))));
  };

  HP.editeur = { SCENES, ouvrir, scene: (nom) => raccourci(modeleScene(nom)), raccourci, reglages, liaison, micro };
})();
