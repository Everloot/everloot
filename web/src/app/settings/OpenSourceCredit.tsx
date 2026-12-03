import Link from "@/components/Link";
import { githubLogin } from "@/lib/open-source-github";
import { loadOpenSourceSettings } from "@/lib/open-source-store";

const messages: Record<string, string> = {
  saved: "Your GitHub credit is public.",
  hidden: "Your GitHub credit is hidden.",
  invalid: "Check your public profile, connected GitHub account and character visibility.",
  unavailable: "Your choice could not be saved. Try again in a minute.",
};
const control = "min-h-11 rounded-control border border-edge bg-panel px-3";

export default async function OpenSourceCredit({ userId, publicProfile, showCharacters, result }: {
  userId: string; publicProfile: boolean; showCharacters: boolean; result?: string;
}) {
  const settings = await loadOpenSourceSettings(userId).catch(() => null);
  if (!settings) return <p className="text-cell text-fg-2">GitHub credit settings are temporarily unavailable.</p>;
  const { accounts, choice, characters } = settings;
  const choices = await Promise.all(accounts.map(async (account) => ({
    ...account,
    login: choice?.auth_account_id === account.id ? choice.github_login : await githubLogin(account.account_id).catch(() => null),
  })));
  const verified = choices.filter((account) => account.login);
  return (
    <div className="space-y-3 text-cell">
      {result && Object.hasOwn(messages, result) && <p role="status" className="text-fg">{messages[result]}</p>}
      <p className="text-fg-2">Publish your verified GitHub handle on your Everloot profile and join rankings for the addons you contribute to. You can hide your credit at any time.</p>
      {!accounts.length ? (
        <p><Link className="text-fg underline underline-offset-4" href="/settings#sign-in-methods">Connect GitHub in Sign-in methods</Link>.</p>
      ) : publicProfile && verified.length ? (
        <form action="/api/me/open-source" method="post" className="grid gap-3">
          <input type="hidden" name="owner" value={userId} />
          <label className="grid gap-1">Verified GitHub account
            <select className={control} name="account" defaultValue={choice?.auth_account_id ?? verified[0].id}>
              {verified.map(({ id, login }) => <option key={id} value={id}>@{login}</option>)}
            </select>
          </label>
          {showCharacters && characters.length > 0 && (
            <label className="grid gap-1">Show a linked character
              <select className={control} name="character" defaultValue={characters.some((c) => c.id === choice?.character_id) ? choice?.character_id ?? "" : ""}>
                <option value="">None</option>
                {characters.map(({ id, name, realm }) => <option key={id} value={id}>{name} · {realm}</option>)}
              </select>
            </label>
          )}
          {showCharacters && characters.length === 0 && (
            <p className="text-fg-2">To show a character with your GitHub credit, make its page public under <a href="#linked-characters" className="underline underline-offset-4">Characters &amp; sync</a>.</p>
          )}
          <div className="flex flex-wrap gap-2">
            <button name="action" value="show" className="btn btn-primary min-h-11" type="submit">{choice ? "Update GitHub credit" : "Publish GitHub credit"}</button>
            {choice && <button name="action" value="hide" className="btn min-h-11" type="submit">Hide GitHub credit</button>}
          </div>
        </form>
      ) : (
        <p className="text-fg-2">{publicProfile ? "GitHub could not verify your connected account right now." : "Make your Everloot profile public to publish GitHub credit."}</p>
      )}
      {choice && (!publicProfile || !verified.length) && (
        <form action="/api/me/open-source" method="post">
          <input type="hidden" name="owner" value={userId} />
          <button name="action" value="hide" className="btn min-h-11" type="submit">Hide GitHub credit</button>
        </form>
      )}
    </div>
  );
}
