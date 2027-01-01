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
    const expliquer = allumage.regler;
    allumage.pret = () => HOMEPC.peutAllumer();
    allumage.lancer = () => { if (HOMEPC.peutAllumer()) HOMEPC.allumer(); else expliquer?.(); };
  }
  if (editeur) editeur.liaison = () => HOMEPC.reliaison();
  document.addEventListener('micro', () => HOMEPC.garderEcran(!!ecoute?.veille?.()));
})();
