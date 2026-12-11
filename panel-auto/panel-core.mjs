// Núcleo puro del Panel automático de Camino: convierte datos de intervals.icu en el documento users/{uid}/panel/{AAAA-Www}.
// Sin red ni Firebase: se prueba con datos SIMULADOS. Mismo esquema que lee panel.js y valida parsePanel (app.js).
export const PANEL_KEYS = ['status', 'week', 'weekStart', 'asOf', 'partial', 'refs', 'sessions', 'blocks', 'plan', 'weeks', 'hist', 'tramos', 'texts', 'src', 'genAt', 'approvedAt', 'updatedAt'];
const CYC = new Set(['Ride', 'VirtualRide', 'GravelRide', 'MountainBikeRide', 'EBikeRide']);
const DIA = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const D = /^\d{4}-\d{2}-\d{2}$/;
const num = (v) => (typeof v === 'number' && isFinite(v) ? v : null);
const rnd = (v, n = 0) => (num(v) == null ? null : Math.round(v * 10 ** n) / 10 ** n);
const dayOf = (x) => String((x && x.start_date_local) || '').slice(0, 10);
const addDays = (s, n) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const mondayOf = (s) => addDays(s, -((new Date(s + 'T00:00:00Z').getUTCDay() + 6) % 7));
export const isoWeek = (s) => {
  const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) + 3);
  const j = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((d - j) / 864e5 - 3 + ((j.getUTCDay() + 6) % 7)) / 7);
};
// Quita null/undefined (Firestore rechaza undefined y el Panel lee null como ausente).
export const clean = (o) => {
  if (Array.isArray(o)) return o.map(clean);
  if (o && typeof o === 'object') { const r = {}; for (const [k, v] of Object.entries(o)) { if (v == null) continue; r[k] = clean(v); } return r; }
  return o;
};
// Firestore no admite arreglos anidados: zonas como [{lo,hi}].
const zonesObj = (z) => (Array.isArray(z) ? z.map((q) => (Array.isArray(q) ? { lo: q[0], hi: q[1] } : q)) : z);
const maxHr = (a, fallback) => { const z = a && a.icu_hr_zones; return Array.isArray(z) && z.length && num(z[z.length - 1]) ? z[z.length - 1] : (num(a && a.max_heartrate) ? a.max_heartrate : fallback); };
// Zona 1..5 de un pulso: con las zonas del atleta (refs.zones) si existen; si no, por % de pulso máximo.
const zoneOf = (fc, zones, mx) => {
  if (Array.isArray(zones) && zones.length) { for (let i = 0; i < zones.length; i++) { const hi = Array.isArray(zones[i]) ? zones[i][1] : zones[i].hi; if (fc < hi) return Math.min(i + 1, 5); } return 5; }
  const p = mx ? (100 * fc) / mx : 0; return p < 60 ? 1 : p < 70 ? 2 : p < 80 ? 3 : p < 90 ? 4 : 5;
};
const hrrOf = (a) => { const h = a.icu_hrr; if (h && typeof h === 'object') return num(h.hrr) != null ? h.hrr : num(h.hrrc); return num(h) != null ? h : num(a.hrrc); };
const claseOf = (a) => String((a.workout_doc && a.workout_doc.class) || a.icu_workout_class || a.workout_class || '').slice(0, 30);

