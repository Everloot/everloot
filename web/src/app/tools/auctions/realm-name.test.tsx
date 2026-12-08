import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { RealmName, realmDisplayName } from "./RealmName";

test("a recorded CAMWOW realm reads as its short name in text and on hover, never the recorded code", () => {
  expect(realmDisplayName("CAMWOW US1 Realm 4 PvP")).toBe("Realm 4 PvP");
  expect(realmDisplayName("CAMWOW US1 Realm 9 RPPVP")).toBe("Realm 9 RP-PvP");
  expect(realmDisplayName("Forever")).toBe("Forever");
  const html = renderToStaticMarkup(<RealmName name="CAMWOW US1 Realm 4 PvP" />);
  expect(html).toContain('title="Realm 4 PvP"');
  expect(html).not.toContain("CAMWOW");
  expect(html).not.toContain("US1");
  expect(html).toMatch(/Realm 4 (?:<[^>]*>)*PvP/);
  // The ruleset keeps its colour; a name without one is plain text.
  expect(html).toContain('data-ruleset="pvp"');
  expect(renderToStaticMarkup(<RealmName name="Forever" />)).toBe("Forever");
});
