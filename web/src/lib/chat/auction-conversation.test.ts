import { MARKET_PRICE_FIELDS_FULL } from "@everloot/protocol";
import { expect, test, vi } from "vitest";
import { auctionConversation, auctionFollowUps } from "./auction-conversation";

const attribution = {
  licence: "CC BY-SA 4.0", licenceUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
  credit: "Everloot", source: "https://everloot.app/tools/auctions", terms: "https://everloot.app/terms",
};
const date = "2026-12-04T12:00:00Z";

test("asks for a realm and house in separate turns, then reads only that house's recent listings", async () => {
  const send = vi.fn<typeof fetch>(async (input) => {
    const path = String(input);
    if (path === "/api/market/prices") return Response.json({ ok: true, dataAsOf: date, realms: ["Forever Pioneer"], attribution });
    if (path === "/api/market/prices?realm=Forever+Pioneer&house=Horde&fields=full") return Response.json({
      ok: true, dataAsOf: date, rule: "Public scans", realm: "Forever Pioneer", house: "Horde", attribution, fields: MARKET_PRICE_FIELDS_FULL,
      items: [[2592, 140, 120, 130, 8100, "2026-11-15", 3, null, 19, null], [2589, 80, 75, 70, 481, "2026-12-04", 3, date, 0, null]],
    });
    if (path === "/card/item/2589") return Response.json({ card: { title: "Linen Cloth" } });
    throw new Error(`Unexpected request ${path}`);
  });
  const options = { send, signal: new AbortController().signal };
  const first = await auctionConversation("What sells best on my realm?", [], options);
  expect(first?.text).toContain("Which realm");
  expect(auctionFollowUps(first!.steps).map((c) => c.label)).toEqual(["Forever Pioneer"]);
  const second = await auctionConversation("Forever Pioneer", first!.steps, options);
  expect(second?.text).toContain("Which auction house should I check on **Forever Pioneer**");
  expect(auctionFollowUps(second!.steps).map((c) => c.label)).toEqual(["Alliance", "Horde", "Neutral"]);
  expect(send).toHaveBeenCalledTimes(1);
  const final = await auctionConversation("I play Horde", second!.steps, options);
  expect(final?.text).toContain("Linen Cloth");
  expect(final?.text).toContain("481 units listed");
  expect(final?.text).not.toContain("8100");
  expect(final?.pages).toEqual(["https://everloot.app/tools/auctions?realm=Forever+Pioneer&house=horde"]);
});

test("uses an attached character's realm and keeps unrelated follow-ups out of the auction flow", async () => {
  const send = vi.fn<typeof fetch>();
  const options = { send, signal: new AbortController().signal, characterRealm: "Forever Pioneer" };
  const prompt = await auctionConversation("What sells best on my realm?", [], options);
  expect(prompt?.text).toContain("Which auction house should I check on **Forever Pioneer**");
  expect(await auctionConversation("Where is the Deadmines entrance?", prompt!.steps, options)).toBeNull();
  expect(send).not.toHaveBeenCalled();
});
