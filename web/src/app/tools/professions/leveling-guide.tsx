"use client";

import Link from "@/components/Link";
import GameIcon from "@/components/game/GameIcon";
import { Fragment, useDeferredValue, useEffect, useMemo, useState, type ReactNode } from "react";
import { Card, CopyButton, Input } from "@/components/ui";
import Coins, { MoneyText } from "@/components/ui/Coins";
import type { ProfessionGuideRecipe, ProfessionRankStop } from "@/lib/profession-guide-data";
import {
  FEW_LISTED, guideBuyPrice, listRecipe, needsStanding, openListing, openRecipeItem, priceGuideRecipe, recipeItemIds, requestedGuideItems, restrictedRecipeItem,
  type GuideDisenchants, type ListedRecipe, type RecipeListing, type VendorPrices,
} from "@/lib/profession-guide-prices";
import { findRecipeHints, planGuideShopping, planGuideWithShopping } from "@/lib/profession-guide-shopping";
import type { GuideMode, GuideStep } from "@kb/profession-guide";
import { needsPatternConfirmation, nextProfessionTarget, planProfessionLeveling, type LevelingOffer, type LevelingPlan, type LevelingQuote } from "@kb/profession-leveling";
import { GuideMarketControls, useGuideMarket } from "./leveling-guide-market";
import { STACKED_SELECT_CLASS } from "./controls";
import { realmSlugOf } from "@/lib/crafting-profit";
import { moneyLabel } from "@/lib/money-input";
import type { FullPriceRow } from "@kb/market";
import { realmLabel } from "@/lib/realms";
import ProfessionItemLink from "./item-link";
import styles from "./leveling-guide.module.css";

const MODES = {
  materials: "Material cost",
  vendor: "After vendor resale",
  auction: "After auction resale",
  disenchant: "After disenchanting",
} satisfies Record<GuideMode, string>;
const SOURCES = {
  starter: "Starter",
  trainer: "Trainer",
  quest: "Quest",
  "teaching-item": "Recipe item",
  observed: "Observed",
} satisfies Record<ProfessionGuideRecipe["source"]["kind"], string>;
const count = (value: number) => value.toLocaleString("en-US", { maximumFractionDigits: 1 });
const EMPTY_MAP = new Map<number, number>();
const EMPTY_VENDOR: VendorPrices = {};
const EMPTY_DISENCHANTS: GuideDisenchants = {};
const NO_RANK_STOPS: readonly ProfessionRankStop[] = [];
const NO_RECIPES: readonly ProfessionGuideRecipe[] = [];
const NO_QUOTES: ReadonlyMap<number, FullPriceRow> = new Map();
const MIN_SKILL = 1;
const MAX_SKILL = 300;
const skillPercent = (skill: number) => (skill - MIN_SKILL) / (MAX_SKILL - MIN_SKILL) * 100;

type Items = Readonly<Record<number, { name: string; icon?: string }>>;
const STANDINGS = ["Hated", "Hostile", "Unfriendly", "Neutral", "Friendly", "Honored", "Revered", "Exalted"];
const FACTIONS: Readonly<Record<number, string>> = {
  529: "Argent Dawn", 92: "Gelkis Clan Centaur", 93: "Magram Clan Centaur", 2586: "Azeroth Commerce Authority", 2587: "Durotar Supply and Logistics",
};

const SPECIALIZATIONS: Readonly<Record<number, string>> = {
  9787: "Weaponsmith", 9788: "Armorsmith", 17039: "Master Swordsmith", 17040: "Master Hammersmith", 17041: "Master Axesmith",
  10656: "Dragonscale Leatherworking", 10658: "Elemental Leatherworking", 10660: "Tribal Leatherworking",
  20219: "Gnomish Engineering", 20222: "Goblin Engineering",
};

const standingTerms = ({ standing, factionId }: { standing: number; factionId: number }) =>
  `${STANDINGS[standing - 1]} with ${FACTIONS[factionId] ?? `faction ${factionId}`}`;

function offerTerms(offer: LevelingOffer, items: Items): string {
  const rep = offer.reputation;
  return [
    ...(rep ? [standingTerms(rep)] : []),
    ...(offer.items ?? []).map(row => `${row.count} × ${items[row.itemId]?.name ?? (row.itemId === 254432 ? "Carved Centaur Totem" : `Item ${row.itemId}`)}`),
    ...(offer.currencies ?? []).map(row => `${row.count} ${row.currencyId === 3402 ? "Merchant’s Favor" : `currency ${row.currencyId}`}`),
    ...(offer.copper === undefined ? [] : [moneyLabel(offer.copper)]),
  ].join(" + ");
}

export type GuideCharacter = {
  name: string; skill: number; cap: number; level: number; asOf: string;
  standings: Record<number, number>;
  completedQuests: number[];
};
type Props = {
  profession: string;
  recipes: readonly ProfessionGuideRecipe[];
  /** Recipes known only from an item players can sell. They matter once a realm has a price for that item. */
  auctionRecipes?: readonly ProfessionGuideRecipe[];
  items: Items;
  recipeIcons?: Readonly<Record<number, string>>;
  from: number;
  to: number;
  initialMode?: GuideMode;
  initialRealm?: string;
  initialHouse?: string;
  initialModeled?: boolean;
  factionIcons?: Readonly<Record<string, string>>;
  vendor?: VendorPrices;
  vendorNpcs?: Readonly<Record<number, number[]>>;
  disenchants?: GuideDisenchants;
  rankStops?: readonly ProfessionRankStop[];
  contextFields?: readonly [string, string][];
  character?: GuideCharacter;
};

function GuideItem({ items, id, count, fallback = `Item ${id}` }: { items: Items; id: number; count?: number; fallback?: string }) {
  return <ProfessionItemLink id={id} name={items[id]?.name ?? fallback} icon={items[id]?.icon} count={count} />;
}

const priceAge = (days: number) => days <= 0 ? "price from today" : `price ${days} ${days === 1 ? "day" : "days"} old`;

function Listing({ listing: { itemId, copper, listed, ageDays }, name, items }: { listing: RecipeListing; name: string; items: Items }) {
  return <><GuideItem id={itemId} items={items} fallback={`Recipe for ${name}`} /> · <Coins copper={copper} />
    {" · "}{listed <= FEW_LISTED ? `few listed (${listed})` : `${count(listed)} listed`} · {priceAge(ageDays)}</>;
}

function hasRankSource(stop: ProfessionRankStop) {
  return !!stop.source && (stop.source.kind !== "trainer" || stop.source.npcIds.length > 0);
}

function RankStop({ stop, items, during }: { stop: ProfessionRankStop; items: Items; during?: boolean }) {
  const { source } = stop;
  return <div className="space-y-1 text-cell text-fg-2">
    <p>{during ? "During this step, at skill " : "At skill "}<strong className="font-mono text-fg">{stop.cap}</strong>, learn{" "}
    <Link prefetch={false} className="underline underline-offset-4" href={`/database/spells/${stop.nextSpellId}`}>{stop.nextRank}</Link>
    {stop.nextCap && ` (cap ${stop.nextCap})`}.</p>
    <GuideDetails label="Training details">
      {source?.kind === "trainer" && source.npcIds.length > 0 && <p>From {source.npcIds.slice(0, 3).map((id, index) => <span key={id}>
        {index > 0 && ", "}<Link prefetch={false} className="underline" href={`/database/npcs/${id}`}>trainer {id}</Link>
      </span>)} at skill {source.minimumSkill}{source.minimumLevel ? ` and character level ${source.minimumLevel}` : ""}.</p>}
      {source?.kind === "book" && <p>Use <GuideItem id={source.itemId} items={items} fallback={`training book ${source.itemId}`} />
        {" "}at skill {source.minimumSkill}{source.minimumLevel ? ` and character level ${source.minimumLevel}` : ""}.</p>}
      {source?.kind === "quest" && <p>Complete {source.questIds.map((id, index) => <span key={id}>
        {index > 0 && " or "}<Link prefetch={false} className="underline" href={`/database/quests/${id}`}>quest {id}</Link>
      </span>)}{source.minimumLevel > 0 && ` at character level ${source.minimumLevel}+`}.
        {source.requirements.length > 0 && " Known quest materials are included in the shopping list."}
      </p>}
      {!hasRankSource(stop) && <p>Everloot has no verified training source for this rank yet.</p>}
    </GuideDetails>
  </div>;
}

