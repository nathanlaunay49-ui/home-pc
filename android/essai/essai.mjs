/* Essaie l'application dans un téléphone Android simulé, avec le vrai serveur : node essai.mjs <application.apk> <dossier des captures> */
import { execFileSync, spawn } from 'node:child_process';
import { createSocket } from 'node:dgram';
import { connect } from 'node:net';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [apk, sortie] = process.argv.slice(2), ici = import.meta.dirname, NOM = 'fr.homepc.app';
const adb = (...a) => execFileSync('adb', a, { maxBuffer: 5e7 });
const dormir = (ms) => new Promise((f) => setTimeout(f, ms));
const attendre = async (quoi, faire, secondes = 30) => {
  let dernier;
  for (const fin = Date.now() + secondes * 1000; Date.now() < fin; await dormir(500)) {
    try { dernier = await faire(); if (dernier) { console.log('ok :', quoi); return dernier; } } catch (e) { dernier = e.message; }
  }
  photo('echec');
  for (const c of ['pidof fr.homepc.app', 'dumpsys activity exit-info fr.homepc.app | head -60', "dumpsys activity activities | grep -E 'ResumedActivity|homepc' | head", "logcat -d -b all -t 15000 | grep -iE 'homepc|AndroidRuntime|F DEBUG|chromium|am_(kill|proc|crash)|Zygote.*exit' | tail -90"]) {
    try { console.log('\n$ ' + c + '\n' + adb('shell', c)); } catch (e) { console.log('$ ' + c + ' : ' + e.message); }
  }
  try { console.log('page : ' + await dans("location.href + ' | ' + document.body.innerText.slice(0, 300) + ' | ' + (window.HP?.connexion?.etat) + ' | ' + window.greffee")); } catch (e) { console.log('page : ' + e.message); }
  throw new Error(`Échec : ${quoi} (${dernier})`);
};
const photo = (nom) => writeFileSync(join(sortie, nom + '.png'), adb('exec-out', 'screencap', '-p'));

let serveur;
const demarrer = async (dossier) => {
  serveur = spawn('python3', ['-u', join(ici, 'serveur_essai.py'), dossier], { stdio: ['ignore', 'pipe', 'inherit'] });
  let dit = '';
  const ip = await new Promise((f, r) => {
    serveur.stdout.on('data', (d) => { process.stdout.write('  serveur : ' + d); dit += d; const m = dit.match(/^prêt (\S+)/m); if (m) f(m[1]); });
    serveur.once('exit', () => r(new Error('le serveur ne démarre pas')));
  });
  await attendre('serveur joignable', () => new Promise((f) => { const c = connect(8443, ip, () => { c.destroy(); f(true); }); c.on('error', () => f(false)); }), 10);
  return ip;
};
const arreter = () => new Promise((f) => { serveur.once('exit', f); serveur.kill('SIGKILL'); });

/* Exécute du code dans la page affichée, comme les outils de développement de Chrome. */
const dans = async (code) => {
  const pid = String(adb('shell', 'pidof', NOM)).trim();
  adb('forward', 'tcp:9333', 'localabstract:webview_devtools_remote_' + pid);
  const pages = await (await fetch('http://127.0.0.1:9333/json')).json();
  const ws = new WebSocket(pages.find((p) => p.type === 'page').webSocketDebuggerUrl);
  await new Promise((f, r) => { ws.onopen = f; ws.onerror = () => r(new Error('page fermée')); });
  try {
    ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: code, awaitPromise: true, returnByValue: true, userGesture: true } }));
    const r = await new Promise((f, e) => { ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id === 1) f(d); }; setTimeout(() => e(new Error('sans réponse')), 8000); });
    if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description);
    return r.result.result.value;
  } finally { ws.close(); }
};
const ouvrir = () => { adb('shell', 'am', 'force-stop', NOM); adb('shell', 'am', 'start', '-W', '-n', NOM + '/.Ecran'); };
const visible = (id) => dans(`location.host === 'app.homepc.invalid' && !document.getElementById('${id}').hidden`);
const relie = () => dans("location.hostname === 'homepc.localhost' && HP.connexion.etat === 'relie' && window.greffee");

