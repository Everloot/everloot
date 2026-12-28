// A synthetic market rollup in the shape production fills up to (#2085): open install scans at the fold's cap, closed
// history filling the rest, 3 to 15 auction houses. Used by bench-cron-memory.mjs and by the fold's byte-identity test.
// Everything is generated from the arguments: no production data, no network, the same bytes for the same input.

const DAY_MS = 86_400_000;
const REALMS = ["Forever", "Aerie", "Quiet Hollow", "Small Keep", "Stonewatch"];
const HOUSES = ["Alliance", "Horde", "Neutral"];
const FIRST_ITEM = 1000;
const REPORTERS_PER_DAY = 3;
const OPEN_DAYS_BACK = 6;
const CLOSED_DAYS = 53;

const pad = (n, width) => String(n).padStart(width, "0");
const reporterOf = (n) => (0xa000 + n).toString(16).padStart(16, "0");
/** Shaped like an install id (36 characters), so an open scan has production's length. */
export const installOf = (n) => `00000000-0000-4000-8000-${pad(n, 12)}`;
const dayOf = (n) => new Date(n * DAY_MS).toISOString().slice(0, 10);

/**
 * market.json as text, at most `bytes` long. `houses` is 3 to 15 (each realm has three), `openEntries` the open install
 * scans, spread over the six days before `now`. Item ids start at 1000 in every house.
 */
export function retainedMarket({ now, bytes, houses = 15, openEntries = 60_000, lastReceivedAt = null, lastIds = [] }) {
  if (houses < 1 || houses > REALMS.length * HOUSES.length) throw new Error(`houses must be 1 to ${REALMS.length * HOUSES.length}`);
  const today = Math.floor(now / DAY_MS);
  const state = { version: 3, realms: {}, houses: {} };
  const buckets = Array.from({ length: houses }, (_, h) => {
    const realm = REALMS[Math.floor(h / HOUSES.length)];
    return (state.houses[`${realm.toLowerCase()}|${HOUSES[h % HOUSES.length].toLowerCase()}`] = { name: realm, items: {} });
  });
  const itemOf = (n) => (buckets[n % houses].items[FIRST_ITEM + Math.floor(n / houses)] ??= { open: {}, closed: {} });

  let open = 0;
  for (let n = 0; open < openEntries; n++) {
    const item = itemOf(n);
    for (let back = OPEN_DAYS_BACK; back >= 1 && open < openEntries; back--) {
      const installs = (item.open[dayOf(today - back)] = {});
      for (let r = 0; r < REPORTERS_PER_DAY && open < openEntries; r++, open++) {
        const who = (n + r * 7) % 30;
        const price = 10_000 + ((n * 37) % 90_000);
        installs[installOf(who)] = [price, price + 250, 40 + r, 3, (today - back) * DAY_MS + 3_600_000 + who, reporterOf(who)];
      }
    }
  }

  const text = () => JSON.stringify({ version: 3, generatedAt: new Date(now - 10 * 60_000).toISOString(), state, lastReceivedAt, lastIds });
  const closedDay = (n, d) => { const price = 10_000 + ((n * 37 + d) % 90_000); return [price, price + 250, 60 + (d % 40), 3]; };
  let left = bytes - text().length;
  if (left < 0) throw new Error(`${openEntries} open scans alone are larger than ${bytes} bytes`);
  let closedDays = 0;
  // Oldest day first, as folds leave them; the size is counted as it grows, so the text ends just under `bytes`.
  for (let n = 0; left > 0; n++) {
    const known = buckets[n % houses].items[FIRST_ITEM + Math.floor(n / houses)];
    if (!known && (left -= `"${FIRST_ITEM + Math.floor(n / houses)}":{"open":{},"closed":{}},`.length) < 0) break;
    const { closed } = itemOf(n);
    for (let d = 0; d < CLOSED_DAYS; d++) {
      const day = dayOf(today - OPEN_DAYS_BACK - CLOSED_DAYS + d);
      const values = closedDay(n, d);
      left -= `"${day}":${JSON.stringify(values)},`.length;
      if (left < 0) break;
      closed[day] = values;
      closedDays++;
    }
  }
  const body = text();
  return { body, bytes: Buffer.byteLength(body), houses, openEntries: open, closedDays };
}

/** Upload number `n` (from 0): four auction parts of one install, captured just before `now`, in one of `houses` houses. */
export function auctionUpload(n, { now, houses = 15, itemsPerPart = 150 }) {
  const h = n % houses;
  const installId = installOf(1000 + n);
  const records = Array.from({ length: 4 }, (_, p) => ({
    kind: "auction_snapshot", eventId: `bench-${n}-${p + 1}`, installId, capturedAt: new Date(now - 60_000).toISOString(),
    realm: REALMS[Math.floor(h / HOUSES.length)], house: HOUSES[h % HOUSES.length], scanId: `${installId}:bench-${n}`, part: p + 1, parts: 4,
    items: Array.from({ length: itemsPerPart }, (_, k) => {
      const price = 10_000 + (((n + k) * 41) % 90_000);
      return [FIRST_ITEM + p * itemsPerPart + k, 3, 60, price, price + 250];
    }),
  }));
  return { records, reporter: reporterOf(1000 + n) };
}
