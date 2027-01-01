/* Page affichée sur le PC : QR code, code à six chiffres, appareils reliés, écoute et conversation. */
(() => {
  const { $, el, icone } = HP;
  let lien = null, connus = null, minuteur, absences = 0;

  const envoyer = (chemin, corps) => fetch(chemin, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) });
  const remplacer = (titre, texte) => {
    $('#pc').replaceChildren(el('div', {}, el('h2', {}, titre), el('p', { class: 'texte' }, texte)));
  };

  /* ---------- Écoute ---------- */
  const ordre = async (chemin, corps) => {
    const r = await envoyer(chemin, corps), j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.erreur || 'Le PC a refusé la demande.');
    return j;
  };
  const changer = (zone, cle, ...contenu) => { /* ne redessine que si quelque chose a changé : on peut donc y écrire tranquille */
    if (zone.dataset.cle === cle) return;
    zone.dataset.cle = cle;
    zone.replaceChildren(el('div', { class: 'groupe' }, ...contenu.filter(Boolean)));
  };
  const progres = (texte, p) => [el('p', {}, `${texte} ${p} %`), el('progress', { max: 100, value: p })];
  const ecoute = (e) => {
    if (e.etat === 'prete') changer($('#ecoute'), 'prete', el('p', { class: 'fait' }, 'Installée'), el('p', { class: 'texte' }, 'Pour parler depuis un téléphone, choisissez « Avec le micro » au-dessus du QR code.'));
    else if (e.etat === 'installation') changer($('#ecoute'), 'i' + e.progres, ...progres('Installation en cours :', e.progres));
    else changer($('#ecoute'), 'absente' + e.erreur, e.erreur && el('p', { class: 'erreur' }, e.erreur),
      el('button', { type: 'button', class: 'bouton plein', onclick: () => ordre('api/pc/ecoute', { ok: true }).then(actualiser, (x) => HP.message(x.message)) }, `Installer l’écoute (${e.taille} Mo)`));
  };

  /* ---------- Démarrage avec Windows ---------- */
  let reglageEnCours = false;
  const demarrage = (d) => {
    if (reglageEnCours) return;
    $('#demarrage').disabled = !d.possible;
    $('#demarrage').checked = d.actif;
    $('#plein').checked = d.accueil;
    $('#plein').disabled = !d.possible || !d.actif;
    if (!d.possible) $('#aide-demarrage').textContent = 'Disponible seulement sous Windows pour l’instant.';
  };
  $('#demarrage').onchange = $('#plein').onchange = async (e) => {
    reglageEnCours = true;
    let d;
    try { d = await ordre('api/pc/demarrage', { actif: $('#demarrage').checked, accueil: $('#plein').checked }); HP.message(d.actif ? (d.accueil ? 'HOME PC s’ouvrira en plein écran avec Windows.' : 'HOME PC se lancera avec Windows, sans rien afficher.') : 'HOME PC ne se lancera plus tout seul.'); } catch (x) { HP.message(x.message); e.target.checked = !e.target.checked; d = { possible: true, actif: $('#demarrage').checked, accueil: $('#plein').checked }; }
    reglageEnCours = false;
    demarrage(d);
  };

  /* ---------- Allumage à distance ---------- */
  fetch('api/reveil', { cache: 'no-store' }).then((r) => r.json()).then(({ carte: c }) => {
    $('#carte').replaceChildren(...(c ? [el('p', {}, 'Adresse de la carte réseau : ', el('strong', {}, c.adresse)),
      el('p', { class: c.filaire ? 'fait' : 'note' }, c.filaire ? 'Ce PC est relié par câble : c’est ce qu’il faut.' : 'Ce PC est en Wi-Fi : l’allumage à distance marche rarement ainsi. Avec un câble vers la box, une autre adresse s’affichera ici.')]
      : [el('p', { class: 'note' }, 'L’adresse de la carte réseau s’affiche seulement sous Windows, quand le PC est connecté.')]));
  }).catch(() => { /* la page signale déjà un arrêt */ });

  /* ---------- Dossiers de films et de musiques ---------- */
  const dossiers = (d) => {
    const z = $('#dossiers');
    if (!d.possible) return changer(z, 'non', el('p', { class: 'note' }, 'Disponible seulement sous Windows pour l’instant.'));
    const agir = (corps) => ordre('api/pc/dossiers', corps).then(dossiers, (x) => HP.message(x.message));
    const chemin = el('input', { id: 'd-chemin', autocomplete: 'off', spellcheck: 'false', placeholder: 'Exemple : D:\\Films', 'aria-label': 'Adresse du dossier' });
    changer(z, JSON.stringify(d), el('ul', { class: 'liste' },
      d.fixes.map((f) => el('li', {}, el('div', { class: 'infos' }, el('strong', {}, f)))),
      d.ajoutes.map((f) => el('li', {}, el('div', { class: 'infos' }, el('strong', {}, f)), el('button', { type: 'button', class: 'bouton discret', onclick: () => agir({ enlever: f }) }, 'Retirer')))),
    el('form', { class: 'saisie', onsubmit: (e) => { e.preventDefault(); if (chemin.value.trim()) agir({ ajouter: chemin.value }); } }, chemin, el('button', { type: 'submit', 'aria-label': 'Ajouter ce dossier' }, icone('ajouter'))),
    el('p', { class: 'note' }, 'Dans l’Explorateur de fichiers, ouvrez le dossier, cliquez dans la barre d’adresse en haut, copiez, puis collez ici.'));
  };

  /* ---------- Diagnostic ---------- */
  $('#diagnostic button').onclick = async (e) => {
    const b = e.currentTarget;
    b.disabled = true; b.textContent = 'Vérification…';
    try {
      const r = await fetch('api/pc/diagnostic', { cache: 'no-store' }), { texte } = await r.json();
      const zone = el('textarea', { readonly: true, rows: 14, 'aria-label': 'Résumé du diagnostic' });
      zone.value = texte;
      $('#diagnostic').replaceChildren(zone, el('div', {}, el('button', { type: 'button', class: 'bouton plein', onclick: async () => {
        zone.select();
        try { await navigator.clipboard.writeText(texte); HP.message('Résumé copié.'); } catch { HP.message('Faites Ctrl + C pour copier.'); }
      } }, 'Copier')));
    } catch { b.disabled = false; b.textContent = 'Vérifier ce PC'; HP.message('Le diagnostic n’a pas pu se terminer.'); }
  };

  /* ---------- Conversation ---------- */
  let choisi = null, dernier;
  const choisir = async (corps, bouton) => {
    bouton.disabled = true;
    try { dernier = { ...dernier, ...await ordre('api/pc/conversation', corps) }; choisi = null; conversation(dernier); if (dernier.type !== 'aucun') HP.message('La conversation est branchée.'); } catch (x) { HP.message(x.message); }
    bouton.disabled = false;
  };
  const conversation = (c) => {
    dernier = c;
    const genre = choisi || (c.progres != null ? 'ollama' : c.type), z = $('#conversation');
    if (document.activeElement !== $('#genre')) $('#genre').value = genre;
    const actif = c.type === genre && c.type !== 'aucun' && el('p', { class: 'fait' }, 'Branché : ' + c.modele);
    if (genre === 'aucun') changer(z, 'aucun');
    else if (genre === 'ollama') {
      if (c.progres != null) return changer(z, 'p' + c.progres, ...progres('Téléchargement du modèle :', c.progres));
      if (!c.ollama) return changer(z, 'sans' + actif, actif, el('p', { class: 'texte' }, 'Installez d’abord Ollama, puis ouvrez-le. Cette page le détecte toute seule. Prévoyez 8 Go de mémoire et 4 Go de disque. Sur un PC sans carte graphique, une réponse peut prendre plusieurs secondes.'),
        el('a', { class: 'bouton plein', href: 'https://ollama.com/download', target: '_blank', rel: 'noopener' }, 'Télécharger Ollama', icone('externe')));
      const presents = c.ollama.includes(c.conseille) ? c.ollama : [c.conseille, ...c.ollama];
      const liste = el('select', { 'aria-label': 'Modèle Ollama' }, presents.map((m) => el('option', { value: m, selected: m === c.modele }, m + (c.ollama.includes(m) ? '' : ' (3,3 Go à télécharger)'))));
      changer(z, 'ollama' + presents + c.ollama + c.modele + c.erreur + c.type, actif, c.erreur && el('p', { class: 'erreur' }, c.erreur), liste,
        el('button', { type: 'button', class: 'bouton plein', onclick: (e) => choisir({ type: 'ollama', modele: liste.value }, e.currentTarget) }, 'Utiliser ce modèle'));
    } else {
      const ligne = c.type === 'ligne' ? c : {};
      const saisie = (nom, attributs) => { const i = el('input', { autocomplete: 'off', spellcheck: 'false', ...attributs }); return [i, el('label', { class: 'champ' }, el('span', {}, nom), i)]; };
      const [url, bUrl] = saisie('Adresse du service', { value: ligne.url || 'https://api.mistral.ai/v1' });
      const [modele, bModele] = saisie('Modèle', { value: ligne.modele || 'mistral-small-latest' });
      const [cle, bCle] = saisie('Clé', { type: 'password', autocomplete: 'new-password' });
      changer(z, 'ligne' + c.type + c.modele, actif, el('p', { class: 'texte' }, 'Vos questions écrites partent alors vers ce service. Mistral a une offre d’essai gratuite : elle demande un numéro de téléphone et peut utiliser vos questions pour entraîner ses modèles.'),
        el('a', { href: 'https://console.mistral.ai/', target: '_blank', rel: 'noopener' }, 'Créer une clé chez Mistral'), bUrl, bModele, bCle, el('p', { class: 'note' }, 'La clé reste dans le dossier « donnees » de ce PC.'),
        el('button', { type: 'button', class: 'bouton plein', onclick: (e) => choisir({ type: 'ligne', url: url.value, modele: modele.value, cle: cle.value }, e.currentTarget) }, 'Essayer et brancher'));
    }
  };
  $('#genre').onchange = (e) => {
    choisi = e.target.value;
    e.target.blur();
    if (choisi === 'aucun') choisir({ type: 'aucun' }, e.target); else conversation(dernier);
  };

  let genreQr = 'lien';
  $('#genre-qr').onchange = (e) => {
    genreQr = e.target.value;
    const micro = genreQr === 'micro';
    $('#titre-qr').textContent = micro ? 'Autoriser le micro d’un appareil' : 'Relier un téléphone ou une tablette';
    $('#aide-micro').hidden = !micro; $('#aide-lien').hidden = micro;
    actualiser();
  };

  const dessiner = (d) => {
    HP.miseajour.recevoir(d.miseajour); ecoute(d.ecoute); demarrage(d.demarrage); dossiers(d.dossiers); conversation(d.conversation);
    if (d.installe) $('#aide-retirer').textContent = 'Pour retirer HOME PC : Paramètres de Windows, Applications, HOME PC, Désinstaller.';
    const voulu = genreQr === 'micro' ? d.micro : d.lien;
    if (voulu !== lien) {
      lien = voulu;
      if (lien) {
        const q = qrcode(0, 'M');
        q.addData(lien);
        q.make();
        $('#qr').innerHTML = q.createSvgTag({ scalable: true, margin: 0 });
      } else $('#qr').textContent = d.lien ? 'La connexion sécurisée n’a pas démarré. Arrêtez HOME PC, puis rouvrez-le.' : 'Aucun réseau trouvé. Connectez ce PC au Wi-Fi ou à la box.';
      $('#code').textContent = d.code.replace(/(...)(...)/, '$1 $2');
    }
    const nouveau = connus && d.appareils.find((a) => !connus.includes(a.id));
    if (nouveau) HP.message(nouveau.nom + ' est relié.');
    const ids = d.appareils.map((a) => a.id);
    if (String(ids) !== String(connus) || !connus) {
      $('#appareils').replaceChildren(...(d.appareils.length ? d.appareils.map((a) => el('li', {},
        el('div', { class: 'infos' }, el('strong', {}, a.nom), el('small', {}, 'Relié le ' + new Date(a.depuis * 1000).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }))),
        el('button', { type: 'button', class: 'bouton discret', onclick: () => envoyer('api/pc/retirer', { id: a.id }).then(actualiser) }, 'Retirer')))
        : [el('li', {}, 'Aucun pour le moment.')]));
    }
    connus = ids;
  };

  const actualiser = async () => {
    let r;
    try { r = await fetch('api/pc', { cache: 'no-store' }); } catch {
      if (HP.miseajour.enCours() || ++absences < 3) return; /* le PC redémarre peut-être */
      if (absences === 3) remplacer('HOME PC est arrêté', 'Relancez-le sur le PC. Cette page reviendra toute seule.');
      return;
    }
    if (absences >= 3) { location.reload(); return; }
    absences = 0;
    if (r.status === 403) { clearInterval(minuteur); remplacer('Page réservée au PC', 'Ouvrez-la sur l’ordinateur où HOME PC est lancé.'); return; }
    dessiner(await r.json());
  };

  HP.miseajour.appeler = async (chemin, corps) => {
    const r = corps ? await envoyer(chemin, corps) : await fetch(chemin, { cache: 'no-store' }), j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.erreur || 'Le PC a refusé la demande.');
    return j;
  };
  /* En plein écran sous Windows ; ailleurs, dans cet onglet. */
  $('#tele').onclick = (e) => { e.preventDefault(); ordre('api/commande', { action: 'accueil' }).catch(() => { location.href = 'tele.html'; }); };
  $('#arreter').onclick = () => envoyer('api/pc/arreter', { ok: true })
    .then(() => { absences = 3; remplacer('HOME PC est arrêté', 'Vous pouvez fermer cette page.'); });
  actualiser();
  minuteur = setInterval(actualiser, 2000);
})();
