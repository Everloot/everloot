import { aiText, type AiTextId } from "@/lib/chat/ai-options";

/** One line above the question box on why free AI is not answering, or soon will not. Never a number, a time or a price. */
export default function FreeNotice({ id, spanish, french, onOptions, onClose }: {
  id: AiTextId; spanish: boolean;
  /** The chat is in French, which these words are not. */
  french: boolean;
  onOptions: () => void; onClose: () => void;
}) {
  return (
    <div className="mx-auto w-full max-w-reading shrink-0 px-4 pt-2">
      <div lang={french ? "en" : undefined} className="flex items-start gap-2 rounded-card border border-line bg-panel py-1 pl-4 pr-1 text-sm text-fg-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3">
          <p role="status" className="min-w-0 py-2.5">{aiText(spanish, id)}</p>
          <button type="button" aria-haspopup="dialog" className="min-h-11 text-fg underline decoration-edge underline-offset-4 hover:decoration-fg" onClick={onOptions}>{aiText(spanish, "note.btn")}</button>
        </div>
        <button type="button" aria-label={aiText(spanish, "note.close")} className="ctl size-11 shrink-0 text-lg text-muted hover:text-fg" onClick={onClose}>×</button>
      </div>
    </div>
  );
}
