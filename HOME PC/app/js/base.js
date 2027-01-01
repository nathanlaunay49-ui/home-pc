/* Outils communs : création d'éléments, sauvegarde sur l'appareil, petits messages. */
window.HP = window.HP || {};

HP.$ = (selecteur) => document.querySelector(selecteur);

/* Crée un élément. Les textes passent toujours en texte brut, jamais en HTML. */
HP.el = (balise, attributs = {}, ...enfants) => {
  const e = document.createElement(balise);
  for (const [cle, valeur] of Object.entries(attributs)) {
    if (valeur === false || valeur == null) continue;
    if (cle.startsWith('on')) e.addEventListener(cle.slice(2), valeur);
    else if (cle === 'style') e.style.cssText = valeur;
    else e.setAttribute(cle, valeur === true ? '' : valeur);
  }
  e.append(...enfants.flat().filter((x) => x != null && x !== false));
  return e;
};

/* Icône d'interface. Les dessins viennent uniquement de icones.js. */
HP.icone = (nom) => {
  const s = document.createElement('span');
  s.className = 'ico';
  s.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + HP.dessins[nom] + '</svg>';
  return s;
};

/* Sauvegarde sur cet appareil. Les raccourcis sont aussi gardés sur le PC, voir raccourcis.js. */
HP.stockage = {
  lire(cle, defaut) {
    try {
      const brut = localStorage.getItem('homepc.' + cle);
      return brut == null ? defaut : JSON.parse(brut);
    } catch { return defaut; }
  },
  ecrire(cle, valeur) {
    try {
      localStorage.setItem('homepc.' + cle, JSON.stringify(valeur));
      return true;
    } catch {
      HP.message('Sauvegarde impossible : le stockage de ce navigateur est plein ou bloqué.');
      return false;
    }
  },
};

HP.message = (texte, action) => {
  const zone = HP.$('#message');
  clearTimeout(HP.message.minuteur);
  zone.replaceChildren(HP.el('span', {}, texte));
  if (action) {
    zone.append(HP.el('button', { type: 'button', onclick: () => { zone.hidden = true; action.faire(); } }, action.nom));
  }
  /* Le message doit passer au-dessus d'une fenêtre ouverte. */
  (document.querySelector('dialog[open]') || document.body).append(zone);
  zone.hidden = false;
  HP.message.minuteur = setTimeout(() => { zone.hidden = true; }, action ? 7000 : 4000);
};

/* « Été  à Paris ! » devient « ete a paris » : sert à comparer des phrases. */
HP.normaliser = (texte) => texte.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/œ/g, 'oe').replace(/[’'`-]/g, ' ').replace(/[^a-z0-9+ ]/g, ' ').replace(/\s+/g, ' ').trim();

HP.reglages = Object.assign(
  { moteur: 'google', parle: true, voix: '', volume: 1, debit: 0.95, hauteur: 0.85, souris: 1.3, doux: true, allumage: '', veille: true, veilleuse: true, plein: true, tele: false },
  HP.stockage.lire('reglages', {}),
);
HP.changerReglage = (cle, valeur) => {
  HP.reglages[cle] = valeur;
  HP.stockage.ecrire('reglages', HP.reglages);
};
