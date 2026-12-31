/* Films, vidéos et musiques du PC : on parcourt, on cherche, on touche pour lancer sur le PC. */
(() => {
  const { el, icone } = HP;
  let chemin = '', nom = 'Mes fichiers', elements = null, erreur = '', cherche = '', tour = 0;

  const charger = async (corps) => {
    const moi = ++tour;
    if (HP.connexion.etat !== 'relie') { erreur = 'Reliez d’abord cet appareil au PC.'; elements = null; return dessiner(); }
    try {
      const r = await HP.connexion.appeler('api/fichiers', corps, 45000);
      if (moi !== tour) return;
      [elements, erreur] = [r.elements, ''];
      if (r.nom) [nom, chemin] = [r.nom, r.chemin];
    } catch (e) { if (moi !== tour) return; erreur = e.message; elements = []; }
    dessiner();
  };
  const aller = (c) => { cherche = ''; elements = null; const i = document.querySelector('#f-cherche'); if (i) i.value = ''; dessiner(); charger({ chemin: c }); };
  const monter = () => aller(chemin.split('/').slice(0, -1).join('/'));

  const ligne = (f) => el('li', {}, el('button', { type: 'button', onclick: () => {
    if (f.genre === 'dossier') { aller(f.chemin); return; }
    if (navigator.vibrate) navigator.vibrate(12);
    HP.commandes.lire(f);
  } }, icone(f.genre === 'dossier' ? 'dossier' : f.genre === 'video' ? 'film' : 'note'), el('span', {}, f.nom), f.genre === 'dossier' && icone('suite')));

  /* Gardés sur cet appareil seulement ; « Effacer l'historique » les oublie aussi. */
  const derniers = () => { const d = HP.stockage.lire('titres', []); return Array.isArray(d) ? d : []; };

  const contenu = () => {
    const vide = cherche ? 'Aucun titre ne correspond.' : chemin ? 'Aucun film ni aucune musique dans ce dossier.' : 'Aucun dossier trouvé.';
    return [
      el('div', { class: 'chemin' },
        (chemin || cherche) && el('button', { type: 'button', class: 'rond', 'aria-label': 'Revenir au dossier précédent', onclick: () => (cherche ? aller(chemin) : monter()) }, icone('retour')),
        el('h2', {}, cherche ? 'Résultats' : nom)),
      erreur ? el('p', { class: 'erreur', role: 'alert' }, erreur)
        : !elements ? el('p', { class: 'vide' }, cherche ? 'Le PC cherche…' : 'Le PC lit le dossier…')
          : elements.length ? el('ul', { class: 'recherches titres' }, elements.map(ligne)) : el('p', { class: 'vide' }, vide),
      !chemin && !cherche && derniers().length > 0 && el('div', { class: 'groupe-titres' }, el('h2', {}, 'Derniers lancés'), el('ul', { class: 'recherches titres' }, derniers().map(ligne))),
      !chemin && !cherche && el('p', { class: 'note' }, 'Le fichier s’ouvre sur le PC, dans votre lecteur habituel. Pour montrer un autre dossier ou un disque, ajoutez-le depuis la page HOME PC du PC.'),
    ];
  };
  const dessiner = () => document.querySelector('.fichiers')?.replaceChildren(...contenu().filter(Boolean));

  let attente;
  HP.fichiers = {
    retenir(r) {
      if (!r.chemin) return;
      HP.stockage.ecrire('titres', [{ chemin: r.chemin, nom: r.titre, genre: r.genre }, ...derniers().filter((x) => x.chemin !== r.chemin)].slice(0, 6));
      if (!chemin && !cherche && elements) dessiner();
    },
    vue() {
      charger(cherche ? { recherche: cherche } : { chemin });
      return [
        el('form', { class: 'saisie', role: 'search', onsubmit: (e) => { e.preventDefault(); document.activeElement?.blur(); } },
          el('input', { id: 'f-cherche', type: 'search', value: cherche, autocomplete: 'off', enterkeyhint: 'search', placeholder: 'Chercher un film ou une musique', 'aria-label': 'Chercher un film ou une musique', oninput: (e) => {
            clearTimeout(attente);
            attente = setTimeout(() => { cherche = e.target.value.trim().slice(0, 200); elements = null; dessiner(); charger(cherche ? { recherche: cherche } : { chemin }); }, 350);
          } })),
        el('div', { class: 'fichiers' }, contenu().filter(Boolean)),
      ];
    },
  };
  document.addEventListener('connexion', () => { if (HP.vues.courante() === 'fichiers' && HP.connexion.etat === 'relie' && !elements?.length) charger(cherche ? { recherche: cherche } : { chemin }); });
})();
