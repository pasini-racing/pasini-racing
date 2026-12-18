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
  if (days > 240) return 30;
  if (days > 150) return 14;
  if (days > 90) return 7;
  if (days > 45) return 3;
  return 1;
}

// Gare: destinazione aerea, date, tragitto aeroporto-circuito, orario minimo del ritorno.
const ROUNDS = {
  T1: { name: 'T1 Test Estoril', to: 'LIS', out: '2027-04-19', ret: '2027-04-22', transferMin: 35, tzShiftH: -1, minReturnDep: '19:30', arriveBy: '20:00' },
  R1: { name: 'R1 Estoril',    to: 'LIS', out: '2027-04-29', ret: '2027-05-02', transferMin: 35, tzShiftH: -1, minReturnDep: '21:10' },
  R2: { name: 'R2 Barcellona', to: 'BCN', out: '2027-06-03', ret: '2027-06-06', transferMin: 45, tzShiftH: 0,  minReturnDep: '21:15' },
  R3: { name: 'R3 Brno',       to: 'BRQ', out: '2027-06-16', ret: '2027-06-20', transferMin: 20, tzShiftH: 0,  minReturnDep: '20:50' },
  R4: { name: 'R4 Misano',     to: 'BLQ', out: '2027-07-01', ret: '2027-07-04', transferMin: 60, tzShiftH: 0,  minReturnDep: '21:30' },
  R6: { name: 'R6 Aragón',     to: 'ZAZ', out: '2027-09-02', ret: '2027-09-05', transferMin: 85, tzShiftH: 0,  minReturnDep: '21:45' },
  R7: { name: 'R7 Valencia',   to: 'VLC', out: '2027-09-23', ret: '2027-09-26', transferMin: 30, tzShiftH: 0,  minReturnDep: '21:10' }
  // R5 Magny-Cours: da Brescia si va in auto, per gli altri da decidere (nessun aeroporto comodo): non cercata.
};

// Gruppi di partenza: scelti in base a DOVE ABITA ciascuno (indirizzi di casa del file Team_2027_completo).
// from = tutti gli aeroporti ragionevoli da quella zona (cerca il migliore tra loro in UNA ricerca sola).
// drive = minuti di macchina da casa a ogni aeroporto (STIMA media del gruppo): servono a scegliere il volo che conviene davvero.
// early = persone disposte ad arrivare il giorno prima (cerca anche il giorno prima).
const CL = {
  LOM: { from: 'MXP,LIN,BGY,VRN,VCE', key: 'LOM', label: 'Brescia / Cremona', who: ['Ilario', 'Luca', 'Davide Migone', 'Riccardo', 'Sebastiano (Brescia)', 'Dossena', 'Dotta'], early: ['Ilario', 'Riccardo'], drive: { MXP: 100, LIN: 80, BGY: 45, VRN: 50, VCE: 120 } },
  ALE: { from: 'MXP,TRN,BGY', key: 'ALE', label: 'Alessandria', who: ['Matteo (Alessandria)'], drive: { MXP: 80, TRN: 80, BGY: 105 } },
  PDN: { from: 'TSF,VCE,TRS', key: 'PDN', label: 'Pordenone', who: ['Lavaroni'], drive: { TSF: 55, VCE: 65, TRS: 75 } },
  MAR: { from: 'AOI,RMI,BLQ,PSR,FCO,FLR', key: 'MAR', label: 'Marche (Ancona / Pesaro)', who: ['Samuele', 'Santiago', 'Gabarrini', 'Urani'], early: ['Samuele', 'Santiago'], drive: { AOI: 40, RMI: 80, BLQ: 130, PSR: 120, FCO: 190, FLR: 170 } },
  EMR: { from: 'BLQ,RMI,FRL,PMF', key: 'EMR', label: 'Bologna / Romagna', who: ['Enrico', 'Cevolani', 'Pritelli', 'Casadei'], drive: { BLQ: 60, RMI: 70, FRL: 60, PMF: 70 } },
  ABR: { from: 'PSR,FCO,CIA', key: 'ABR', label: 'Abruzzo', who: ['Tarquinio'], drive: { PSR: 70, FCO: 175, CIA: 170 } },
  TOS: { from: 'FLR,PSA', key: 'TOS', label: 'Toscana (Corsini)', who: ['Corsini'], drive: { FLR: 20, PSA: 55 } },
  BCN: { from: 'BCN', key: 'BCN', label: 'Barcellona', who: ['Pep', 'Fran', 'Guillem'], drive: {} }
};
const ITA = ['LOM', 'ALE', 'PDN', 'MAR', 'EMR', 'ABR'];
const PLAN_KEYS = {
  T1: ITA.concat(['BCN']),
  R1: ITA.concat(['BCN', 'TOS']),
  R2: ITA,
  R3: ITA.concat(['BCN']),
  R4: ['BCN'],
  R6: ITA,
  R7: ITA
};
const PLAN = {};
Object.keys(PLAN_KEYS).forEach(function (code) { PLAN[code] = PLAN_KEYS[code].map(function (k) { return CL[k]; }); });

const ROUTES = [];
Object.keys(PLAN).forEach(function (code) {
  const R = ROUNDS[code];
  PLAN[code].forEach(function (g) {
    if (g.from === R.to) return;
    const gk = g.key || g.from;
    const base = { round: R.name, from: g.from, to: R.to, group: g.label, who: g.who, transferMin: R.transferMin, tzShiftH: R.tzShiftH, minReturnDep: R.minReturnDep, drive: g.drive || {} };
    ROUTES.push(Object.assign({ id: code + '-' + gk + '-' + R.to, outDate: R.out, retDate: R.ret, arriveBy: R.arriveBy || arriveByOf(R.transferMin, R.tzShiftH), everyDays: everyDaysFor(R.out) }, base));
    if (g.early) {
      const eo = dayBefore(R.out);
      ROUTES.push(Object.assign({ id: code + '-' + gk + '-' + R.to + '-E', outDate: eo, retDate: R.ret, arriveBy: '22:00', everyDays: everyDaysFor(eo), early: true }, base, { who: g.early, group: g.label + ' · arrivo il giorno prima' }));
    }
  });
});
module.exports = {
  MAX_PRICE_DEFAULT: 100,
  MONTHLY_CAP_DEFAULT: 240,
  RENTAL_MIN: RENTAL_MIN,
  ROUTES: ROUTES
};
