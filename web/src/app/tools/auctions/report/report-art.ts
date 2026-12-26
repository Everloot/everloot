import type { AuctionReport } from "@/lib/auction-report";
import { itemArt } from "../art";
import { reportItemIds, type ReportArt } from "./goods";

/** The goods' icons, or none: an icon store that fails leaves the report as it is. */
export const reportArt = (r: AuctionReport): Promise<ReportArt> => itemArt(reportItemIds(r)).catch(() => ({ tips: new Map(), icons: new Map() }));
