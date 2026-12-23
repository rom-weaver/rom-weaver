import type { OfflineCopyPolicy } from "./offline-copy-policy.ts";

type OfflineCompletenessMarkerOptions = {
  cacheName: string;
  policy: Pick<OfflineCopyPolicy, "token" | "write">;
  /** Every cache key the running build's offline copy needs. */
  requiredKeys: () => Promise<string[]>;
  scope: string;
};

type MarkerToken = { epoch: number; generation: number };

const digest = async (keys: string[]) => {
  const bytes = new TextEncoder().encode([...keys].sort().join("\n"));
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
};

/**
 * Remembers across worker restarts that the whole offline copy is cached. The stored value names the
 * exact files, so another build's marker never matches. Callers MUST clear it before removing files.
 */
const createOfflineCompletenessMarker = ({
  cacheName,
  policy,
  requiredKeys,
  scope,
}: OfflineCompletenessMarkerOptions) => {
  const markerUrl = new URL("/__rom-weaver-offline-copy-complete__", scope).href;
  let epoch = 0;

  const matches = async () => {
    const stored = await (await caches.open(cacheName)).match(markerUrl);
    return Boolean(stored) && (await stored?.text()) === (await digest(await requiredKeys()));
  };

  /** Take before listing files. `store` ignores a listing that a clear has made stale. */
  const token = (): MarkerToken => ({ epoch, generation: policy.token() });

  const store = async (from: MarkerToken) => {
    const value = await digest(await requiredKeys());
    if (from.epoch !== epoch) return;
    await policy.write(async () => {
      const cache = await caches.open(cacheName);
      if (from.epoch !== epoch) return;
      await cache.put(markerUrl, new Response(value));
      // A clear that ran during the put may have deleted nothing.
      if (from.epoch !== epoch) await cache.delete(markerUrl);
    }, from.generation);
  };

  const clear = async () => {
    epoch += 1;
    await (await caches.open(cacheName)).delete(markerUrl);
  };

  return { clear, matches, store, token };
};

export { createOfflineCompletenessMarker };
