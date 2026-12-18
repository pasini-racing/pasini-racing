// Controllo giornaliero dei voli (Vercel Cron) e report per l'app.
// Variabili d'ambiente su Vercel:
//   SERPAPI_KEY            chiave gratuita di serpapi.com (obbligatoria)
//   FIREBASE_SERVICE_ACCOUNT  gia' presente (usata da api/users.js)
//   CRON_SECRET            una parola segreta a scelta: Vercel la manda da solo ai cron
//   SERPAPI_MONTHLY_CAP    (facoltativa) limite di ricerche al mese, default 240
//   RESEND_API_KEY + ALERT_EMAIL  (facoltative) per ricevere anche una mail
const admin = require('firebase-admin');
const cfg = require('./_flightConfig');

function init() {
  if (admin.apps.length) return;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT non configurata');
  admin.initializeApp({ credential: admin.credential.cert(JSON.parse(raw)) });
}

function hhmm(s) { const m = String(s || '').match(/(\d{2}):(\d{2})/); return m ? m[1] + ':' + m[2] : ''; }
function dateOf(s) { const m = String(s || '').match(/^(\d{4}-\d{2}-\d{2})/); return m ? m[1] : ''; }
function dayBeforeIso(iso) { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); }
function legOf(opt) {
  const f = (opt && opt.flights) || [];
  if (!f.length) return null;
  const a = f[0], z = f[f.length - 1];
  return {
    fromAirport: a.departure_airport && a.departure_airport.id, depTime: a.departure_airport && a.departure_airport.time,
    toAirport: z.arrival_airport && z.arrival_airport.id, arrTime: z.arrival_airport && z.arrival_airport.time,
    airline: a.airline, flightNumber: a.flight_number, stops: f.length - 1
  };
}
function allOptions(j) { return [].concat((j && j.best_flights) || [], (j && j.other_flights) || []).filter(function (o) { return o && typeof o.price === 'number'; }); }

function skyscannerUrl(r) {
  const d = function (iso) { return iso.slice(2, 4) + iso.slice(5, 7) + iso.slice(8, 10); };
  return 'https://www.skyscanner.it/trasporti/voli/' + String(r.from).split(',')[0].toLowerCase() + '/' + r.to.toLowerCase() + '/' + d(r.outDate) + '/' + d(r.retDate) + '/?adultsv2=1&currency=EUR';
}
function ryanairUrl(r) {
  return 'https://www.ryanair.com/it/it/trip/flights/select?adults=1&teens=0&children=0&infants=0&dateOut=' + r.outDate + '&dateIn=' + r.retDate + '&isReturn=true&originIata=' + r.from + '&destinationIata=' + r.to;
}

async function serp(params) {
  const q = new URLSearchParams(Object.assign({ engine: 'google_flights', currency: 'EUR', hl: 'it', gl: 'it', adults: '1', api_key: process.env.SERPAPI_KEY }, params));
  const res = await fetch('https://serpapi.com/search.json?' + q.toString());
  const j = await res.json().catch(function () { return {}; });
  if (!res.ok && !j.error) j.error = 'HTTP ' + res.status;
  return j;
}

