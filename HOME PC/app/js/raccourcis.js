/* Les raccourcis : liste, ajout, modification, suppression, ordre. */
(() => {
  const DEFAUT = [
    { id: 'youtube', nom: 'YouTube', icone: 'youtube', type: 'site', url: 'https://www.youtube.com/' },
    { id: 'spotify', nom: 'Spotify', icone: 'spotify', type: 'site', url: 'https://open.spotify.com/' },
    { id: 'anime', nom: 'Anime', icone: 'anime', type: 'recherche', moteur: 'google', requete: 'nouveaux anime de la saison en VOSTFR' },
    { id: 'netflix', nom: 'Netflix', icone: 'netflix', type: 'site', url: 'https://www.netflix.com/' },
    { id: 'google', nom: 'Google', icone: 'google', type: 'site', url: 'https://www.google.com/' },
    { id: 'disney', nom: 'Disney+', icone: 'disney', type: 'site', url: 'https://www.disneyplus.com/' },
    { id: 'films', nom: 'Films', icone: 'films', type: 'recherche', moteur: 'google', requete: 'meilleurs films à voir en ce moment' },
    { id: 'football', nom: 'Football', icone: 'football', type: 'recherche', moteur: 'google', requete: 'résultats et matchs de football du jour' },
  ].map((r) => ({ ...r, couleur: HP.bibliotheque[r.icone].couleur }));

  const copie = (x) => JSON.parse(JSON.stringify(x));
  let liste = HP.stockage.lire('raccourcis', null);
  if (!Array.isArray(liste)) liste = copie(DEFAUT);

  /* La copie de cet appareil. « revision » : version du PC déjà reçue ; « enAttente » : modification à envoyer. */
  let revision = HP.stockage.lire('revision', null), enAttente = HP.stockage.lire('enAttente', false), occupe = false;
  const garder = (nouvelle, rev, attente) => {
    if (!HP.stockage.ecrire('raccourcis', nouvelle)) return false;
    [liste, revision, enAttente] = [nouvelle, rev, attente];
    HP.stockage.ecrire('revision', rev);
    HP.stockage.ecrire('enAttente', attente);
    document.dispatchEvent(new Event('raccourcis'));
    return true;
  };
  const enregistrer = (nouvelle) => {
    const ok = garder(nouvelle, revision, true);
    if (ok && HP.connexion.etat === 'relie') synchroniser();
    return ok;
  };

  /* Met d'accord cet appareil et le PC. Le PC garde la liste commune. */
  const synchroniser = async (revisionPC) => {
    if (occupe || (!enAttente && revisionPC === revision)) return;
    occupe = true;
    try {
      const pc = await HP.connexion.appeler('api/raccourcis');
      let voulue = liste;
      if (pc.liste && revision === null) {
        /* Première liaison : on prend la liste du PC et on y ajoute les raccourcis créés ici. */
        const noms = new Set(pc.liste.map((r) => HP.normaliser(r.nom))), ids = new Set(pc.liste.map((r) => r.id));
        const ajouts = liste.filter((r) => !DEFAUT.some((d) => d.id === r.id) && !ids.has(r.id) && !noms.has(HP.normaliser(r.nom)));
        voulue = [...pc.liste, ...ajouts];
        if (!ajouts.length) { garder(voulue, pc.revision, false); return; }
      } else if (pc.liste && !enAttente) { garder(pc.liste, pc.revision, false); return; }
      const r = await HP.connexion.appeler('api/raccourcis', { revision: pc.revision, liste: voulue });
      const encore = voulue !== liste && revision !== null; /* modifié pendant l'envoi */
      garder(encore ? liste : voulue, r.revision, encore);
    } catch (e) { console.warn('Raccourcis non partagés :', e.message); } finally { occupe = false; }
  };

  HP.raccourcis = {
    tous: () => liste,
    /* Attend que le PC ait reçu la dernière modification : il joue les scènes lui-même. */
    async partager() { for (let i = 0; i < 20 && enAttente; i++) { await synchroniser(); if (enAttente) await new Promise((r) => setTimeout(r, 200)); } },
    synchroniser,
    trouver: (id) => liste.find((r) => r.id === id),
    /* Ajoute le raccourci, ou remplace celui qui a le même identifiant. */
    sauver(r) {
      const existe = liste.some((x) => x.id === r.id);
      return enregistrer(existe ? liste.map((x) => (x.id === r.id ? r : x)) : [...liste, r]);
    },
    supprimer(id) {
      const avant = liste;
      if (enregistrer(liste.filter((r) => r.id !== id))) {
        HP.message('Raccourci supprimé.', { nom: 'Annuler', faire: () => enregistrer(avant) });
      }
    },
    deplacer(id, pas) {
      const i = liste.findIndex((r) => r.id === id), j = i + pas;
      if (i < 0 || j < 0 || j >= liste.length) return;
      const l = [...liste];
      [l[i], l[j]] = [l[j], l[i]];
      enregistrer(l);
    },
    reinitialiser() {
      const avant = liste;
      if (enregistrer(copie(DEFAUT))) {
        HP.message('Raccourcis d’origine rétablis.', { nom: 'Annuler', faire: () => enregistrer(avant) });
      }
    },
    /* Vérifie une adresse. Seuls http et https sont acceptés. */
    adresse(texte) {
      let t = texte.trim();
      if (!t) return null;
      if (!/^[a-z][a-z0-9+.-]*:/i.test(t) || /^[^/]+:\d+(\/|$)/.test(t)) t = 'https://' + t;
      try {
        const u = new URL(t);
        return /^https?:$/.test(u.protocol) && (u.hostname.includes('.') || u.hostname === 'localhost') ? u.href : null;
      } catch { return null; }
    },
    /* La pastille colorée d'un raccourci. */
    pastille(r) {
      const p = HP.el('span', { class: 'pastille' });
      p.style.setProperty('--c', /^#[0-9a-f]{6}$/i.test(r.couleur) ? r.couleur : '#1478ff');
      if (r.image && /^data:image\//.test(r.image)) {
        p.classList.add('photo');
        p.append(HP.el('img', { src: r.image, alt: '' }));
      } else {
        p.innerHTML = (HP.bibliotheque[r.icone] || HP.bibliotheque.globe).svg;
      }
      return p;
    },
  };
})();
