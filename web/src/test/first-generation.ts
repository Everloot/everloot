import { createUploadStore } from "@/lib/upload-store";

/**
 * A store whose bucket never had a rebuild served by the job: there is no generation pointer, so every file is read and
 * written at its first name. The pointer's reads and writes are answered here and never reach the test's fetch, so a fake that
 * counts requests counts the ones it is about. lib/rebuild-in-job.test.ts covers the pointer.
 */
export const createFirstGenerationStore: typeof createUploadStore = (opts) => {
  const inner = opts.fetch;
  if (!inner) return createUploadStore(opts);
  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    return url.includes("/snapshots/generation.json") 
      ? new Response(null, { status: (input instanceof Request ? input.method : init?.method) === "PUT" ? 200 : 404 }) : inner(input, init);
  }) as typeof globalThis.fetch;
  return createUploadStore({ ...opts, fetch });
};