// Valuta un singolo percorso. calls = contatore ricerche usate.
async function checkRoute(r, maxPrice, counter, canCall) {
  const out = { id: r.id, round: r.round, group: r.group, who: r.who, early: !!r.early, from: r.from, to: r.to, outDate: r.outDate, retDate: r.retDate, maxPrice: maxPrice, arriveBy: r.arriveBy, transferMin: r.transferMin, minReturnDep: r.minReturnDep,
    checkedAt: new Date().toISOString(), status: 'nosale', links: { skyscanner: skyscannerUrl(r) } };
  if (!canCall()) { out.status = 'skipped'; out.note = 'Limite mensile di ricerche raggiunto'; return out; }
  counter.n++;
  const j = await serp({ departure_id: r.from, arrival_id: r.to, outbound_date: r.outDate, return_date: r.retDate, type: '1', stops: '1' });
  if (j.error && !allOptions(j).length) {
    if (/hasn't returned any results|no results|Google Flights hasn/i.test(j.error)) { out.status = 'nosale'; out.note = 'Voli non ancora in vendita per queste date'; return out; }
    out.status = 'error'; out.note = String(j.error).slice(0, 200); return out;
  }
  const gf = j.search_metadata && j.search_metadata.google_flights_url;
  if (gf) out.links.google = gf;
  const opts = allOptions(j);
  if (!opts.length) { out.note = 'Voli non ancora in vendita per queste date'; return out; }
  out.status = 'onsale';
  const withLeg = opts.map(function (o) { return { o: o, out: legOf(o) }; }).filter(function (x) { return x.out; });
  const EUR_PER_DRIVE_MIN = 0.6; // costo stimato di 1 minuto di macchina all'aeroporto (andata + ritorno)
  const driveOf = function (x) { return (r.drive && r.drive[x.out.fromAirport]) || 0; };
  const scoreOf = function (x) { return x.o.price + driveOf(x) * EUR_PER_DRIVE_MIN; };
  const arrOk = withLeg.filter(function (x) { return dateOf(x.out.arrTime) === r.outDate && hhmm(x.out.arrTime) <= r.arriveBy; })
    .sort(function (a, b) { return scoreOf(a) - scoreOf(b); });
  const cheapestAny = withLeg.slice().sort(function (a, b) { return a.o.price - b.o.price; })[0];
  out.cheapestAnyPrice = cheapestAny ? cheapestAny.o.price : null;
  // Nessun volo utile la mattina del giorno gara: cerca da solo quello del giorno prima (arrivo entro le 22:00).
  if (!arrOk.length && !r.early && !r.noFallback) {
    const eo = dayBeforeIso(r.outDate);
    const r2 = Object.assign({}, r, { outDate: eo, arriveBy: '22:00', noFallback: true, early: true });
    const res2 = await checkRoute(r2, maxPrice, counter, canCall);
    if (res2 && res2.status === 'onsale' && res2.best && res2.best.okOut) {
      res2.id = r.id; res2.early = false; res2.dayBefore = true; res2.arriveBy = '22:00';
      res2.note = 'Nessun volo utile la mattina del ' + r.outDate + ': proposta la partenza della sera prima (' + eo + '). Serve 1 notte di hotel in piu.';
      return res2;
    }
    out.note = 'Nessun volo utile la mattina del giorno gara, e nemmeno la sera prima.';
  }
  // Prova fino a 2 andate: la migliore per punteggio (prezzo + macchina); la seconda solo se la prima non ha un ritorno valido.
  const cands = arrOk.length ? arrOk.slice(0, 2) : [cheapestAny];
  let best = null;
  for (let ci = 0; ci < cands.length; ci++) {
    const pick = cands[ci];
    const cand = { price: pick.o.price, out: pick.out, okOut: !!arrOk[0], ret: null, okRet: false, driveMin: driveOf(pick), score: Math.round(scoreOf(pick)) };
    if (pick.o.departure_token && canCall()) {
      counter.n++;
      const k = await serp({ departure_id: r.from, arrival_id: r.to, outbound_date: r.outDate, return_date: r.retDate, type: '1', stops: '1', departure_token: pick.o.departure_token });
      let rets = allOptions(k).map(function (o) { return { o: o, leg: legOf(o) }; }).filter(function (x) { return x.leg && dateOf(x.leg.depTime) === r.retDate; });
      const same = rets.filter(function (x) { return x.leg.toAirport === pick.out.fromAirport; });
      if (same.length) rets = same;
      const good = rets.filter(function (x) { return hhmm(x.leg.depTime) >= r.minReturnDep; }).sort(function (a, b) { return a.o.price - b.o.price; })[0];
      const any = rets.sort(function (a, b) { return a.o.price - b.o.price; })[0];
      const rp = good || any;
      if (rp) { cand.ret = rp.leg; cand.okRet = !!good; cand.price = rp.o.price; cand.score = Math.round(rp.o.price + driveOf(pick) * EUR_PER_DRIVE_MIN); }
      const gf2 = k.search_metadata && k.search_metadata.google_flights_url;
      if (gf2) out.links.google = gf2;
    }
    if (!best || (cand.okRet && !best.okRet)) best = cand;
    if (cand.okRet) break;
  }
  best.inBudget = best.price <= maxPrice;
  best.allOk = best.okOut && best.okRet && best.inBudget;
  out.best = best;
  if (/ryanair/i.test((best.out && best.out.airline) || '') || (best.ret && /ryanair/i.test(best.ret.airline || ''))) out.links.ryanair = ryanairUrl(r);
  return out;
}

async function sendMail(subject, text) {
  const key = process.env.RESEND_API_KEY, to = process.env.ALERT_EMAIL;
  if (!key || !to) return false;
  try {
    const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: 'Pasini Racing <onboarding@resend.dev>', to: [to], subject: subject, text: text }) });
    return r.ok;
  } catch (e) { return false; }
}

async function authorize(req) {
  const h = String(req.headers.authorization || '');
  const tok = h.replace(/^Bearer\s+/i, '');
  if (process.env.CRON_SECRET && tok === process.env.CRON_SECRET) return true;
  if (!tok) return false;
  try { const d = await admin.auth().verifyIdToken(tok); return d && d.admin === true; } catch (e) { return false; }
}

