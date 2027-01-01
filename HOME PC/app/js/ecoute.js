/* Le micro : enregistre une phrase, s'arrête au silence, la fait transcrire par le PC et la donne à SEVEN.
   SEVEN écoute son nom dès que l'application est affichée, sauf si le micro est coupé. Rien ne part sur Internet. */
(() => {
  const FREQUENCE = 16000, MAXIMUM = 25, SILENCE = 1.1, SANS_VOIX = 7;
  let session = null, passage = 0;

  const son16 = (blocs, origine) => {
    /* Ramène le son à 16 kHz en faisant la moyenne des échantillons voisins. */
    const total = blocs.reduce((n, b) => n + b.length, 0), tout = new Float32Array(total);
    let ou = 0;
    for (const b of blocs) { tout.set(b, ou); ou += b.length; }
    const pas = origine / FREQUENCE, sortie = new DataView(new ArrayBuffer(Math.floor(total / pas) * 2));
    for (let i = 0; i < sortie.byteLength / 2; i++) {
      const a = Math.floor(i * pas), b = Math.max(a + 1, Math.min(total, Math.floor((i + 1) * pas)));
      let s = 0;
      for (let j = a; j < b; j++) s += tout[j];
      sortie.setInt16(i * 2, Math.max(-1, Math.min(1, s / (b - a))) * 32767, true);
    }
    return sortie.buffer;
  };

  /* ---------- Corrections : les mots courts que la reconnaissance confond souvent ---------- */
  const distance = (a, b) => {
    let ligne = [...Array(b.length + 1).keys()];
    for (let i = 1; i <= a.length; i++) {
      const suite = [i];
      for (let j = 1; j <= b.length; j++) suite[j] = Math.min(ligne[j] + 1, suite[j - 1] + 1, ligne[j - 1] + (a[i - 1] !== b[j - 1]));
      ligne = suite;
    }
    return ligne[b.length];
  };
  /* ---------- Le nom « SEVEN » ----------
     Il se dit à l'anglaise (« sèveune ») dans une phrase française : la reconnaissance écrit « Seven », mais aussi « 7. », « Hey7 », « Sven » ou « seventh ».
     Les formes sûres suffisent en tête de phrase.
     Les formes douteuses, ou le nom dit au milieu, ne comptent que si une commande connue suit. */
  const AVANT = '(?:(?:ok|okay|dis|dit|dix|[hp]ey|pay|hé|eh|et|bon|alors)[\\s,]+)?';
  const SUR = new RegExp(`^${AVANT}(?:s[eéè]v[eéè]nn?e?s?|seventh|se ven|sevn|sèvne|(?:hey|hé|ok|okay)[\\s,]*7|c[eé]venn?e?s?|cven|cevain|sévin|suver)(?![a-zà-ÿ])[\\s,.!?]*`, 'i');
  const DOUTE = new RegExp(`^${AVANT}(?:c['’]est (?:à )?ven[a-z]*|(?:ce|se|sé|ses|ces|cette|c['’]est|sa|ça) (?:vins?|ver|vent|vaine?|veines?|vènes?|vennes?|ven)|[a-zà-ÿ]{0,4}[sc][eéè]v['’]?[eéèi]?nn?e?s?|s[eéè]ve?|sovene|sème|s ven|even|vennes|dixène|se veine|svene?|a ?7|7|17|sept)(?![a-zà-ÿ])[\\s,.!?]*`, 'i');
  const ORDRE = /^(?:peux[- ]tu |tu peux )?(?:ouvre|lance|met|mont(?:r?e|ez) le (?:son|volume)|baisse|coupe|remet|pause|stop|arr[eê]te|reprend|relance|[eé]tein|red[eé]marre|re?cherche|cherche|trouve|joue|avance|recule|passe|plein [eé]cran|(?:le )?(?:son|volume) |volume|chanson|musique|titre|vid[eé]o|moins fort|plus fort|suivant|pr[eé]c[eé]dent|annule|quelle heure|quel jour|affiche|retour|soir[eé]e)/i;
  const MILIEU = /^.*(?:[^a-zà-ÿ](?:s[eéè]v[eéè]nn?e?|sven|c[eé]ven)[\s,.!?]+|(?:[.,!?] |\bhey )7[.,!?]+\s*)/i;
  /* Les ordres que la reconnaissance déforme : « mais le son », « montre le son », « volume A25 »… */
  const redresser = (texte) => texte
    .replace(/\b(a|à) ?(?=\d)/gi, 'à ')
    .replace(/\bmontre (?=le (?:son|volume|sang)\b)/i, 'monte ')
    .replace(/^((?:SEVEN, )?)(?:mais|m[eê]t|mes|mai|m'est|mets?)[ -](?=(?:le |la |les |du |de la |sur )?(?:volume|son|sang|song|sons|lecture|musique|suivant|muet)\b)/i, '$1mets ')
    .replace(/\b((?:re)?mets|(?:re)?monte[rz]?|augmente[rz]?|baisse[rz]?|diminue[rz]?|coupe[rz]?|remet(?:s|tre)?)( un peu)? (?:le|de|du|les) (?:sang|cent|sens|song|sons|soin)\b/gi, '$1$2 le son')
    .replace(/\b(?:mais|mets?|mes|mai|mise|mettez) en (?:pose|pause|pouce|pos|plus)\b/gi, 'mets en pause')
    .replace(/^((?:SEVEN, )?)(?:lan|lens|lent|l'an|lance|blanc) (?=\S+[.!?]*$)/i, '$1lance ');
  /* Rend null si SEVEN n'est pas appelé, sinon ce qui suit son nom. */
  const appel = (texte) => {
    /* « Seven, ouvre » s'entend parfois d'un seul trait : « c'est venouvre », « sève nouvre ». */
    const t = texte.trim().replace(/^(?:c['’]est v|ce v|s[eéè]v|c[eé]v|s v)[eéè]? ?n?ouvre(?![a-zà-ÿ])/i, 'Seven ouvre');
    const sur = t.match(SUR);
    if (sur) return t.slice(sur[0].length).trim();
    for (const forme of [DOUTE, MILIEU]) {
      const m = t.match(forme), suite = m && redresser(t.slice(m[0].length).trim());
      if (suite && ORDRE.test(suite) && !HP.ultron.comprendre(suite).vague) return suite;
    }
    return null;
  };

  const corriger = (texte, noms) => {
    const suite = appel(texte);
    let t = redresser(suite ? 'SEVEN, ' + suite : texte.trim());
    /* « Ouvre dissonnait plus » : cherche le raccourci dont le nom ressemble le plus. */
    const m = t.match(/^((?:SEVEN, )?(?:peux-tu |tu peux )?(?:ouvre[sz]?|ouvrir|lance[sz]?|lancer|mets|va sur) )(.+?)((?:,? s['’ ]?il (?:te|vous) pla[iî]t)?[.!?]*)$/i);
    if (m) {
      const dit = HP.normaliser(m[2]);
      const connu = noms.some((n) => (' ' + dit + ' ').includes(' ' + HP.normaliser(n) + ' '));
      if (!connu && dit.length >= 4 && !/\b(volume|son|pause|lecture|suivant|precedent)\b/.test(dit)) {
        const proches = noms.map((n) => { const c = HP.normaliser(n.replace(/\+/g, ' plus')).replace(/ /g, ''); return { n, e: distance(dit.replace(/ /g, ''), c) / Math.max(c.length, 1) }; }).sort((a, b) => a.e - b.e);
        if (proches[0] && proches[0].e <= 0.4) t = m[1] + proches[0].n + m[3];
      }
    }
    return t;
  };

  /* Le PC charge l'écoute et la voix avant d'en avoir besoin, et les garde prêtes tant qu'on écoute. */
  const preparer = () => HP.connexion.appeler('api/ecoute/preparer', { voix: HP.voix.choixPC(), debit: HP.reglages.debit }).catch(() => {});

  /* ---------- Enregistrement ---------- */
  const liberer = (s) => {
    if (!s || s.fini) return;
    s.fini = true;
    clearTimeout(s.garde);
    s.flux?.getTracks().forEach((p) => p.stop()); /* éteint le témoin du micro et rend le haut-parleur à la voix */
    s.contexte.close().catch(() => {});
    if (session === s) session = null;
    document.dispatchEvent(new Event('micro'));
  };
  const abandonner = (s, message) => {
    if (!s || s.fini) return;
    liberer(s);
    if (document.body.dataset.ultron === 'ecoute') HP.sphere.etat('repos');
    if (message) HP.message(message);
  };

  const terminer = async (s) => {
    if (!s || s.fini) return;
    const { blocs, frequence, parole } = s, moi = ++passage;
    liberer(s);
    if (!parole) { HP.sphere.etat('repos'); HP.message('Je n’ai rien entendu. Touchez le micro et parlez.'); return; }
    HP.sphere.etat('reflexion');
    try {
      const { texte } = await HP.connexion.appeler('api/ecouter', son16(blocs, frequence), 45000);
      if (moi !== passage) return; /* une nouvelle écoute a commencé */
      const phrase = corriger(texte, HP.raccourcis.tous().map((r) => r.nom));
      if (!/[a-zà-ÿ0-9]/i.test(phrase)) { HP.sphere.etat('repos'); HP.message('Je n’ai pas compris. Rapprochez-vous du micro et recommencez.'); return; }
      await HP.ultron.demander(phrase, true);
    } catch (e) {
      if (moi === passage) { HP.sphere.etat('repos'); HP.sphere.eclat(false); HP.message(e.message); }
    }
  };

  const REFUS = {
    NotAllowedError: 'Le micro est refusé. Autorisez-le pour HOME PC dans les réglages du navigateur, puis réessayez.',
    NotFoundError: 'Aucun micro trouvé sur cet appareil.',
    NotReadableError: 'Le micro est déjà utilisé par une autre application.',
  };

  /* Ouvre le micro et envoie chaque petit bloc de son à s.capter. */
  const brancher = async (s) => {
    const flux = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    if (s.fini) { flux.getTracks().forEach((p) => p.stop()); return; }
    s.flux = flux;
    await s.contexte.audioWorklet.addModule('js/capteur.js');
    if (s.fini) { flux.getTracks().forEach((p) => p.stop()); return; }
    const capteur = new AudioWorkletNode(s.contexte, 'capteur', { numberOfOutputs: 1 });
    capteur.port.onmessage = (e) => s.capter?.(e.data);
    s.source = s.contexte.createMediaStreamSource(flux);
    s.source.connect(capteur);
    s.capteur = capteur;
    capteur.connect(s.contexte.destination); /* le capteur ne sort aucun son : il doit seulement être branché */
    /* Sans appui préalable, certains navigateurs laissent cette demande en attente : on ne reste pas bloqué dessus. */
    if (s.contexte.state !== 'running') await Promise.race([s.contexte.resume(), new Promise((r) => setTimeout(r, 1500))]);
  };
  const puissance = (bloc) => { let somme = 0; for (const x of bloc) somme += x * x; return Math.sqrt(somme / bloc.length); };

  const demarrer = async () => {
    passage++;
    HP.ultron.interrompre();
    HP.voix.amorcer();
    /* Créé pendant l'appui : sinon l'iPhone le laisse en pause. */
    const contexte = new (window.AudioContext || window.webkitAudioContext)();
    const s = session = { contexte, blocs: [], parole: false, silence: 0, duree: 0, fond: 0.004, fini: false, frequence: contexte.sampleRate };
    contexte.resume().catch(() => {});
    document.dispatchEvent(new Event('micro'));
    preparer();
    try {
      await brancher(s);
    } catch (e) {
      abandonner(s, REFUS[e.name] || 'Le micro n’a pas pu démarrer sur cet appareil.');
      return;
    }
    if (s.fini) return;
    HP.sphere.etat('ecoute');
    /* Filet de sécurité si aucun son n'arrive (micro coupé par le téléphone). */
    s.garde = setTimeout(() => { if (!s.duree) abandonner(s, 'Le micro ne transmet aucun son. Touchez-le à nouveau.'); }, 4000);
    s.capter = (bloc) => {
      if (s.fini) return;
      const temps = bloc.length / s.frequence;
      const force = puissance(bloc), seuil = Math.max(0.01, s.fond * 3);
      s.duree += temps;
      s.blocs.push(bloc);
      HP.sphere.niveau(Math.min(1, Math.sqrt(Math.max(0, force - s.fond)) * 2.6));
      if (force > seuil) {
        s.haut = (s.haut || 0) + temps;
        if (s.haut > 0.12) s.parole = true;
        s.silence = 0;
      } else {
        s.haut = 0; s.silence += temps;
        s.fond += (force - s.fond) * 0.08; /* s'habitue au bruit de la pièce */
      }
      if (!s.parole) {
        const garder = Math.ceil(0.6 / temps); /* juste avant la parole, pour ne pas couper le premier mot */
        if (s.blocs.length > garder && force <= seuil) s.blocs.splice(0, s.blocs.length - garder);
        if (s.duree > SANS_VOIX) terminer(s);
      } else if (s.silence > SILENCE || s.duree > MAXIMUM) terminer(s);
    };
  };

  /* Pourquoi le micro ne peut pas servir ici, et quoi faire. */
  const obstacle = () => {
    if (HP.connexion.etat !== 'relie') return () => HP.editeur.liaison();
    if (HP.connexion.ecoute !== 'prete') return () => HP.editeur.micro('ecoute');
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode) return () => HP.editeur.micro('secure');
    return null;
  };

  /* ---------- Toujours à l'écoute : attend le mot « SEVEN » ----------
     Démarre tout seul (voir « assurer »). Marche seulement quand HOME PC est affiché : un téléphone coupe le micro des pages en arrière-plan.
     Chaque phrase entendue est transcrite par le PC ; sans le mot « SEVEN », elle est oubliée. */
  const FENETRE = 8000, LONG = 10, PAUSE = 0.25, FIN = 0.8;

  /* Le bruit de la pièce. Une musique qui passe en fait partie : sans cela, la phrase ne semblerait jamais finie tant qu'elle joue. */
  const part = (liste, p) => [...liste].sort((a, b) => a - b)[Math.floor(liste.length * p)] || 0;
  const bruit = () => {
    let calme = [], tout = [], fond = 0.004, n = 0;
    return {
      /* Rend le seuil au-dessus duquel quelqu'un parle. « duree » : depuis combien de secondes une phrase est en cours. */
      seuil(force, temps, parle, duree) {
        const garder = Math.ceil(2.5 / temps);
        tout.push(force); if (tout.length > garder) tout.shift();
        if (!parle) { calme.push(force); if (calme.length > garder) calme.shift(); }
        if (++n % 4 === 0) {
          if (!parle) fond = part(calme, 0.5);
          /* Un son continu depuis plus de trois secondes n'est pas une voix, qui a des creux : il devient le bruit de fond. */
          else if (duree > 3) { const bas = part(tout, 0.25); if (bas > fond) { fond = bas; calme = [bas]; } }
        }
        return Math.max(0.01, fond * 2, Math.min(fond * 3, 0.018));
      },
      get fond() { return fond; },
    };
  };

  let veille = null;
  const attend = (v) => v.jusqua > performance.now();
  const couper = (v) => { v.flux?.getTracks().forEach((p) => p.stop()); v.source?.disconnect(); v.capteur?.disconnect(); v.flux = v.source = v.capteur = null; vider(v); v.reste = null; };
  /* « essai » : la transcription lancée pendant une courte pause, avant d'être sûr que la phrase est finie. */
  const vider = (v) => { v.blocs = []; v.parole = false; v.silence = v.haut = v.duree = v.vuA = 0; v.essai = null; v.suivre = true; v.avant = ''; };
  const reposer = (v) => { v.jusqua = 0; if (!v.occupe && ['ecoute', 'reflexion'].includes(document.body.dataset.ultron)) HP.sphere.etat('repos'); };
  const ecouterLaSuite = (v) => {
    v.jusqua = performance.now() + FENETRE;
    HP.sphere.etat('ecoute');
    clearTimeout(v.minuteur);
    const finir = () => { if (veille !== v || !v.jusqua) return; if (v.parole || v.envoi) { v.minuteur = setTimeout(finir, 500); return; } reposer(v); };
    v.minuteur = setTimeout(finir, FENETRE);
  };
  const garderEcran = async (v) => { try { v.ecran = await navigator.wakeLock?.request('screen'); if (v.fini) v.ecran?.release(); } catch { /* l'écran pourra s'éteindre */ } };

  const arreterVeille = (message) => {
    const v = veille;
    if (!v) return;
    veille = null;
    v.fini = true;
    clearTimeout(v.minuteur); clearTimeout(v.rappel); clearInterval(v.garde);
    couper(v);
    v.contexte.close().catch(() => {});
    v.ecran?.release().catch(() => {});
    reposer(v);
    document.dispatchEvent(new Event('micro'));
    if (message) HP.message(message);
  };

  const obeir = async (v, phrase) => {
    /* Le micro s'éteint pendant la réponse : SEVEN ne s'entend pas parler et sa voix garde son volume. */
    v.occupe = true;
    v.jusqua = 0;
    clearTimeout(v.rappel);
    /* Avant le tout premier appui, l'iPhone ne laisse jouer un son que si le micro est ouvert : on le garde, sans l'écouter. */
    if (HP.voix.touche) couper(v);
    try {
      if (phrase) await HP.ultron.demander(phrase, true); else await HP.voix.dire('Oui ?');
    } finally { v.occupe = false; }
    if (veille !== v) return;
    if (!v.flux) { try { await brancher(v); } catch (e) { echec(e); return; } }
    if (!phrase && veille === v) ecouterLaSuite(v);
  };

  /* Le téléphone et la tablette entendent le même appel : le PC désigne celui qui répond. « force » : on vient de toucher cet appareil ou de l'appeler. */
  const estPourMoi = async (entendu, force) => {
    try { return (await HP.connexion.appeler('api/ecoute/appel', { age: Math.min(60, (performance.now() - entendu) / 1000), force }, 3000)).repondre !== false; } catch { return true; }
  };

  const noms = () => HP.raccourcis.tous().map((r) => r.nom);
  const transcrire = (v, blocs) => HP.connexion.appeler('api/ecouter', son16(blocs, v.frequence), 20000).then((r) => { v.pannes = 0; return r.texte; });

  /* Fait ce que dit la phrase. « entendu » : le moment où elle a été dite. */
  const traiter = async (v, texte, suite, entendu) => {
    const apres = appel(texte), phrase = corriger(apres === null ? texte : apres, noms());
    const plein = /[a-zà-ÿ0-9]/i.test(phrase);
    if (apres !== null && !await estPourMoi(entendu, suite)) { if (suite) reposer(v); return; }
    if (veille !== v || v.occupe) return;
    if (plein && (apres !== null || suite)) await obeir(v, phrase);
    else if (apres !== null) {
      /* Le nom seul : le micro reste ouvert, car la demande suit souvent. « Oui ? » ne vient que si rien ne suit. */
      ecouterLaSuite(v);
      clearTimeout(v.rappel);
      v.rappel = setTimeout(() => { if (veille === v && attend(v) && !v.parole && !v.envoi && !v.occupe) obeir(v, ''); }, 1200);
    } else if (suite) ecouterLaSuite(v);
  };
  const rate = (v, suite) => {
    if (veille === v && ++v.pannes >= 3) { arreterVeille(); attendre(); } else if (suite) reposer(v);
  };

  /* La phrase est finie. « pret » : sa transcription, si elle a déjà commencé. */
  const juger = async (v, blocs, pret = null, entendu = performance.now()) => {
    if (v.envoi) { v.reste = { blocs, pret, entendu }; return; } /* le PC termine la phrase d'avant : celle-ci passe juste après */
    v.envoi = true;
    const suite = attend(v);
    if (suite) HP.sphere.etat('reflexion');
    try {
      let texte = await (pret || transcrire(v, blocs));
      /* Un nombre a pu être coupé (« cinq… » pour « cinquante ») : on réécoute la phrase entière. */
      if (pret && blocs && /\d|\b(?:cinq|six|sept|dix|vingt|quatre|trente|soixante)\b/i.test(texte) && !/(?:%|pour cent)[.!?]*$/i.test(texte)) texte = await transcrire(v, blocs);
      if (veille !== v || v.occupe) return;
      await traiter(v, texte, suite, entendu);
    } catch { rate(v, suite); } finally {
      v.envoi = false;
      const r = v.reste;
      v.reste = null;
      if (r && veille === v && !v.occupe) juger(v, r.blocs, r.pret, r.entendu);
    }
  };

  /* Une courte pause suffit pour un ordre complet comme « mets en pause » ou « volume à 50 ». Une recherche ou un arrêt du PC attend la vraie fin. */
  const anticiper = async (v, continu) => {
    const essai = v.essai = { son: transcrire(v, v.blocs.slice()), fini: false }, suite = attend(v), entendu = performance.now(), { blocs } = v, envoyes = blocs.length;
    v.vuA = v.duree;
    essai.son.catch(() => {});
    let texte;
    try { texte = await essai.son; } catch { return; } finally { essai.fini = true; }
    const apres = appel(texte);
    if (apres === null && !suite) {
      /* Une musique ou une conversation : on ne garde que la fin, pour ne pas faire transcrire toujours plus long au PC. */
      if (v.blocs === blocs) { v.suivre = false; blocs.splice(0, Math.max(0, envoyes - Math.ceil(1.5 * v.frequence / blocs[0].length))); }
      return;
    }
    v.suivre = true;
    if (veille !== v || v.occupe || v.envoi || v.essai !== essai) return; /* la personne parle encore, ou la phrase est déjà traitée */
    if (!suite) HP.sphere.etat('ecoute'); /* la sphère montre tout de suite que le nom a été entendu */
    const phrase = corriger(apres === null ? texte : apres, noms()), net = /[a-zà-ÿ0-9]/i.test(phrase) && HP.ultron.comprendre(phrase).net;
    /* Avec une musique forte, la pause ne s'entend pas : deux transcriptions identiques de suite la remplacent. */
    if (net && (!continu || v.avant === phrase)) { vider(v); juger(v, null, essai.son, entendu); }
    v.avant = phrase;
  };

  const demarrerVeille = async () => {
    const contexte = new (window.AudioContext || window.webkitAudioContext)();
    const v = veille = { contexte, frequence: contexte.sampleRate, bruit: bruit(), jusqua: 0, pannes: 0 };
    vider(v);
    contexte.resume().catch(() => {});
    preparer();
    v.capter = (bloc) => {
      v.vu = performance.now();
      /* SEVEN parle ou travaille : on n'écoute pas. */
      if (v.fini || v.occupe || ['parole', 'execution', 'reflexion'].includes(document.body.dataset.ultron)) { if (v.blocs.length) vider(v); return; }
      const temps = bloc.length / v.frequence, force = puissance(bloc), seuil = v.bruit.seuil(force, temps, v.parole, v.duree);
      v.blocs.push(bloc);
      if (attend(v)) HP.sphere.niveau(Math.min(1, Math.sqrt(Math.max(0, force - v.bruit.fond)) * 2.6));
      if (force > seuil) {
        v.haut += temps;
        if (v.haut > 0.12) { v.parole = true; v.silence = 0; if (v.essai && !v.essai.continu) v.essai = null; }
      } else { v.haut = 0; v.silence += temps; }
      if (!v.parole) {
        const garder = Math.ceil(0.6 / temps);
        if (v.blocs.length > garder) v.blocs.splice(0, v.blocs.length - garder);
        return;
      }
      v.duree += temps;
      if (v.silence > FIN || v.duree > LONG) {
        const { blocs, essai } = v, pret = v.silence > FIN && essai && !essai.continu ? essai.son : null;
        const nomVu = document.body.dataset.ultron === 'ecoute' && !attend(v);
        vider(v);
        if (nomVu) HP.sphere.etat('repos');
        juger(v, blocs, pret);
      } else if (v.envoi) { /* le PC est occupé */ }
      else if (v.silence > PAUSE) { if ((!v.essai || v.essai.continu && v.essai.fini) && (v.suivre || v.duree - v.vuA > 1.5)) anticiper(v, false); }
      else if (v.suivre && v.duree - v.vuA > 1.5 && (!v.essai || v.essai.fini)) { anticiper(v, true); if (v.essai) v.essai.continu = true; }
    };
    document.dispatchEvent(new Event('micro'));
    try { await brancher(v); } catch (e) { if (veille === v) echec(e); return; }
    if (veille !== v) return;
    essais = 0;
    garderEcran(v);
    v.pretA = performance.now();
    v.vu = performance.now();
    contexte.onstatechange = () => { v.vu = performance.now(); document.dispatchEvent(new Event('micro')); };
    document.dispatchEvent(new Event('micro'));
    /* Appel téléphonique, Siri… : le micro peut être coupé sans prévenir. */
    v.garde = setInterval(() => { if (performance.now() - v.pretA > 240000) { v.pretA = performance.now(); preparer(); } if (!v.occupe && v.flux && contexte.state !== 'suspended' && performance.now() - v.vu > 8000) { arreterVeille(); attendre(); } }, 3000);
    if (!HP.stockage.lire('veilleVue', false)) {
      HP.stockage.ecrire('veilleVue', true);
      HP.message('SEVEN vous écoute. Dites par exemple « SEVEN, ouvre YouTube », d’une seule traite.');
    }
  };

  /* ---------- Démarrage automatique ---------- */
  let debloque = -1e4, refuse = false, essais = 0, pasAvant = 0;
  /* Après un raté (appel téléphonique, autre application), on réessaie tout seul, de moins en moins souvent. */
  const attendre = () => { pasAvant = performance.now() + Math.min(60000, 2000 * 2 ** essais++); };
  const echec = (e) => {
    /* Un refus ne se redemande pas tout seul : il faut toucher « Activer l'écoute ». */
    if (e.name === 'NotAllowedError' || e.name === 'NotFoundError') { refuse = true; arreterVeille(REFUS[e.name]); } else { arreterVeille(); attendre(); }
  };
  /* Quand on écrit, le micro est rendu au téléphone : sa dictée en a besoin. */
  const ecrit = () => document.activeElement?.matches('textarea, input:not([type=range], [type=checkbox], [type=radio], [type=file], [type=color])');
  const possible = () => !HP.connexion.local && !obstacle();
  const assurer = () => {
    const voulu = HP.reglages.veille && !document.hidden && !ecrit() && possible();
    if (!voulu) { if (veille && !veille.occupe) arreterVeille(); return; }
    if (!veille && !session && !refuse && performance.now() >= pasAvant && !['reflexion', 'execution', 'parole'].includes(document.body.dataset.ultron)) demarrerVeille();
  };
  setInterval(assurer, 2000);
  document.addEventListener('connexion', assurer);
  document.addEventListener('visibilitychange', () => { pasAvant = essais = 0; });
  for (const t of ['focusin', 'focusout']) document.addEventListener(t, () => setTimeout(assurer, 50));
  /* Le premier appui, n'importe où, débloque la voix et, si besoin, le micro. */
  for (const t of ['touchend', 'click', 'keydown']) document.addEventListener(t, () => {
    HP.voix.touche = true;
    HP.voix.amorcer();
    if (HP.ecoute.etatVeille() === 'appui') { debloque = performance.now(); veille.contexte.resume().catch(() => {}); }
  }, true);

  HP.ecoute = {
    corriger, son16, appel, bruit,
    actif: () => !!session,
    veille: () => !!veille,
    /* 'active', 'appui' (un appui est attendu), 'pause' (le micro revient tout seul), 'coupee' ou 'impossible' */
    etatVeille: () => (!HP.reglages.veille ? 'coupee' : veille ? (veille.flux && veille.contexte.state === 'suspended' ? 'appui' : 'active') : refuse || !possible() ? 'impossible' : 'pause'),
    /* Le bouton du micro : couper, remettre, ou expliquer ce qui manque. */
    changerVeille() {
      if (performance.now() - debloque < 800) return; /* cet appui vient de lancer l'écoute */
      if (HP.reglages.veille && !refuse && possible()) { HP.changerReglage('veille', false); arreterVeille(); } else {
        HP.changerReglage('veille', true);
        refuse = false; pasAvant = essais = 0;
        const faire = obstacle();
        if (faire) faire(); else { HP.voix.amorcer(); assurer(); }
      }
      document.dispatchEvent(new Event('micro'));
    },
    arreterVeille,
    async basculer() {
      if (session) { terminer(session); return; }
      if (veille) { /* le bouton remplace alors le mot « SEVEN » */
        if (veille.occupe) HP.ultron.interrompre(); else if (attend(veille)) reposer(veille); else ecouterLaSuite(veille);
        return;
      }
      const faire = obstacle();
      if (faire) faire(); else await demarrer();
    },
    abandonner: () => abandonner(session),
  };
})();
