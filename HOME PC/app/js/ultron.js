/* SEVEN : comprend une demande, écrite ou parlée (voir ecoute.js), agit et répond à voix haute.
   Les commandes simples sont comprises ici, sans IA. Le reste va au modèle de conversation s'il est branché sur le PC. */
(() => {
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));

  /* ---------- Voix ---------- */
  const synth = window.speechSynthesis;
  /* Voix fabriquées par le PC : jouées par ce lecteur unique, que l'iPhone autorise une fois pour toutes pendant un appui. */
  const lecteur = new Audio();
  const RIEN = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQQAAAAAAAAA';
  let parole = 0, finir = null;
  let avance = null; /* une réponse courte demandée au PC avant d'en avoir besoin */
  const choixPC = () => (/^pc:/.test(HP.reglages.voix) ? HP.reglages.voix.slice(3) : null);

  const jouer = async (wav, moi) => {
    if (moi !== parole) return true;
    const v = new DataView(wav), f = v.getUint32(24, true), sons = new Int16Array(wav, 44), pas = Math.round(f / 50);
    /* Force réelle de la voix, 50 fois par seconde : la sphère la suit. Le volume se règle ici, car l'iPhone ignore celui du lecteur. */
    const forces = [];
    for (let i = 0; i < sons.length; i += pas) { let m = 0; for (let j = i; j < Math.min(i + pas, sons.length); j++) m = Math.max(m, Math.abs(sons[j])); forces.push(m / 30000); }
    if (HP.reglages.volume < 1) for (let i = 0; i < sons.length; i++) sons[i] *= HP.reglages.volume;
    const url = URL.createObjectURL(new Blob([wav], { type: 'audio/wav' }));
    try {
      return await new Promise((fin) => {
        finir = () => fin(true);
        lecteur.onplaying = () => { HP.sphere.etat('parole'); HP.sphere.suivre(() => forces[Math.floor(lecteur.currentTime * 50)] || 0); };
        lecteur.onended = () => fin(true);
        lecteur.onerror = () => fin(false);
        lecteur.src = url;
        lecteur.play().catch(() => fin(false));
      });
    } finally { finir = null; lecteur.onplaying = lecteur.onended = lecteur.onerror = null; URL.revokeObjectURL(url); }
  };

  /* Un long texte part en morceaux : le PC prépare le suivant pendant que l'on écoute le précédent. */
  const direPC = async (texte, moi) => {
    const morceaux = [''];
    for (const phrase of texte.slice(0, 1500).match(/[^.!?…]+[.!?…]*\s*|[.!?…]+\s*/g) || []) {
      if (morceaux[morceaux.length - 1].length + phrase.length > (morceaux.length > 1 ? 200 : 80) && morceaux[morceaux.length - 1]) morceaux.push('');
      morceaux[morceaux.length - 1] += phrase;
    }
    const voix = choixPC(), debit = HP.reglages.debit;
    const demander = (t) => {
      if (avance?.cle === t + voix + debit) { const { son } = avance; avance = null; return son; }
      const p = HP.connexion.appeler('api/parler', { texte: t, voix, debit }, 30000, true); p.catch(() => {}); return p;
    };
    let prochain = demander(morceaux[0]);
    for (let i = 0; i < morceaux.length; i++) {
      const wav = await prochain;
      if (moi !== parole) return true;
      if (i + 1 < morceaux.length) prochain = demander(morceaux[i + 1]);
      if (!await jouer(wav, moi)) return i > 0;
    }
    return true;
  };

  const direAppareil = (texte) => {
    if (!synth) return Promise.resolve(false);
    return new Promise((fin) => {
      synth.cancel();
      const p = new SpeechSynthesisUtterance(texte);
      const choisie = HP.voix.disponibles().find((v) => v.voiceURI === HP.reglages.voix);
      if (choisie) p.voice = choisie;
      p.lang = choisie ? choisie.lang : 'fr-FR';
      p.volume = HP.reglages.volume; p.rate = HP.reglages.debit; p.pitch = HP.reglages.hauteur;
      let commence = false;
      const garde = setTimeout(() => { if (!commence) { synth.cancel(); fin(false); } }, 2500);
      const terminer = () => { clearTimeout(garde); fin(commence); };
      p.onstart = () => { commence = true; HP.sphere.etat('parole'); HP.sphere.parler(texte, HP.reglages.debit); };
      p.onboundary = (e) => { if (e.name !== 'sentence') HP.sphere.mot(e.charIndex); };
      p.onend = terminer; p.onerror = terminer;
      HP.voix.enCours = p; /* garde une référence : certains navigateurs l'oublient en pleine phrase */
      synth.speak(p);
    });
  };

  HP.voix = {
    disponibles: () => (synth ? synth.getVoices().filter((v) => /^fr/i.test(v.lang)) : []),
    choixPC,
    /* iOS n'autorise la voix qu'après un appui : on l'amorce pendant l'appui. */
    amorcer() {
      if (!HP.reglages.parle || !HP.voix.touche) return;
      if (choixPC() && !HP.voix.lecteurPret && lecteur.paused) {
        lecteur.src = RIEN;
        lecteur.play().then(() => { HP.voix.lecteurPret = true; }, () => {});
      }
      if (!synth || HP.voix.amorcee) return;
      const vide = new SpeechSynthesisUtterance(' ');
      vide.volume = 0;
      synth.speak(vide);
      HP.voix.amorcee = true;
    },
    preparer(texte) {
      if (!HP.reglages.parle || !choixPC() || HP.connexion.etat !== 'relie' || texte.length > 60 || /SEVEN/.test(texte)) return;
      const voix = choixPC(), debit = HP.reglages.debit, son = HP.connexion.appeler('api/parler', { texte, voix, debit }, 30000, true);
      son.catch(() => {});
      avance = { cle: texte + voix + debit, son };
    },
    taire() { parole++; synth?.cancel(); lecteur.pause(); finir?.(); },
    async dire(ecrit) {
      const texte = ecrit.replace(/\bSEVEN\b/g, 'Sèvenne'); /* sinon les voix françaises l'épellent ou le déforment */
      if (!HP.reglages.parle) return false;
      HP.voix.taire();
      const moi = parole;
      if (choixPC() && HP.connexion.etat === 'relie') {
        try { if (await direPC(texte, moi)) return true; } catch (e) { console.warn('Voix du PC :', e.message); }
        if (moi !== parole) return true;
      }
      return direAppareil(texte); /* la voix de l'appareil prend toujours le relais */
    },
  };

  /* ---------- Compréhension ---------- */
  const trouverRaccourci = (phrase) => {
    const mots = ' ' + phrase + ' ';
    return HP.raccourcis.tous().filter((r) => r.type !== 'scene').sort((a, b) => b.nom.length - a.nom.length).find((r) => {
      const n = HP.normaliser(r.nom);
      return n && (mots.includes(' ' + n + ' ') || mots.includes(' ' + n.replace(/\+/g, '').trim() + ' ')
        || mots.includes(' ' + n.replace(/\+/g, ' plus').trim() + ' '));
    });
  };
  /* Un logiciel du PC, même sans raccourci : « ouvre VLC » trouve « VLC media player ». */
  const LANCER = /^(?:s il te plait |s il vous plait |peux tu |tu peux |est ce que tu peux )*(?:ouvre|ouvres|ouvrir|lance|lances|lancer|demarre|demarrer)(?: moi)? (.+?)(?: s il te plait| s il vous plait| sur le pc| sur l ordinateur| merci)*$/;
  const PRECISE = /^(?:le |l |la |mon )?(?:logiciel|application|appli|jeu|programme) (?:de |d )?/;
  const trouverLogiciel = (phrase) => {
    const m = phrase.match(LANCER);
    if (!m) return null;
    const precise = PRECISE.test(m[1]), sujet = m[1].replace(PRECISE, '').replace(/^(?:le|la|les|l|mon|ma) /, ''), colle = (t) => t.replace(/ /g, '');
    if (colle(sujet).length < 2) return null;
    const note = (nom) => (colle(nom) === colle(sujet) ? 3 : (nom + ' ').startsWith(sujet + ' ') ? 2 : (' ' + nom + ' ').includes(' ' + sujet + ' ') ? 1 : 0);
    const [l] = HP.connexion.logiciels.map((x) => ({ ...x, note: note(HP.normaliser(x.nom)) })).filter((x) => x.note)
      .sort((a, b) => b.note - a.note || a.nom.length - b.nom.length);
    return l && { precise, reponse: `Compris : lancer ${l.nom}.`, faire: () => HP.commandes.logiciel(l) };
  };
  const VERBE_OUVRIR = /\b(ouvre|ouvrir|ouvres|lance|lancer|lances|demarre|demarrer|affiche|va sur|aller sur|mets|met|mettre|raccourci)\b/;
  const VERBE_CHERCHER = /^(.*?\b(?:recherches?|rechercher|cherches?|chercher|trouves?|trouver)(?:[ -]moi)?)\s+(.+)$/i;

  /* Lecture et volume. La phrase reçue est déjà normalisée : sans accents ni majuscules. */
  const DIZAINES = { vingt: 20, trente: 30, quarante: 40, cinquante: 50, soixante: 60, 'quatre vingts?': 80 };
  const UNITES = ['', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize', 'dix sept', 'dix huit', 'dix neuf'];
  /* De zéro à cent : « vingt cinq » avant « vingt », pour ne pas s'arrêter au premier mot. */
  const NOMBRES = [['zero', 0], ['cent', 100], ...UNITES.map((u, i) => [u, i]).slice(2), ...Object.entries(DIZAINES).flatMap(([mot, v]) => UNITES.slice(0, v === 60 || v === 80 ? 20 : 10).map((u, i) => [mot + (u && ` (?:et )?${u}`), v + i]))]
    .sort((a, b) => b[0].length - a[0].length);
  const AVANT_NOMBRE = '(a|de|son|volume)';
  const enChiffres = (n) => NOMBRES.reduce((t, [mot, v]) => t.replace(new RegExp(`\\b${AVANT_NOMBRE} ${mot}\\b(?! ?\\d)`, 'g'), `$1 ${v}`), n.replace(/\ba(?=\d)/g, 'a '));
  const comprendreMedia = (phrase) => {
    const n = enChiffres(phrase);
    /* « à cinq… » peut être le début de « à cinquante » : un nombre n'est sûr qu'avec « pour cent ». */
    const son = (reponse, c) => ({ reponse, net: !/\d/.test(n) || / pour cent$/.test(n), faire: () => HP.commandes.medias({ action: 'volume', ...c }) });
    const lire = (reponse, commande) => ({ reponse, net: true, faire: () => HP.commandes.medias({ action: 'lecture', commande }) });
    const parleSon = /\b(volume|son)\b/.test(n);
    /* « mets Spotify à 50 % », « mets la musique à 50 » : c'est le volume, même sans le mot « son ». */
    const pourCent = n.match(/^(?:mets?|mettre|passe|regle|monte|baisse|descends)\b.* a (\d{1,3})( pour cent)?$/);
    if (pourCent && (pourCent[2] || /\b(musique|volume|son)\b/.test(n))) { const v = Math.min(100, Number(pourCent[1])); return son(`Volume à ${v} pour cent.`, { niveau: v }); }
    if (/\b(remets?|remettre|retablis|reactive|rallume) (le |du )?(son|volume)\b/.test(n)) return son('Je remets le son.', { muet: false });
    if (/\b(muet|silence)\b/.test(n) || (parleSon && /\b(coupe|couper|desactive|enleve|eteins)\b/.test(n))) return son('Je coupe le son.', { muet: true });
    if (parleSon) {
      const nombre = n.match(/\b(\d{1,3})\b/);
      if (nombre && !/\bde \d/.test(n)) { const v = Math.min(100, Number(nombre[1])); return son(`Volume à ${v} pour cent.`, { niveau: v }); }
      if (/\b(fond|maximum|max)\b/.test(n)) return son('Volume au maximum.', { niveau: 100 });
      if (/\bmoitie\b/.test(n)) return son('Volume à 50 pour cent.', { niveau: 50 });
    }
    const pas = Math.min(100, Number((n.match(/\bde (\d{1,3})\b/) || [])[1]) || 10);
    if (/\b(moins fort|trop fort)\b/.test(n) || (parleSon && /\b(baisse|baisser|diminue|diminuer|reduis|moins|descends)\b/.test(n))) return son('Je baisse le volume.', { pas: -pas });
    if (/\b(plus fort|pas assez fort)\b/.test(n) || (parleSon && /\b(monte|monter|augmente|augmenter|plus|hausse)\b/.test(n))) return son('Je monte le volume.', { pas });
    if (/\b(suivante?|passe (cette|la|ce|le)|prochaine?)\b/.test(n)) return lire('Je passe au suivant.', 'suivant');
    if (/\bprecedente?\b/.test(n)) return lire('Je reviens au précédent.', 'precedent');
    if (/\b(reprends|reprend|reprendre|reprenez|relance|continue|play|lecture)\b/.test(n) && !/\b(arrete|stop|pause)\b/.test(n)) return lire('Je reprends la lecture.', 'lecture');
    if (/\b(pause|stop|stoppe|arrete|arreter)\b/.test(n)) return lire('Je mets en pause.', 'pause');
    if (parleSon) return { reponse: 'Dites par exemple « monte le son », « volume à 30 » ou « coupe le son ».', vague: true };
    return null;
  };

  /* ---------- Scènes : « soirée film », « lance la soirée film », « mode soirée film » ---------- */
  const POLI = '(?:s il te plait|s il vous plait|stp|svp|merci|maintenant)';
  const sansPolitesse = (n) => n.replace(new RegExp(`^(?:${POLI}|peux tu|tu peux) `), '').replace(new RegExp(`( ${POLI})+$`), '');
  const comprendreScene = (phrase) => {
    const n = sansPolitesse(phrase);
    const nu = n.replace(/^(?:lances?|lancer|actives?|activer|mets?|mettre|demarres?|demarrer|ouvres?|fais|passe en|execute|prepare) (?:nous |moi )?/, '').replace(/^(?:le|la|l|les|ma|mon|une?) /, '').replace(/^(?:mode|scene|ambiance) /, '');
    const scenes = HP.raccourcis.tous().filter((r) => r.type === 'scene').map((r) => ({ r, nom: HP.normaliser(r.nom) }));
    const s = scenes.find((x) => x.nom === n) || scenes.find((x) => x.nom === nu || x.nom.replace(/^(?:mode|scene|ambiance) /, '') === nu);
    if (s) {
      const f = s.r.fin;
      return { reponse: `${s.r.nom}, c’est parti.${f ? ` Le PC ${f.commande === 'veille' ? 'se mettra en veille' : 's’éteindra'} dans ${direDuree(f.minutes)}.` : ''}`, faire: () => HP.commandes.scene(s.r) };
    }
    const modele = Object.keys(HP.editeur.SCENES).find((m) => [n, nu].includes(HP.normaliser(m)));
    if (modele) return { reponse: `La scène « ${modele} » n’existe pas encore. Je vous l’ai préparée : vérifiez et touchez Enregistrer.`, faire: () => HP.editeur.scene(modele) };
    return null;
  };

  /* ---------- Télécommande vidéo ---------- */
  const comprendreVideo = (phrase) => {
    const n = sansPolitesse(phrase), v = (reponse, commande, fois) => ({ reponse, net: !/ (?:de|en)$/.test(n), faire: async () => {
      const r = await HP.commandes.video(commande, fois);
      return r.envoyee && r.secondes ? { ...r, reponse: `${commande === 'avancer' ? 'J’avance' : 'Je recule'} de ${r.secondes < 100 ? r.secondes + ' secondes' : direDuree(Math.round(r.secondes / 60))}.` } : r.envoyee ? r : { ...r, dit: true };
    } });
    if (/^(?:(?:mets?|passe|active|enleve|quitte|sors)(?: la video| le film| youtube| netflix)?(?: en| du| le| de)? ?)?plein ecran$/.test(n)) return v('C’est fait.', 'plein_ecran');
    if (/^(?:(?:mets?|active|affiche|enleve|coupe|change|retire|desactive) )?(?:les |des )?sous titres$/.test(n)) return v('C’est fait.', 'sous_titres');
    const m = n.match(/^(avance|recule|reviens en arriere|retour en arriere)(?: (?:la video|le film))?(?: de)?(?: (\d{1,3}|une?|deux|trois|quatre|cinq|dix|quinze|vingt|trente|quarante|cinquante) (secondes?|minutes?))?$/);
    if (!m) return null;
    const s = m[2] ? (Number(m[2]) || MOTS[m[2]]) * (m[3].startsWith('min') ? 60 : 1) : 10;
    if (s > 300) return { reponse: 'Je peux avancer ou reculer de cinq minutes au maximum.' };
    return v(m[1] === 'avance' ? 'J’avance.' : 'Je recule.', m[1] === 'avance' ? 'avancer' : 'reculer', Math.max(1, Math.round(s / 10)));
  };

  /* ---------- YouTube sur la télé ---------- */
  const SUR_TELE = /\b(?:sur|a|dans) (?:la |ma )?(?:tele|television|televiseur)\b/, SUR_PC = /\bsur (?:le |mon |l )?(?:pc|ordinateur|ordi)\b/;
  const comprendreTele = (phrase) => {
    const dite = SUR_TELE.test(phrase);
    if (SUR_PC.test(phrase) || !(dite || HP.reglages.tele)) return null;
    const n = sansPolitesse(phrase.replace(SUR_TELE, ' ').replace(/\s+/g, ' ').trim());
    const ordre = (reponse, commande, requete) => ({ reponse, faire: async () => {
      const r = await HP.commandes.tele(commande, requete);
      return !r.envoyee ? { ...r, dit: true } : commande === 'video' ? { ...r, reponse: `Je lance ${r.titre} sur la télé.` } : r;
    } });
    if (dite && /^(?:mets? (?:en )?pause|pause|stop|arrete)$/.test(n)) return ordre('Je mets la télé en pause.', 'pause');
    if (dite && /^(?:reprends?|lecture|play|continue)(?: la (?:lecture|video))?$/.test(n)) return ordre('Je reprends la lecture sur la télé.', 'lecture');
    if (!/\byou ?tube\b/.test(n) || /\b(?:plein ecran|sous titres)\b/.test(n)) return null;
    if (/^(?:ferme|fermer|quitte|quitter|eteins) you ?tube$/.test(n)) return ordre('Je ferme YouTube sur la télé.', 'fermer');
    if (/^(?:(?:ouvre|ouvres|ouvrir|lance|lances|lancer|mets|met|mettre|demarre|va|affiche) (?:moi |nous )?(?:sur )?)?you ?tube$/.test(n)) return ordre('J’ouvre YouTube sur la télé.', 'ouvrir');
    const m = n.match(/^(?:ouvre|lances?|lancer|mets?|mettre|joues?|regarder?|recherches?|rechercher|cherches?|chercher|trouves?|trouver) (?:moi |nous )?(.+)$/);
    const sujet = m && m[1].replace(/ ?\b(?:sur|dans|avec) you ?tube\b ?/, ' ').replace(/^you ?tube (?:et )?(?:mets?|lance|cherche)? ?/, '').trim().replace(/^(?:la |une |des )?(?:video|videos|chanson|musique) (?:de |d |du |des )?/, '').replace(/^(?:des|de la|du|de|d) /, '');
    return sujet && !/\byou ?tube\b/.test(sujet) ? ordre(`Je cherche ${sujet} pour la télé.`, 'video', sujet) : null;
  };

  /* ---------- Films et musiques du PC ---------- */
  const comprendreFichier = (phrase) => {
    const n = sansPolitesse(phrase);
    if (/^(?:montre|affiche|ouvre|voir)?(?: moi)? ?(?:mes|les) (?:films?|videos?|musiques?|fichiers?|series?)(?: et (?:mes )?(?:musiques?|films?|series?))?(?: du pc| de l ordinateur)?$/.test(n) || /^(?:mets?|lance|joue) (?:moi |nous )?un film$/.test(n)) {
      return { reponse: 'Voici vos films et musiques.', faire: () => HP.vues.aller('fichiers') };
    }
    if (/^(?:mets?|lance|joue)(?: moi| nous)? (?:de )?la musique$/.test(n)) return { reponse: 'Je lance la lecture.', faire: () => HP.commandes.medias({ action: 'lecture', commande: 'lecture' }) };
    const m = n.match(/^(?:mets?|mettre|lances?|lancer|joues?|jouer|lis|lire|ouvre|regarder?) (?:moi |nous )?(?:(?:le|la|l|un|une|mon|ma) )?(film|video|episode|serie|dessin anime|musique|chanson|morceau|titre|album) (?:(?:qui s )?appelee? )?(.+)$/);
    if (!m || /\b(?:pause|lecture|suivante?|precedente?|fort|forte|muet|volume|google|youtube|spotify|netflix|deezer|disney|twitch|plein ecran)\b/.test(m[2])) return null;
    const son = ['musique', 'chanson', 'morceau', 'titre', 'album'].includes(m[1]), recherche = m[2].replace(/ (?:du pc|sur le pc|sur l ordinateur|sur la tele)$/, '').replace(son ? /^(?:de |d |du )/ : /^$/, '');
    return { reponse: `Je lance ${recherche}.`, faire: async () => { const r = await HP.commandes.lire({ recherche, genre: son ? 'son' : 'video' }); return r.envoyee ? { ...r, reponse: `Je lance ${r.titre}.` } : { ...r, dit: true, raison: r.raison.startsWith('Je ne trouve pas') ? `Je ne trouve pas « ${recherche} » dans les films et musiques du PC.` : r.raison }; } };
  };

  /* ---------- Veille, arrêt, minuterie ---------- */
  const MOTS = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, dix: 10, quinze: 15, vingt: 20, trente: 30, quarante: 40, 'quarante cinq': 45, cinquante: 50, soixante: 60 };
  /* « dans une heure et demie » devient 90. Rend null si aucune durée n'est dite. */
  const minutesDites = (phrase) => {
    const n = Object.entries(MOTS).reverse().reduce((t, [mot, v]) => t.replace(new RegExp(`\\b${mot}\\b(?= (heures?|h|minutes?|min|demi|quart)\\b)`, 'g'), v), phrase);
    if (/\b(1 )?demi heure\b/.test(n) && !/heures? et demie?/.test(n)) return 30;
    if (/\bquarts? d heure\b/.test(n)) return /\b3 quarts?/.test(n) || /trois quarts/.test(phrase) ? 45 : 15;
    const h = n.match(/\b(\d{1,2}) ?h(?:eures?)?\b ?(?:et )?(\d{1,2}|quart|demie?)?/) || n.match(/\b(\d{1,2})h(\d{2})\b/);
    if (h) return Number(h[1]) * 60 + ({ quart: 15, demi: 30, demie: 30 }[h[2]] ?? (Number(h[2]) || 0));
    const m = n.match(/\b(\d{1,3}) ?min(?:utes?)?\b/);
    return m ? Number(m[1]) : null;
  };
  const direDuree = (m) => (m < 60 ? `${m} minute${m > 1 ? 's' : ''}` : `${Math.floor(m / 60)} heure${m >= 120 ? 's' : ''}${m % 60 ? ' ' + (m % 60) : ''}`);
  const comprendreEnergie = (n) => {
    const prevu = HP.connexion.extinction, PC = /\b(pc|ordinateur|ordi|machine)\b/;
    if (/\b(annule[rz]?|n eteins pas|ne t eteins pas)\b/.test(n) && (prevu || /\b(extinction|arret|minuterie|veille|redemarrage)\b/.test(n))) {
      return prevu ? { reponse: 'C’est annulé. Le PC reste allumé.', faire: () => HP.commandes.energie('annuler') } : { reponse: 'Aucun arrêt n’est prévu.' };
    }
    if (/\bcombien de temps\b.*\b(extinction|arret|veille|eteigne|s eteint)\b/.test(n)) {
      return { reponse: prevu ? `Il reste ${direDuree(Math.max(1, Math.round((prevu.fin - Date.now()) / 60000)))}.` : 'Aucun arrêt n’est prévu.' };
    }
    if (/\b(allume[rsz]?|reveille[rsz]?|demarre[rsz]?) (le |l |mon |ce )(pc|ordinateur|ordi)\b/.test(n)) {
      return HP.connexion.etat === 'relie' ? { reponse: 'Le PC est déjà allumé.' }
        : { reponse: HP.allumage.pret() ? 'Je demande l’allumage du PC.' : 'Il faut d’abord préparer l’allumage. Voici comment faire.', faire: () => HP.allumage.lancer() };
    }
    if (/^(pourquoi|comment|est ce que|quand|qui|que) /.test(n) || /\b(son|volume|musique|video)\b/.test(n)) return null;
    let commande = null;
    if (/\b(redemarre[rsz]?|relance le (pc|ordinateur))\b/.test(n)) commande = 'redemarrer';
    else if (/\ben veille\b/.test(n) && /\b(mets?|mettre|mais|passer?|place)\b/.test(n)) commande = 'veille';
    else if (/\b(eteins?|eteint|eteindre|eteignez)\b/.test(n)) {
      if (!PC.test(n) && /\b(eteins?|eteint|eteindre|eteignez) (la|le|les|l|ma|mon|mes) /.test(n)) return { reponse: 'Je ne peux éteindre que le PC.' };
      commande = 'eteindre';
    } else if (/\b(arrete[rz]?|coupe[rz]?) (le |l |mon |ce )(pc|ordinateur|ordi)\b/.test(n)) commande = 'eteindre';
    if (!commande) return null;
    const m = minutesDites(n);
    if (m === null && /\b(dans|d ici)\b/.test(n)) return { reponse: 'Je n’ai pas compris la durée. Dites par exemple « éteins dans 30 minutes ».' };
    if (m > 720) return { reponse: 'Je peux attendre douze heures au maximum.' };
    const quoi = { veille: 'Je mets le PC en veille', eteindre: 'J’éteins le PC', redemarrer: 'Je redémarre le PC' }[commande];
    const quand = m ? `dans ${direDuree(m)}` : commande === 'veille' ? 'dans quelques secondes' : 'dans trente secondes';
    return { reponse: `${quoi} ${quand}. Dites « annule » pour changer d’avis.`, faire: () => HP.commandes.energie(commande, m || 0) };
  };

  const QUESTION = /^(pourquoi|comment|combien|explique|raconte|parle moi|qui |qu est ce|c est quoi|que |quel |quelle |quels |quelles |quand |ou |est ce que|penses tu|connais tu)/;
  const SIMPLE = /\b(heure|date|quel jour|qui es tu|ton nom|sais tu faire|peux tu faire|sais faire)\b/;
  /* « vague » : la demande n'a pas été comprise ; le modèle de conversation prend le relais s'il existe.
     Rend { reponse, faire? } sans rien exécuter : on peut donc le tester seul. */
  const comprendre = (texte) => {
    const brut = texte.trim().replace(/^\s*(?:(?:ok|dis|hey|hé)\s+)?seven\b[\s,:!.]*/i, '');
    const n = HP.normaliser(brut.replace(/(\d) ?%/g, '$1 pour cent'));

    if (!n) return { reponse: 'Je suis là. Que voulez-vous ouvrir ou rechercher ?' };

    const scene = comprendreScene(n);
    if (scene) return scene;
    const niveau = /^(?:mets?|mettre|passe|regle|monte|baisse|descends)\b/.test(n) && comprendreMedia(n);
    if (niveau && / a \d{1,3}(?: pour cent)?$/.test(enChiffres(n))) return niveau;
    const tele = comprendreTele(n), surPC = SUR_PC.test(n);
    if (tele) return tele;
    const cherche = brut.match(VERBE_CHERCHER);
    if (cherche) {
      let sujet = cherche[2].replace(/[.!?\s]+$/, ''), moteur = HP.reglages.moteur;
      const cible = sujet.match(/^(?:(.*)\s)?(?:sur|dans)\s+(google|youtube)$/i) ;
      const debut = sujet.match(/^(?:sur|dans)\s+(google|youtube)\s+(.+)$/i);
      if (debut) { moteur = debut[1].toLowerCase(); sujet = debut[2]; }
      else if (cible && cible[1]) { moteur = cible[2].toLowerCase(); sujet = cible[1]; }
      sujet = sujet.replace(/^(?:sur\s+)?(?:(?:des|de la|du|de)\s+|de l[’']\s*|d[’'])?/i, '').trim();
      if (sujet) return { reponse: `Compris : rechercher « ${sujet} » sur ${HP.commandes.MOTEURS[moteur].nom}.`, faire: () => HP.commandes.rechercher(sujet, moteur, surPC) };
    }
    const video = comprendreVideo(n);
    if (video) return video;
    const fichier = comprendreFichier(n);
    if (fichier) return fichier;
    const energie = comprendreEnergie(n);
    if (energie) return energie;
    /* Une vraie question ne doit pas être prise pour une commande parce qu'elle contient « son » ou « suivant ». */
    if (HP.connexion.conversation && QUESTION.test(n) && !SIMPLE.test(n)) return { reponse: '', vague: true };
    const logiciel = trouverLogiciel(n);
    if (logiciel?.precise) return logiciel;
    const r = trouverRaccourci(n);
    const ouvrir = r && { net: n.endsWith(HP.normaliser(r.nom)), reponse: `Compris : ouvrir ${r.nom}.`, faire: () => HP.commandes.ouvrir(r, surPC) };
    if (r && /\b(ouvre|ouvres|ouvrir|lance|lances|lancer|raccourci|va sur|aller sur)\b/.test(n)) return ouvrir;
    const media = comprendreMedia(n);
    if (media) return media;
    if (/\b(accueil|tableau de bord)\b/.test(n)) return { reponse: 'Retour à l’accueil.', faire: async () => {
      HP.vues.aller('accueil');
      return HP.connexion.etat === 'relie' ? HP.commandes.accueil() : null;
    } };
    if (/\b(reglages?|parametres?)\b/.test(n)) return { reponse: 'J’ouvre les réglages.', faire: () => HP.editeur.reglages() };
    if (/\b(ajoute|ajouter|cree|creer)\b/.test(n)) return { reponse: 'Voici le formulaire pour créer un raccourci.', faire: () => HP.editeur.raccourci() };

    if (r && (VERBE_OUVRIR.test(n) || n === HP.normaliser(r.nom))) return ouvrir;
    if (logiciel) return logiciel;
    if (VERBE_OUVRIR.test(n)) return { reponse: 'Je ne trouve ni raccourci ni logiciel à ce nom. Vous pouvez ajouter un raccourci avec le bouton plus.', vague: true };

    if (/\b(quelle heure (est|il)|l heure$|heure est il)/.test(n) || n === 'heure') {
      const m = new Date();
      return { reponse: `Il est ${m.getHours()} heures ${m.getMinutes() || 'pile'}.` };
    }
    if (/\b(date|quel jour)\b/.test(n)) return { reponse: 'Nous sommes le ' + new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }) + '.' };
    if (/\b(bonjour|bonsoir|salut|coucou)\b/.test(n)) return { reponse: 'Bonjour. Tous les systèmes de l’interface sont prêts.' };
    if (/\b(merci)\b/.test(n)) return { reponse: 'Avec plaisir.' };
    if (/\b(qui es tu|ton nom|tu es qui)\b/.test(n)) return { reponse: 'Je suis SEVEN, l’assistant de HOME PC. Je commande le PC, je lance vos recherches et je réponds à vos questions simples.' };
    if (/\b(aide|que sais tu|peux tu faire|sais faire)\b/.test(n)) return { reponse: 'Demandez-moi d’ouvrir un raccourci ou un logiciel du PC, de lancer une recherche, de mettre en pause, de régler le volume, de passer en plein écran, de lancer un film ou une musique du PC, de jouer une scène comme « soirée film », d’éteindre le PC, de revenir à l’accueil ou de donner l’heure.' };
    return { reponse: 'Je ne sais pas encore répondre à cela. Essayez « ouvre YouTube » ou « recherche des films de science-fiction ». Pour une vraie conversation, branchez un modèle depuis la page du PC.', vague: true };
  };

  /* ---------- Conversation ---------- */
  const fil = [];
  const ajouter = (qui, texte, lien) => {
    fil.push({ qui, texte, lien });
    document.dispatchEvent(new Event('fil'));
  };

  /* Demande au modèle branché sur le PC. Son éventuelle action repasse par les commandes habituelles, vérifiées par le PC. */
  const converser = async () => {
    const tours = fil.slice(-9).filter((m) => m.texte).map(({ qui, texte }) => ({ qui, texte: texte.slice(0, 1200) }));
    const { reponse, action: a } = await HP.connexion.appeler('api/converser', { tours }, 58000);
    if (!a) return { reponse };
    const faire = {
      ouvrir: () => HP.commandes.ouvrir(HP.raccourcis.tous().find((r) => r.nom === a.nom)),
      rechercher: () => HP.commandes.rechercher(a.requete, a.moteur),
      lecture: () => HP.commandes.medias({ action: 'lecture', commande: a.commande }),
      volume: () => HP.commandes.medias({ action: 'volume', niveau: a.niveau, pas: a.pas, muet: a.muet }),
    }[a.type];
    return { reponse, faire: a.type === 'ouvrir' && !HP.raccourcis.tous().some((r) => r.nom === a.nom) ? null : faire };
  };

  let tour = 0;
  HP.ultron = {
    fil, comprendre,
    /* parle : la demande vient du micro, les anneaux ont déjà tourné pendant la transcription. */
    async demander(texte, parle = false) {
      const moi = ++tour, actuel = () => moi === tour;
      HP.voix.amorcer();
      ajouter('vous', texte);
      HP.sphere.etat('reflexion');
      if (!parle) await pause(350); /* le temps de voir tourner les anneaux */
      if (!actuel()) return;
      let compris = comprendre(texte);
      if (compris.vague && HP.connexion.conversation) {
        try { compris = await converser(); } catch (e) { compris = { reponse: e.message }; if (actuel()) HP.sphere.eclat(false); }
        if (!actuel()) return;
      }
      const { faire } = compris;
      let { reponse } = compris;
      let resultat;
      if (faire) {
        HP.sphere.etat('execution');
        if (compris.net) HP.voix.preparer(reponse); /* la voix se fabrique pendant que le PC agit */
        [resultat] = await Promise.all([faire(), pause(parle ? 250 : 500)]);
        if (!actuel()) return;
        reponse = resultat?.reponse || reponse; /* le vrai titre trouvé par le PC */
      }
      if (resultat?.dit) reponse = resultat.raison;
      const suite = resultat && resultat.envoyee === false && !resultat.dit
        ? ` Mais cela n’a pas marché. ${resultat.raison}` : '';
      ajouter('ultron', reponse + suite, resultat && !resultat.envoyee ? resultat.lien : null);
      await HP.voix.dire(reponse + suite);
      if (actuel()) HP.sphere.etat(document.activeElement?.id === 'saisie' ? 'ecoute' : 'repos');
    },
    /* Le micro prend la main : SEVEN se tait et oublie la réponse en cours. */
    interrompre() { tour++; HP.voix.taire(); },
    /* Sert à l'aperçu des états et au bouton d'essai de la voix. */
    async montrer(etat) {
      const moi = ++tour;
      HP.voix.taire();
      if (etat === 'parole') {
        HP.voix.amorcer();
        HP.sphere.etat('parole');
        const exemple = 'Bonjour, je suis SEVEN. Voici comment la sphère s’anime quand je parle.';
        if (!await HP.voix.dire(exemple)) { if (moi === tour) HP.sphere.parler(exemple, 1); await pause(5000); }
      } else {
        HP.sphere.etat(etat);
        if (etat === 'repos') return;
        if (etat === 'execution') HP.sphere.eclat(true);
        await pause(4500);
      }
      if (moi === tour) HP.sphere.etat('repos');
    },
  };
})();
