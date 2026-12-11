// Panel semanal automático de Camino: arma el BORRADOR de cada atleta desde intervals.icu y lo guarda en users/{uid}/panel/{AAAA-Www}.
// Publica solo las cifras (status approved) para que Camino se mantenga al día sin pasos manuales; los textos del coach se conservan si ya existen. Se ejecuta en GitHub Actions (registros públicos): no se imprimen correos, IDs ni datos.
// Reglas de escritura: solo crea el documento si no existe, o refresca uno propio (src='auto') que sigue en borrador; conserva los textos ya editados.
import admin from 'firebase-admin';
import { buildPanel, validarPanel } from './panel-core.mjs';

const DRY = process.env.DRY === '1';
const key = process.env.ICU_API_KEY, map = { ...JSON.parse(process.env.ICU_MAP || '{}'), ...JSON.parse(process.env.ICU_MAP_EXTRA || '{}') };
if (!key) throw new Error('Falta ICU_API_KEY');
if (!DRY) admin.initializeApp({ credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SA)) });
const db = DRY ? null : admin.firestore();
const auth = 'Basic ' + Buffer.from('API_KEY:' + key).toString('base64');
const ymd = (d) => d.toISOString().slice(0, 10);
const now = new Date(Date.now() - 3 * 3600 * 1000); // hora de Chile (aprox.)
const asOf = process.env.AS_OF || ymd(now);
const get = async (url) => { const r = await fetch(url, { headers: { Authorization: auth } }); if (!r.ok) throw new Error('intervals.icu respondió ' + r.status); return r.json(); };
const back = (n) => ymd(new Date(new Date(asOf + 'T00:00:00Z').getTime() - n * 86400 * 1000));

let ok = 0, skipped = 0, failed = 0, i = 0;
for (const [email, icu] of Object.entries(map)) {
  i++;
  try {
    const base = 'https://intervals.icu/api/v1/athlete/' + encodeURIComponent(icu);
    const [acts, well, evs] = await Promise.all([
      get(base + '/activities?oldest=' + back(90) + '&newest=' + asOf),
      get(base + '/wellness?oldest=' + back(90) + '&newest=' + asOf),
      get(base + '/events?oldest=' + back(14) + '&newest=' + asOf + '&category=WORKOUT').catch(() => []),
    ]);
    // Detalle con intervalos solo de las salidas de las dos últimas semanas (1 consulta por salida).
    const details = {};
    for (const a of acts.filter((x) => String(x.start_date_local || '').slice(0, 10) >= back(14)).slice(-30)) {
      if (!a.id || !/^[A-Za-z0-9_.-]{1,40}$/.test(String(a.id))) continue;
      try { details[a.id] = await get('https://intervals.icu/api/v1/activity/' + a.id + '?intervals=true'); } catch (e) { /* sin detalle: el Panel declara el hueco */ }
    }
    let prev = null, existing = null, uid = null;
    if (!DRY) {
      const snap = await db.collection('users').where('email', '==', email.trim().toLowerCase()).limit(1).get();
      if (snap.empty) { skipped++; console.log('Atleta ' + i + ': aún no ha entrado a Camino, se omite'); continue; }
      uid = snap.docs[0].id;
      const last = await db.collection('users/' + uid + '/panel').orderBy('updatedAt', 'desc').limit(3).get();
      prev = last.docs.map((d) => d.data()).find((d) => d.refs) || null;
    }
    const first = buildPanel({ acts, details, events: evs, wellness: well, prev, asOf });
    if (!first) { skipped++; console.log('Atleta ' + i + ': sin salidas en bicicleta en las dos últimas semanas, se omite'); continue; }
    if (!DRY) {
      const ref = db.doc('users/' + uid + '/panel/' + first.id), cur = await ref.get();
      existing = cur.exists ? cur.data() : null;
      if (existing && !(existing.src === 'auto')) { skipped++; console.log('Atleta ' + i + ': el Panel ' + first.id + ' ya existe (aprobado o cargado a mano), no se toca (cargado a mano)'); continue; }
    }
    const res = existing ? buildPanel({ acts, details, events: evs, wellness: well, prev, existing, asOf }) : first;
    const errs = validarPanel(res.doc);
    if (errs.length) throw new Error('documento inválido: ' + errs.join(', ').slice(0, 80));
    if (DRY) { console.log('Atleta ' + i + ' (simulación): borrador ' + res.id + ' con ' + res.doc.sessions.length + ' salidas'); ok++; continue; }
    await db.doc('users/' + uid + '/panel/' + res.id).set(res.doc);
    ok++; console.log('Atleta ' + i + ': borrador ' + res.id + ' con ' + res.doc.sessions.length + ' salidas, ' + Object.keys(res.doc.blocks).length + ' con bloques');
  } catch (e) { failed++; console.log('Atleta ' + i + ': error (' + String(e.message).slice(0, 80) + ')'); }
}
console.log('Resumen: ' + ok + ' borradores, ' + skipped + ' omitidos, ' + failed + ' con error');
if (failed) process.exit(1);
