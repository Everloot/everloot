import { redirect } from "next/navigation";

/** The reading hub moved to Guides. Individual wiki articles keep their original URLs. */
export default function WikiHub() {
  redirect("/guides");
}