// acts: actividades de /activities; details: {id: actividad con icu_intervals}; events: /events; wellness: /wellness
// prev: documento Panel anterior del atleta (para refs); asOf: AAAA-MM-DD (fecha de corte, hora de Chile)
export function buildPanel({ acts, details = {}, events = [], wellness = [], prev = null, existing = null, asOf, now = Date.now() }) {
  if (!D.test(asOf || '')) throw new Error('asOf inválido');
  const wk = isoWeek(asOf), weekStart = mondayOf(asOf), winStart = addDays(weekStart, -7);
  const cyc = (acts || []).filter((a) => CYC.has(a.type) && D.test(dayOf(a)) && dayOf(a) >= winStart && dayOf(a) <= asOf).sort((p, q) => (String(p.start_date_local) < String(q.start_date_local) ? -1 : 1)).slice(-30);
  if (!cyc.length) return null;
  const refs = prev && prev.refs ? { ...prev.refs, zones: zonesObj(prev.refs.zones) } : null;
  const gaps = [];
  const fbMax = refs && num(refs.maxHr) ? refs.maxHr : null;

  const sessions = cyc.map((a) => {
    const f = dayOf(a), mx = maxHr(a, fbMax), fcx = rnd(a.max_heartrate), ctl = rnd(a.icu_ctl, 1), atl = rnd(a.icu_atl, 1);
    return { f, dia: DIA[new Date(f + 'T00:00:00Z').getUTCDay()], n: String(a.name || 'Salida').trim().slice(0, 60), w: isoWeek(f), dur: rnd((a.moving_time || 0) / 60), km: rnd((a.distance || 0) / 1000, 1), int: rnd(a.icu_intensity), carga: rnd(a.icu_training_load), trimp: rnd(a.trimp), fc: rnd(a.average_heartrate), fcx, fcxp: fcx != null && mx ? rnd((100 * fcx) / mx) : null, hrr: rnd(hrrOf(a)), cad: rnd(a.average_cadence), cal: rnd(a.calories), peso: rnd(a.icu_weight, 1), clase: claseOf(a), apt: ctl, fat: atl, forma: ctl != null && atl != null ? rnd(ctl - atl, 1) : null };
  });

  const blocks = {}; let sinBloques = 0;
  cyc.forEach((a) => {
    const det = details[a.id], iv = det && Array.isArray(det.icu_intervals) ? det.icu_intervals.filter((q) => num(q.moving_time) >= 30 && num(q.average_heartrate)) : [];
    if (!iv.length) { sinBloques++; return; }
    const mx = maxHr(det || a, fbMax);
    blocks[dayOf(a)] = iv.slice(0, 40).map((q, i) => ({ o: i + 1, s: Math.round(q.moving_time), fc: Math.round(q.average_heartrate), pct: mx ? Math.round((100 * q.average_heartrate) / mx) : 0, z: zoneOf(q.average_heartrate, refs && refs.zones, mx) }));
  });
  if (sinBloques) gaps.push({ ic: 'info', t: 'Bloques de pulso', d: sinBloques + ' salida(s) sin detalle de intervalos en intervals.icu; su línea de bloques queda vacía.' });
  if (!refs) gaps.push({ ic: 'info', t: 'Zonas del atleta', d: 'No había un Panel anterior: se usan las zonas y la cadencia meta por defecto hasta cargarlas.' });
  if (sessions.length && sessions.every((x) => x.hrr == null || x.clase === '')) gaps.push({ ic: 'info', t: 'HRR y clase', d: 'intervals.icu no entrega HRR ni clase de sesión por la API con estas claves (verificado); quedan vacías hasta ubicar el campo.' });
  gaps.push({ ic: 'info', t: 'Tramos de cadencia', d: 'La generación automática todavía no calcula los tramos; el mapa de puntos usa solo las salidas.' });

  // Sesión ligera (por nombre; criterio por verificar): va como 'complementaria' y no cuenta como principal.
  const LIGERA = /activaci|shakeout|soltura|suave|descanso|recuper|spin|apertura/i;
  // Plan frente a hecho: un renglón por día (eventos del día unidos), más un renglón "extra" por cada día sin evento.
  const evDay = {};
  (events || []).forEach((e) => {
    const d = dayOf(e); if (!D.test(d) || d < winStart || d > addDays(weekStart, 6)) return;
    if (e.category && e.category !== 'WORKOUT' && !/^RACE/.test(e.category)) return;
    const name = String(e.name || '').trim(); if (!name) return;
    const o = evDay[d] = evDay[d] || { names: [], min: 0, race: false, key: false }; o.names.push(name); o.min += (num(e.moving_time) || 0) / 60; if (/^RACE/.test(e.category || '')) o.race = true; else if (!LIGERA.test(name)) o.key = true;
  });
  const doneDay = {}; cyc.forEach((a) => { const d = dayOf(a); const o = doneDay[d] = doneDay[d] || { names: [], min: 0 }; o.names.push(String(a.name || 'Salida').trim()); o.min += (a.moving_time || 0) / 60; });
  const plan = [];
  Object.keys(evDay).sort().forEach((d) => {
    const p = Math.round(evDay[d].min), h = doneDay[d] ? Math.round(doneDay[d].min * 10) / 10 : 0;
    const e = d > asOf ? 'pendiente' : !h ? 'omitida' : p && h >= p * 1.15 ? 'excedida' : !p || h >= p * 0.85 ? 'hecha' : 'parcial';
    plan.push({ w: isoWeek(d), f: d, dia: DIA[new Date(d + 'T00:00:00Z').getUTCDay()], s: evDay[d].names.join(' + ').slice(0, 80), t: evDay[d].race ? 'carrera' : evDay[d].key ? 'principal' : 'complementaria', p, h, e });
  });
  Object.keys(doneDay).sort().forEach((d) => { if (!evDay[d]) plan.push({ w: isoWeek(d), f: d, dia: DIA[new Date(d + 'T00:00:00Z').getUTCDay()], s: doneDay[d].names.join(' + ').slice(0, 80), t: 'extra', p: 0, h: Math.round(doneDay[d].min * 10) / 10, e: 'sin_plan' }); });
  plan.sort((p, q) => (p.f < q.f ? -1 : 1));

  // CTL al cierre de cada semana (12 semanas) y resumen por salida (12 semanas, máx. 80).
  const lastCtl = {}; (wellness || []).filter((x) => x && D.test(x.id || '') && x.id <= asOf && num(x.ctl) != null).sort((p, q) => (p.id < q.id ? -1 : 1)).forEach((x) => { lastCtl[isoWeek(x.id)] = x.ctl; });
  const weeks = []; for (let w = wk - 11; w <= wk; w++) { const k = w >= 1 ? w : w + 52; if (lastCtl[k] != null) weeks.push({ w: k, ctl: rnd(lastCtl[k], 1) }); }
  const histFrom = addDays(asOf, -84);
  const hist = (acts || []).filter((a) => CYC.has(a.type) && D.test(dayOf(a)) && dayOf(a) >= histFrom && dayOf(a) <= asOf).sort((p, q) => (String(p.start_date_local) < String(q.start_date_local) ? -1 : 1)).slice(-80).map((a) => ({ f: dayOf(a), w: isoWeek(dayOf(a)), fc: rnd(a.average_heartrate), m: rnd((a.moving_time || 0) / 60), i: rnd(a.icu_intensity), c: rnd(a.icu_training_load) }));

  const texts = existing && existing.texts ? existing.texts : { gaps };
  const doc = { status: 'approved', week: wk, weekStart, asOf, partial: asOf < addDays(weekStart, 6), sessions, blocks, plan, weeks, hist, texts, src: 'auto', genAt: now, approvedAt: now, updatedAt: now };
  if (refs) doc.refs = refs;
  return { id: asOf.slice(0, 4) + '-W' + String(wk).padStart(2, '0'), doc: clean(doc) };
}

