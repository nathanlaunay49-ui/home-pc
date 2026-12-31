/* Mises à jour : le même bloc sur la page du PC et dans les réglages du téléphone, et un bandeau sur l'accueil. */
(() => {
  const { $, el } = HP;
  let etat = null, chargee = null, envoi = false, attendue = null, depuis = 0;

  const taille = (o) => (o > 1e6 ? `${Math.ceil(o / 1e6)} Mo` : `${Math.max(1, Math.ceil(o / 1000))} ko`);
  const demander = async (commande) => {
    envoi = true; dessiner();
    try { recevoir(await HP.miseajour.appeler('api/miseajour', { commande }, 45000)); if (commande === 'verifier' && !etat.nouvelle) HP.message('HOME PC est à jour.'); } catch (e) { HP.message(e.message); }
    envoi = false; dessiner();
  };
  const enCours = () => !!attendue || etat?.progres != null;
  const avancement = () => {
    const texte = attendue && etat?.progres == null || etat?.progres >= 100 ? 'HOME PC redémarre. Ne coupez pas le PC.' : `Téléchargement : ${etat.progres} %`;
    return el('div', { class: 'groupe', role: 'status' }, el('p', {}, texte), el('progress', { max: 100, value: etat?.progres ?? 100 }));
  };

  const contenu = () => {
    if (!etat) return [el('p', { class: 'note' }, 'Reliez d’abord cet appareil au PC.')];
    if (enCours()) return [avancement()];
    const n = etat.nouvelle, d = etat.dernier;
    return [
      el('p', {}, el('strong', {}, `Version ${etat.version}`), n ? '' : etat.vu ? ', à jour.' : '.'),
      d && !d.ok && el('p', { class: 'erreur' }, `La version ${d.version} n’a pas pu s’installer. ${d.raison} L’ancienne a été remise.`),
      etat.erreur && el('p', { class: 'erreur' }, etat.erreur),
      n && el('p', {}, `La version ${n.version} est prête (${taille(n.poids)}). Vos appareils, réglages et voix restent en place.`),
      n && n.notes.length > 0 && el('ul', { class: 'nouveautes' }, n.notes.map((x) => el('li', {}, x))),
      !etat.possible && el('p', { class: 'note' }, 'Les mises à jour en ligne ne sont pas encore branchées.'),
      etat.possible && el('div', { class: 'ligne' }, n
        ? el('button', { type: 'button', class: 'bouton plein', disabled: envoi, onclick: () => demander('installer') }, 'Mettre à jour')
        : el('button', { type: 'button', class: 'bouton discret', disabled: envoi, onclick: () => demander('verifier') }, envoi ? 'Vérification…' : 'Vérifier maintenant')),
    ].filter(Boolean);
  };

  let cle = '';
  const dessiner = () => {
    const nouvelleCle = JSON.stringify([etat, envoi, attendue]), zone = $('#bloc-maj'), bandeau = $('#bandeau-maj');
    if (zone && (zone.dataset.cle !== nouvelleCle)) { zone.dataset.cle = nouvelleCle; zone.replaceChildren(...contenu()); }
    if (!bandeau || cle === nouvelleCle) return;
    cle = nouvelleCle;
    const n = etat?.nouvelle, montre = enCours() || (n && HP.stockage.lire('majIgnoree', 0) !== n.version);
    bandeau.hidden = !montre;
    document.body.classList.toggle('maj-prete', !!montre);
    if (!montre) return;
    bandeau.replaceChildren(...(enCours() ? [avancement()] : [el('span', {}, `Version ${n.version} prête`), el('div', { class: 'ligne' },
      el('button', { type: 'button', class: 'bouton discret', onclick: () => { HP.stockage.ecrire('majIgnoree', n.version); cle = ''; dessiner(); } }, 'Plus tard'),
      el('button', { type: 'button', class: 'bouton plein', disabled: envoi, onclick: () => demander('installer') }, 'Mettre à jour'))]));
  };

  const recevoir = (e) => {
    if (!e) return;
    chargee ??= e.version;
    if (e.version !== chargee) { location.reload(); return; } /* le PC a changé de version : cette page aussi */
    if (e.progres != null && e.progres >= 100 && !attendue) { attendue = true; depuis = Date.now(); }
    else if (attendue && e.progres == null) attendue = null; /* revenu à la même version : l'essai a échoué */
    etat = e;
    dessiner();
    if (enCours()) suivre();
  };

  /* Pendant l'installation, on regarde souvent, même quand le PC ne répond plus un instant. */
  let suivi = null;
  const suivre = () => {
    if (suivi) return;
    suivi = setTimeout(async () => {
      suivi = null;
      try { recevoir(await HP.miseajour.appeler('api/miseajour')); } catch {
        if (attendue && Date.now() - depuis > 240000) { attendue = null; etat = { ...etat, progres: null, erreur: 'Le PC ne répond plus. Double-cliquez sur « Lancer HOME PC » : la bonne version sera remise.' }; dessiner(); } else if (enCours()) suivre();
      }
    }, 1000);
  };

  HP.miseajour = {
    recevoir, enCours,
    /* Les réglages dessinent ce bloc quand ils s'ouvrent. */
    bloc() { const z = el('div', { id: 'bloc-maj', class: 'groupe' }); z.replaceChildren(...contenu()); return z; },
    appeler: (...a) => HP.connexion.appeler(...a),
  };
})();
