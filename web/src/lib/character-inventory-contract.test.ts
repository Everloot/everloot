import { describe, expect, it } from "vitest";
import { inventoryRequest, locationCapture } from "./character-inventory-contract";

const character = { name: "Alena", realm: "Azeroth", installId: "abcdef123456", characterKey: "1234abcd" };
const grantedAt = "2026-12-07T12:00:00.000Z";
const bags = { location: "bags", capturedAt: "2026-12-07T12:01:00.000Z", items: [] };

describe("character inventory transport", () => {
  it("accepts identity-only consent lookup and an observed empty location", () => {
    expect(inventoryRequest.safeParse(character).success).toBe(true);
    expect(inventoryRequest.safeParse({ ...character, grantedAt, locations: [bags] }).success).toBe(true);
  });

  it("rejects mail, undeclared fields and duplicate locations or item IDs", () => {
    expect(locationCapture.safeParse({ ...bags, location: "mail" }).success).toBe(false);
    expect(locationCapture.safeParse({ ...bags, recipient: "Someone" }).success).toBe(false);
    expect(inventoryRequest.safeParse({ ...character, grantedAt, locations: [bags, bags] }).success).toBe(false);
    expect(locationCapture.safeParse({ ...bags, items: [{ itemId: 10, count: 3 }, { itemId: 10, count: 4 }] }).success).toBe(false);
  });

  it("rejects a count payload missing its specific grant or captured before the grant", () => {
    expect(inventoryRequest.safeParse({ ...character, locations: [bags] }).success).toBe(false);
    expect(inventoryRequest.safeParse({ ...character, grantedAt, locations: [{ ...bags, capturedAt: "2026-12-07T11:00:00.000Z" }] }).success).toBe(false);
  });
});
