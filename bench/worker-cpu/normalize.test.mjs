// Checks for normalize.mjs. Run: node normalize.test.mjs (exits 1 on a failure).
import { normalize } from "./normalize.mjs";

const page = (rows, head = "") => `<html>${head}<body>x</body>${rows.map((r) => `<script>self.__next_f.push([1,"${r}\\n"])</script>`).join("")}</html>`;
const root = (a, b) => `0:[\\"$\\",\\"div\\",null,{\\"children\\":[\\"$L${a}\\",\\"$L${b}\\"]}]`;
const iron = (id) => `${id}:{\\"name\\":\\"Iron\\",\\"id\\":\\"11111111-1111-1111-1111-111111111111\\",\\"href\\":\\"/armory/us/guilds/iron-vigil\\"}`;
const vigil = (id, extra = "") => `${id}:{\\"name\\":\\"Vigil${extra}\\"}`;
const A = page([root(1, 2), iron(1), vigil(2)]);

// [name, left page, right page, should they normalize equal?]
const cases = [
  ["rows renumbered and reordered, same tree", A, page([root(2, 1), vigil(1), iron(2)]), true],
  ["render time and nonce differ", page([root(1, 2), iron(1), vigil(2, " 2026-12-15T10:00:00Z")], '<script nonce="a">'),
    page([root(1, 2), iron(1), vigil(2, " 2026-12-15T11:30:00Z")], '<script nonce="b">'), true],
  ["a reference points to another row", A, page([root(2, 1), iron(1), vigil(2)]), false],
  ["a stable uuid changed", A, A.replace("11111111-1111", "22222222-1111"), false],
  ["a link changed", A, A.replace("iron-vigil", "iron-vigil-2"), false],
  ["a name changed", A, A.replace("Vigil", "Vigils"), false],
];
let failed = 0;
for (const [name, left, right, equal] of cases) {
  const ok = (normalize(left) === normalize(right)) === equal;
  console.log(`${ok ? "ok  " : "FAIL"} ${name} (${equal ? "equal" : "different"})`);
  if (!ok) failed++;
}
process.exit(failed ? 1 : 0);
