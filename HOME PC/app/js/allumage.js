/* Allumer le PC. Une page web ne peut pas envoyer le signal réseau : sur iPhone et iPad, HOME PC lance un raccourci d'Apple qui s'en charge. */
(() => {
  const { el } = HP;
  const ua = navigator.userAgent;
  const APPLE = /iPhone|iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const NOM = 'Allumer le PC';

  const demander = (nom) => { location.href = 'shortcuts://run-shortcut?name=' + encodeURIComponent(nom); };
  /* L'adresse de la carte est gardée ici : on en a besoin quand le PC est éteint. */
  const retenir = async () => {
    try {
      const { carte } = await HP.connexion.appeler('api/reveil');
      if (carte) HP.stockage.ecrire('carte', carte);
    } catch { /* ancien serveur, ou PC parti entre-temps */ }
  };
  document.addEventListener('connexion', () => { if (HP.connexion.etat === 'relie') retenir(); });

  const regler = () => {
    const carte = HP.stockage.lire('carte', null);
    const nom = el('input', { id: 'nom-allumage', autocomplete: 'off', maxlength: 60, value: HP.reglages.allumage || NOM });
    const adresse = carte && el('div', { class: 'groupe' },
      el('p', {}, 'Adresse de la carte réseau du PC : ', el('strong', {}, carte.adresse)),
      el('p', { class: 'note' }, carte.filaire ? 'Le PC est relié par câble : c’est ce qu’il faut.' : 'Le PC est en Wi-Fi : l’allumage marche rarement. Un câble vers la box est bien plus sûr, et son adresse sera différente.'));
    HP.editeur.ouvrir('Allumer le PC', el('div', { class: 'groupe' },
      el('p', { class: 'texte' }, 'HOME PC est arrêté en même temps que le PC. C’est donc une application gratuite du téléphone, comme « Wake Me Up » ou « RemoteBoot WOL », qui envoie le signal d’allumage.'),
      adresse || el('p', { class: 'note' }, 'L’adresse du PC s’affichera ici après une première liaison.'),
      el('ol', { class: 'etapes' }, el('li', {}, 'Autorisez l’allumage par le réseau dans le PC, une seule fois. Les réglages sont sur la page du PC, dans « Allumage à distance ».'),
        el('li', {}, 'Dans l’application d’allumage, ajoutez votre PC avec l’adresse ci-dessus, puis essayez.'),
        APPLE && el('li', {}, `Dans l’app Raccourcis d’Apple, créez un raccourci nommé « ${NOM} » avec l’action de cette application.`)),
      APPLE ? el('form', { class: 'groupe', onsubmit: (e) => {
        e.preventDefault();
        HP.changerReglage('allumage', nom.value.trim());
        HP.$('#fenetre').close();
        HP.message(HP.reglages.allumage ? 'Le bouton « Allumer le PC » est prêt.' : 'Bouton retiré.');
        document.dispatchEvent(new Event('connexion'));
      } }, el('label', { class: 'champ' }, el('span', {}, 'Nom du raccourci'), nom),
      el('div', { class: 'ligne' }, el('button', { type: 'button', class: 'bouton discret', onclick: () => nom.value.trim() && demander(nom.value.trim()) }, 'Essayer'), el('button', { type: 'submit', class: 'bouton plein' }, 'Enregistrer')))
        : el('p', { class: 'note' }, 'Sur cet appareil, ouvrez directement l’application d’allumage : HOME PC se reconnectera tout seul.')));
  };

  HP.allumage = {
    regler,
    pret: () => APPLE && !!HP.reglages.allumage,
    lancer() {
      if (!HP.allumage.pret()) { regler(); return; }
      HP.message('Je demande l’allumage. HOME PC se reconnectera quand Windows sera ouvert.');
      demander(HP.reglages.allumage);
    },
  };
  /* Bandeau en haut de l'écran quand un PC déjà relié ne répond pas. */
  document.addEventListener('connexion', () => {
    const z = HP.$('#hors-ligne'), montre = HP.connexion.horsLigne();
    z.hidden = !montre;
    document.body.classList.toggle('pc-absent', montre);
    if (montre) z.replaceChildren(el('p', {}, el('strong', {}, 'Votre PC ne répond pas'), 'Il est éteint, en veille ou sur un autre réseau. HOME PC se reconnectera tout seul.'),
      el('button', { type: 'button', class: 'bouton plein', onclick: HP.allumage.lancer }, 'Allumer le PC'));
  });
  if (location.protocol === 'https:' && navigator.serviceWorker) navigator.serviceWorker.register('sw.js').catch(() => { /* l'application marche sans, tant que le PC répond */ });
})();
