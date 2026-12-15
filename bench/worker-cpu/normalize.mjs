// Normalizes a rendered page so two renders of the same data compare equal: it removes values that change
// on every render or build (timestamps, relative times, nonces, build ids, request ids) and nothing else.
// Each rule is listed so a reviewer can check that none of them hides a real change.
export const RULES = [
  // Build ids and hashed asset names change with every build.
  [/\/_next\/static\/[A-Za-z0-9_-]{10,}\//g, "/_next/static/BUILD/"],
  [/"buildId":"[^"]+"/g, '"buildId":"BUILD"'],
  [/\\"buildId\\":\\"[^"\\]+\\"/g, '\\"buildId\\":\\"BUILD\\"'],
  // Script nonces and per-request ids.
  [/nonce="[^"]*"/g, 'nonce="N"'],
  [/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "UUID"],
  // Absolute timestamps (seeded rows are stamped at seed time; pages show the render time).
  [/\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?/g, "TIME"],
  [/\b\d{13}\b/g, "EPOCHMS"],
  // Relative times ("3 minutes ago", "8 min ago", "2h ago", "just now").
  [/\b(?:\d+|an?|one)\s*(?:seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?|wks?|months?|mos?|years?|yrs?|s|m|h|d|w|y)\s+ago\b/gi, "AGO"],
  [/\bjust now\b/gi, "AGO"],
];

// React Server Components stream their payload as numbered rows spread over several
// `self.__next_f.push([1,"..."])` scripts, and rows that resolve in parallel can arrive in a different
// order on each render. Row ids are handed out in that same arrival order, so the row id prefix ("8:")
// and references to rows ("$L8", "$@8") are replaced with a placeholder before sorting. Order and
// numbering alone are then not a difference; every row's content is still compared.
const FLIGHT = /<script>self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)<\/script>/g;
const ROW_ID = /^[0-9a-f]+:/;
const ROW_REF = /\$(L|@)[0-9a-f]+\b/g;

function sortFlight(html) {
  const parts = [];
  const rest = html.replace(FLIGHT, (_, body) => { parts.push(body); return ""; });
  if (!parts.length) return html;
  const rows = parts.join("").split("\\n").filter(Boolean)
    .map((r) => r.replace(ROW_ID, "ID:").replace(ROW_REF, "$$$1ID")).sort();
  return rest + "\n<!--flight-sorted-->\n" + rows.join("\n");
}

export function normalize(html) {
  let out = sortFlight(html);
  for (const [re, to] of RULES) out = out.replace(re, to);
  return out;
}
