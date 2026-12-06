import type { Metadata } from "next";
import { pageMetadata } from "@/lib/seo";
import { Container, PageHeader } from "@/components/ui";
import { trailFor } from "@/lib/breadcrumbs";
import { isArea, type Area } from "@/lib/player-reports";
import ReportForm from "./ReportForm";

export const metadata: Metadata = {
  ...pageMetadata({ title: "Report a problem", description: "Tell the Everloot team what broke in the addon, on everloot.app, in the Desktop App or in the data. No account needed; it becomes a public issue the team works from.", path: "/report" }),
  robots: { index: false, follow: true },
};

type Params = { area?: string | string[]; tool?: string | string[]; page?: string | string[] };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** A page the site's own address is pasted into stays on everloot.app; anything else is dropped. */
function pagePrefill(raw: string): string {
  const value = raw.trim();
  if (!value) return "";
  if (value.startsWith("/")) return `https://everloot.app${value}`.slice(0, 500);
  return /^https:\/\/everloot\.app(\/|$)/.test(value) ? value.slice(0, 500) : "";
}

export default async function ReportPage({ searchParams }: { searchParams?: Promise<Params> }) {
  const params = (await searchParams) ?? {};
  const area: Area = isArea(one(params.area)) ? (one(params.area) as Area) : "addon";
  const page = area === "desktop" ? one(params.page).slice(0, 200) : pagePrefill(one(params.page));
  return (
    <Container width="reading">
      <PageHeader
        title="Report a problem"
        lede="Something broken in the addon, on the site, in the Desktop App or in the data? Say what happened. No account needed."
        trail={trailFor("/report")!}
      />
      <ReportForm area={area} tool={one(params.tool)} page={page} turnstileSiteKey={process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() ?? ""} />
    </Container>
  );
}
