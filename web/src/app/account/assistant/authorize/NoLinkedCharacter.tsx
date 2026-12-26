import Link from "@/components/Link";
import { CONSENT_SECONDS } from "@/lib/assistant-oauth-routes";

/**
 * The consent page for an account with no linked character. Linking happens in game, so the steps are spelled out and
 * the player learns why the assistant has to ask again: this request ends long before an in-game link usually finishes.
 */
export default function NoLinkedCharacter({ name }: { name: string }) {
  return (
    <div className="space-y-2 text-sm text-fg-2">
      <p className="text-fg">This account has no linked character yet. To link one:</p>
      <ol className="list-decimal space-y-1 ps-5">
        <li>In <Link href="/settings#linked-characters" className="underline">Linked characters</Link>, choose Make a link code.</li>
        <li>On that character in game, with the Everloot addon installed, type the command it shows, then <code>/reload</code>.</li>
        <li>Keep the Desktop App connected to this account, so it sends the link to Everloot.</li>
      </ol>
      <p>
        This request from {name} ends {CONSENT_SECONDS / 60} minutes after it opened. When the character shows as
        linked, connect Everloot again from {name}.
      </p>
    </div>
  );
}
