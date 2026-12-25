import Badge, { UNCONFIRMED_TITLE } from "./Badge";

/** What the hollow diamond in a list means, said once, right above the first row it can mark. */
export default function FilesNote({ className = "" }: { className?: string }) {
  return <p data-files-note className={`flex items-center gap-2 text-meta text-fg-2 ${className}`}><Badge tone="files" /><span>{UNCONFIRMED_TITLE}</span></p>;
}
