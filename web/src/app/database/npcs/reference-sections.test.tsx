import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import EntityLink from "@/components/EntityLink";
import { NpcReferenceSections } from "./ReferenceSections";

test("reviewed NPC assets use named, sourced sections without autoplay or third-party embeds", () => {
  const source = { title: "Approved reference", href: "https://source.example.test/npc" };
  const out = renderToStaticMarkup(<NpcReferenceSections
    references={{
      outfit: [{ itemId: 117, slot: "Chest", source }],
      sounds: [{ title: "Greeting", description: "A short hello.", href: "https://assets.example.test/greeting.ogg", source }],
      videos: [{ title: "Dungeon walkthrough", href: "https://video.example.test/watch", publisher: "Original creator" }],
    }}
    item={(id) => <EntityLink kind="item" id={id} />}
  />);
  expect(out).toContain('aria-labelledby="outfit"');
  expect(out).toContain('href="/database/items/117"');
  expect(out).toContain('href="https://source.example.test/npc"');
  expect(out).toMatch(/<audio [^>]*aria-label="Greeting"[^>]*controls=""[^>]*preload="none"/);
  expect(out).toContain("A short hello.");
  expect(out).toContain('href="https://video.example.test/watch"');
  expect(out).toContain("Original creator");
  expect(out).not.toMatch(/autoplay|<iframe|<video|aria-labelledby="guides"/i);
});
