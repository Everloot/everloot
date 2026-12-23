import { unnamedWords, type UnnamedKind } from "@/lib/unnamed";

/** The label of something with no name yet: the words, then its id small and gray. Inside its link, so two rows still read apart. */
export default function UnnamedLabel({ kind, id }: { kind: UnnamedKind; id: number }) {
  return <>{unnamedWords(kind)} <span className="text-meta font-normal text-muted">ID {id}</span></>;
}
