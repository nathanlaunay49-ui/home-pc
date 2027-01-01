/* La sphère ULTRON, dessinée en 3D par la puce graphique (WebGL 2).
   HP.sphere.etat('repos' | 'ecoute' | 'reflexion' | 'execution' | 'parole')
   Elle ne montre que du réel : le son du micro, le rythme de la phrase prononcée, le résultat d'une commande,
   la liaison avec le PC. */
window.HP = window.HP || {};
(() => {
  const TELE = document.body.classList.contains('tele'); /* grand écran branché au secteur */
  /* lumiere : halo, coeur : réacteur central, rotation : vitesse des anneaux, pulsation : ondes, recherche : traits qui convergent */
  const ETATS = {
    repos:     { nom: 'En veille',   lumiere: 0.80, coeur: 0.75, rotation: 0.16, pulsation: 0.06, recherche: 0 },
    ecoute:    { nom: 'À l’écoute',  lumiere: 1.05, coeur: 0.90, rotation: 0.30, pulsation: 0.45, recherche: 0 },
    reflexion: { nom: 'Réflexion',   lumiere: 0.95, coeur: 0.70, rotation: 2.40, pulsation: 0.10, recherche: 1 },
    execution: { nom: 'Exécution',   lumiere: 1.45, coeur: 1.45, rotation: 0.90, pulsation: 0.20, recherche: 0 },
    parole:    { nom: 'ULTRON parle', lumiere: 1.10, coeur: 1.00, rotation: 0.40, pulsation: 0.06, recherche: 0 },
  };

  const SOMMETS = `#version 300 es
in vec2 a; void main(){ gl_Position = vec4(a, 0., 1.); }`;

  const DESSIN = `#version 300 es
precision highp float;
out vec4 sortie;
uniform vec2 taille;
uniform float temps, angle, lumiere, coeur, pulsation, voix, recherche, eclat, alerte;
uniform float bandes[32]; // force du son, de la plus récente (en haut) à la plus ancienne (en bas)
const float R = .60, TAU = 6.2831853;

float bruit(vec3 p){ // bruit de valeur, léger
  vec3 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  #define H(o) fract(sin(dot(i+o, vec3(127.1,311.7,74.7)))*43758.5453)
  return mix(mix(mix(H(vec3(0,0,0)),H(vec3(1,0,0)),f.x), mix(H(vec3(0,1,0)),H(vec3(1,1,0)),f.x), f.y),
             mix(mix(H(vec3(0,0,1)),H(vec3(1,0,1)),f.x), mix(H(vec3(0,1,1)),H(vec3(1,1,1)),f.x), f.y), f.z);
}
float filaments(vec3 s){
  float n = bruit(s*3.2 + temps*.12)*.65 + bruit(s*7. - temps*.18)*.35;
  return pow(1. - abs(n*2. - 1.), 9.);
}
vec3 tourneY(vec3 v, float a){ float c = cos(a), s = sin(a); return vec3(c*v.x+s*v.z, v.y, c*v.z-s*v.x); }

// Anneau incliné : intersection du regard avec le plan de l'anneau, donc vraie perspective devant/derrière.
float anneau(vec2 p, vec3 n, float rayon, float large, float segments, float plein, float phase){
  float z = -(n.x*p.x + n.y*p.y)/n.z;
  vec3 q = vec3(p, z);
  float r = length(q), fin = fwidth(r)*1.2 + .0015;
  vec3 u = normalize(cross(n, vec3(0.,1.,.01))), v = cross(n, u);
  float a = atan(dot(q,v), dot(q,u))/TAU + phase;
  float trait = smoothstep(large+fin, large, abs(r-rayon));
  float bout = abs(fract(a*segments)-.5)*2.;
  float t = trait * smoothstep(plein+.03, plein-.03, bout);
  float cache = (z < 0. && length(p) < R) ? .16 : 1.;
  return t * cache * mix(.35, 1.15, z/rayon*.5+.5);
}

void main(){
  vec2 p = (gl_FragCoord.xy*2. - taille)/min(taille.x, taille.y)*1.10;
  float d = length(p), a = atan(p.y, p.x);
  float bat = 1. + pulsation*.28*sin(temps*4.6) + voix*.5;
  vec3 profond = vec3(.01,.10,.42), bleu = vec3(.04,.42,1.), cyan = vec3(.30,.80,1.), blanc = vec3(.88,.97,1.);
  vec3 c = vec3(0.); float dedans = smoothstep(R+fwidth(d), R-fwidth(d), d);

  // Halo extérieur
  c += bleu * exp(-max(d-R,0.)*6.) * .42 * lumiere * bat * (1.-dedans*.75);

  // Volume de la sphère : fond sombre, bord lumineux, filaments d'énergie devant et derrière
  if (dedans > 0.) {
    vec3 fond = c;
    float nz = sqrt(max(1. - d*d/(R*R), 0.));
    vec3 s = vec3(p/R, nz), dos = vec3(p/R, -nz);
    float bord = pow(1.-nz, 2.4);
    c += profond * (.35 + .55*nz) * lumiere;
    c += mix(bleu, cyan, bord) * bord * 1.25 * lumiere;
    c += bleu * filaments(tourneY(dos, angle*.5)) * .30 * lumiere;
    c += cyan * filaments(tourneY(s, angle*.6)) * .42 * lumiere * (.35+bord);
    c += blanc * pow(max(dot(s, normalize(vec3(-.5,.65,.6))), 0.), 26.) * .22; // reflet
    c = mix(fond, c, dedans);
  }

  // Réacteur central
  vec2 k = p + vec2(sin(temps*.4), cos(temps*.33))*.008;
  float rc = length(k), ac = atan(k.y, k.x), f = fwidth(rc)*1.2;
  float onde = voix*.009*sin(ac*9.+temps*7.);
  float r1 = rc + onde;
  c += blanc * smoothstep(.12+f, .07, r1) * 2.6 * coeur * bat;
  c += cyan * exp(-rc*rc*22.) * 1.15 * coeur * bat;
  c += cyan * smoothstep(.006+f, .004, abs(r1-.165)) * .9 * coeur;
  float seg = abs(fract((ac/TAU + angle*.03)*10.)-.5)*2.;
  float bobine = smoothstep(.215-f,.215,r1)*smoothstep(.315+f,.315,r1)*smoothstep(.74,.70,seg);
  c += mix(bleu, blanc, .35 + .4*smoothstep(.315,.215,r1)) * bobine * 1.15 * coeur * bat;
  c += cyan * smoothstep(.005+f, .003, abs(r1-.355)) * .75 * coeur;
  float cran = abs(fract((ac/TAU - angle*.05)*60.)-.5)*2.;
  c += bleu * smoothstep(.39-f,.39,rc)*smoothstep(.42+f,.42,rc)*smoothstep(.35,.25,cran) * .8 * lumiere;

  // Anneaux holographiques
  float o = angle*.22;
  vec3 n1 = normalize(vec3(.22*sin(o), .93, .36+.06*cos(o)));
  vec3 n2 = normalize(vec3(.72, .42*cos(o*.8), .50));
  vec3 n3 = normalize(vec3(-.66, .50+.12*sin(o), .52));
  c += cyan * anneau(p, n1, .86, .011, 3., .86, angle*.10) * 1.05 * lumiere;
  c += bleu * anneau(p, n1, .92, .022, 48., .42, -angle*.06) * .85 * lumiere;
  c += cyan * anneau(p, n2, .76, .006, 2., .80, -angle*.13) * .95 * lumiere;
  c += cyan * anneau(p, n3, 1.00, .005, 4., .70, angle*.09) * .75 * lumiere;
  c += blanc * anneau(p, n3, 1.00, .013, 4., .05, angle*.09) * 1.1 * lumiere;

  // Ondes : écoute et voix
  float force = max(pulsation-.1, 0.) + voix*.9;
  for (float i = 0.; i < 2.; i++) {
    float e = fract(temps*.55 + i*.5), ro = R + e*.55;
    c += cyan * smoothstep(.012, 0., abs(d-ro)) * (1.-e)*(1.-e) * .55 * force;
  }

  // Couronne du son : la voix naît en haut et descend des deux côtés
  float tour = abs(atan(p.x, p.y))/(TAU*.5)*32., creux = abs(fract(tour)-.5)*2.;
  float b = bandes[int(min(tour, 31.))], pied = R+.028, fd = fwidth(d);
  c += mix(cyan, blanc, b*.6) * smoothstep(pied-fd, pied, d) * smoothstep(pied+.012+b*.26+fd, pied+.012+b*.26, d)
     * smoothstep(.54, .40, creux) * smoothstep(.015, .10, b) * 1.7;

  // Réflexion : des traits de lumière convergent vers la sphère
  if (recherche > .01) {
    float part = a/TAU*22., num = floor(part), hasard = fract(sin(num*78.233)*43758.5453);
    float e = 1. - fract(temps*(.55+.5*hasard) + hasard), ro = R + .03 + e*.42;
    c += mix(cyan, blanc, 1.-e) * smoothstep(.055*(.4+e), 0., abs(d-ro)) * smoothstep(.16, .04, abs(fract(part)-.5))
       * (1.-e) * smoothstep(0., .12, 1.-e) * 1.5 * recherche;
    c += cyan * smoothstep(.010, .002, abs(d-.47)) * pow(fract(a/TAU + temps*.8), 5.) * .9 * recherche * dedans;
  }

  // Résultat d'une commande : une seule onde franche, ambre si elle a échoué
  if (eclat < 1.) {
    float ro = .12 + (1.-pow(1.-eclat, 2.2))*1.0, reste = 1.-eclat;
    c += blanc * smoothstep(.035*reste+.006, 0., abs(d-ro)) * reste * 1.6;
    c += cyan * exp(-abs(d-ro)*16.) * reste * reste * .8;
  }
  c = mix(c, vec3(1.25,.62,.14) * dot(c, vec3(.25,.4,.35)) * 1.5, alerte);

  c *= smoothstep(1.10, .95, d);
  c = 1. - exp(-c*1.35);
  float alpha = clamp(max(max(c.r,c.g),c.b) + dedans*.55, 0., 1.);
  sortie = vec4(c, alpha);
}`;

  const cible = { ...ETATS.repos }, reel = { ...ETATS.repos };
  let nom = 'repos', angle = 0.8, temps = 3, voix = 0, avant = 0, toile, gl, u;
  let eclat = 1, alerte = 0, presence = 1, qualite = 1, lentes = 0;
  const bandes = new Float32Array(32);
  let pasBande = 0;

  /* Rythme de la phrase prononcée. La voix de l'appareil ne donne pas son signal : on suit donc les syllabes du texte,
     recalées à chaque mot que le navigateur annonce. */
  let rythme = null, source = null;
  const syllabes = (texte, debit) => {
    const liste = [];
    let t = 0;
    for (const m of texte.matchAll(/[\p{L}’']+|\d+|[,;:]|[.!?…]+/gu)) {
      const mot = m[0];
      if (/^[,;:]/.test(mot)) { t += 0.2 / debit; continue; }
      if (/^[.!?…]/.test(mot)) { t += 0.4 / debit; continue; }
      const n = /^\d/.test(mot) ? Math.ceil(mot.length * 1.5) : Math.max(1, (mot.toLowerCase().replace(/(..)es?$/, '$1').match(/[aeiouyà-ÿœ]+/g) || []).length);
      for (let k = 0; k < n; k++) { liste.push({ t, lettre: m.index, force: k === n - 1 ? 1 : 0.62 + 0.2 * (k % 2) }); t += 0.175 / debit; }
    }
    return liste;
  };
  const calme = matchMedia('(prefers-reduced-motion: reduce)');

  const preparer = () => {
    gl = toile.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'low-power' });
    if (!gl) return false;
    const prog = gl.createProgram();
    for (const [type, code] of [[gl.VERTEX_SHADER, SOMMETS], [gl.FRAGMENT_SHADER, DESSIN]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, code); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.error(gl.getShaderInfoLog(s)); return false; }
      gl.attachShader(prog, s);
    }
    gl.bindAttribLocation(prog, 0, 'a');
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return false;
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    u = Object.fromEntries(['taille', 'temps', 'angle', 'lumiere', 'coeur', 'pulsation', 'voix', 'recherche', 'eclat', 'alerte', 'bandes']
      .map((x) => [x, gl.getUniformLocation(prog, x)]));
    return true;
  };

  let touche = 0;
  addEventListener('pointerdown', () => { touche = performance.now(); }, { capture: true, passive: true });

  const image = (t) => {
    requestAnimationFrame(image);
    /* Au repos, 30 images par seconde suffisent. Sans toucher l'écran pendant une minute, 15 : le mouvement est lent et la batterie dure plus longtemps. */
    const ecart = t - avant;
    if (document.hidden || ecart < (nom !== 'repos' ? 12 : !TELE && t - touche > 60000 ? 62 : 30) || (nom === 'repos' && document.querySelector('dialog[open]')) || !toile.clientWidth) return;
    avant = t;
    const dt = Math.min(ecart / 1000, 0.1), doux = 1 - Math.exp(-dt * 5);
    for (const k of ['lumiere', 'coeur', 'rotation', 'pulsation', 'recherche']) reel[k] += (cible[k] - reel[k]) * doux;
    const allure = calme.matches ? 0.12 : 1;
    temps += dt * allure;
    angle += dt * reel.rotation * 2 * allure;
    if (source) voix = Math.max(voix, source());
    if (rythme) {
      while (rythme.suite < rythme.liste.length && (t - rythme.debut) / 1000 >= rythme.liste[rythme.suite].t) voix = Math.max(voix, rythme.liste[rythme.suite++].force);
    }
    voix *= Math.exp(-dt * 7);
    eclat = Math.min(1, eclat + dt / 0.9);
    alerte *= Math.exp(-dt * 1.6);
    /* Sans liaison avec le PC, la sphère s'assombrit. */
    presence += ((['absent', 'arelier'].includes(HP.connexion.etat) && nom === 'repos' ? 0.5 : 1) - presence) * doux;
    pasBande += dt;
    while (pasBande > 0.03) { bandes.copyWithin(1, 0); pasBande -= 0.03; }
    bandes[0] = voix;

    /* Appareil trop lent : on dessine moins de points plutôt que de saccader. */
    if (nom !== 'repos' || TELE) {
      lentes = Math.max(0, lentes + (ecart > (TELE ? 55 : 34) ? 1 : -1));
      if (lentes > 25 && qualite > 0.45) { qualite *= 0.8; lentes = 0; }
    }

    const cote = Math.min(TELE ? 1080 : 720, (toile.clientWidth * Math.min(devicePixelRatio || 1, 2)) * qualite | 0);
    if (toile.width !== cote) { toile.width = toile.height = cote; }
    gl.viewport(0, 0, cote, cote);
    gl.uniform2f(u.taille, cote, cote);
    gl.uniform1f(u.temps, temps);
    gl.uniform1f(u.angle, angle);
    gl.uniform1f(u.lumiere, reel.lumiere * presence);
    gl.uniform1f(u.coeur, reel.coeur * presence);
    gl.uniform1f(u.pulsation, reel.pulsation * (calme.matches ? 0.3 : 1));
    const vif = calme.matches ? 0.3 : 1;
    gl.uniform1f(u.voix, voix * vif);
    gl.uniform1f(u.recherche, reel.recherche * vif);
    gl.uniform1f(u.eclat, calme.matches ? 1 : eclat);
    gl.uniform1f(u.alerte, Math.min(1, alerte));
    gl.uniform1fv(u.bandes, calme.matches ? bandes.map((v) => v * 0.3) : bandes);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  HP.sphere = {
    ETATS,
    demarrer(canvas) {
      toile = canvas;
      if (!preparer()) { toile.parentElement.classList.add('sans-webgl'); return; }
      toile.addEventListener('webglcontextlost', (e) => e.preventDefault());
      toile.addEventListener('webglcontextrestored', preparer);
      requestAnimationFrame(image);
    },
    etat(nouveau) {
      nom = nouveau;
      if (nouveau !== 'parole') rythme = source = null;
      Object.assign(cible, ETATS[nouveau]);
      document.body.dataset.ultron = nouveau;
      document.dispatchEvent(new Event('etat-ultron'));
    },
    nomEtat: () => (nom === 'repos' && ['absent', 'arelier'].includes(HP.connexion.etat) ? (HP.connexion.horsLigne() ? 'Le PC ne répond pas' : 'PC non relié') : ETATS[nom].nom),
    /* Force du son capté par le micro, de 0 à 1. */
    niveau(v) { voix = Math.max(voix, v); },
    /* Voix du PC : on lit sa vraie force à chaque image. */
    suivre(force) { rythme = null; source = force; },
    /* La phrase commence maintenant. */
    parler(texte, debit) { rythme = { liste: syllabes(texte, debit), debut: performance.now(), suite: 0 }; },
    /* Le navigateur annonce le mot qui commence à cette lettre : on se recale dessus. */
    mot(lettre) {
      const i = rythme ? rythme.liste.findIndex((s) => s.lettre >= lettre) : -1;
      if (i < 0) return;
      rythme.suite = i;
      rythme.debut = performance.now() - rythme.liste[i].t * 1000;
    },
    /* Résultat réel d'une commande. */
    eclat(reussi) { if (eclat >= 0.6) eclat = 0; alerte = reussi ? 0 : 1.6; },
  };
})();