// Mismas comprobaciones que parsePanel (app.js) más las de Firestore (sin arreglos anidados ni undefined).
export function validarPanel(doc) {
  const e = [];
  if (typeof doc.week !== 'number') e.push('week');
  if (!Array.isArray(doc.sessions) || !doc.sessions.length || doc.sessions.length > 30) e.push('sessions');
  if ((doc.plan || []).length > 60 || (doc.hist || []).length > 80 || (doc.weeks || []).length > 16) e.push('límites');
  if ((doc.sessions || []).some((r) => !r || !D.test(r.f || ''))) e.push('fecha de sesión');
  if (!D.test(doc.asOf || '')) e.push('asOf');
  if (JSON.stringify(doc).length > 400000) e.push('tamaño');
  Object.keys(doc).forEach((k) => { if (!PANEL_KEYS.includes(k)) e.push('clave ajena ' + k); });
  const nested = (o, p) => { if (Array.isArray(o)) { if (o.some(Array.isArray)) e.push('arreglo anidado en ' + p); o.forEach((x) => nested(x, p)); } else if (o && typeof o === 'object') Object.entries(o).forEach(([k, v]) => { if (v === undefined) e.push('undefined en ' + p + '.' + k); nested(v, p + '.' + k); }); };
  nested(doc, 'doc');
  return e;
}
