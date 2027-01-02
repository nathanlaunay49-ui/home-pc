/* Le seul endroit d'où partent les commandes destinées au PC.
   Le PC vérifie chaque commande et n'accepte que les actions de sa propre liste. */
(() => {
  const MOTEURS = {
    google: { nom: 'Google', url: 'https://www.google.com/search?q=' },
    youtube: { nom: 'YouTube', url: 'https://www.youtube.com/results?search_query=' },
  };
  const lien = (moteur, requete) => (MOTEURS[moteur] || MOTEURS.google).url + encodeURIComponent(requete);

  let historique = HP.stockage.lire('historique', []);
  if (!Array.isArray(historique)) historique = [];

  /* Envoie la commande au PC. Rend { envoyee: true } ou { envoyee: false, raison }. */
  const transmettre = async (commande) => {
    const r = await envoyer(commande);
    document.dispatchEvent(new CustomEvent('resultat', { detail: r.envoyee })); /* la sphère montre ce qui s'est vraiment passé */
    return r;
  };
  const envoyer = async (commande) => {
    if (HP.connexion.etat === 'absent' || HP.connexion.etat === 'test') await HP.connexion.tester();
    if (HP.connexion.etat === 'absent') return { envoyee: false, raison: 'Le PC ne répond pas.' };
    if (HP.connexion.etat === 'arelier') return { envoyee: false, raison: 'Cet appareil n’est pas encore relié au PC.' };
    try {
      if (['ouvrir', 'rechercher', 'lire', 'scene'].includes(commande.action)) commande = { ...commande, plein: HP.reglages.plein };
      const r = await HP.connexion.appeler('api/commande', commande, ['scene', 'lire', 'tele'].includes(commande.action) || (commande.action === 'lecture' && HP.reglages.tele) ? 45000 : 6000);
      HP.connexion.prevoir(r.energie);
      return { ...r, envoyee: true };
    } catch (e) {
      HP.connexion.tester();
      return { envoyee: false, raison: e.message };
    }
  };

  const lancer = async (commande) => {
    const resultat = { ...commande, quand: Date.now() };
    const cle = (c) => c.action + (c.raccourci || c.logiciel || c.requete + c.moteur);
    historique = [resultat, ...historique.filter((c) => cle(c) !== cle(resultat))].slice(0, 30);
    HP.stockage.ecrire('historique', historique);
    document.dispatchEvent(new Event('historique'));
    Object.assign(resultat, await transmettre(commande));
    document.dispatchEvent(new CustomEvent('commande', { detail: resultat }));
    return resultat;
  };

  /* YouTube, et non un autre site dont l'adresse contient ce mot. */
  const estYoutube = (url) => { try { return /^(?:(?:www|m)\.)?youtube\.com$/.test(new URL(url).hostname); } catch { return false; } };

  HP.commandes = {
    MOTEURS,
    historique: () => historique,
    effacer() {
      historique = [];
      HP.stockage.ecrire('historique', historique);
      HP.stockage.ecrire('titres', []);
      document.dispatchEvent(new Event('historique'));
    },
    /* YouTube sur la télé elle-même. commande : ouvrir, video (avec requete), fermer, lecture, pause, suivant ou precedent */
    async tele(commande, requete) {
      const c = { action: 'tele', commande, ...(requete && { requete }) }, r = await transmettre(c);
      if (['ouvrir', 'video'].includes(commande)) document.dispatchEvent(new CustomEvent('commande', { detail: { ...c, ...r, titre: r.titre || requete || 'YouTube' } }));
      return r;
    },
    /* surPC : la personne a dit « sur le PC », le réglage de la télé ne compte pas. */
    ouvrir: (r, surPC = false) => (!surPC && HP.reglages.tele && r.type === 'site' && estYoutube(r.url) ? HP.commandes.tele('ouvrir')
      : !surPC && HP.reglages.tele && r.type === 'recherche' && r.moteur === 'youtube' ? HP.commandes.tele('video', r.requete)
      : r.type === 'scene' ? HP.commandes.scene(r) : r.type === 'logiciel' ? HP.commandes.logiciel({ id: r.logiciel, nom: r.nom }, r.id) : lancer({
      action: 'ouvrir', raccourci: r.id, titre: r.nom,
      lien: r.type === 'recherche' ? lien(r.moteur, r.requete) : r.url,
    })),
    /* Un logiciel de la liste dressée par le PC. */
    logiciel: (l, raccourci) => lancer({ action: 'lancer', logiciel: l.id, raccourci, titre: l.nom }),
    /* Une scène : le PC lit ses étapes dans sa propre copie et les joue une par une. */
    async scene(r) {
      if (HP.connexion.etat === 'relie') await HP.raccourcis.partager();
      return lancer({ action: 'scene', raccourci: r.id, titre: r.nom, doux: HP.reglages.doux });
    },
    /* Un film ou une musique du PC : { chemin, nom } depuis la liste, ou { recherche, genre } à la voix. */
    async lire(f) {
      const c = f.chemin ? { action: 'lire', chemin: f.chemin } : { action: 'lire', recherche: f.recherche, ...(f.genre && { genre: f.genre }) };
      const r = await transmettre(c);
      document.dispatchEvent(new CustomEvent('commande', { detail: { ...c, titre: f.nom || f.recherche, ...r } }));
      if (r.envoyee) { HP.fichiers.retenir(r); HP.medias.actualiser(true); }
      return r;
    },
    /* Lecture et volume : pas d'historique ni de carte, seulement un message si cela échoue. */
    async medias(commande) {
      const r = await transmettre(commande);
      if (r.envoyee) HP.medias.actualiser(true);
      return r;
    },
    /* Ramène l'accueil de HOME PC devant les autres fenêtres du PC. */
    accueil: () => transmettre({ action: 'accueil' }),
    /* commande : plein_ecran, sous_titres, avancer ou reculer ; fois : nombre de sauts */
    video: (commande, fois = 1) => transmettre({ action: 'video', commande, fois }),
    /* commande : veille, eteindre, redemarrer ou annuler */
    energie: (commande, minutes = 0) => transmettre({ action: 'energie', commande, minutes, doux: HP.reglages.doux }),
    rechercher: (requete, moteur = HP.reglages.moteur, surPC = false) => (!surPC && HP.reglages.tele && moteur === 'youtube' ? HP.commandes.tele('video', requete) : lancer({
      action: 'rechercher', requete, moteur, titre: requete, lien: lien(moteur, requete),
    })),
  };

  /* La liaison avec le PC.
     absent : aucun serveur ne répond ; arelier : le PC répond mais ne connaît pas cet appareil ; relie : tout est prêt. */
  /* Sur l'écran du PC, la page revient à son accueil quand un appareil le demande. */
  const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
  let retours = Infinity, numero = 0, dernierBon = 0;
  HP.connexion = {
    local: LOCAL,
    etat: 'test',
    pc: '',
    /* Un PC déjà relié à cet appareil ne répond pas : éteint, en veille ou sur un autre réseau. */
    horsLigne: () => HP.connexion.etat === 'absent' && !!HP.stockage.lire('cle', ''),
    ecoute: '',          /* 'prete' quand le PC sait transcrire la voix */
    conversation: false, /* vrai quand un modèle de conversation est branché */
    extinction: null,    /* { commande, fin } quand un arrêt est prévu */
    prevoir(e) {
      HP.connexion.extinction = e ? { commande: e.commande, fin: Date.now() + e.reste * 1000 } : null;
      document.dispatchEvent(new Event('extinction'));
    },
    /* Logiciels du PC. La première lecture peut prendre quelques secondes. */
    logiciels: [],
    async lireLogiciels(frais) {
      const r = await HP.connexion.appeler('api/logiciels' + (frais ? '?frais' : ''), null, 45000);
      HP.connexion.logiciels = r.liste;
      return r.liste;
    },
    sur: null,           /* adresse chiffrée du PC, nécessaire au micro */
    /* Appel au serveur, avec la clé reçue lors de la liaison. */
    async appeler(chemin, corps, attente = 6000, binaire = false) {
      const brut = corps instanceof ArrayBuffer; /* un enregistrement du micro */
      const cle = HP.stockage.lire('cle', '');
      const reponse = await fetch(chemin, {
        method: corps ? 'POST' : 'GET', cache: 'no-store', signal: AbortSignal.timeout(attente),
        headers: { ...(corps && { 'Content-Type': brut ? 'application/octet-stream' : 'application/json' }), ...(cle && { Authorization: 'Bearer ' + cle }) },
        body: brut ? corps : corps && JSON.stringify(corps),
      }).catch(() => { throw new Error('Le PC ne répond pas.'); });
      if (binaire && reponse.ok) return reponse.arrayBuffer().catch(() => { throw new Error('Le PC ne répond pas.'); });
      const json = await reponse.json().catch(() => ({}));
      if (!reponse.ok) throw new Error(json.erreur || 'Le PC a refusé la demande.');
      return json;
    },
    async tester() {
      const fini = (etat, pc = '') => {
        const change = etat !== HP.connexion.etat || pc !== HP.connexion.pc;
        Object.assign(HP.connexion, { etat, pc });
        if (change) document.dispatchEvent(new Event('connexion'));
        if (change && etat === 'relie') HP.connexion.lireLogiciels().catch(() => {}); /* pour que SEVEN connaisse leurs noms */
        return etat;
      };
      const moi = ++numero;
      try {
        let r;
        try { r = await HP.connexion.appeler('api/etat'); } catch (e) {
          /* Une petite coupure du Wi-Fi ne doit pas couper le micro ni afficher « Hors ligne » : on redemande une fois. */
          if (HP.connexion.etat !== 'relie') throw e;
          await new Promise((f) => setTimeout(f, 700));
          r = await HP.connexion.appeler('api/etat', null, 4000);
        }
        if (moi < dernierBon) return HP.connexion.etat;
        dernierBon = moi;
        if (r.service !== 'homepc') return fini('absent');
        Object.assign(HP.connexion, { ecoute: r.ecoute, conversation: !!r.conversation, sur: r.sur });
        HP.connexion.prevoir(r.energie);
        HP.miseajour?.recevoir(r.miseajour); /* absent de la page qui prépare le micro */
        if (r.relie) HP.raccourcis.synchroniser(r.raccourcis);
        if (LOCAL && r.retours > retours) { HP.$('#fenetre')?.close(); HP.vues?.aller('accueil'); }
        retours = r.retours ?? retours;
        return r.relie ? fini('relie', r.nom) : fini('arelier');
      } catch { return moi < dernierBon ? HP.connexion.etat : fini('absent'); } /* une réponse plus récente l'emporte */
    },
    async relier(code) {
      const ua = navigator.userAgent;
      const nom = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? 'iPad'
        : /Android/.test(ua) ? (/Mobile/.test(ua) ? 'Téléphone Android' : 'Tablette Android') : 'Ordinateur';
      const r = await HP.connexion.appeler('api/lier', { code, nom });
      if (!HP.stockage.ecrire('cle', r.cle)) throw new Error('Ce navigateur refuse de garder la liaison. Quittez la navigation privée.');
      await HP.connexion.tester();
      return r.nom;
    },
    /* L'application vient de s'ouvrir, reliée par le QR code : le PC affiche l'écran de la télé. Sans effet ailleurs que sous Windows. */
    accueillir: () => HP.connexion.appeler('api/commande', { action: 'accueil', arrivee: true }).catch(() => {}),
  };
})();
