import { expect, test } from "vitest";
import { realmLabel } from "../src/shared/realm-label";

test("a realm reads short, as the addon and the site show it", () => {
  expect(realmLabel("CAMWOW US1 Realm 4 PvP")).toBe("Realm 4 PvP");
  expect(realmLabel("CAMWOW US1 Realm 9 RPPVP")).toBe("Realm 9 RP-PvP");
  expect(realmLabel("CAMWOW EU2 Realm 1 PVE")).toBe("Realm 1 PvE");
  expect(realmLabel("CAMWOW US1 Realm 10 RP")).toBe("Realm 10 RP");
  expect(realmLabel("Forever US PvP")).toBe("Forever US PvP");
  expect(realmLabel("CAMWOW US1 Realm 7")).toBe("Realm 7");
  expect(realmLabel("Nightslayer")).toBe("Nightslayer");
  expect(realmLabel("  CAMWOW US1 Realm 4 PvP  ")).toBe("Realm 4 PvP");
});
