/* Prépare la connexion sécurisée du téléphone, puis l'emmène à la bonne adresse, déjà relié. */
(() => {
  const { $, el } = HP;
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const android = /Android/.test(ua), safari = !/CriOS|FxiOS|EdgiOS|GSA\//.test(ua);
  let affiche = '', direct = false;

  /* L'icône se charge seulement si le téléphone fait confiance à ce PC. */
  const confiance = () => new Promise((ok) => {
    const i = new Image(), fin = (r) => { clearTimeout(m); ok(r); }, m = setTimeout(() => fin(false), 4000);
    i.onload = () => fin(true); i.onerror = () => fin(false);
    i.src = HP.connexion.sur + 'icones/icone-180.png?' + Date.now();
  });

  const entrer = async () => {
    try { location.href = (await HP.connexion.appeler('api/passage', { ok: true })).lien; } catch (e) { HP.message(e.message); }
  };
  const bouton = (texte) => el('button', { type: 'button', class: 'bouton plein grand', onclick: entrer }, texte);
  const li = (...morceaux) => el('li', {}, ...morceaux);
  const fort = (t) => el('strong', {}, t);

  const montrer = (cas, ...contenu) => {
    if (cas === affiche) return;
    affiche = cas;
    $('#micro-page').replaceChildren(...contenu.filter(Boolean));
  };

  const icone = () => el('p', { class: 'note' }, 'Ensuite, ajoutez cette nouvelle page à l’écran d’accueil et supprimez l’ancienne icône : elle n’a pas accès au micro.');

  const verifier = async () => {
    if (await HP.connexion.tester() !== 'relie') {
      montrer('non' + HP.connexion.etat, el('h2', {}, HP.connexion.etat === 'absent' ? 'Le PC ne répond pas' : 'Ce QR code a expiré'),
        el('p', { class: 'texte' }, HP.connexion.etat === 'absent' ? 'Vérifiez que HOME PC est lancé et que cet appareil est sur le même Wi-Fi.' : 'Sur le PC, un nouveau code est affiché. Visez-le avec l’appareil photo.'));
      return;
    }
    if (!HP.connexion.sur) { montrer('sans', el('h2', {}, 'Connexion sécurisée indisponible'), el('p', { class: 'texte' }, 'Fermez HOME PC sur le PC, relancez-le, puis recommencez.')); return; }
    if (await confiance()) {
      if (direct) { direct = false; await entrer(); } /* déjà préparé : rien à toucher */
      montrer('pret', el('h2', {}, 'Tout est prêt'), el('p', { class: 'fait' }, 'Cet appareil fait confiance à votre PC.'), bouton('Ouvrir HOME PC avec le micro'), icone());
    } else if (ios) {
      montrer('ios', el('h2', {}, 'Préparer le micro'),
        el('p', { class: 'texte' }, 'L’iPhone et l’iPad n’autorisent le micro que si l’appareil fait confiance à votre PC. C’est à faire une seule fois.'),
        (!safari || navigator.standalone) && el('p', { class: 'erreur' }, 'Ouvrez cette page dans Safari : les autres applications ne peuvent pas installer le certificat.'),
        el('h3', {}, '1. Télécharger le certificat'),
        el('a', { class: 'bouton plein grand', href: 'certificat.cer' }, 'Télécharger'),
        el('p', { class: 'note' }, 'Touchez « Autoriser », puis « Fermer ».'),
        el('h3', {}, '2. L’installer'),
        el('ol', { class: 'etapes' }, li('Ouvrez l’application ', fort('Réglages'), '.'), li('Touchez ', fort('Profil téléchargé'), ', en haut. Sinon : Général, puis VPN et gestion de l’appareil.'), li('Touchez ', fort('Installer'), ' et tapez le code de l’appareil.')),
        el('h3', {}, '3. L’activer'),
        el('ol', { class: 'etapes' }, li('Dans Réglages, ouvrez ', fort('Général'), ', puis ', fort('Informations'), '.'), li('Tout en bas, touchez ', fort('Réglages des certificats'), '.'), li('Activez l’interrupteur ', fort('HOME PC'), '.')),
        el('p', { class: 'note' }, 'Revenez ensuite ici : cette page change toute seule quand c’est bon.'),
        el('details', {}, el('summary', {}, 'Est-ce sans danger ?'), el('p', { class: 'note' }, 'Ce certificat est fabriqué par votre PC. Il est limité aux adresses de réseau domestique, donc inutilisable pour imiter un vrai site. Vous pouvez le supprimer à tout moment au même endroit dans Réglages.')));
    } else {
      montrer('autre', el('h2', {}, 'Ouvrir HOME PC avec le micro'),
        el('p', { class: 'texte' }, 'Votre PC fabrique lui-même sa connexion sécurisée. Le navigateur ne le connaît pas encore et affiche donc un avertissement, normal ici.'),
        el('ol', { class: 'etapes' }, li('Touchez le bouton ci-dessous.'), li('Sur l’avertissement, touchez ', fort('Paramètres avancés'), ', puis ', fort('Continuer vers le site'), '.'), li('Quand HOME PC le demande, autorisez le micro.')),
        bouton('Ouvrir HOME PC avec le micro'),
        el('p', { class: 'note' }, 'Ne le faites que pour cette adresse, celle de votre PC, et chez vous.'),
        android && icone());
    }
  };

  const arrivee = async () => {
    const code = (location.hash.match(/^#lier=([\w-]+)$/) || [])[1];
    if (code) {
      direct = true;
      history.replaceState(null, '', location.pathname);
      if (await HP.connexion.tester() !== 'relie') await HP.connexion.relier(code).catch(() => {});
    }
    await verifier();
    direct = false;
  };
  arrivee();
  let occupe = false;
  const revoir = async () => { if (document.hidden || occupe || affiche === 'pret') return; occupe = true; try { await verifier(); } finally { occupe = false; } };
  setInterval(revoir, 4000);
  document.addEventListener('visibilitychange', revoir);
  addEventListener('hashchange', arrivee);
})();
