import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";

vi.mock("@/components/Link", () => ({
  default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => <a href={href} className={className}>{children}</a>,
}));

import RaidBrief from "./RaidBrief";
import type { LoadingArt } from "@/lib/game-assets";

const art: LoadingArt = { mapId: 249, name: "Onyxia's Lair", kind: "raid", heldBack: false, url: "https://example.test/onyxia.webp", width: 1600, small: null };

test("the raid card's art caption is 12 px, on the art's bottom-right corner, with the shared wording", () => {
  const caption = renderToStaticMarkup(<RaidBrief art={art} />).match(/<span class="([^"]*)">Art © Blizzard Entertainment<\/span>/);
  expect(caption).not.toBeNull();
  const classes = caption![1].split(" ");
  expect(classes).toEqual(expect.arrayContaining(["text-xs", "absolute", "bottom-1", "right-1"]));
  expect(classes).not.toContain("text-caption");
});

test("without art there is no caption", () => {
  expect(renderToStaticMarkup(<RaidBrief art={null} />)).not.toContain("Art ©");
});
