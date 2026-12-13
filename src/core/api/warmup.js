// ---------------------------------------------------------------------------
// Cold-start helpers (Render free tier sleeps and needs ~20-30s to wake up).
//   wakeBackend()  – fire-and-forget ping so the server starts waking the moment
//                    the app loads (runs once, automatically, on import).
//   withRetry(fn)  – automatic retry with exponential backoff (default 3
//                    retries: 1.5s, 3s, 6s) for network errors / timeouts / 5xx,
//                    and optionally for "soft" failures (e.g. a 200 response
//                    whose numbers are all zero because a sibling is still asleep).
// Place this file in the same folder as publicApi.js / coreClient.js (src/.../api/).
// ---------------------------------------------------------------------------

const BASE = (import.meta.env?.VITE_API_BASE_URL || "").replace(/\/+$/, "");

let warmPromise = null;

export function wakeBackend() {
  if (typeof window === "undefined") return Promise.resolve(null);
  if (!warmPromise) {
    // Any request wakes the dyno – a 404 is just as good as a 200.
    warmPromise = fetch(`${BASE}/api/public/organization`, { method: "GET", cache: "no-store", credentials: "omit" })
      .then((r) => r.ok)
      .catch(() => false);
  }
  return warmPromise;
}

const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);

export function isRetryableError(err) {
  const status = err?.response?.status;
  if (!status) return true; // network error / timeout / CORS error during wake-up
  return RETRYABLE_STATUS.has(status);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * withRetry(fn, { retries = 3, baseDelay = 1500, shouldRetry, onRetry })
 *  - fn(attempt) must return a promise.
 *  - shouldRetry(result) -> true makes a *successful* response count as "not ready yet".
 *  - Delay doubles each time: baseDelay, 2x, 4x.
 */
export async function withRetry(fn, { retries = 3, baseDelay = 1500, shouldRetry, onRetry } = {}) {
  for (let attempt = 0; ; attempt += 1) {
    let result;
    let error = null;
    try {
      result = await fn(attempt);
    } catch (e) {
      error = e;
    }
    const failed = error ? isRetryableError(error) : Boolean(shouldRetry && shouldRetry(result));
    if (!failed || attempt >= retries) {
      if (error) throw error;
      return result;
    }
    if (onRetry) onRetry(attempt + 1);
    await sleep(baseDelay * 2 ** attempt);
  }
}

// Pre-warm as soon as this module is imported (i.e. on app / page mount).
wakeBackend();
