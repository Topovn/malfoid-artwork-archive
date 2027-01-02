// Days, weeks and months of the date posted. Every date on the site is in UTC, so all visitors see the same ones.
import { TIMELINE_START } from "./state.js?v=20270103-02";

export const DAY = 864e5;
export const keyMs = (k) => Date.parse(k + "T00:00:00Z");
const dayKeys = new Map(); // day number -> its key: thousands of works share a few hundred days
export function keyIso(ms) {
  const n = Math.floor(ms / DAY);
  let k = dayKeys.get(n);
  if (!k) dayKeys.set(n, (k = new Date(ms).toISOString().slice(0, 10)));
  return k;
}
export const shortDay = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
export const fmtKey = (k) => shortDay.format(new Date(keyMs(k)));
// The day a work was posted; "" when unknown.
export const postedDay = (it) => (it._pd ??= it.p ? keyIso(it.p) : "");
// The Monday that starts a day's Monday-to-Sunday week.
const mondays = new Map(); // day key -> its week's Monday
export function mondayOf(k) {
  let monday = mondays.get(k);
  if (!monday) mondays.set(k, (monday = keyIso(keyMs(k) - ((new Date(keyMs(k)).getUTCDay() + 6) % 7) * DAY)));
  return monday;
}
// "Nov 16 – 22", or "Oct 26 – Nov 1" across a month.
export const weekLabel = (start) => {
  const end = keyIso(keyMs(start) + 6 * DAY);
  return `${fmtKey(start)} – ${start.slice(0, 7) === end.slice(0, 7) ? end.slice(8).replace(/^0/, "") : fmtKey(end)}`;
};
// Calendar months as "YYYY-MM".
export const thisMonth = () => keyIso(Date.now()).slice(0, 7);
export const shiftMonth = (m, n) => keyIso(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1 + n, 1)).slice(0, 7);
// The Gallery "Posted" filter's months: each one from the timeline's start to this one, oldest first.
export function postedMonths() {
  const out = [];
  for (let m = TIMELINE_START.slice(0, 7); m <= thisMonth(); m = shiftMonth(m, 1)) out.push(m);
  return out;
}
