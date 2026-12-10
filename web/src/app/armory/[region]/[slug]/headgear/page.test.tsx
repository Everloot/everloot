import { expect, test, vi } from "vitest";

vi.mock("next/navigation", () => ({ permanentRedirect: (url: string) => { throw new Error(`REDIRECT ${url}`); } }));

import Page from "./page";

const go = (slug: string, query: Record<string, string | string[]>) =>
  Page({ params: Promise.resolve({ region: "us", slug }), searchParams: Promise.resolve(query) });

test("the old headgear address moves to the gear view's head slot and keeps only the comparison and market", async () => {
  await expect(go("ember-vale", { b: "10041", q: "circlet", realm: "mankrik", house: "horde", a: "16846", slot: "feet" }))
    .rejects.toThrow("REDIRECT /armory/us/ember-vale/gear?slot=head&b=10041&q=circlet&realm=mankrik&house=horde");
  await expect(go("v%C3%A9lkara-duskmantle", {})).rejects.toThrow("REDIRECT /armory/us/v%C3%A9lkara-duskmantle/gear?slot=head");
});
