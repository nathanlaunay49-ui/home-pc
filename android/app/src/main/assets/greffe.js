/* Ajouté par l'application Android à la page servie par le PC. Chaque branchement est facultatif :
   si la page change, l'application continue de l'afficher normalement. */
(() => {
  if (!window.HP || !window.HOMEPC || window.greffee) return;
  window.greffee = true;
  const { connexion, allumage, editeur, ecoute } = HP;

  /* L'adresse de la carte réseau sert à allumer le PC plus tard, quand il ne répond plus. */
  const retenir = async () => {
    if (connexion?.etat !== 'relie') return;
    try { const { carte } = await connexion.appeler('api/reveil'); if (carte) HOMEPC.retenirCarte(carte.adresse); } catch { /* PC parti entre-temps */ }
  };
  document.addEventListener('connexion', retenir);
  retenir();

  window.signalParti = (r) => HP.message?.(r === 'oui' ? 'Signal d’allumage envoyé. HOME PC se reconnectera quand Windows sera ouvert.' : 'Le signal n’est pas parti. Vérifiez le Wi-Fi.');
  if (allumage) {
    const origine = allumage.regler;
    /* Ici, aucune autre application n'est nécessaire : seul le réglage du PC reste à faire. */
    const expliquer = () => {
      if (!HOMEPC.peutAllumer() || !HP.el || !editeur?.ouvrir) { origine?.(); return; }
      const { el } = HP;
      editeur.ouvrir('Allumer le PC', el('div', { class: 'groupe' },
        el('p', { class: 'texte' }, 'Cette application envoie elle-même le signal d’allumage.'),
        el('p', { class: 'note' }, 'Il faut d’abord l’autoriser dans le PC, une seule fois : les réglages sont sur la page du PC, dans « Allumage à distance ». Le PC doit être relié à la box par un câble.'),
        el('button', { type: 'button', class: 'bouton plein', onclick: () => HOMEPC.allumer() }, 'Envoyer le signal')));
    };
    allumage.regler = expliquer;
    allumage.pret = () => HOMEPC.peutAllumer();
    allumage.lancer = () => { if (HOMEPC.peutAllumer()) HOMEPC.allumer(); else expliquer(); };
  }
  /* « Relier » ouvre le lecteur de QR code de l'application, avec la raison si une liaison vient d'échouer. */
  if (editeur) editeur.liaison = () => {
    const dire = HP.message;
    let raison = '';
    HP.message = (texte) => { raison = texte; };
    setTimeout(() => { HP.message = dire; if (connexion?.etat === 'relie') { if (raison) dire(raison); } else HOMEPC.reliaison(raison); }, 50);
  };
  document.addEventListener('micro', () => HOMEPC.garderEcran(!!ecoute?.veille?.()));
})();
