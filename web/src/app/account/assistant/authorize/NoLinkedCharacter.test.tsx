import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { CONSENT_SECONDS } from "@/lib/assistant-oauth-routes";
import NoLinkedCharacter from "./NoLinkedCharacter";

test("an account with no linked character gets the in-game steps and learns why the assistant must ask again", () => {
  const html = renderToStaticMarkup(<NoLinkedCharacter name="Claude" />);
  const text = html.replace(/<[^>]+>/g, "");
  expect(html).toContain('href="/settings#linked-characters"');
  expect(text).toContain("choose Make a link code");
  expect(text).toContain("with the Everloot addon installed");
  expect(text).toContain("Keep the Desktop App connected to this account");
  expect(text).toContain(`This request from Claude ends ${CONSENT_SECONDS / 60} minutes after it opened.`);
  expect(text).toContain("connect Everloot again from Claude");
  expect(CONSENT_SECONDS).toBe(900);
});
