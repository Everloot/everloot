import type { Metadata } from "next";
import Link from "@/components/Link";
import { notFound, permanentRedirect } from "next/navigation";
import { loadAgreedMounts, MOUNT_REPORTS_UNREAD, mountReported, mountEntries, mountHref, mountsBuild } from "@/lib/collectibles";
import { parseSegment } from "@/lib/completion-lists";
import { isDevelopmentItemName } from "@kb/dev-item-names";
import { CLIENT_LAYER } from "@kb/client-layer-file";
import EntityLink from "@/components/EntityLink";
import { loadSiteAssets, loadSpellNames } from "@/lib/game-assets";
import { shownItemName } from "@/lib/items";
import { loadStoredListNames } from "@/lib/item-view";
import { spellUses } from "@/lib/spell-card";
import { CollectiblePage, collectibleMetadata, FILES_NAME } from "../../collectible-page";
import { LINK } from "../../entity";
import { isShortPage, neighbours } from "../../short-page";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };

const entryOf = (segment: string) => {
  const id = parseSegment(segment);
  return id === null ? undefined : mountEntries()?.find((m) => m.id === id);
};

export async function generateMetadata(props: Props): Promise<Metadata> {
  const mount = entryOf((await props.params).id);
  if (!mount) return { robots: { index: false, follow: true } };
  const confirmed = mountReported(await loadAgreedMounts(), mount.spellId);
  return collectibleMetadata({
    name: mount.name, kind: "mount", path: mountHref(mount.id, mount.name), confirmed,
    about: `The ${mount.name} mount in WoW: Forever${mount.ridingSkill ? `, riding skill ${mount.ridingSkill}` : ""}${confirmed ? ", as three installs reported it." : "."}`,
  });
}

export default async function MountPage(props: Props) {
  const { id: segment } = await props.params;
  const mount = entryOf(segment);
  if (!mount) notFound();
  const path = mountHref(mount.id, mount.name);
  if (`/database/mounts/${segment}` !== path) permanentRedirect(path);
  // The items whose Use line casts the mount's spell (client-spells.json), listed under the item name rule as on the spell page.
  const casting = spellUses(mount.spellId).items.filter((u) => u.trigger === 0).map((u) => u.item);
  const [agreed, assets, spellNames, shown] = await Promise.all([
    loadAgreedMounts(), loadSiteAssets(), loadSpellNames(CLIENT_LAYER.build.version), casting.length ? loadStoredListNames() : null,
  ]);
  const confirmed = mountReported(agreed, mount.spellId);
  const items = shown ? casting.flatMap((item) => {
    const name = shown.showsTip(item) ? shownItemName(item, shown.agreed, shown.matched?.names)?.name : undefined;
    return name && !isDevelopmentItemName(name) ? [{ item, name }] : [];
  }) : [];
  const itemsUnread = Boolean(shown && (shown.unreachable || shown.degraded) && !items.length);
  const icon = assets?.spellIcons.get(mount.spellId);
  const summary = [
    "A mount in WoW: Forever.",
    confirmed === null ? MOUNT_REPORTS_UNREAD : confirmed ? "Players reported it in their mount collection, three installs agreeing." : "No player has reported it in a mount collection yet.",
    `The game files list it, taught by spell ${mount.spellId}${mount.ridingSkill ? `, its type asking for riding skill ${mount.ridingSkill}` : ""}.`,
    confirmed ? "The name is the game files' own; players report the mount by its spell." : confirmed === null ? "The name is the game files' own." : FILES_NAME,
  ];
  const mounts = mountEntries() ?? [];
  const itemLinks = <span>{items.map((x, i) => <span key={x.item}>{i > 0 && ", "}<EntityLink kind="item" id={x.item} name={x.name} /></span>)}</span>;
  return (
    <CollectiblePage
      list="/database/mounts" path={path} name={mount.name} kind="Mount" id={mount.id}
      icon={icon} confirmed={confirmed}
      meta={[mount.ridingSkill ? `riding skill ${mount.ridingSkill}` : null, items.length ? <span key="items">taught by {itemLinks}</span> : null]}
      // Items that could not be read may still teach it: the full page says so in its facts.
      short={!itemsUnread && isShortPage([items.length, mount.ridingSkill, confirmed]) && {
        needs: [
          items.length ? "Who sells or drops it, and for how much." : "How to get it, and the item that teaches it.",
          ...(confirmed === false ? ["Three installs with it in their mount collection, to confirm it."] : []),
        ],
        more: { heading: "More mounts", links: neighbours(mounts, (m) => m.id === mount.id).map((m) => ({ href: mountHref(m.id, m.name), name: m.name })), all: { href: "/database/mounts", name: "All mounts" } },
      }}
      box={mount.ridingSkill ? <p>Requires Riding ({mount.ridingSkill})</p> : null}
      facts={[
        { label: "Player reports", value: confirmed === null ? "Unrecorded" : confirmed ? "3 of 3 installs agree" : "None yet" },
        { label: "Taught by", value: <EntityLink kind="spell" id={mount.spellId} name={spellNames?.names.get(mount.spellId)} icon={icon} /> },
        ...(items.length ? [{ label: items.length === 1 ? "Item" : "Items", value: itemLinks }] : itemsUnread ? [{ label: "Item", value: "Could not be read just now" }] : []),
        { label: "Riding skill", value: mount.ridingSkill ?? "None in the files", numeric: Boolean(mount.ridingSkill) },
        { label: "Track this", value: <Link href="/tools/collections?view=mounts" className={LINK}>Collections tool</Link> },
        { label: "Build", value: mountsBuild() ?? "Unrecorded", numeric: true },
      ]}
      summary={summary}
    />
  );
}