mkdirSync(sortie, { recursive: true });
const donnees = mkdtempSync(join(tmpdir(), 'homepc-')), autres = mkdtempSync(join(tmpdir(), 'homepc-'));
try {
  const ip = await demarrer(donnees);
  adb('install', '-r', apk);
  ouvrir();
  await attendre('premier écran : relier', () => visible('relier'));
  await dormir(1500); photo('1-relier');

  await dans("document.getElementById('viser').click()");
  await dormir(3000);
  photo('2-autorisation');
  adb('shell', 'pm', 'grant', NOM, 'android.permission.CAMERA');
  adb('shell', 'pm', 'grant', NOM, 'android.permission.RECORD_AUDIO');
  ouvrir();
  await attendre('retour au premier écran', () => visible('relier'));
  await dans("document.getElementById('viser').click()");
  await attendre('appareil photo ouvert', () => dans("document.getElementById('image').videoWidth > 0"));

  const { lien, code } = await (await fetch('http://127.0.0.1:8080/api/pc')).json();
  await attendre('QR code étranger refusé', () => dans("lu('https://example.com/') === false && !!document.getElementById('erreur').textContent"), 5);
  await dans(`document.getElementById('taper').click(); document.getElementById('adresse').value='${ip}'; document.getElementById('code').value='${code}'; document.getElementById('main').requestSubmit()`);
  await attendre('relié en https, sans certificat à installer', () => relie());
  await attendre('carte réseau retenue', () => dans('HOMEPC.peutAllumer()'));
  await attendre('micro autorisé', () => dans("isSecureContext && !!window.AudioWorkletNode && navigator.mediaDevices.getUserMedia({audio:true}).then((f)=>{f.getTracks().forEach((p)=>p.stop());return true})"));
  await dormir(2500); photo('3-relie');

  await attendre('aide d’allumage propre à l’application', () => dans("HP.allumage.regler(); document.getElementById('fenetre').open && /elle-même/.test(document.getElementById('fenetre').textContent)"));

  ouvrir();
  await attendre('toujours relié après fermeture', () => relie());
  await attendre('cent demandes sans une seule perte', () => dans("Promise.all(Array.from({length:100},(_,i)=>HP.connexion.appeler(i%2?'api/etat':'api/commande',i%2?null:{action:'rien'}).catch((e)=>{if(!/autoris/.test(e.message))throw e}))).then(()=>true)"), 20);
  await attendre('souris en direct', () => dans("new Promise((f)=>{const p=new WebSocket(location.origin.replace('http','ws')+'/api/direct');p.onopen=()=>{p.close();f(true)};p.onerror=()=>f(false)})"));
  const intrus = String(adb('shell', "printf 'GET /api/etat HTTP/1.0\\r\\nHost: homepc.localhost:47813\\r\\n\\r\\n' | nc -w 3 127.0.0.1 47813"));
  if (!intrus.includes('403')) throw new Error('le relais a répondu à une autre application : ' + intrus);
  console.log('ok : une autre application du téléphone est refusée');
  await dans("HOMEPC.reliaison('')");
  await attendre('« Relier » ouvre le lecteur de QR code', () => visible('relier'));
  const neuf = (await (await fetch('http://127.0.0.1:8080/api/pc')).json()).lien;
  if (neuf === lien) throw new Error('le code de liaison aurait dû changer');
  await dans(`lu('${neuf}')`);
  await attendre('relié par le QR code', () => relie());

  await arreter();
  ouvrir();
  await attendre('PC éteint : écran d’allumage', () => visible('absent'));
  const prise = createSocket('udp4');
  const recu = new Promise((f) => prise.on('message', f));
  await new Promise((f) => prise.bind(9, '0.0.0.0', f));
  await dans("document.getElementById('allumer').click()");
  const signal = await Promise.race([recu, dormir(8000)]);
  prise.close();
  if (signal?.toString('hex') !== 'ff'.repeat(6) + 'aabbccddee0f'.repeat(16)) throw new Error('signal d’allumage absent ou faux');
  console.log('ok : signal d’allumage reçu');
  await dormir(1000); photo('4-eteint');

  await demarrer(donnees);
  await attendre('reconnexion toute seule', () => relie());
  await arreter();
  await demarrer(autres);
  ouvrir();
  await attendre('un autre PC à la même adresse est refusé', () => visible('inconnu'));
  photo('5-inconnu');
  console.log('TOUT EST BON');
} finally {
  serveur?.kill('SIGKILL');
  for (const d of [donnees, autres]) rmSync(d, { recursive: true, force: true });
}
