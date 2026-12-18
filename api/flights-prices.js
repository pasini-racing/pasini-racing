// Prezzi dei voli GIA' SCELTI (quelli con il numero di volo nel Piano stagione).
// L'app manda l'elenco dei voli; qui si cerca su Google Voli (SerpApi) UNA ricerca per tratta e giorno
// (solo andata) e si prende il prezzo del volo con quel numero. Il risultato resta in Firestore (flightPrices).
// Variabili Vercel: SERPAPI_KEY, FIREBASE_SERVICE_ACCOUNT, SERPAPI_MONTHLY_CAP (facoltativa, default 240).
const admin = require('firebase-admin');

function init() {
  if (admin.apps.length) return;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT non configurata');
  admin.initializeApp({ credential: admin.credential.cert(JSON.parse(raw)) });
}
function norm(f) { return String(f || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^EZY/, 'U2'); }
function digits(f) { const m = norm(f).match(/(\d+)$/); return m ? m[1] : ''; }
function hhmm(s) { const m = String(s || '').match(/(\d{2}):(\d{2})/); return m ? m[1] + ':' + m[2] : ''; }
function allOptions(j) { return [].concat((j && j.best_flights) || [], (j && j.other_flights) || []).filter(function (o) { return o && typeof o.price === 'number'; }); }

async function serp(params) {
  const q = new URLSearchParams(Object.assign({ engine: 'google_flights', currency: 'EUR', hl: 'it', gl: 'it', adults: '1', type: '2', stops: '1', api_key: process.env.SERPAPI_KEY }, params));
  const res = await fetch('https://serpapi.com/search.json?' + q.toString());
  const j = await res.json().catch(function () { return {}; });
  if (!res.ok && !j.error) j.error = 'HTTP ' + res.status;
  return j;
}
async function authorize(req) {
  const tok = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!tok) return false;
  try { const d = await admin.auth().verifyIdToken(tok); return d && d.admin === true; } catch (e) { return false; }
}
function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  try { return JSON.parse(req.body || '{}'); } catch (e) { return {}; }
}

async function handler(req, res) {
  try {
    init();
    if (!(await authorize(req))) return res.status(401).json({ error: 'Non autorizzato' });
    if (!process.env.SERPAPI_KEY) return res.status(500).json({ error: 'SERPAPI_KEY non configurata su Vercel' });
    const body = readBody(req);
    const legs = Array.isArray(body.legs) ? body.legs.slice(0, 40) : [];
    const force = !!body.force;
    const db = admin.firestore();
    const now = new Date();
    const month = now.toISOString().slice(0, 7);
    const cap = parseInt(process.env.SERPAPI_MONTHLY_CAP || '240', 10);
    const usageRef = db.collection('flightState').doc('_usage');
    const us = await usageRef.get();
    let used = us.exists && us.data().month === month ? (us.data().calls || 0) : 0;

    // raggruppa: una ricerca per (da, a, data)
    const groups = {};
    legs.forEach(function (l) {
      if (!l || !l.from || !l.to || !l.date || !l.flight) return;
      const k = l.from + '_' + l.to + '_' + l.date;
      (groups[k] = groups[k] || { from: l.from, to: l.to, date: l.date, legs: [] }).legs.push(l);
    });
    const out = [];
    let calls = 0, skipped = 0;
    const keys = Object.keys(groups);
    for (let gi = 0; gi < keys.length; gi += 5) {
      const part = keys.slice(gi, gi + 5);
      const done = await Promise.all(part.map(async function (k) {
        const g = groups[k];
        // gia' cercato di recente? (14 giorni) -> si salta, salvo force
        if (!force) {
          const old = await Promise.all(g.legs.map(function (l) { return db.collection('flightPrices').doc(l.key).get(); }));
          const fresh = old.every(function (d) { return d.exists && d.data().found && (now - new Date(d.data().checkedAt)) / 86400000 < 14; });
          if (fresh) return { skip: true };
        }
        if (used + calls >= cap) { skipped++; return { capped: true }; }
        calls++;
        const j = await serp({ departure_id: g.from, arrival_id: g.to, outbound_date: g.date });
        const opts = allOptions(j).map(function (o) {
          const f = (o.flights || []);
          return { price: o.price, fn: f[0] && f[0].flight_number, dep: f[0] && f[0].departure_airport && f[0].departure_airport.time, segs: f.length };
        }).filter(function (o) { return o.segs === 1; });
        const notYet = j.error && !opts.length;
        const rows = g.legs.map(function (l) {
          let m = opts.find(function (o) { return norm(o.fn) === norm(l.flight); });
          if (!m) m = opts.find(function (o) { return digits(o.fn) === digits(l.flight) && digits(l.flight); });
          const doc = { key: l.key, from: g.from, to: g.to, date: g.date, flight: l.flight, checkedAt: now.toISOString(),
            found: !!m, price: m ? m.price : null, dep: m ? hhmm(m.dep) : null,
            note: m ? '' : (notYet ? 'Non ancora in vendita' : 'Volo non trovato tra quelli del giorno') };
          if (!m && opts.length) doc.cheapestThatDay = Math.min.apply(null, opts.map(function (o) { return o.price; }));
          return doc;
        });
        const b = db.batch();
        rows.forEach(function (r) { b.set(db.collection('flightPrices').doc(r.key), r, { merge: true }); });
        await b.commit();
        return { rows: rows };
      }));
      done.forEach(function (d) { if (d.rows) d.rows.forEach(function (r) { out.push(r); }); });
    }
    if (calls) await usageRef.set({ month: month, calls: used + calls, cap: cap, updatedAt: now.toISOString() }, { merge: true });
    return res.status(200).json({ ok: true, searches: calls, usedMonth: used + calls, cap: cap, skippedForCap: skipped, found: out.filter(function (r) { return r.found; }).length, total: out.length });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
}
module.exports = handler;