function RankAction({ stop, items, profession }: { stop: ProfessionRankStop; items: Items; profession: string }) {
  const { source, nextRank, nextCap } = stop;
  if (!source || !hasRankSource(stop)) return <>Confirm how to unlock {nextRank}. Everloot has no verified training source for this rank yet.</>;
  const requirements = <>
    {source.minimumLevel ? ` · Character level ${source.minimumLevel}+` : ""}
    {nextCap ? ` · Raises your cap to ${nextCap}` : ""}
  </>;
  if (source.kind === "quest") {
    return <>Complete {profession === "Cooking" && source.questIds.includes(6610)
      ? <Link href="#training" className="underline underline-offset-4">Clamlette Surprise</Link>
      : source.questIds.map((id, index) => <Fragment key={id}>{index > 0 && " or "}<Link prefetch={false} className="underline underline-offset-4" href={`/database/quests/${id}`}>quest {id}</Link></Fragment>)}
      {requirements}
      {source.requirements.length > 0 && <p className="mt-1 text-meta text-fg-2">Quest turn-in: {source.requirements.map(({ itemId, count }, index) => <Fragment key={itemId}>
        {index > 0 && ", "}<GuideItem id={itemId} items={items} count={count} />
      </Fragment>)}</p>}
    </>;
  }
  if (source.kind === "book") return <>Use <GuideItem id={source.itemId} items={items} fallback={`${nextRank} training book`} />{requirements}</>;
  return <>Train {nextRank} at a profession trainer{requirements}
    {source.npcIds.length > 0 && <p className="mt-1 text-meta text-fg-2">{source.npcIds.slice(0, 3).map((id, index) => <Fragment key={id}>
      {index > 0 && ", "}<Link prefetch={false} className="underline underline-offset-4" href={`/database/npcs/${id}`}>Trainer {id}</Link>
    </Fragment>)}</p>}
  </>;
}

const BLOCKER_REASON: Record<NonNullable<LevelingPlan["firstBlocker"]>["reason"], string> = {
  source: "Everloot has no verified source for the next unlock.",
  level: "Your character needs a higher level for the next unlock.",
  prerequisite: "The next unlock has an outstanding quest or other requirement.",
  skill: "The next recipe or rank requires a higher profession skill.",
  recipe: "Everloot has no usable recipe at this skill.",
  capture: "The next recipe needs to be confirmed as learned.",
  unsupported: "The available data does not support the next step.",
};

function StepSource({ recipe, items }: { recipe: ProfessionGuideRecipe; items: Items }) {
  const { source } = recipe;
  if (source.kind === "starter") return <span>Available after learning the profession.</span>;
  if (source.kind === "quest") return <span>Complete {source.questIds.map((id, i) => <span key={id}>
    {i > 0 && " or "}<Link prefetch={false} className="underline underline-offset-4" href={`/database/quests/${id}`}>quest {id}</Link>
  </span>)}{source.minimumLevel > 0 && ` · character level ${source.minimumLevel}+`}</span>;
  if (source.kind === "trainer") return source.npcIds.length > 0
    ? <span>Learn from {source.npcIds.slice(0, 5).map((id, i) => <span key={id}>{i > 0 && ", "}<Link prefetch={false} className="underline underline-offset-4" href={`/database/npcs/${id}`}>trainer {id}</Link></span>)}{source.npcIds.length > 5 && ` and ${source.npcIds.length - 5} more`}
      {source.minimumLevel ? ` · character level ${source.minimumLevel}+` : ""}
      {source.questIds?.map(id => <span key={id}> · <Link prefetch={false} className="underline underline-offset-4" href={`/database/quests/${id}`}>Rank quest {id}</Link></span>)}
      {source.provider === "efficient-games" && <span> · Efficient Games{source.build ? ` (${source.build})` : ""}</span>}
      {source.referenceUrl && <span> · <a className="underline underline-offset-4" href={source.referenceUrl}>Source</a></span>}
    </span>
    : <span>Train this recipe with a profession trainer.</span>;
  return source.teachingItemIds.length > 0
    ? <span>{source.kind === "teaching-item" ? "Learn from" : "Possible teaching item"} {source.teachingItemIds.map((id, i) => <Fragment key={id}>{i > 0 && ", "}<GuideItem id={id} items={items} /></Fragment>)}</span>
    : <span>Check your spellbook. The learning source is unrecorded.</span>;
}

