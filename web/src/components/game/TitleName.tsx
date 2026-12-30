import { Fragment } from "react";
import { SAMPLE_NAME } from "@/lib/completion-lists";

/** A title as the game would show it on a character, with the sample name in gray so it reads as an example, not a player. */
export default function TitleName({ name }: { name: string }) {
  const parts = name.trim().split("%s");
  return <>{parts.map((words, i) => <Fragment key={i}>{i > 0 && <span className="text-muted">{SAMPLE_NAME}</span>}{words}</Fragment>)}</>;
}
