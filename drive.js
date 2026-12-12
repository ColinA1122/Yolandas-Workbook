// Yolanda's Workbook: measuring a drive from the phone's GPS.
// A web page can only read the GPS while it is open on screen, so she taps Start and End.
const M_PER_MILE = 1609.344;
export const toMiles = m => m / M_PER_MILE;
export function meters(a, b) {
  const R = 6371008.8, rad = Math.PI / 180, dLa = (b.lat - a.lat) * rad, dLo = (b.lon - a.lon) * rad;
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLo / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
export const newDrive = (now = Date.now()) => ({ t0: now, m: 0, last: null, gaps: 0, fixes: 0 });
// Adds one GPS reading ({lat, lon, acc, t}) to a drive. Throws away poor readings, standing-still wobble and impossible jumps.
export function addFix(d, p) {
  if (![p.lat, p.lon, p.t].every(Number.isFinite)) return d;
  const acc = Number.isFinite(p.acc) ? p.acc : 30;
  if (acc > 80) return d;
  d.fixes++;
  if (!d.last) { d.last = { lat: p.lat, lon: p.lon, t: p.t }; return d }
  const dist = meters(d.last, p), dt = (p.t - d.last.t) / 1000;
  if (dt <= 0) return d;
  if (dist < Math.max(12, acc * 0.6)) return d;           // standing still: GPS drifts a little
  if (dt <= 30 && dist / dt > 65) return d;               // faster than 145 mph: a glitch
  if (dt > 90) d.gaps++;                                  // the screen was off; the straight line may be short
  d.m += dist; d.last = { lat: p.lat, lon: p.lon, t: p.t };
  return d;
}
export const driveMiles = d => Math.round(toMiles(d.m) * 10) / 10;