function GuideDetails({ label, source, children }: { label: string; source?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return <details onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="w-fit cursor-pointer py-1 text-cell text-fg-2">
      {label}{source && <span className="ml-2 text-meta">· {source}</span>}
    </summary>
    {open && <div className="mt-2 space-y-2">{children}</div>}
  </details>;
}

type StepGroup = Pick<GuideStep, "fromSkill" | "toSkill" | "plannedCrafts" | "expectedCopper"> & {
  kind: "step";
  phases: [GuideStep, ...GuideStep[]];
};
type RouteRow = StepGroup | { kind: "gap"; fromSkill: number; toSkill: number };

function routeRows(steps: readonly GuideStep[], gaps: readonly { fromSkill: number; toSkill: number }[], rankStops: readonly ProfessionRankStop[]): RouteRow[] {
  const caps = new Set(rankStops.map(stop => stop.cap));
  const rows: RouteRow[] = [];
  const ordered = [...steps.map(row => ({ kind: "step" as const, row })), ...gaps.map(row => ({ kind: "gap" as const, row }))]
    .sort((a, b) => a.row.fromSkill - b.row.fromSkill);
  for (const { kind, row } of ordered) {
    if (kind === "gap") {
      rows.push({ ...row, kind: "gap" });
      continue;
    }
    const previous = rows.at(-1);
    if (previous?.kind === "step" && previous.toSkill === row.fromSkill
        && previous.phases[0].recipeId === row.recipeId && !caps.has(row.fromSkill)) {
      previous.toSkill = row.toSkill;
      previous.plannedCrafts += row.plannedCrafts;
      previous.expectedCopper = previous.expectedCopper === null || row.expectedCopper === null
        ? null : previous.expectedCopper + row.expectedCopper;
      previous.phases.push(row);
    } else {
      rows.push({ kind: "step", fromSkill: row.fromSkill, toSkill: row.toSkill, plannedCrafts: row.plannedCrafts,
        expectedCopper: row.expectedCopper, phases: [row] });
    }
  }
  return rows;
}

type StepProps = { group: StepGroup; recipe?: ListedRecipe; items: Items; exclude: () => void };

function PhaseDetails({ step }: { step: GuideStep }) {
  return <>
    {step.probabilistic && <p>Average {count(step.expectedCrafts)} crafts. Actual skill gains vary.</p>}
    {step.evidence === "modeled" && <p>Estimated skill-up chance.</p>}
    {step.alternatives.length > 0 && <>
      <p>Other recipes for this range</p>
      <ul className="ml-4 list-disc">
        {step.alternatives.map(option => <li key={option.recipeId}>
          {option.plannedCrafts} × {option.recipeName}
          {option.expectedCopper !== null && <> · <Coins copper={option.expectedCopper} /></>}
          {option.probabilistic && " · estimated crafts"}
        </li>)}
      </ul>
    </>}
  </>;
}

function StepDetails({ group, recipe, items, exclude }: StepProps) {
  const [step] = group.phases;
  const output = recipe?.output;
  const outputQuantity = output?.minimum != null && output.maximum != null
    ? output.minimum === output.maximum ? String(output.minimum) : `${output.minimum}–${output.maximum}`
    : null;
  return <div className="space-y-2 text-meta text-fg-2">
      {recipe && <p className="text-meta text-fg-2"><StepSource recipe={recipe} items={items} />
        {step.trainingCopper !== undefined && <> · {recipe.auction ? "Recipe" : "Training"} {step.trainingCopper === null ? "price unrecorded" : <Coins copper={step.trainingCopper} />}</>}
      </p>}
      {output && <p>Produces {outputQuantity && `${outputQuantity} × `}<GuideItem id={output.itemId} items={items} />{outputQuantity && " per craft"}.</p>}
      {Boolean(recipe?.reagents.length) && <p>Materials per craft {recipe?.reagents.map(({ itemId, count }, index) =>
        <Fragment key={itemId}>{index > 0 && ", "}<GuideItem id={itemId} count={count} items={items} /></Fragment>)}</p>}
      {recipe?.focusId && <p className="text-meta text-fg-2">Requires a crafting station. Check the recipe before traveling.</p>}
      {Boolean(recipe?.toolIds?.length || recipe?.toolCategoryIds?.length) && <p className="text-meta text-fg-2">Requires a crafting tool. {recipe?.toolIds?.map((id, index) =>
        <Fragment key={id}>{index > 0 && ", "}<GuideItem id={id} items={items} fallback={`Tool ${id}`} /></Fragment>)}</p>}
      {Boolean(recipe?.unlockReagents?.length) && <p className="text-meta text-fg-2">One-time unlock materials: {recipe?.unlockReagents?.map(({ itemId, count }, index) =>
        <Fragment key={itemId}>{index > 0 && ", "}<GuideItem id={itemId} count={count} items={items} /></Fragment>)}</p>}
      {group.phases.length === 1 ? <PhaseDetails step={step} /> : <ul className="space-y-2">
        {group.phases.map(phase => <li key={phase.fromSkill} className="border-l border-line pl-2">
          <p className="font-medium text-fg">Skill {phase.fromSkill}–{phase.toSkill} · {phase.plannedCrafts} {phase.plannedCrafts === 1 ? "craft" : "crafts"}</p>
          <PhaseDetails step={phase} />
        </li>)}
      </ul>}
      {!recipe?.auction && group.phases.some(phase => phase.alternatives.length > 0) &&
        <button type="button" className="btn mt-2" onClick={exclude}>Skip {step.recipeName} and replan</button>
      }
  </div>;
}

function StepRow({ stops, icon, firstUse, ...props }: StepProps & { stops: readonly ProfessionRankStop[]; icon?: string; firstUse: boolean }) {
  const { group, recipe, items } = props;
  const [step] = group.phases;
  const outputId = recipe?.output?.itemId;
  const output = outputId ? items[outputId] : undefined;
  return <li className="grid min-w-0 grid-cols-[3.5rem_minmax(0,1fr)] items-start gap-x-2 gap-y-1 border-b border-line py-2 last:border-b-0 sm:grid-cols-[4.75rem_minmax(0,1fr)_auto] sm:gap-x-3">
    <span className="font-mono text-cell tabular-nums text-fg-2">{group.fromSkill}–{group.toSkill}</span>
    <div className="flex min-w-0 items-start gap-2">
      {outputId && output?.icon ? <Link className="shrink-0 rounded-sm" href={`/database/items/${outputId}`}
        aria-label={output.name} data-item-preview={output.name}><GameIcon src={output.icon} size={28} /></Link>
        : icon && <GameIcon src={icon} size={28} />}
      <div className="min-w-0 break-words">
        <p className="font-medium text-fg"><span className="whitespace-nowrap font-mono text-cell tabular-nums text-fg-2">{group.plannedCrafts} ×</span> <Link className="underline decoration-edge underline-offset-4 hover:decoration-fg" href={`/database/spells/${step.recipeId}`}>{step.recipeName}</Link></p>
        {firstUse && recipe?.auction && <div className="my-1 space-y-1 text-cell text-fg-2">
          <p><span className="font-medium text-fg">Buy this recipe at the auction house</span>{" "}
            <Listing listing={recipe.auction} name={recipe.name} items={items} /></p>
          <button type="button" className="btn" onClick={props.exclude} aria-label={`Plan without this recipe: ${recipe.name}`}>Plan without this recipe</button>
        </div>}
        <GuideDetails label="Recipe details" source={recipe && SOURCES[recipe.source.kind]}><StepDetails {...props} /></GuideDetails>
        {stops.map(stop => <RankStop key={stop.cap} stop={stop} items={props.items} during />)}
      </div>
    </div>
    {group.expectedCopper !== null && <span className="col-start-2 font-mono text-cell tabular-nums text-fg-2 sm:col-start-auto sm:text-right"><Coins copper={group.expectedCopper} /></span>}
  </li>;
}

export default function LevelingGuide({
  profession, recipes, auctionRecipes = NO_RECIPES, items, recipeIcons, from, to, initialMode = "materials", initialRealm = "", initialHouse = "", initialModeled = true,
  vendor = EMPTY_VENDOR, vendorNpcs = {}, disenchants = EMPTY_DISENCHANTS, rankStops = NO_RANK_STOPS, contextFields, factionIcons, character,
}: Props) {
  const [inputs, setInputs] = useState({ from: String(from), to: String(to) });
  const [validRange, setValidRange] = useState({ fromSkill: from, toSkill: to });
  const range = useDeferredValue(validRange);
  const [mode, setMode] = useState<GuideMode>(initialMode);
  const [modeled, setModeled] = useState(initialModeled);
  const [makeIfCheaper, setMakeIfCheaper] = useState(false);
  const [excluded, setExcluded] = useState<number[]>([]);
  const [cap, setCap] = useState(character ? String(character.cap) : "");
  const [level, setLevel] = useState(character ? String(character.level) : "");
  const [learned, setLearned] = useState<number[]>([]);
  const [selectedRecipe, setSelectedRecipe] = useState("");
  const [selectedMaterial, setSelectedMaterial] = useState("");
  const [ownedQuantity, setOwnedQuantity] = useState("0");
  const [owned, setOwned] = useState<Record<number, number>>({});
  const personalInputs = Boolean(character || cap || level || learned.length || Object.keys(owned).length);
  const validInput = (start: number, end: number) => Number.isInteger(start) && Number.isInteger(end) && start >= MIN_SKILL && end <= MAX_SKILL
    && (character ? start <= end : start < end);
  const invalidDraft = !validInput(Number(inputs.from), Number(inputs.to));
  const rankRequirements = useMemo(() => rankStops.flatMap(stop =>
    stop.cap >= range.fromSkill && stop.cap < range.toSkill && stop.source?.kind === "quest"
      ? [{ beforeSkill: stop.cap, reagents: stop.source.requirements }] : []), [rankStops, range]);
  const ids = useMemo(() => [...new Set([
    ...requestedGuideItems(recipes, disenchants),
    ...(personalInputs ? recipes.flatMap(recipe => recipe.source.kind === "teaching-item"
      ? [...recipe.source.teachingItemIds, ...(recipe.source.offers ?? []).flatMap(offer => (offer.items ?? []).map(row => row.itemId))] : [])
      : []),
    ...rankStops.flatMap(stop => stop.source?.kind === "quest" ? stop.source.requirements.map(row => row.itemId)
      : stop.source?.kind === "book" ? [stop.source.itemId] : []),
  ])].sort((a, b) => a - b), [recipes, disenchants, rankStops, personalInputs]);
  const laterIds = useMemo(() => {
    const known = new Set(ids);
    return [...new Set([...requestedGuideItems(auctionRecipes, EMPTY_DISENCHANTS), ...recipeItemIds([...recipes, ...auctionRecipes])])]
      .filter(id => !known.has(id)).sort((a, b) => a - b);
  }, [ids, recipes, auctionRecipes]);
  const market = useGuideMarket(ids, { realm: initialRealm, house: initialHouse }, laterIds);
  // The realm choice opens above the guide when nothing names a market yet, and then stays there for this visit, so
  // the controls never move while they are in use. With a market already chosen it waits in "Prices & options".
  const [choiceOnTop, setChoiceOnTop] = useState(initialRealm ? undefined : true);
  if (choiceOnTop === undefined && market.markets) setChoiceOnTop(!market.house && Object.keys(market.markets).length > 0);
  const noMarkets = market.markets === null || (market.markets && !Object.keys(market.markets).length);
  const marketControls = <GuideMarketControls state={market} factionIcons={factionIcons} />;
  const marketValues = useMemo(() => market.market
    ? new Map([...market.market.quotes].map(([id, row]) => [id, row[2]]))
    : EMPTY_MAP, [market.market]);
  const resaleValues = useMemo(() => market.market
    ? new Map([...market.market.quotes].flatMap(([id, row]) => typeof row[1] === "number" && Number.isFinite(row[1]) && row[1] >= 0 ? [[id, row[1]] as const] : []))
    : EMPTY_MAP, [market.market]);
  const quotes = market.market?.quotes ?? NO_QUOTES;
  const recipesPriced = market.market !== undefined && market.market.recipes !== "loading";
  const standings = character?.standings;
  // Without prices for the recipes on sale the guide stays as it is without a realm.
  const candidates = useMemo<readonly ListedRecipe[]>(() => recipesPriced
    ? [...recipes, ...auctionRecipes].map(recipe => listRecipe(recipe, quotes, standings)) : recipes,
  [recipesPriced, recipes, auctionRecipes, quotes, standings]);
  const byId = useMemo(() => new Map<number, ListedRecipe>([...auctionRecipes, ...candidates].map(recipe => [recipe.id, recipe])), [auctionRecipes, candidates]);
  const pricedRecipes = useMemo(() => personalInputs ? [] : candidates.map(recipe => ({
    ...recipe,
    windows: modeled ? recipe.windows : recipe.windows.filter(window => window.evidence !== "modeled"),
    prices: priceGuideRecipe(recipe, { buy: marketValues, resale: resaleValues }, vendor, market.house, recipe.output ? disenchants[recipe.output.itemId] : undefined),
  })), [personalInputs, candidates, modeled, marketValues, resaleValues, market.house, vendor, disenchants]);
  const { route: plan, shopping, shoppingThrough, search } = useMemo(() => {
    const usable = pricedRecipes.filter(recipe => recipe.auction || !needsPatternConfirmation(recipe));
    const buy = (id: number) => guideBuyPrice(id, marketValues, vendor);
    const query = { fromSkill: Math.min(range.fromSkill, Math.max(2, range.toSkill) - 1), toSkill: Math.max(2, range.toSkill),
      mode, excludedRecipeIds: excluded, rankCaps: rankStops.map(stop => stop.cap) };
    const optionalRecipeIds = new Set(usable.filter(recipe => recipe.auctionOnly).map(recipe => recipe.id));
    const result = planGuideWithShopping(usable, query, buy, { makeIfCheaper, rankRequirements, optionalRecipeIds });
    const search = { usable, query, buy, result };
    const stop = Math.min(result.route.gaps[0]?.fromSkill ?? range.toSkill,
      rankStops.find(rank => !hasRankSource(rank) && rank.cap >= range.fromSkill && rank.cap < range.toSkill)?.cap ?? range.toSkill);
    if (stop >= range.toSkill) return { ...result, shoppingThrough: range.toSkill, search };
    const steps = result.route.steps.filter(step => step.toSkill <= stop);
    const shoppingThrough = steps.at(-1)?.toSkill ?? range.fromSkill;
    return { route: result.route, shoppingThrough, search, shopping: planGuideShopping(steps, usable, buy,
      { makeIfCheaper, rankRequirements: rankRequirements.filter(rank => rank.beforeSkill < shoppingThrough) }) };
  }, [pricedRecipes, range, mode, excluded, marketValues, vendor, makeIfCheaper, rankRequirements, rankStops]);
  // "None listed" needs a complete answer from the market, so a failed or running read shows no hints.
  const recipesKnown = market.market?.recipes === "ready";
  const hints = useMemo(() => recipesKnown && !personalInputs ? findRecipeHints(search.usable,
    pricedRecipes.filter(recipe => !recipe.auction && needsPatternConfirmation(recipe) && openRecipeItem(recipe) !== undefined),
    search.query, search.buy, { makeIfCheaper, rankRequirements }, search.result) : [],
  [recipesKnown, personalInputs, search, pricedRecipes, makeIfCheaper, rankRequirements]);
  // Listed recipes outside the route that would close a gap. Totals can miss an unknown fee, so nothing here says the
  // route would cost more or less with them.
  const gapRecipes = useMemo(() => recipesKnown && !personalInputs && search.result.route.gaps.length > 0
    ? findRecipeHints(search.usable, search.usable.filter(recipe => recipe.auctionOnly), search.query, search.buy,
      { makeIfCheaper, rankRequirements }, search.result).filter(hint => hint.closedSkills > 0) : [],
  [recipesKnown, personalInputs, search, makeIfCheaper, rankRequirements]);
  const auctionBuys = (steps: readonly GuideStep[]) => [...new Set(steps.map(step => step.recipeId))].flatMap(id => {
    const recipe = byId.get(id);
    return recipe?.auction ? [{ id, name: recipe.name, ...recipe.auction }] : [];
  });
  const sumCopper = (rows: readonly { copper: number }[]) => rows.reduce((sum, row) => sum + row.copper, 0);
  const routeRecipes = auctionBuys(plan.steps);
  const routeRecipeCopper = sumCopper(routeRecipes);
  const trainingCopper = plan.knownTrainingCopper - routeRecipeCopper;
  const recipesToBuy = auctionBuys(plan.steps.filter(step => step.toSkill <= shoppingThrough));
  const recipesToBuyCopper = sumCopper(recipesToBuy);
  const recipeItemName = (row: { itemId: number; name: string }) => items[row.itemId]?.name ?? `Recipe for ${row.name}`;
  const materials = shopping.purchases.map(row => {
    const quote = market.market?.quotes.get(row.itemId);
    const unit = row.unitCopper;
    const source = unit === null ? null : vendor[row.itemId] === unit ? "vendor" : quote ? `${quote[5]}${quote[8] > 2 ? ", stale" : ""}` : null;
    return { ...row, name: items[row.itemId]?.name ?? `Item ${row.itemId}`, unit, source };
  });
  const shoppingLine = (row: typeof materials[number]) => `${row.count} × ${row.name}${row.unit === null ? "" : ` · ${moneyLabel(row.count * row.unit)} (${row.source})`}`;
  const shoppingText = [
    `${profession}, skill ${range.fromSkill}–${shoppingThrough}`,
    ...(market.market ? [`${realmLabel(market.realm)}, ${market.house} · Everloot listing estimates`] : []),
    ...(plan.probabilistic ? ["Estimated crafts based on average skill gains. Update your skill and recalculate as you go."] : []),
    ...plan.gaps.map(gap => `Recipe evidence missing for ${gap.fromSkill}–${gap.toSkill}`),
    ...recipesToBuy.map(row => `1 × ${recipeItemName(row)} · ${moneyLabel(row.copper)} (${row.day})`),
    ...materials.map(shoppingLine),
    ...shopping.crafts.map(craft => `Make ${craft.crafts} × ${craft.recipeName} before skill ${craft.beforeSkill}`),
  ].join("\n");
  function changeSkill(field: "from" | "to", value: string) {
    const next = { ...inputs, [field]: value };
    setInputs(next);
    const fromSkill = Number(next.from);
    const toSkill = Number(next.to);
    if (validInput(fromSkill, toSkill)) setValidRange({ fromSkill, toSkill });
  }

  function moveHandle(field: "from" | "to", value: number) {
    const gap = character ? 0 : 1;
    const fromSkill = field === "from" ? Math.min(value, validRange.toSkill - gap) : validRange.fromSkill;
    const toSkill = field === "to" ? Math.max(value, validRange.fromSkill + gap) : validRange.toSkill;
    setInputs({ from: String(fromSkill), to: String(toSkill) });
    setValidRange({ fromSkill, toSkill });
  }

  useEffect(() => {
    const url = new URL(window.location.href);
    if (range.fromSkill !== from || range.toSkill !== to || url.searchParams.has("from") || url.searchParams.has("to")) {
      url.searchParams.set("from", String(range.fromSkill));
      url.searchParams.set("to", String(range.toSkill));
    }
    if (mode !== "materials") url.searchParams.set("mode", mode);
    else url.searchParams.delete("mode");
    if (market.markets) {
      if (market.realm) url.searchParams.set("realm", realmSlugOf(market.realm));
      else url.searchParams.delete("realm");
      if (market.faction) url.searchParams.set("house", market.faction.toLowerCase());
      else url.searchParams.delete("house");
      url.searchParams.delete("faction");
    }
    if (modeled) url.searchParams.delete("estimate");
    else url.searchParams.set("estimate", "0");
    if (url.href !== window.location.href) window.history.replaceState(null, "", url.href);
  }, [range, from, to, mode, market.markets, market.realm, market.faction, modeled]);

  const pricedSteps = plan.steps.filter(step => step.expectedCopper !== null).length;
  const trainingStops = rankStops.filter(stop => stop.cap >= range.fromSkill && stop.cap < range.toSkill);
  const skillSpan = validRange.toSkill - validRange.fromSkill;
  const rows = routeRows(plan.steps, plan.gaps, trainingStops);
  const materialIds = ids.filter(id => items[id]);
  const selectedId = Number(selectedMaterial || materialIds[0]);
  const knowable = [...candidates, ...(recipesPriced ? [] : auctionRecipes.filter(recipe => learned.includes(recipe.id)))];
  const selectedRecipeId = Number(selectedRecipe || recipes[0]?.id);
  const capFor = (skill: number) => Number(cap || rankStops.find(stop => stop.cap >= skill)?.cap || MAX_SKILL);
  const trainedCap = capFor(range.fromSkill);
  const currentDraft = Number(inputs.from);
  const milestone = nextProfessionTarget(currentDraft, capFor(currentDraft), rankStops);
  const personal = useMemo(() => {
    if (!personalInputs) return null;
    const prices: Record<number, LevelingQuote> = {};
    for (const id of [...ids, ...laterIds]) {
      const unit = marketValues.get(id);
      prices[id] = { unit: unit ?? undefined, vendor: vendor[id] };
    }
    const plannable: ListedRecipe[] = [...candidates, ...(recipesPriced ? [] : auctionRecipes.filter(recipe => learned.includes(recipe.id)))];
    // Only a listing the steps can show may count: current, usable by this character, and lower than the vendor.
    const shown = new Set(plannable.map(recipe => recipe.auction?.itemId));
    for (const id of recipeItemIds(plannable)) if (prices[id] && !shown.has(id)) prices[id].unit = undefined;
    const completed = new Set(character?.completedQuests);
    const eligible = (source: { kind: string; questIds?: readonly number[] } | undefined) =>
      source?.kind === "trainer" && source.questIds?.some(id => completed.has(id));
    const eligibility = Object.fromEntries([
      ...plannable.filter(recipe => eligible(recipe.source)).map(recipe => [recipe.id, true]),
      ...rankStops.filter(stop => eligible(stop.source)).map(stop => [stop.nextSpellId, true]),
    ]);
    return planProfessionLeveling({
      fromSkill: range.fromSkill, targetSkill: range.toSkill, trainedCap,
      characterLevel: level ? Number(level) : undefined, allowModeled: modeled,
      bags: Object.keys(owned).length > 0 ? owned : undefined,
      standings: character?.standings, eligibility,
      assumeRequirements: !character,
      learned: Object.fromEntries([...recipes.filter(recipe => recipe.source.kind === "starter").map(recipe => recipe.id), ...learned].map(id => [id, true])),
      prices, rankStops,
      recipes: plannable.filter(recipe => !excluded.includes(recipe.id)).map(recipe => ({
        ...recipe,
        ...(recipe.auction ? { trainingCopper: recipe.vendorCopper ?? null, source: { ...recipe.source, auctionItemId: recipe.auction.itemId } } : {}),
        acquisitionSkill: recipe.windows.length ? Math.min(...recipe.windows.map(window => window.fromSkill)) : 1,
      })),
    });
  }, [level, learned, owned, ids, laterIds, marketValues, vendor, range, trainedCap, modeled, rankStops, recipes, auctionRecipes, candidates, recipesPriced, excluded, character, personalInputs]);
  const first = personal?.steps[0];
  const blocker = personal?.firstBlocker;
  const startingRank = personal
    ? rankStops.find(stop => stop.nextSpellId === (first?.kind === "trainRank" ? first.id : !first ? blocker?.id : undefined))
    : trainingStops.find(stop => stop.cap === range.fromSkill);
  const startingCraft = !personal && rows[0]?.kind === "step" ? rows[0].phases[0] : undefined;
  const learning = first?.kind === "learnRecipe" ? byId.get(first.id) : undefined;
  const firstRecipe = first?.kind === "craft" ? byId.get(first.id) : undefined;
  const firstNeeds = firstRecipe?.reagents.flatMap(({ itemId, count }) =>
    owned[itemId] !== undefined && owned[itemId] < count ? [`${count - owned[itemId]} × ${items[itemId]?.name ?? `Item ${itemId}`}`] : []) ?? [];
  const nextStep = startingRank ? <>
    {blocker?.reason === "level" && startingRank.source?.minimumLevel && <p className="mb-1 font-medium">Reach character level {startingRank.source.minimumLevel} first.</p>}
    <RankAction stop={startingRank} items={items} profession={profession} />
  </>
    : first?.kind === "craft" ? firstNeeds.length > 0
      ? <>Get {firstNeeds.join(", ")} for your first {firstRecipe?.name ?? first.id} craft.</>
      : <>Craft {first.probabilistic ? "about " : ""}{first.crafts} × {firstRecipe?.name ?? first.id} to reach skill {first.toSkill}.</>
    : learning ? <>Learn {learning.name}. {first?.kind === "learnRecipe" && first.source.usedAuction && learning.auction
      ? <>Buy this recipe at the auction house: <Listing listing={learning.auction} name={learning.name} items={items} /></>
      : <StepSource recipe={learning} items={items} />}</>
    : startingCraft ? <>
      Craft {startingCraft.probabilistic ? "about " : ""}{startingCraft.plannedCrafts} × {startingCraft.recipeName} to reach skill {startingCraft.toSkill}.
      {byId.get(startingCraft.recipeId)?.auction ? <p className="mt-1 text-meta text-fg-2">Buy its recipe at the auction house first.</p>
        : byId.get(startingCraft.recipeId)?.source.kind !== "starter" && <p className="mt-1 text-meta text-fg-2">Check Recipe details if you need to learn it.</p>}
    </>
    : personal?.status === "invalid" ? "Enter a trained cap at or above your current skill."
    : range.fromSkill === range.toSkill ? "You’ve reached your target skill."
    : blocker ? BLOCKER_REASON[blocker.reason]
    : "Everloot has no usable recipe at this skill.";
  const planned = new Set(routeRecipes.map(row => row.id));
  const restrictedPatterns = candidates.flatMap(recipe => {
    if (recipe.source.kind !== "teaching-item" || planned.has(recipe.id) || learned.includes(recipe.id)
      || !recipe.windows.some(window => window.fromSkill < range.toSkill && window.toSkill > range.fromSkill)) return [];
    const unplanned = recipesPriced && !recipe.auction && needsPatternConfirmation(recipe);
    const restricted = unplanned ? restrictedRecipeItem(recipe, quotes, standings) : undefined;
    return recipe.source.offers?.length || restricted || (unplanned && needsStanding(recipe, standings)) ? [{ recipe, source: recipe.source, restricted }] : [];
  });
  return <section aria-labelledby="prof-path" className="space-y-4">
    <h2 id="prof-path" className="sr-only">{profession} leveling guide</h2>
    {choiceOnTop && <Card aria-labelledby="guide-market" className="space-y-2">
      <h3 id="guide-market" className="font-semibold text-fg">{market.house || noMarkets ? "Auction prices" : "Choose your realm and auction house to see prices"}</h3>
      {marketControls}
    </Card>}
    <Card padding="custom" className="px-3 pt-2 sm:px-4">
      <form method="get" onSubmit={event => event.preventDefault()} className="grid grid-cols-[3.75rem_minmax(0,1fr)_3.75rem] items-end gap-x-2 gap-y-1 pb-2 sm:grid-cols-[6rem_minmax(0,1fr)_6rem] sm:gap-x-4">
        {contextFields?.map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
        <label className="grid gap-1 text-meta text-fg-2">Current
          <Input className="w-full !px-1 text-center font-mono tabular-nums" aria-label="Current skill" name="from" type="number" min={MIN_SKILL} max={MAX_SKILL - 1} step={1} inputMode="numeric" value={inputs.from} onChange={event => changeSkill("from", event.target.value)} />
        </label>
        <label className="col-start-3 row-start-1 grid gap-1 text-meta text-fg-2">Target
          <Input className="w-full !px-1 text-center font-mono tabular-nums" aria-label="Target skill" name="to" type="number" min={MIN_SKILL + 1} max={MAX_SKILL} step={1} inputMode="numeric" value={inputs.to} onChange={event => changeSkill("to", event.target.value)} />
        </label>
        <div className="col-start-2 row-start-1 min-w-0">
          <div className={`${styles.range} ${skillSpan < 32 ? styles.close : skillSpan < 90 ? styles.narrow : ""}`}>
            <div aria-hidden="true" className={styles.rail}>
              <span className={styles.fill} style={{
                insetInlineStart: `${skillPercent(validRange.fromSkill)}%`,
                insetInlineEnd: `${100 - skillPercent(validRange.toSkill)}%`,
              }} />
            </div>
            <input aria-label="Current skill slider" className={styles.thumb}
              type="range" min={MIN_SKILL} max={MAX_SKILL} value={validRange.fromSkill}
              onChange={event => moveHandle("from", event.currentTarget.valueAsNumber)} />
            <input aria-label="Target skill slider" className={`${styles.thumb} ${styles.target}`}
              type="range" min={MIN_SKILL} max={MAX_SKILL} value={validRange.toSkill}
              onChange={event => moveHandle("to", event.currentTarget.valueAsNumber)} />
          </div>
        </div>
        {invalidDraft && <p role="status" className="col-span-full text-meta text-fg-2">Enter whole skills from 1 to 300, with the target above your current skill.</p>}
        {validInput(currentDraft, milestone) && milestone > currentDraft && milestone !== Number(inputs.to) && <button type="button"
          className="btn col-span-full w-fit !px-3" disabled={Number(inputs.from) !== validRange.fromSkill}
          onClick={() => changeSkill("to", String(milestone))}>Next rank milestone · {milestone}</button>}
      </form>
      <details className="border-t border-line">
        <summary className="min-h-11 cursor-pointer py-3 text-cell font-medium text-fg">
          Prices &amp; options {market.house && <span className="ml-2 text-meta font-normal text-fg-2">{market.house}</span>}
        </summary>
        <div className="space-y-3 pb-3">
          <div className="flex flex-wrap items-start gap-3">
            {!choiceOnTop && marketControls}
          {!personal && <label className="grid min-w-0 gap-1 text-cell text-fg-2">Pricing mode
              <select className={STACKED_SELECT_CLASS} value={mode} onChange={event => setMode(event.target.value as GuideMode)}>
                {Object.entries(MODES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </label>}
          </div>
          {recipes.some(recipe => recipe.windows.some(window => window.evidence === "modeled")) && <div>
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-cell text-fg">
              <input type="checkbox" checked={modeled} onChange={event => setModeled(event.target.checked)} aria-describedby="guide-estimate-note" />
              Include estimated yellow and green skill-ups
            </label>
            <p id="guide-estimate-note" className="text-meta text-fg-2">Chance falls from 100% at yellow to 0% at grey in the Classic model. This is an estimate for Forever.</p>
          </div>}
          {!personal && market.market && <label className="flex cursor-pointer items-center gap-2 text-cell text-fg">
            <input type="checkbox" checked={makeIfCheaper} onChange={event => setMakeIfCheaper(event.target.checked)} />
            Make cheaper intermediate materials
          </label>}
          {!personal && mode !== "materials" && <p className="text-meta text-fg-2">Net costs assume direct reagent purchases and resale or disenchanting of all output. The shopping list accounts for materials you keep. Recovery modes skip modeled chances under 10% and leave out recipes sold at the auction house.</p>}
        </div>
      </details>
    </Card>
    <Card aria-labelledby="profession-next-step" className="space-y-1">
      <h3 id="profession-next-step" className="text-lg font-semibold text-fg">Next step</h3>
      <div className="text-cell text-fg">{nextStep}</div>
    </Card>
    <Card>
      <details open={character ? true : undefined}>
        <summary className="cursor-pointer font-medium">{character ? `Plan for ${character.name}` : "Plan with your character's materials"}</summary>
        {character && <p className="mt-2 text-meta text-fg-2">
          Armory skill {character.skill} / {character.cap} · {character.asOf.slice(0, 10)}. Enter your current bags or mark learned recipes to refine this route.
        </p>}
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <label className="grid gap-1 text-cell">Trained skill cap
            <Input className="w-28" aria-label="Trained skill cap" type="number" min={range.fromSkill} max={MAX_SKILL}
              placeholder={String(trainedCap)} value={cap} onChange={event => setCap(event.target.value)} />
          </label>
          <label className="grid gap-1 text-cell">Character level
            <Input className="w-28" type="number" min={1} max={100} value={level} onChange={event => setLevel(event.target.value)} />
          </label>
          {materialIds.length > 0 && <>
            <label className="grid gap-1 text-cell">Material
              <select className={STACKED_SELECT_CLASS} value={selectedId} onChange={event => setSelectedMaterial(event.target.value)}>
                {materialIds.map(id => <option key={id} value={id}>{items[id]!.name}</option>)}
              </select>
            </label>
            <label className="grid gap-1 text-cell">Owned quantity
              <Input className="w-24" aria-label="Owned material quantity" type="number" min={0} max={99999}
                value={ownedQuantity} onChange={event => setOwnedQuantity(event.target.value)} />
            </label>
            <button className="btn" type="button" onClick={() => {
              const amount = Number(ownedQuantity);
              if (Number.isSafeInteger(amount) && amount >= 0 && amount <= 99999) setOwned(previous => ({ ...previous, [selectedId]: amount }));
            }}>Set owned quantity</button>
          </>}
          {recipes.length > 0 && <>
            <label className="grid gap-1 text-cell">Recipe you know
              <select className={STACKED_SELECT_CLASS} value={selectedRecipeId} onChange={event => setSelectedRecipe(event.target.value)}>
                {knowable.map(recipe => <option key={recipe.id} value={recipe.id}>{recipe.name}</option>)}
              </select>
            </label>
            <button className="btn" type="button" onClick={() => setLearned(previous =>
              previous.includes(selectedRecipeId) ? previous.filter(id => id !== selectedRecipeId) : [...previous, selectedRecipeId])}>
              {learned.includes(selectedRecipeId) ? "Remove learned recipe" : "Mark learned"}
            </button>
          </>}
        </div>
        {Object.entries(owned).some(([, qty]) => qty > 0) && <p className="mt-2 text-meta text-fg-2">
          Owned {Object.entries(owned).filter(([, qty]) => qty > 0).map(([id, qty]) => `${qty} × ${items[Number(id)]?.name ?? id}`).join(", ")}
        </p>}
        {personal && !character && <button type="button" className="btn mt-3" onClick={() => {
          setCap(""); setLevel(""); setLearned([]); setOwned({});
        }}>Use skill-only estimate</button>}
      </details>
    </Card>
    {personal && <Card>
      <section aria-label="Character leveling route" className="grid gap-3 sm:grid-cols-2">
          <div>
            <h3 className="font-medium">Character route</h3>
            {personal.status === "invalid" && <p className="text-meta text-fg-2">Enter a trained cap at or above your current skill.</p>}
            {personal.status === "complete" && personal.steps.length === 0 && <p className="text-meta text-fg-2">This character has reached the target skill.</p>}
            {blocker && <p className="text-meta text-fg-2">Route stops at skill {blocker.skill}. {BLOCKER_REASON[blocker.reason]}</p>}
            {excluded.length > 0 && <button type="button" className="btn" onClick={() => setExcluded([])}>Restore skipped recipes ({excluded.length})</button>}
            <ol className="space-y-1 text-cell">
              {personal.steps.map((step, index) => <li key={index}>
                {step.kind === "craft"
                  ? `${step.skill}–${step.toSkill} · Craft ${step.crafts} × ${byId.get(step.id)?.name ?? step.id}${step.probabilistic ? " (estimated)" : ""}`
                  : step.kind === "trainRank"
                    ? `${step.skill} · ${step.source.kind === "quest" ? "Complete the quest for" : step.source.kind === "book" ? "Use the book for" : "Train"} ${rankStops.find(stop => stop.nextSpellId === step.id)?.nextRank ?? step.id}`
                    : `${step.skill} · Learn ${byId.get(step.id)?.name ?? step.id}`}
                {step.kind !== "craft" && step.source.usedOffer && <p className="text-meta text-fg-2">
                  <MoneyText text={offerTerms(step.source.usedOffer, items)} /> · <Link prefetch={false} href={`/database/npcs/${step.source.usedOffer.npcId}`}>Vendor location</Link>
                </p>}
                {step.kind === "learnRecipe" && step.source.usedAuction && byId.get(step.id)?.auction && <p className="text-meta text-fg-2">
                  Buy this recipe at the auction house: <Listing listing={byId.get(step.id)!.auction!} name={byId.get(step.id)!.name} items={items} />{" "}
                  <button type="button" className="btn" onClick={() => setExcluded(previous => [...previous, step.id])}
                    aria-label={`Plan without this recipe: ${byId.get(step.id)!.name}`}>Plan without this recipe</button>
                </p>}
              </li>)}
            </ol>
          </div>
          <div>
            <h3 className="font-medium">Materials to buy</h3>
            {personal.cart.some(row => row.need > 0) && <CopyButton label="Copy character shopping list"
              text={personal.cart.filter(row => row.need > 0).map(row => `${row.need} × ${items[row.itemId]?.name ?? `Item ${row.itemId}`}`).join("\n")} />}
            <ul className="space-y-1 text-cell">
              {personal.cart.filter(row => row.need > 0).map(row => <li key={row.itemId}>
                <ProfessionItemLink id={row.itemId} name={items[row.itemId]?.name ?? `Item ${row.itemId}`} count={row.need} />
              </li>)}
            </ul>
            <p className="text-meta text-fg-2">{personal.purchaseCopper === null
              ? <>Known purchases <Coins copper={personal.knownPurchaseCopper} /> · incomplete</>
              : <>Estimated purchases <Coins copper={personal.purchaseCopper} /></>}</p>
            <p className="text-meta text-fg-2">Known training fees <Coins copper={personal.knownTrainingCopper} />
              {personal.unknownTrainingCount > 0 ? ` · ${personal.unknownTrainingCount} unpriced` : ""}</p>
          </div>
      </section>
    </Card>}
    {restrictedPatterns.length > 0 && <Card>
      <details>
        <summary className="cursor-pointer text-cell">Patterns with extra requirements</summary>
        <ul className="mt-2 space-y-2 text-cell">
          {restrictedPatterns.map(({ recipe, source, restricted }) => <li key={recipe.id}>
            <GuideItem items={items} id={restricted?.item.itemId ?? source.teachingItemIds[0]!} fallback={`Pattern for ${recipe.name}`} />
            {!restricted && source.requiredStanding && <span> · {standingTerms(source.requiredStanding)}</span>}
            {restricted?.item.requiredStanding && <span> · {standingTerms(restricted.item.requiredStanding)}</span>}
            {restricted?.item.requiredAbility && <span> · Needs {SPECIALIZATIONS[restricted.item.requiredAbility] ?? <Link prefetch={false} className="underline underline-offset-4"
              href={`/database/spells/${restricted.item.requiredAbility}`}>another specialization</Link>}</span>}
            <ul className="pl-4 text-meta text-fg-2">
              {restricted?.listing && <li>Auction house · <Coins copper={restricted.listing.copper} />
                {" · "}{restricted.listing.listed <= FEW_LISTED ? `few listed (${restricted.listing.listed})` : `${count(restricted.listing.listed)} listed`} · {priceAge(restricted.listing.ageDays)}</li>}
              {source.offers?.map(offer => <li key={offer.npcId}>
                <MoneyText text={offerTerms(offer, items)} /> · <Link prefetch={false} href={`/database/npcs/${offer.npcId}`}>Vendor location</Link>
              </li>)}
            </ul>
            {source.referenceUrl && <a className="text-meta underline" href={source.referenceUrl}>Pattern source</a>}
          </li>)}
        </ul>
      </details>
    </Card>}
    {!personal && <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <Card padding="custom" className="space-y-2 p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <h3 className="text-lg font-semibold text-fg">Skill {range.fromSkill}–{range.toSkill}</h3>
          {shoppingThrough > range.fromSkill && <a className="btn btn-primary !px-3 xl:hidden" href="#shopping-list">Shopping list</a>}
          {excluded.length > 0 && <button type="button" className="btn" onClick={() => setExcluded([])}>Restore skipped recipes ({excluded.length})</button>}
          <span className="text-cell text-fg-2" role="status">{plan.expectedCopper === null
            ? pricedSteps ? <>Known crafting subtotal <Coins copper={plan.knownExpectedCopper} /> · incomplete</> : "Price estimate unavailable"
            : <>Expected crafting cost <Coins copper={plan.expectedCopper} /></>}</span>
        </div>
        {plan.probabilistic && <p className="text-meta text-fg-2">Craft counts are estimates. Update your current skill as you go.</p>}
        {routeRecipes.length > 0 && <p className="text-meta text-fg-2">Recipes from the auction house <Coins copper={routeRecipeCopper} /></p>}
        {trainingCopper > 0 && <p className="text-meta text-fg-2">
          Known training fees <Coins copper={trainingCopper} />
          {plan.unknownTrainingCount > 0 && ` · ${plan.unknownTrainingCount} fees unrecorded`}
        </p>}
        {shoppingThrough < range.toSkill && <p className="text-meta text-fg-2">This is a partial route. Verify the missing recipe or rank unlock before buying materials for later steps.
          {!modeled && recipes.some(recipe => recipe.windows.some(window => window.evidence === "modeled")) &&
            <> <button type="button" className="underline underline-offset-4" onClick={() => setModeled(true)}>Try the estimated route</button></>}
        </p>}
        <ol>
          {rows.map(step => {
            const stops = trainingStops.filter(stop => stop.cap >= step.fromSkill && stop.cap < step.toSkill);
            if (step.kind === "gap") return <li key={step.fromSkill} className="space-y-1 border-b border-line py-3 text-fg-2 last:border-b-0">
              <p><span className="mr-3 font-mono tabular-nums">{step.fromSkill}–{step.toSkill}</span> Recipe evidence missing</p>
              {stops.map(stop => <RankStop key={stop.cap} stop={stop} items={items} />)}
            </li>;
            const { recipeId } = step.phases[0];
            return <Fragment key={step.fromSkill}>
              {stops.filter(stop => stop.cap === step.fromSkill).map(stop => <li key={stop.cap} className="border-b border-line py-3"><RankStop stop={stop} items={items} /></li>)}
              <StepRow firstUse={rows.find(row => row.kind === "step" && row.phases[0].recipeId === recipeId) === step} group={step} recipe={byId.get(recipeId)} icon={recipeIcons?.[recipeId]} items={items} stops={stops.filter(stop => stop.cap > step.fromSkill)} exclude={() => setExcluded(previous => [...previous, recipeId])} />
            </Fragment>;
          })}
        </ol>
        {hints.length > 0 && <section aria-labelledby="recipe-hints" className="space-y-1 border-t border-line pt-3">
          <h4 id="recipe-hints" className="font-medium text-fg">Could be cheaper if you find this recipe</h4>
          <ul className="space-y-1 text-cell text-fg-2">
            {hints.map(hint => {
              const recipe = byId.get(hint.recipeId)!;
              const listing = openListing(recipe, quotes);
              return <li key={hint.recipeId} className="break-words">
                <GuideItem id={listing?.itemId ?? openRecipeItem(recipe)!} items={items} fallback={`Recipe for ${recipe.name}`} />
                {hint.savedCopper === null ? <> · would cover about {hint.closedSkills} more skill {hint.closedSkills === 1 ? "point" : "points"}</>
                  : <> · about <Coins copper={hint.savedCopper} /> less in {hint.feesDiffer ? "materials and learning costs" : "materials"}, before the price of the recipe</>}
                {" · "}{listing ? `last listed ${listing.day}` : "none listed now"}
              </li>;
            })}
          </ul>
        </section>}
        {gapRecipes.length > 0 && <section aria-labelledby="gap-recipes" className="space-y-1 border-t border-line pt-3">
          <h4 id="gap-recipes" className="font-medium text-fg">Could cover more skill points</h4>
          <p className="text-cell text-fg-2">Not in this route. Compare the price of the recipe before you buy it.</p>
          <ul className="space-y-1 text-cell text-fg-2">
            {gapRecipes.map(hint => {
              const recipe = byId.get(hint.recipeId)!;
              return <li key={hint.recipeId} className="break-words">
                <Listing listing={recipe.auction!} name={recipe.name} items={items} />
                {" · "}would cover about {hint.closedSkills} more skill {hint.closedSkills === 1 ? "point" : "points"}
              </li>;
            })}
          </ul>
        </section>}
      </Card>
      {shoppingThrough > range.fromSkill && <Card id="shopping-list" className="space-y-3 scroll-mt-24">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-lg font-semibold text-fg">Shopping list</h3>
          <CopyButton text={shoppingText} label="Copy shopping list" />
        </div>
        {shoppingThrough < range.toSkill && <p className="text-cell text-fg-2">Materials through skill {shoppingThrough}, before the first gap.</p>}
        {recipesToBuy.length > 0 && <div className="space-y-1">
          <h4 className="font-medium text-fg">Recipes to buy</h4>
          <ul className="space-y-1 text-cell">
            {recipesToBuy.map(row => <li key={row.id} className="break-words">
              <GuideItem id={row.itemId} items={items} count={1} fallback={recipeItemName(row)} />
              <span className="text-meta text-fg-2"> · <Coins copper={row.copper} /> ({row.day})</span>
            </li>)}
          </ul>
        </div>}
        {materials.length === 0 && <p className="text-cell text-fg-2">No materials to buy for this route.</p>}
        {materials.length > 0 && <ul className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
          {materials.map(row => <li key={row.itemId} className="break-words text-cell">
            <ProfessionItemLink id={row.itemId} name={row.name} icon={items[row.itemId]?.icon} count={row.count} />
            {row.unit !== null && <span className="text-meta text-fg-2"> · <Coins copper={row.count * row.unit} /> ({row.source})</span>}
            {row.source === "vendor" && vendorNpcs[row.itemId]?.[0] && <Link prefetch={false} className="ml-2 text-meta underline underline-offset-4"
              href={`/database/npcs/${vendorNpcs[row.itemId]![0]}`}>Vendor location</Link>}
          </li>)}
        </ul>}
        {shopping.copper !== null && materials.length > 0 && <p className="text-cell text-fg-2">Estimated purchases{recipesToBuy.length > 0 && ", recipes included"} <Coins copper={shopping.copper + recipesToBuyCopper} /></p>}
        {shopping.copper === null && materials.some(row => row.unit !== null) && <p className="text-cell text-fg-2">Known purchase subtotal{recipesToBuy.length > 0 && ", recipes included"} <Coins copper={shopping.knownCopper + recipesToBuyCopper} /> · incomplete</p>}
        {materials.length > 0 && materials.every(row => row.unit === null) && <p className="text-cell text-fg-2">Material prices are unavailable for this plan.</p>}
        {shopping.crafts.length > 0 && <div className="space-y-1">
          <h4 className="font-medium">Make before continuing</h4>
          <ol className="ml-4 list-decimal text-cell text-fg-2">
            {shopping.crafts.map((craft, index) => <li key={`${craft.recipeId}-${craft.beforeSkill}-${index}`}>
              {craft.outputCount} × <GuideItem id={craft.itemId} items={items} fallback={craft.recipeName} /> before skill {craft.beforeSkill} ({craft.crafts} {craft.crafts === 1 ? "craft" : "crafts"})
            </li>)}
          </ol>
          <p className="text-meta text-fg-2">Update your skill if these extra crafts grant skill points.</p>
        </div>}
      </Card>}
    </div>}
  </section>;
}
