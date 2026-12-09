// Diagnóstico de SOLO LECTURA: ¿existen en intervals.icu las claves que usa el Panel automático? Imprime únicamente NOMBRES de claves (sí/no), nunca valores, IDs ni correos.
// Los registros de Actions son públicos: no se imprime nada de los atletas. No escribe en Firestore ni en intervals.icu.
const key = process.env.ICU_API_KEY, map = { ...JSON.parse(process.env.ICU_MAP || '{}'), ...JSON.parse(process.env.ICU_MAP_EXTRA || '{}') };
if (!key) throw new Error('Falta ICU_API_KEY');
const auth = 'Basic ' + Buffer.from('API_KEY:' + key).toString('base64');
const get = async (u) => { const r = await fetch(u, { headers: { Authorization: auth } }); if (!r.ok) throw new Error('intervals.icu respondió ' + r.status); return r.json(); };
const ymd = (d) => d.toISOString().slice(0, 10), hoy = new Date(Date.now() - 3 * 3600 * 1000);
const A = ['moving_time', 'distance', 'icu_training_load', 'icu_intensity', 'trimp', 'average_heartrate', 'max_heartrate', 'average_cadence', 'calories', 'icu_weight', 'icu_ctl', 'icu_atl', 'icu_hr_zones', 'icu_hrr', 'workout_doc', 'icu_workout_class', 'icu_intervals'];
const I = ['moving_time', 'average_heartrate', 'max_heartrate', 'average_watts', 'average_cadence', 'zone', 'type'];
let i = 0;
for (const icu of Object.values(map)) {
  i++;
  try {
    const base = 'https://intervals.icu/api/v1/athlete/' + encodeURIComponent(icu);
    const acts = (await get(base + '/activities?oldest=' + ymd(new Date(hoy.getTime() - 30 * 864e5)) + '&newest=' + ymd(hoy))).filter((a) => /Ride/.test(a.type || '') && a.moving_time > 1800);
    if (!acts.length) { console.log('Atleta ' + i + ': sin salidas en bicicleta en 30 días'); continue; }
    const a = await get('https://intervals.icu/api/v1/activity/' + acts[acts.length - 1].id + '?intervals=true');
    const has = (o, k) => (o && o[k] !== undefined && o[k] !== null ? 'sí' : 'NO');
    console.log('Atleta ' + i + ' · actividad: ' + A.map((k) => k + '=' + has(a, k)).join(' '));
    const h = a.icu_hrr; if (h && typeof h === 'object') console.log('Atleta ' + i + ' · claves de icu_hrr: ' + Object.keys(h).join(','));
    const w = a.workout_doc; if (w && typeof w === 'object') console.log('Atleta ' + i + ' · claves de workout_doc: ' + Object.keys(w).join(','));
    const iv = Array.isArray(a.icu_intervals) ? a.icu_intervals : [];
    console.log('Atleta ' + i + ' · intervalos: ' + iv.length + (iv[0] ? ' · ' + I.map((k) => k + '=' + has(iv[0], k)).join(' ') : ''));
  } catch (e) { console.log('Atleta ' + i + ': error (' + String(e.message).slice(0, 60) + ')'); }
}
