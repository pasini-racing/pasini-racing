// Tratte controllate ogni giorno. Modificare qui per aggiungere o cambiare tratte (poi Commit + Push).
// Orario limite di atterraggio = 12:00 (ora italiana) - tragitto aeroporto-circuito - 40 min (sbarco, bagagli, auto a noleggio).
//   transferMin: minuti di auto dall'aeroporto al circuito (stima)
//   tzShiftH: differenza d'orario del circuito rispetto all'Italia (Estoril: -1)
// minReturnDep: il volo di ritorno della domenica deve partire dopo quest'ora (circuito non lasciabile prima delle 18:00).
// maxPrice: tetto in euro a persona, andata e ritorno.
// everyDays: ogni quanti giorni rifare la ricerca (per restare nel limite gratuito del servizio).
const DEADLINE_IT = '12:00';
const RENTAL_MIN = 40;
function hm(mins) { mins = ((mins % 1440) + 1440) % 1440; return String(Math.floor(mins / 60)).padStart(2, '0') + ':' + String(mins % 60).padStart(2, '0'); }
function arriveByOf(transferMin, tzShiftH) {
  const dl = 12 * 60 + (tzShiftH || 0) * 60;                   // 12:00 italiane nell'ora locale del circuito
  const t = dl - RENTAL_MIN - transferMin;
  return hm(Math.floor(t / 10) * 10);                           // arrotondato ai 10 minuti per difetto
}
const BASE = [
  { id: 'R1-BGY-LIS', round: 'R1 Estoril',    from: 'BGY', to: 'LIS', outDate: '2027-04-29', retDate: '2027-05-02', transferMin: 35,  tzShiftH: -1, minReturnDep: '21:10' },
  { id: 'R2-BGY-BCN', round: 'R2 Barcellona', from: 'BGY', to: 'BCN', outDate: '2027-06-03', retDate: '2027-06-06', transferMin: 45,  tzShiftH: 0,  minReturnDep: '21:15' },
  { id: 'R3-BGY-BRQ', round: 'R3 Brno',       from: 'BGY', to: 'BRQ', outDate: '2027-06-16', retDate: '2027-06-20', transferMin: 20,  tzShiftH: 0,  minReturnDep: '20:50' },
  { id: 'R6-BGY-ZAZ', round: 'R6 Aragón',     from: 'BGY', to: 'ZAZ', outDate: '2027-09-02', retDate: '2027-09-05', transferMin: 85,  tzShiftH: 0,  minReturnDep: '21:45' },
  { id: 'R7-BGY-VLC', round: 'R7 Valencia',   from: 'BGY', to: 'VLC', outDate: '2027-09-23', retDate: '2027-09-26', transferMin: 30,  tzShiftH: 0,  minReturnDep: '21:10' }
];
module.exports = {
  MAX_PRICE_DEFAULT: 100,
  MONTHLY_CAP_DEFAULT: 240,
  RENTAL_MIN: RENTAL_MIN,
  ROUTES: BASE.map(function (r) { return Object.assign({ everyDays: 2, arriveBy: arriveByOf(r.transferMin, r.tzShiftH) }, r); })
};
