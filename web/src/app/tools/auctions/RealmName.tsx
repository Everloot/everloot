import { RULESET_LABEL, realmLabel, realmParts, type RulesetSlug } from "@/lib/realms";

/**
 * The class for each ruleset's name colour, spelled out so Tailwind keeps them. PvP stays in the neutral text colour:
 * its red read as an error beside every realm name.
 */
const RULESET_TEXT: Record<RulesetSlug, string> = {
  normal: "text-realm-normal", pvp: "text-fg-2", rp: "text-realm-rp", "rp-pvp": "text-realm-rp-pvp", hardcore: "text-realm-hardcore",
};

/** A realm's name as sentences and hover titles show it (lib/realms realmLabel): "CAMWOW US1 Realm 4 PvP" is "Realm 4 PvP". Display only. */
export function realmDisplayName(name: string): string {
  return realmLabel(name);
}

/**
 * Recorded CAMWOW labels are shortened for display, and the hover title gives the same display name.
 * The ruleset keeps its own colour. Other names remain intact.
 */
export function RealmName({ name }: { name: string }) {
  const label = realmLabel(name);
  const { ruleset } = realmParts(name);
  const word = ruleset ? RULESET_LABEL[ruleset] : null;
  if (!word || !label.endsWith(` ${word}`)) return <>{label}</>;
  return (
    <span title={label}>
      {label.slice(0, -word.length)}
      <span data-ruleset={ruleset} className={`font-medium ${RULESET_TEXT[ruleset!]}`}>{word}</span>
    </span>
  );
}
