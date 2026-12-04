import type { Metadata } from "next";
import JsonLd from "@/components/JsonLd";
import { webApplicationJsonLd } from "@/lib/jsonld";
import { pageMetadata } from "@/lib/seo";
import Link from "@/components/Link";
import { MoneyText } from "@/components/ui/Coins";
import { goldFactsFromRecords, handleGoldLedger } from "@kb/gold-ledger";
import { STORAGE_UNREACHABLE, uploadStore } from "@/lib/upload-store";
import { trailFor } from "@/lib/breadcrumbs";
import { Card, Container, Disclosure, Field, PageHeader } from "@/components/ui";
import LocalLedger from "./LocalLedger";
import SyncedGold, { readGoldLedger } from "./SyncedGold";

export const dynamic = "force-dynamic";

const HEADING = "Gold ledger";
const lede = "See lifetime gold across your linked WoW: Forever characters and open your local ledger for daily activity.";
const description = "Review lifetime gold from your linked WoW: Forever characters and use your local addon ledger to track balances, daily activity, and auction sales.";

export const metadata: Metadata = {
  ...pageMetadata({ title: "WoW Forever Gold Ledger", description, path: "/tools/gold-ledger" }),
};

function one(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] ?? "" : value ?? "").trim();
}

async function publishedLedger(character: string, realm: string) {
  if (!character || !realm) return null;
  const corpus = await uploadStore.loadCorpus();
  if (corpus.unreachable) return STORAGE_UNREACHABLE;
  const { snapshots, events } = goldFactsFromRecords(corpus.records);
  return handleGoldLedger({ character, realm }, snapshots, events);
}

export default async function GoldLedgerPage(
  props: {
    searchParams: Promise<{ character?: string | string[]; realm?: string | string[] }>;
  }
) {
  const searchParams = await props.searchParams;
  const character = one(searchParams.character);
  const realm = one(searchParams.realm);
  const [ledger, answer] = await Promise.all([readGoldLedger(), publishedLedger(character, realm)]);

  return (
    <Container>
      <JsonLd data={webApplicationJsonLd({ name: HEADING, path: "/tools/gold-ledger", description: lede })} />
      <PageHeader
        trail={trailFor("/tools/gold-ledger")!}
        title={HEADING}
        lede={lede}
        actions={<>
          <Link href="/tools/auctions" className="btn">Auction House</Link>
        </>}
      />

      <div className="space-y-8">
        <SyncedGold ledger={ledger} />
        <Disclosure id="local-ledger" as="h2" wide open={ledger.state === "disabled"} summary="Open a local ledger file">
          <LocalLedger />
        </Disclosure>

        <Disclosure id="published-ledgers" as="h2" wide open={!!(character || realm)} summary="Look up a published ledger">
          <Card>
            <form method="get" className="space-y-4">
              <p className="text-sm text-fg-2">Find gold or money events a player chose to share publicly.</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Character" name="character" defaultValue={character} required />
                <Field label="Realm" name="realm" defaultValue={realm} required />
              </div>
              <button type="submit" className="btn btn-primary text-sm">Show the ledger</button>
            </form>
          </Card>
          {answer && <Card className="mt-3"><pre className="whitespace-pre-wrap text-sm text-fg [overflow-wrap:anywhere]"><MoneyText text={answer} /></pre></Card>}
        </Disclosure>
      </div>
    </Container>
  );
}
