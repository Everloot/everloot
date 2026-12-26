// Normalizes a rendered page so two renders of the same data compare equal. It removes only values that
// change on every render or build (build ids, hashed asset paths, nonces, render timestamps, relative
// times) and the arrival order of React payload rows. Ids, links, names and numbers in the page are kept,
// and so is which payload row every reference points to. Each rule is listed so a reviewer can check that
// none of them hides a real change.
export const RULES = [
  // Build ids and hashed asset names change with every build.
  [/\/_next\/static\/[A-Za-z0-9_-]{10,}\//g, "/_next/static/BUILD/"],
  [/"buildId":"[^"]+"/g, '"buildId":"BUILD"'],
  [/\\"buildId\\":\\"[^"\\]+\\"/g, '\\"buildId\\":\\"BUILD\\"'],
  // Script nonces.
  [/nonce="[^"]*"/g, 'nonce="N"'],
  // Absolute timestamps (seeded rows are stamped at seed time; pages show the render time).
  [/\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?/g, "TIME"],
  [/\b\d{13}\b/g, "EPOCHMS"],
  // Relative times ("3 minutes ago", "8 min ago", "2h ago", "just now").
  [/\b(?:\d+|an?|one)\s*(?:seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?|wks?|months?|mos?|years?|yrs?|s|m|h|d|w|y)\s+ago\b/gi, "AGO"],
  [/\bjust now\b/gi, "AGO"],
];

// React Server Components stream their payload as numbered rows ("8:...") spread over several
// `self.__next_f.push([1,"..."])` scripts. Rows that resolve in parallel can arrive, and be numbered, in
// a different order on each render. So the rows are renumbered canonically: starting at the root row "0",
// rows get new numbers in the order the tree first references them ("$8", "$L8", "$@8", "$8:props:..").
// Two renders then compare equal only if every row has the same content AND every reference points to a
// row with the same content. Rows the root never reaches (hints, preloads) follow, sorted by content.
const FLIGHT = /<script>self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)<\/script>/g;
const ROW_START = /^([0-9a-f]+):/;
// A reference is "$" + optional type letter + hex row id, ending at the string's close quote or at ":"
// (a path into the row). "$$" escapes a literal dollar, so a "$" preceded by "$" is not a reference.
const REF = /(?<!\$)\$([LQWKFB@]?)([0-9a-f]+)(?=\\"|:)/g;

function parseRows(payload) {
  const rows = new Map();
  let cur = null;
  for (const line of payload.split("\\n")) {
    if (!line) continue; // row separators; an empty line carries no content
    const m = ROW_START.exec(line);
    if (m && !rows.has(m[1])) { cur = m[1]; rows.set(cur, line.slice(m[0].length)); }
    else if (cur !== null) rows.set(cur, rows.get(cur) + "\\n" + line); // text row spanning lines
    else rows.set(`pre${rows.size}`, line);
  }
  return rows;
}

function canonicalFlight(payload) {
  const rows = parseRows(payload);
  const canon = new Map();
  // Pre-order walk from the root, children in the order they are referenced (explicit stack, no recursion).
  const stack = ["0"];
  while (stack.length) {
    const id = stack.pop();
    if (canon.has(id) || !rows.has(id)) continue;
    canon.set(id, canon.size);
    const kids = [...rows.get(id).matchAll(REF)].map((m) => m[2]);
    for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]);
  }
  const rewrite = (content) => content.replace(REF, (_, t, id) => `$${t}#${canon.has(id) ? canon.get(id) : rows.has(id) ? "unreached" : "missing"}`);
  const reached = [...canon.entries()].sort((a, b) => a[1] - b[1]).map(([id, n]) => `#${n}:${rewrite(rows.get(id))}`);
  const rest = [...rows.keys()].filter((id) => !canon.has(id)).map((id) => `#-:${rewrite(rows.get(id))}`).sort();
  return [...reached, ...rest];
}

function canonicalizeFlight(html) {
  const parts = [];
  const rest = html.replace(FLIGHT, (_, body) => { parts.push(body); return ""; });
  if (!parts.length) return html;
  return rest + "\n<!--flight-canonical-->\n" + canonicalFlight(parts.join("")).join("\n");
}

export function normalize(html) {
  let out = canonicalizeFlight(html);
  for (const [re, to] of RULES) out = out.replace(re, to);
  return out;
}
