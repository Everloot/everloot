import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { Container, PageHeader } from "@/components/ui";
import ReportTriageQueue from "@/components/ops/ReportTriageQueue";
import { authorizeOps } from "@/lib/ops/access";
import { heldReports } from "@/lib/ops/game-reports";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";
export const metadata: Metadata = { title: "Report triage", robots: { index: false, follow: false, nocache: true } };

/**
 * Reports sent from inside the game, held until a person decides: "file" lets the filing job open a public issue
 * with the text, the tool and the block; "dismiss" keeps it private for good. Operators only; everyone else gets a 404.
 */
export default async function ReportTriagePage() {
  const requestHeaders = await headers();
  const principal = await authorizeOps(new Request("https://everloot.com/ops/reports", { headers: new Headers(requestHeaders) }), "human");
  if (!principal || principal.kind !== "human") notFound();
  const reports = await heldReports();
  return (
    <Container>
      <PageHeader title="Report triage"
        lede="Reports sent from the game wait here. File one only if its text is safe to publish as a GitHub issue: no names, no chat, nothing personal. Dismiss anything else." />
      {reports === null
        ? <p role="status" className="text-cell text-muted">The reports could not be read. Reload the page in a moment.</p>
        : <ReportTriageQueue initial={reports} />}
    </Container>
  );
}
