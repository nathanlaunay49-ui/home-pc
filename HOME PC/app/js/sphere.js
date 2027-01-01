/* La sphère SEVEN, dessinée en 3D par la puce graphique (WebGL 2).
   HP.sphere.etat('repos' | 'ecoute' | 'reflexion' | 'execution' | 'parole')
   Elle ne montre que du réel : le son du micro, le rythme de la phrase prononcée, le résultat d'une commande,
   la liaison avec le PC. */
window.HP = window.HP || {};
(() => {
  const TELE = document.body.classList.contains('tele'); /* grand écran branché au secteur */
  /* lumiere : membranes et éclats, coeur : centre et filaments, rotation : vitesse, pulsation : respiration, recherche : éclats qui se resserrent */
  const ETATS = {
    repos:     { nom: 'En veille',   lumiere: 0.80, coeur: 0.75, rotation: 0.16, pulsation: 0.06, recherche: 0 },
    ecoute:    { nom: 'À l’écoute',  lumiere: 1.05, coeur: 0.90, rotation: 0.30, pulsation: 0.45, recherche: 0 },
    reflexion: { nom: 'Réflexion',   lumiere: 0.95, coeur: 0.70, rotation: 2.40, pulsation: 0.10, recherche: 1 },
    execution: { nom: 'Exécution',   lumiere: 1.45, coeur: 1.45, rotation: 0.90, pulsation: 0.20, recherche: 0 },
    parole:    { nom: 'SEVEN parle', lumiere: 1.10, coeur: 1.00, rotation: 0.40, pulsation: 0.06, recherche: 0 },
  };

  /* Un même bruit pour les trois dessins. */
  const BRUIT = `
float hasard(vec3 p){ p = fract(p*.3183099+.1); p *= 17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float bruit(vec3 x){
  vec3 i = floor(x), f = fract(x); f = f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(mix(hasard(i),hasard(i+vec3(1,0,0)),f.x), mix(hasard(i+vec3(0,1,0)),hasard(i+vec3(1,1,0)),f.x), f.y),
             mix(mix(hasard(i+vec3(0,0,1)),hasard(i+vec3(1,0,1)),f.x), mix(hasard(i+vec3(0,1,1)),hasard(i+vec3(1,1,1)),f.x), f.y), f.z);
}`;
  const COMMUN = `#version 300 es
precision highp float;
uniform float temps, angle, lumiere, coeur, pulsation, voix, recherche, eclat, assemble;
uniform float bandes[32]; // force du son, de la plus récente (en haut) à la plus ancienne (en bas)
vec3 tourner(vec3 v, float a){ float c = cos(a), s = sin(a); v = vec3(c*v.x+s*v.z, v.y, c*v.z-s*v.x); c = .940; s = .342; return vec3(v.x, c*v.y-s*v.z, s*v.y+c*v.z); }
vec4 projeter(vec3 p){ float w = 1. - p.z*.24; return vec4(p.xy*.70, -p.z*.3*w, w); }
float onde(float r){ return eclat < 1. ? exp(-pow((r - .1 - (1.-pow(1.-eclat, 2.2))*1.4)*9., 2.))*(1.-eclat) : 0.; } // résultat d'une commande
`;

  /* Les membranes : des voiles froissés, brillants là où on les voit par la tranche. */
  const VOILE_S = COMMUN + BRUIT + `
in vec2 a; uniform vec4 couche; // rayon, froissement, graine, sens
out vec3 dir, pos, nor;
vec3 forme(vec3 d){
  vec3 q = d*1.55 + couche.z + vec3(0., temps*.05, temps*.035);
  float plis = 1. - abs(bruit(q*1.7 + bruit(q)*1.4)*2. - 1.);
  float r = couche.x*(1. + couche.y*((bruit(q) - .5)*1.15 + plis*plis*.42 - .16 + (bruit(q*4.1) - .5)*.20));
  r *= 1. + bandes[int(clamp((1.-d.y)*15.9, 0., 31.))]*.13 + pulsation*.035*sin(temps*3.2 - d.y*3.);
  return d*r;
}
void main(){
  float th = a.y*3.14159, ph = a.x*6.28318;
  vec3 d = vec3(sin(th)*cos(ph), cos(th), sin(th)*sin(ph));
  vec3 u = normalize(cross(d, abs(d.y) > .9 ? vec3(1,0,0) : vec3(0,1,0))), v = cross(d, u);
  vec3 p = forme(d), pu = forme(normalize(d + u*.02)), pv = forme(normalize(d + v*.02));
  float t = angle*couche.w;
  dir = d; pos = tourner(p, t); nor = tourner(normalize(cross(pu-p, pv-p)), t);
  gl_Position = projeter(pos);
}`;
  const VOILE_F = COMMUN + BRUIT + `
in vec3 dir, pos, nor; out vec4 sortie; uniform vec4 couche;
void main(){
  vec3 n = normalize(nor), regard = normalize(vec3(0.,0.,4.1) - pos);
  float face = abs(dot(n, regard)), tranche = 1. - face;
  float trou = bruit(dir*2.3 + couche.z*3. + temps*.03) - .30; // le voile est déchiré par endroits
  if (trou < 0.) discard;
  float ourlet = smoothstep(.035, .0, trou);
  float veines = pow(1. - abs(bruit(dir*7. + couche.z + bruit(dir*3.)*2.)*2. - 1.), 16.);
  float stries = pow(.5 + .5*sin(atan(dir.z, dir.x)*150. + bruit(dir*5.)*9.), 5.) * smoothstep(.55, .75, bruit(dir*2.9 - couche.z));
  float v = .030 + pow(tranche, 2.2)*.20 + pow(tranche, 7.)*.95 + ourlet*(.16 + .5*tranche) + veines*.11 + stries*.13*(.3+tranche);
  v *= (pos.z < 0. ? .50 : 1.) * lumiere * smoothstep(.5, 1., assemble) * (1. + voix*.5) + onde(length(pos))*2.;
  vec3 c = mix(vec3(.01,.17,.44), vec3(.08,.68,.82), smoothstep(.02, .38, v));
  c = mix(c, vec3(.72,.97,1.), smoothstep(.40, 1.15, v));
  sortie = vec4(c*v, 1.);
}`;

  /* Les traits : filaments qui partent du cœur, et nuages d'éclats autour. */
  const TRAIT_S = COMMUN + `
in vec2 a; in vec3 debut, fin; in vec4 genre; // épaisseur, force, graine, distance au cœur (ou -1 pour un éclat)
uniform float largeur; out vec2 uv; out float force, chaud;
vec3 bouger(vec3 p){
  float l = length(p);
  if (genre.w < 0.) { // au réveil, les éclats arrivent de loin en tournant
    float la = smoothstep(genre.z*.45, .55 + genre.z*.45, assemble);
    if (la < 1.) p = tourner(p*(1. + (1.-la)*(.45 + genre.z*.75)), (1.-la)*(2. + genre.z*3.));
  } else p *= .02 + .98*smoothstep(.35, .95, assemble);
  if (genre.w < 0.) { // éclats : dérive lente, resserrés pendant la réflexion
    p *= 1. + .018*sin(temps*.7 + genre.z*40.) - recherche*.16*(.5+.5*sin(temps*2.6 + genre.z*6.3)) + voix*.06;
    return tourner(p, angle*.55);
  }
  p += l*.075*vec3(sin(temps*.50 + p.y*4. + genre.z*9.), sin(temps*.43 + p.z*4. + genre.z*7.), sin(temps*.37 + p.x*4.));
  return tourner(p*(1. + voix*.07), angle*.8);
}
void main(){
  vec3 A = bouger(debut), B = bouger(fin);
  vec4 pa = projeter(A), pb = projeter(B);
  vec2 x = pa.xy/pa.w, y = pb.xy/pb.w, d = y - x; d = d/max(length(d), 1e-5);
  float e = max(genre.x*(.8 + .5*A.z), largeur), vrai = genre.x*(.8 + .5*A.z)/e; // jamais plus fin qu'un point de l'écran
  vec2 p = mix(x, y, a.x) + vec2(-d.y, d.x)*a.y*e + d*(a.x*2.-1.)*e*.5;
  uv = a;
  vec3 m = mix(A, B, a.x);
  if (genre.w < 0.) {
    float scintille = .45 + .55*sin(temps*(.8 + genre.z*1.9) + genre.z*60.);
    force = genre.y*(.35 + scintille*scintille*.9)*(.55 + .5*smoothstep(-1., 1., m.z))*lumiere*(1. + recherche*.6);
    chaud = genre.y*.30;
  } else {
    float sens = recherche > .5 ? 1. : -1., s = fract(genre.w*.9 + sens*temps*(.22 + recherche*.5) + genre.z);
    force = genre.y*(.42 + 1.5*pow(s, 14.) + voix*.9)*(1.05 - genre.w*.62)*mix(1., coeur, .7);
    chaud = .85 - genre.w*.75 + pow(s, 14.)*.5;
  }
  force = (force + onde(length(m))*.9*genre.y)*vrai;
  gl_Position = vec4(p, 0., 1.);
}`;
  const TRAIT_F = `#version 300 es
precision highp float;
in vec2 uv; in float force, chaud; out vec4 sortie;
void main(){
  float t = exp(-uv.y*uv.y*4.5) - .011;
  sortie = vec4(mix(mix(vec3(.03,.48,.78), vec3(.20,.92,.88), clamp(chaud*1.6, 0., 1.)), vec3(.93,.98,1.), clamp(chaud*1.5-.55, 0., 1.))*force*t, 1.);
}`;

  const PLEIN_S = `#version 300 es
in vec2 a; out vec2 uv; void main(){ uv = a*.5+.5; gl_Position = vec4(a, 0., 1.); }`;
  const FLOU_F = `#version 300 es
precision highp float;
in vec2 uv; out vec4 sortie; uniform sampler2D image; uniform vec2 pas;
void main(){
  vec3 c = texture(image, uv).rgb*.227;
  c += (texture(image, uv+pas*1.385).rgb + texture(image, uv-pas*1.385).rgb)*.316;
  c += (texture(image, uv+pas*3.231).rgb + texture(image, uv-pas*3.231).rgb)*.070;
  sortie = vec4(c, 1.);
}`;
  const FINAL_F = COMMUN + `
in vec2 uv; out vec4 sortie; uniform sampler2D image, lueur, large; uniform float alerte, nuit;
void main(){
  vec2 p = uv*2. - 1.; float d = length(p);
  vec3 c = texture(image, uv).rgb + texture(lueur, uv).rgb*.75 + texture(large, uv).rgb*.85;
  float bat = 1. + pulsation*.3*sin(temps*4.6) + voix*.6, k = coeur*bat*smoothstep(0., .5, assemble);
  c += vec3(.90,.98,1.)*exp(-d*d*900.)*1.5*k + vec3(.50,.90,1.)*exp(-d*d*130.)*.62*k + vec3(.05,.45,.85)*exp(-d*d*16.)*.34*k;
  c += vec3(.01,.13,.40)*exp(-d*d*3.2)*.55*lumiere;
  float a = atan(p.y, p.x); // rayons très fins autour du cœur
  c += vec3(.55,.92,1.)*pow(.5+.5*sin(a*13.+sin(a*5.+temps*.3)*3.), 9.)*exp(-d*11.)*.38*k;
  c = mix(c, vec3(1.35,.52,.07)*dot(c, vec3(.25,.4,.35))*1.3, smoothstep(0., .55, alerte));
  c = mix(c, c*vec3(.07,.13,.36), nuit); // la nuit : une braise bleue
  c *= smoothstep(1., .86, d);
  c = 1. - exp(-c*1.45);
  sortie = vec4(c, clamp(max(max(c.r, c.g), c.b)*.85, 0., 1.));
}`;

  const cible = { ...ETATS.repos }, reel = { ...ETATS.repos };
  let nom = 'repos', angle = 0.8, temps = 3, voix = 0, avant = 0, toile, gl;
  let eclat = 1, alerte = 0, presence = 1, qualite = 1, lentes = 0;
  let changeA = 0, montee = false, patience = 60000; /* quand retenter une image plus fine, et combien attendre */
  const bandes = new Float32Array(32);
  let pasBande = 0;
  let reveil = 1, auReveil = null, nuit = 0, nuitVoulue = 0;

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

  /* Toujours la même forme d'un appareil à l'autre : le hasard part du même nombre. */
  const fabriquer = () => {
    let g = 20270101;
    const h = () => { g = (g + 0x6D2B79F5) | 0; let t = Math.imul(g ^ (g >>> 15), 1 | g); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const cloche = () => (h() + h() + h() - 1.5) * 0.9;
    const unir = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
    const auHasard = () => unir([cloche(), cloche(), cloche()]);
    const traits = [];
    /* Filaments : des marches irrégulières vers l'extérieur, qui se divisent. */
    const pousser = (p, d, rayon, epais, force, graine, niveau) => {
      while (Math.hypot(...p) < rayon) {
        const pas = 0.028 + h() * 0.03;
        d = unir(d.map((x, i) => x + cloche() * 0.42 + p[i] * 0.10));
        const q = p.map((x, i) => x + d[i] * pas);
        traits.push(...p, ...q, epais, force, graine, Math.hypot(...p));
        p = q; epais *= 0.965; force *= 0.985;
        if (niveau < 3 && h() < 0.085) pousser(p, unir(d.map((x) => x + cloche() * 1.3)), rayon * (0.75 + h() * 0.3), epais * 0.65, force * 0.7, graine + h() * 0.2, niveau + 1);
      }
    };
    for (let i = 0; i < (TELE ? 58 : 40); i++) {
      const gros = i < 7;
      pousser([0, 0, 0], auHasard(), gros ? 0.84 : 0.35 + h() * 0.5, gros ? 0.0105 : 0.0036, gros ? 1.35 : 0.55, h(), gros ? 0 : 1);
    }
    /* Éclats : des nuages inégaux sur une coquille, orientés comme dans un courant. */
    const nuages = Array.from({ length: 11 }, () => ({ c: auHasard(), large: 0.16 + h() * 0.26, axe: auHasard(), r: 1.06 + h() * 0.16 }));
    for (let i = 0; i < (TELE ? 4600 : 2200); i++) {
      const n = nuages[Math.floor(h() ** 1.3 * nuages.length)], seul = h() < 0.13;
      const d = seul ? auHasard() : unir(n.c.map((x) => x + cloche() * n.large * 2));
      const r = seul ? 0.45 + h() * 0.72 : n.r + cloche() * 0.10;
      const [a, b, c] = d, [x, y, z] = n.axe.map((v) => v + cloche() * 0.7);
      const t = unir([b * z - c * y, c * x - a * z, a * y - b * x]), l = seul ? 0.005 : 0.007 + h() ** 3 * 0.05;
      const p = d.map((v) => v * r);
      traits.push(...p, ...p.map((v, k) => v + t[k] * l), 0.0024 + h() * 0.0032, 0.45 + h() ** 2 * 1.9, h(), -1);
    }
    return new Float32Array(traits);
  };
  const VOILES = [[0.74, 0.50, 3.1, 0.50], [0.64, 0.56, 11.7, -0.35], [0.80, 0.42, 23.4, 0.28]];
  const PLI = [112, 64];

  let dessins, cadres, lisse, cadre = 0, indices, combien;
  const preparer = () => {
    gl = toile.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'low-power' });
    if (!gl) return false;
    const programme = (...codes) => {
      const p = gl.createProgram();
      codes.forEach((code, i) => {
        const s = gl.createShader(i ? gl.FRAGMENT_SHADER : gl.VERTEX_SHADER);
        gl.shaderSource(s, code); gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) console.error(gl.getShaderInfoLog(s));
        gl.attachShader(p, s);
      });
      ['a', 'debut', 'fin', 'genre'].forEach((n, i) => gl.bindAttribLocation(p, i, n));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return null;
      const u = {};
      for (let i = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i--;) { const n = gl.getActiveUniform(p, i).name; u[n.replace('[0]', '')] = gl.getUniformLocation(p, n); }
      return { p, u };
    };
    dessins = { voile: programme(VOILE_S, VOILE_F), trait: programme(TRAIT_S, TRAIT_F), flou: programme(PLEIN_S, FLOU_F), final: programme(PLEIN_S, FINAL_F) };
    if (Object.values(dessins).some((d) => !d)) return false;
    const tampon = (donnees, genre = gl.ARRAY_BUFFER) => { const b = gl.createBuffer(); gl.bindBuffer(genre, b); gl.bufferData(genre, donnees, gl.STATIC_DRAW); return b; };
    const forme = (d, points) => { d.forme = gl.createVertexArray(); gl.bindVertexArray(d.forme); tampon(new Float32Array(points)); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); };
    const [lx, ly] = PLI, grille = [], faces = [];
    for (let j = 0; j <= ly; j++) for (let i = 0; i <= lx; i++) {
      grille.push(i / lx, j / ly);
      if (i < lx && j < ly) { const k = j * (lx + 1) + i; faces.push(k, k + 1, k + lx + 1, k + 1, k + lx + 2, k + lx + 1); }
    }
    forme(dessins.voile, grille);
    tampon(new Uint16Array(faces), gl.ELEMENT_ARRAY_BUFFER);
    indices = faces.length;
    forme(dessins.trait, [0, -1, 1, -1, 0, 1, 1, 1]);
    const traits = fabriquer();
    tampon(traits);
    combien = traits.length / 10;
    [[1, 3, 0], [2, 3, 12], [3, 4, 24]].forEach(([n, taille, ou]) => { gl.enableVertexAttribArray(n); gl.vertexAttribPointer(n, taille, gl.FLOAT, false, 40, ou); gl.vertexAttribDivisor(n, 1); });
    forme(dessins.flou, [-1, -1, 3, -1, -1, 3]);
    dessins.final.forme = dessins.flou.forme;
    cadres = lisse = null; cadre = 0;
    return true;
  };

  /* Images intermédiaires : le dessin, puis deux lueurs de plus en plus floues. */
  const cadrer = (cote) => {
    for (const c of cadres || []) { gl.deleteTexture(c.t); gl.deleteFramebuffer(c.f); }
    cadres = [1, 4, 4, 12, 12].map((n) => {
      const t = gl.createTexture(), f = gl.createFramebuffer(), c = Math.max(8, Math.round(cote / n));
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, c, c, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      return { t, f, c };
    });
    /* Le dessin passe d'abord par une image lissée : sans elle, le bord des membranes crénelle. */
    if (lisse) { gl.deleteRenderbuffer(lisse.r); gl.deleteFramebuffer(lisse.f); }
    lisse = { r: gl.createRenderbuffer(), f: gl.createFramebuffer(), c: cadres[0].c };
    gl.bindRenderbuffer(gl.RENDERBUFFER, lisse.r);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, Math.min(4, gl.getParameter(gl.MAX_SAMPLES)), gl.RGBA8, lisse.c, lisse.c);
    gl.bindFramebuffer(gl.FRAMEBUFFER, lisse.f);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, lisse.r);
    cadre = cote;
  };

  const peindre = (cote, valeurs) => {
    if (gl.isContextLost()) return;
    if (cadre !== cote) cadrer(cote);
    const prendre = (d) => {
      gl.useProgram(d.p); gl.bindVertexArray(d.forme);
      for (const [n, v] of Object.entries(valeurs)) if (d.u[n]) { if (n === 'bandes') gl.uniform1fv(d.u[n], v); else gl.uniform1f(d.u[n], v); }
      return d.u;
    };
    const vers = (c) => { gl.bindFramebuffer(gl.FRAMEBUFFER, c ? c.f : null); gl.viewport(0, 0, c ? c.c : cote, c ? c.c : cote); };
    const lire = (n, c) => { gl.activeTexture(gl.TEXTURE0 + n); gl.bindTexture(gl.TEXTURE_2D, c.t); };
    vers(lisse);
    gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    let u = prendre(dessins.voile);
    for (const v of VOILES) { gl.uniform4f(u.couche, ...v); gl.drawElements(gl.TRIANGLES, indices, gl.UNSIGNED_SHORT, 0); }
    u = prendre(dessins.trait);
    gl.uniform1f(u.largeur, 2.2 / cote);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, combien);
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, lisse.f); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, cadres[0].f);
    gl.blitFramebuffer(0, 0, cote, cote, 0, 0, cote, cote, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0]);
    u = prendre(dessins.flou);
    gl.uniform1i(u.image, 0);
    for (const [de, a, x, y] of [[0, 1, 1, 0], [1, 2, 0, 1], [2, 3, 1, 0], [3, 4, 0, 1]]) {
      vers(cadres[a]); lire(0, cadres[de]);
      gl.uniform2f(u.pas, x / cadres[a].c, y / cadres[a].c);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    vers(null);
    u = prendre(dessins.final);
    [['image', 0], ['lueur', 2], ['large', 4]].forEach(([n, c], i) => { lire(i, cadres[c]); gl.uniform1i(u[n], i); });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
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
    nuit += (nuitVoulue - nuit) * doux;
    if (reveil < 1 && (reveil = Math.min(1, reveil + dt / 4)) === 1) { eclat = 0; auReveil?.(); }
    alerte *= Math.exp(-dt * 1.6);
    /* Sans liaison avec le PC, la sphère s'assombrit. */
    presence += ((['absent', 'arelier'].includes(HP.connexion.etat) && nom === 'repos' ? 0.5 : 1) - presence) * doux;
    pasBande += dt;
    while (pasBande > 0.03) { bandes.copyWithin(1, 0); pasBande -= 0.03; }
    bandes[0] = voix;

    /* Appareil trop lent : on dessine moins de points plutôt que de saccader. */
    if (nom !== 'repos' || TELE) {
      lentes = Math.max(0, lentes + (ecart > (TELE ? 55 : 42) ? 1 : -1)); /* 42 : un iPhone en économie d'énergie plafonne à 30 images par seconde, ce n'est pas de la lenteur */
      if (lentes > 25 && qualite > 0.45) {
        qualite *= 0.8; lentes = 0;
        if (montee && t - changeA < 20000) patience = Math.min(patience * 3, 3600000); /* le dernier essai était de trop */
        changeA = t; montee = false;
      } else if (qualite < 1 && t - changeA > patience) { qualite = Math.min(1, qualite * 1.25); lentes = 0; changeA = t; montee = true; } /* le PC ramait seulement au démarrage : la sphère redevient nette */
    }

    const cote = Math.min(TELE ? 1080 : 720, (toile.clientWidth * Math.min(devicePixelRatio || 1, 2)) * qualite | 0);
    if (toile.width !== cote) { toile.width = toile.height = cote; }
    const vif = calme.matches ? 0.3 : 1;
    peindre(cote, {
      assemble: reveil, nuit, temps, angle, lumiere: reel.lumiere * presence, coeur: reel.coeur * presence, pulsation: reel.pulsation * vif, voix: voix * vif,
      recherche: reel.recherche * vif, eclat: calme.matches ? 1 : eclat, alerte: Math.min(1, alerte), bandes: calme.matches ? bandes.map((v) => v * 0.3) : bandes,
    });
  };

  HP.sphere = {
    ETATS,
    /* La sphère s'assemble à partir de ses éclats, en quatre secondes, puis appelle « fini ». */
    reveiller(fini) { if (calme.matches) { fini?.(); return; } reveil = 0; auReveil = fini; },
    /* 0 : pleine lumière, 1 : braise bleue pour une pièce sombre. */
    nuit(v) { nuitVoulue = v; },
    /* Une seule sphère par page : elle se pose là où on la montre. */
    placer(zone) { if (toile && zone && toile.parentElement !== zone) zone.append(toile); },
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
