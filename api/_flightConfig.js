// Tratte controllate dalla ricerca automatica. Modificare qui (poi Commit + Push).
// Un "gruppo" = persone che partono dallo stesso aeroporto (come nel file PIANO_STAGIONE_2027).
// Orario limite di atterraggio = 12:00 (ora italiana) - tragitto aeroporto-circuito - 40 min (sbarco, bagagli, auto a noleggio).
//   transferMin: minuti dall'aeroporto al circuito (stima)
//   tzShiftH: differenza d'orario del circuito rispetto all'Italia (Estoril: -1)
// minReturnDep: il volo di ritorno della domenica deve partire dopo quest'ora (circuito non lasciabile prima delle 18:00).
// Chi e' disposto ad arrivare il giorno prima (variante "-E"): niente limite delle 12:00, l'importante e' arrivare entro le 22:00.
const DEADLINE_IT = '12:00';
const RENTAL_MIN = 40;
function hm(mins) { mins = ((mins % 1440) + 1440) % 1440; return String(Math.floor(mins / 60)).padStart(2, '0') + ':' + String(mins % 60).padStart(2, '0'); }
function arriveByOf(transferMin, tzShiftH) {
  const dl = 12 * 60 + (tzShiftH || 0) * 60;
  const t = dl - RENTAL_MIN - transferMin;
  return hm(Math.floor(t / 10) * 10);
}
function dayBefore(iso) { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); }
function everyDaysFor(outDate) {
  const days = (new Date(outDate + 'T12:00:00Z') - Date.now()) / 86400000;
  if (days > 180) return 7;
  if (days > 90) return 5;
  if (days > 45) return 3;
  return 1;
}

// Gare: destinazione aerea, date, tragitto aeroporto-circuito, orario minimo del ritorno.
const ROUNDS = {
  R1: { name: 'R1 Estoril',    to: 'LIS', out: '2027-04-29', ret: '2027-05-02', transferMin: 35, tzShiftH: -1, minReturnDep: '21:10' },
  R2: { name: 'R2 Barcellona', to: 'BCN', out: '2027-06-03', ret: '2027-06-06', transferMin: 45, tzShiftH: 0,  minReturnDep: '21:15' },
  R3: { name: 'R3 Brno',       to: 'BRQ', out: '2027-06-16', ret: '2027-06-20', transferMin: 20, tzShiftH: 0,  minReturnDep: '20:50' },
  R4: { name: 'R4 Misano',     to: 'BLQ', out: '2027-07-01', ret: '2027-07-04', transferMin: 60, tzShiftH: 0,  minReturnDep: '21:30' },
  R6: { name: 'R6 Aragón',     to: 'ZAZ', out: '2027-09-02', ret: '2027-09-05', transferMin: 85, tzShiftH: 0,  minReturnDep: '21:45' },
  R7: { name: 'R7 Valencia',   to: 'VLC', out: '2027-09-23', ret: '2027-09-26', transferMin: 30, tzShiftH: 0,  minReturnDep: '21:10' }
  // R5 Magny-Cours: da Brescia si va in auto, per gli altri da decidere (nessun aeroporto comodo): non cercata.
};

// Gruppi di partenza per gara. early = persone disposte ad arrivare il giorno prima (cerca anche il giorno prima).
const BGY_WHO = ['Ilario', 'Luca', 'Davide Migone', 'Riccardo', 'Sebastiano (Brescia)', 'Dossena', 'Dotta', 'Lavaroni', 'Matteo (Alessandria)'];
const BLQ_WHO = ['Urani', 'Gabarrini', 'Pritelli', 'Casadei', 'Enrico', 'Cevolani'];
const PLAN = {
  R1: [
    { from: 'BGY', label: 'Brescia / Bergamo', who: BGY_WHO, early: ['Ilario', 'Riccardo'] },
    { from: 'BLQ', label: 'Bologna', who: BLQ_WHO.concat(['Corsini (se parte da Bologna)']), early: ['Samuele', 'Santiago'] },
    { from: 'BCN', label: 'Barcellona', who: ['Pep', 'Fran', 'Guillem'] },
    { from: 'FCO', label: 'Roma', who: ['Tarquinio'] },
    { from: 'PSA', label: 'Pisa (Corsini)', who: ['Corsini'] },
    { from: 'FLR', label: 'Firenze (Corsini)', who: ['Corsini'] }
  ],
  R2: [
    { from: 'BGY', label: 'Brescia / Bergamo', who: BGY_WHO, early: ['Ilario', 'Riccardo'] },
    { from: 'BLQ', label: 'Bologna', who: BLQ_WHO, early: ['Samuele', 'Santiago'] },
    { from: 'FCO', label: 'Roma', who: ['Tarquinio'] }
  ],
  R3: [
    { from: 'BGY', label: 'Brescia / Bergamo', who: BGY_WHO, early: ['Ilario', 'Riccardo'] },
    { from: 'BLQ', label: 'Bologna', who: BLQ_WHO, early: ['Samuele', 'Santiago'] },
    { from: 'BCN', label: 'Barcellona', who: ['Pep', 'Fran', 'Guillem'] },
    { from: 'FCO', label: 'Roma', who: ['Tarquinio'] }
  ],
  R4: [
    { from: 'BCN', label: 'Barcellona', who: ['Pep', 'Fran', 'Guillem'] }
  ],
  R6: [
    { from: 'BGY', label: 'Brescia / Bergamo', who: BGY_WHO, early: ['Ilario', 'Riccardo'] },
    { from: 'BLQ', label: 'Bologna', who: BLQ_WHO, early: ['Samuele', 'Santiago'] },
    { from: 'FCO', label: 'Roma', who: ['Tarquinio'] }
  ],
  R7: [
    { from: 'BGY', label: 'Brescia / Bergamo', who: BGY_WHO, early: ['Ilario', 'Riccardo'] },
    { from: 'BLQ', label: 'Bologna', who: BLQ_WHO, early: ['Samuele', 'Santiago'] },
    { from: 'FCO', label: 'Roma', who: ['Tarquinio'] }
  ]
};

const ROUTES = [];
Object.keys(PLAN).forEach(function (code) {
  const R = ROUNDS[code];
  PLAN[code].forEach(function (g) {
    if (g.from === R.to) return;
    const base = { round: R.name, from: g.from, to: R.to, group: g.label, who: g.who, transferMin: R.transferMin, tzShiftH: R.tzShiftH, minReturnDep: R.minReturnDep };
    ROUTES.push(Object.assign({ id: code + '-' + g.from + '-' + R.to, outDate: R.out, retDate: R.ret, arriveBy: arriveByOf(R.transferMin, R.tzShiftH), everyDays: everyDaysFor(R.out) }, base));
    if (g.early) {
      const eo = dayBefore(R.out);
      ROUTES.push(Object.assign({ id: code + '-' + g.from + '-' + R.to + '-E', outDate: eo, retDate: R.ret, arriveBy: '22:00', everyDays: everyDaysFor(eo), early: true }, base, { who: g.early, group: g.label + ' · arrivo il giorno prima' }));
    }
  });
});
module.exports = {
  MAX_PRICE_DEFAULT: 100,
  MONTHLY_CAP_DEFAULT: 240,
  RENTAL_MIN: RENTAL_MIN,
  ROUTES: ROUTES
};
