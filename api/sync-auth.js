// Allinea gli accessi (Firebase Authentication) con l'anagrafica "people", senza usare il computer.
// Si apre una volta nel browser: https://TUO-SITO.vercel.app/api/sync-auth?key=LA_TUA_CRON_SECRET
// (CRON_SECRET e' gia' su Vercel). Non cambia nulla nell'anagrafica: crea/aggiorna gli utenti e i permessi (admin, costi).
// Dopo la prima esecuzione riuscita e un login di prova, si possono chiudere le regole Firestore (vedi SECURITY.md).
const admin = require('firebase-admin');
const SUFFIX = '@pasiniracing.app';
const COMMON_PASSWORD = 'Pasini2027@';

function init() {
  if (admin.apps.length) return;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT non configurata');
  admin.initializeApp({ credential: admin.credential.cert(JSON.parse(raw)) });
}

module.exports = async function handler(req, res) {
  try {
    const secret = process.env.CRON_SECRET;
    const given = String((req.query && req.query.key) || '');
    if (!secret || given !== secret) return res.status(401).json({ error: 'Non autorizzato' });
    init();
    const snap = await admin.firestore().collection('people').get();
    let ok = 0; const skipped = []; const admins = [];
    for (const d of snap.docs) {
      const p = d.data(); const id = d.id;
      const username = String(p.username || '').trim().toLowerCase();
      let pin = String(p.pin || '').trim();
      // Password comune per tutti, tranne admin e chi vede i costi (restano con il loro codice)
      const haCosti = !!(p.canSeeCosts || (p.perms && p.perms.costs));
      if (!p.isAdmin && !haCosti) {
        pin = COMMON_PASSWORD;
        if (p.pin !== COMMON_PASSWORD) await d.ref.update({ pin: COMMON_PASSWORD });
      }
      if (!username) { skipped.push((p.name || id) + ': username mancante'); continue; }
      if (pin.length < 3) { skipped.push((p.name || id) + ': codice mancante o troppo corto'); continue; }
      const user = { email: username + SUFFIX, password: pin.length >= 6 ? pin : pin + '-pr', displayName: p.name || id, disabled: false };
      try { await admin.auth().updateUser(id, user); }
      catch (e) {
        if (e.code === 'auth/user-not-found') {
          try { await admin.auth().createUser(Object.assign({ uid: id }, user)); }
          catch (e2) { skipped.push((p.name || id) + ': ' + e2.message); continue; }
        } else { skipped.push((p.name || id) + ': ' + e.message); continue; }
      }
      await admin.auth().setCustomUserClaims(id, { admin: !!p.isAdmin, personId: id, costs: !!(p.isAdmin || (p.perms && p.perms.costs) || p.canSeeCosts) });
      if (p.isAdmin) admins.push(p.name || id);
      ok++;
    }
    return res.status(200).json({ ok: true, sincronizzati: ok, admin: admins, saltati: skipped });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
};
