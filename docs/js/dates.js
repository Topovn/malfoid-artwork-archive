// Days, weeks and months of the date posted, on the site's clock.
import { TIMELINE_START, TIMEZONE } from "./state.js?v=20261231-21";

const dayKeyFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit" });
export const dayKey = (ms) => dayKeyFmt.format(new Date(ms));
export const DAY = 864e5;
export const keyMs = (k) => Date.parse(k + "T00:00:00Z");
export const keyIso = (ms) => new Date(ms).toISOString().slice(0, 10);
export const shortDay = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
export const fmtKey = (k) => shortDay.format(new Date(keyMs(k)));
// The day a work was posted, on the site's clock; "" when unknown.
export const postedDay = (it) => (it._pd ??= it.p ? dayKey(it.p) : "");
// The Monday that starts a day's Monday-to-Sunday week.
export const mondayOf = (k) => keyIso(keyMs(k) - ((new Date(keyMs(k)).getUTCDay() + 6) % 7) * DAY);
// "Nov 16 – 22", or "Oct 26 – Nov 1" across a month.
export const weekLabel = (start) => {
  const end = keyIso(keyMs(start) + 6 * DAY);
  return `${fmtKey(start)} – ${start.slice(0, 7) === end.slice(0, 7) ? end.slice(8).replace(/^0/, "") : fmtKey(end)}`;
};
// Calendar months as "YYYY-MM", on the site's clock.
export const thisMonth = () => dayKey(Date.now()).slice(0, 7);
export const shiftMonth = (m, n) => keyIso(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1 + n, 1)).slice(0, 7);
// The Gallery "Posted" filter's months: each one from the timeline's start to this one, oldest first.
export function postedMonths() {
  const out = [];
  for (let m = TIMELINE_START.slice(0, 7); m <= thisMonth(); m = shiftMonth(m, 1)) out.push(m);
  return out;
}
