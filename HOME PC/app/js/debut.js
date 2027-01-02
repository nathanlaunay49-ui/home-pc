/* Première ouverture de HOME PC sur le PC : relier un téléphone, installer l'écoute, régler le démarrage. */
(() => {
  const { $, el } = HP;
  let etape = 1, lien = null, connus = null, relie = false, touche = false, absences = 0;

  const ordre = async (chemin, corps) => {
    const r = await fetch(chemin, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) }), j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.erreur || 'Le PC a refusé la demande.');
    return j;
  };
  const aller = (n) => {
    etape = n;
    for (const s of document.querySelectorAll('[data-etape]')) s.hidden = Number(s.dataset.etape) !== n;
    $('#avancee').textContent = n < 4 ? `Étape ${n} sur 3` : '';
    $(`[data-etape="${n}"] h2`).focus();
    scrollTo(0, 0);
  };
  for (const b of document.querySelectorAll('[data-suite]')) b.onclick = () => aller(etape + 1);

  const ecoute = (e) => {
    const z = $('#ecoute'), cle = JSON.stringify(e);
    if (z.dataset.cle === cle) return;
    z.dataset.cle = cle;
    $('#suite-ecoute').textContent = e.etat === 'absente' ? 'Continuer sans la voix' : 'Continuer';
    $('#suite-ecoute').className = e.etat === 'absente' ? 'bouton discret' : 'bouton plein';
    if (e.etat === 'prete') z.replaceChildren(el('p', { class: 'fait' }, 'L’écoute est installée.'), el('p', { class: 'texte' }, 'Sur le téléphone, touchez le rond bleu, puis parlez.'));
    else if (e.etat === 'installation') z.replaceChildren(el('p', {}, `Téléchargement en cours : ${e.progres} %`), el('progress', { max: 100, value: e.progres }));
    else z.replaceChildren(...[e.erreur && el('p', { class: 'erreur' }, e.erreur),
      el('button', { type: 'button', class: 'bouton plein', onclick: () => ordre('api/pc/ecoute', { ok: true }).then(actualiser, (x) => HP.message(x.message)) }, `Installer l’écoute (${e.taille} Mo)`)].filter(Boolean));
  };

  const dessiner = (d) => {
    ecoute(d.ecoute);
    if ((d.micro || d.lien) !== lien || !$('#qr').hasChildNodes()) {
      lien = d.micro || d.lien;
      if (lien) {
        const q = qrcode(0, 'M');
        q.addData(lien);
        q.make();
        $('#qr').innerHTML = q.createSvgTag({ scalable: true, margin: 0 });
      } else $('#qr').textContent = 'Aucun réseau trouvé. Connectez ce PC au Wi-Fi ou à la box.';
      $('#code').textContent = d.code.replace(/(...)(...)/, '$1 $2');
    }
    if (!touche) { /* un choix déjà fait avant reste affiché tel quel */
      if (d.demarrage.actif) $('#plein').checked = d.demarrage.accueil;
      if (!d.demarrage.possible) $('#demarrage').checked = $('#plein').checked = false;
      $('#demarrage').disabled = $('#plein').disabled = !d.demarrage.possible;
      touche = true;
    }
    const nouveau = connus && d.appareils.find((a) => !connus.includes(a.id));
    connus = d.appareils.map((a) => a.id);
    relie = connus.length > 0;
    if (nouveau) {
      HP.message(nouveau.nom + ' est relié.');
      if (etape === 1) aller(2);
    }
  };
  const actualiser = async () => {
    try {
      const r = await fetch(etape < 4 ? 'api/pc?premiers-reglages' : 'api/pc', { cache: 'no-store' });
      if (r.status === 403) { $('#debut').replaceChildren(el('p', {}, 'Ouvrez cette page sur l’ordinateur où HOME PC est lancé.')); clearInterval(minuteur); return; }
      dessiner(await r.json());
      absences = 0;
    } catch { if (++absences === 3) HP.message('HOME PC ne répond plus. Rouvrez-le depuis le Bureau ou le menu Démarrer.'); }
  };

  $('#demarrage').onchange = () => { $('#plein').disabled = !$('#demarrage').checked; if (!$('#demarrage').checked) $('#plein').checked = false; };
  $('#terminer').onclick = async (e) => {
    const b = e.currentTarget;
    b.disabled = true;
    try {
      if (!$('#demarrage').disabled) await ordre('api/pc/demarrage', { actif: $('#demarrage').checked, accueil: $('#plein').checked });
      $('#bilan').textContent = (relie ? 'L’écran de la télé va s’afficher. Essayez de toucher YouTube sur le téléphone. ' : 'Aucun téléphone n’est encore relié : le QR code vous attend dans les réglages. ')
        + ($('#demarrage').checked ? 'HOME PC se lancera tout seul avec Windows.' : 'Pensez à ouvrir HOME PC quand vous voulez l’utiliser.');
      aller(4);
      if (relie) setTimeout(() => ordre('api/commande', { action: 'accueil' }).catch(() => {}), 4000);
    } catch (x) { HP.message(x.message); }
    b.disabled = false;
  };
  const minuteur = setInterval(actualiser, 2000);
  actualiser();
})();