async function handler(req, res) {
  try {
    init();
    if (!(await authorize(req))) return res.status(401).json({ error: 'Non autorizzato' });
    if (!process.env.SERPAPI_KEY) return res.status(500).json({ error: 'SERPAPI_KEY non configurata su Vercel' });
    const db = admin.firestore();
    const force = String((req.query && req.query.force) || '') === '1';
    const only = (req.query && req.query.route) || '';
    const now = new Date();
    const today = now.toISOString().slice(0, 10), month = today.slice(0, 7);
    const cap = parseInt(process.env.SERPAPI_MONTHLY_CAP || cfg.MONTHLY_CAP_DEFAULT, 10);
    const usageRef = db.collection('flightState').doc('_usage');
    const us = await usageRef.get();
    const used0 = us.exists && us.data().month === month ? (us.data().calls || 0) : 0;
    const counter = { n: 0 };
    const canCall = function () { return used0 + counter.n < cap; };

    const states = {};
    const snaps = await db.collection('flightState').get();
    snaps.forEach(function (d) { states[d.id] = d.data(); });

    const due = cfg.ROUTES.filter(function (r) {
      if (only && r.id !== only) return false;
      if (force) return true;
      const st = states[r.id];
      if (!st || !st.checkedAt) return true;
      return (now - new Date(st.checkedAt)) / 86400000 >= (r.everyDays || 4) - 0.2;
    });

    due.sort(function (a, b) { return a.outDate < b.outDate ? -1 : a.outDate > b.outDate ? 1 : 0; });
    const results = [];
    for (let i = 0; i < due.length; i += 6) {
      const part = await Promise.all(due.slice(i, i + 6).map(function (r) {
        return checkRoute(r, r.maxPrice || cfg.MAX_PRICE_DEFAULT, counter, canCall).catch(function (e) {
          return { id: r.id, round: r.round, group: r.group, who: r.who, early: !!r.early, from: r.from, to: r.to, outDate: r.outDate, retDate: r.retDate, arriveBy: r.arriveBy, maxPrice: r.maxPrice || cfg.MAX_PRICE_DEFAULT, checkedAt: new Date().toISOString(), status: 'error', note: String(e.message).slice(0, 200), links: {} };
        });
      }));
      part.forEach(function (x) { results.push(x); });
    }

    const alerts = [];
    for (const x of results) {
      const prev = states[x.id] || {};
      if (x.status === 'onsale' && x.best && x.best.allOk) {
        if (!prev.alertedPrice || x.best.price < prev.alertedPrice - 0.99) alerts.push(x);
      }
    }
    const batch = db.batch();
    results.forEach(function (x) {
      const st = { checkedAt: x.checkedAt, status: x.status, lastResult: x };
      const prev = states[x.id] || {};
      if (x.best) st.bestPriceSeen = Math.min(prev.bestPriceSeen || 1e9, x.best.price);
      if (alerts.indexOf(x) >= 0) st.alertedPrice = x.best.price; else if (prev.alertedPrice) st.alertedPrice = prev.alertedPrice;
      batch.set(db.collection('flightState').doc(x.id), st, { merge: true });
    });
    batch.set(usageRef, { month: month, calls: used0 + counter.n, cap: cap, updatedAt: now.toISOString() }, { merge: true });

    // Report del giorno: unisce i risultati nuovi con l'ultimo stato noto delle altre tratte
    const merged = cfg.ROUTES.map(function (r) {
      const fresh = results.find(function (x) { return x.id === r.id; });
      return fresh || (states[r.id] && states[r.id].lastResult) || { id: r.id, round: r.round, group: r.group, who: r.who, early: !!r.early, from: r.from, to: r.to, outDate: r.outDate, retDate: r.retDate, arriveBy: r.arriveBy, maxPrice: cfg.MAX_PRICE_DEFAULT, status: 'nosale', note: 'Non ancora controllata' };
    });
    batch.set(db.collection('flightReports').doc(today), {
      date: today, generatedAt: now.toISOString(), routes: merged,
      alerts: alerts.map(function (x) { return { id: x.id, round: x.round, price: x.best.price }; }),
      searchesUsedMonth: used0 + counter.n, searchesCap: cap
    }, { merge: false });
    await batch.commit();

    if (alerts.length) {
      const lines = alerts.map(function (x) {
        return x.round + ': ' + x.best.price + ' EUR a/r, andata ' + x.best.out.depTime + ' > ' + x.best.out.arrTime + ' (' + x.best.out.flightNumber + '), ritorno ' +
          (x.best.ret ? x.best.ret.depTime + ' (' + x.best.ret.flightNumber + ')' : '') + '\n' + (x.links.google || x.links.skyscanner);
      });
      await sendMail('Voli trovati nel budget (' + alerts.length + ')', lines.join('\n\n'));
    }
    return res.status(200).json({ ok: true, checked: results.length, alerts: alerts.length, searches: counter.n, usedMonth: used0 + counter.n, cap: cap });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
}
module.exports = handler;
module.exports.__test = { legOf, allOptions, checkRoute, skyscannerUrl, ryanairUrl };
