import axios from "axios";
import { API_BASE_URL } from "../../api/baseUrl.js";

// ---------------------------------------------------------------------------
// Core (enterprise) API client — Province P3.
//
// A DEDICATED axios instance for the central/core + training + medical APIs.
// It is intentionally SEPARATE from the school api/client.js so the two can
// never interfere (zero-regression): the school client keeps its own token
// store and refreshes against /auth/refresh, while this one refreshes against
// /core/auth/refresh.
//
// The SAME core access token authenticates /api/core/*, /api/training/* and
// /api/medical/* — the backend resolves the project from the URL + the caller's
// own project. So every enterprise portal shares this one client.
//
// SESSION SAFETY RULE: the stored session (localStorage user/role + in-memory
// token) is cleared ONLY when the server answers an explicit 401 Unauthorized.
// Network errors, timeouts and 5xx / 502 / 503 / 504 (Render cold start) NEVER
// log the user out — they are retried, then surfaced as a normal error.
// ---------------------------------------------------------------------------

const CORE_USER_KEY = "coreUser";
const CORE_ROLE_KEY = "coreRole";

let accessToken = null;
let inflight = null;
let cachedUser = null;

export const getCoreToken = () => accessToken;
export const setCoreToken = (token) => { accessToken = token || null; };
export const clearCoreToken = () => { accessToken = null; inflight = null; };

export const setCoreUser = (user) => {
  cachedUser = user || null;
  try {
    if (user) {
      localStorage.setItem(CORE_USER_KEY, JSON.stringify(user));
      if (user.role) localStorage.setItem(CORE_ROLE_KEY, user.role);
    } else {
      localStorage.removeItem(CORE_USER_KEY);
      localStorage.removeItem(CORE_ROLE_KEY);
    }
  } catch { /* storage unavailable — memory copy still works */ }
};

export const getCoreUser = () => {
  if (cachedUser) return cachedUser;
  try {
    const raw = localStorage.getItem(CORE_USER_KEY);
    if (!raw || raw === "undefined" || raw === "null") return null;
    cachedUser = JSON.parse(raw);
    return cachedUser;
  } catch {
    try { localStorage.removeItem(CORE_USER_KEY); } catch { /* ignore */ }
    return null;
  }
};

export const getCoreRole = () => {
  const user = getCoreUser();
  if (user?.role) return user.role;
  try { return localStorage.getItem(CORE_ROLE_KEY); } catch { return null; }
};

export const isCoreLoggedIn = () => !!getCoreToken() || !!getCoreUser();

// ---------------------------------------------------------------------------
// Error classification
// ---------------------------------------------------------------------------
const TRANSIENT_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);

// An EXPLICIT "your session is invalid" answer from the server.
export const isUnauthorizedError = (err) => err?.response?.status === 401;

// Anything that looks like a sleeping / restarting / unreachable server:
// no response at all (network error, CORS-less 502 from the proxy, timeout)
// or a 5xx-style status. NEVER a reason to end the session.
export const isTransientError = (err) => {
  if (!err || axios.isCancel?.(err)) return false;
  if (!err.response) return true;
  return TRANSIENT_STATUS.has(err.response.status);
};

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Back-off used for cold starts (Render free tier can need ~30-50 s).
const REFRESH_RETRY_DELAYS = [1500, 3000, 5000, 8000, 10000];
const GET_RETRY_DELAYS = [1500, 3000, 5000];

const core = axios.create({
  baseURL: API_BASE_URL,
  headers: { "Content-Type": "application/json" },
  timeout: 120000,
  withCredentials: true,
});

const isCoreAuthUrl = (url = "") => /\/core\/auth\/(login|refresh|logout)/.test(url);
// Every /core/auth/* call manages its own retries (coreMe / coreLogin / refresh).
const isAnyCoreAuthUrl = (url = "") => /\/core\/auth\//.test(url);
const hasCoreSessionHint = () => !!getCoreUser();
const isSafeMethod = (method = "get") => ["get", "head", "options"].includes(String(method).toLowerCase());

// Refresh the access token. Transient failures (cold start) are retried with
// back-off; only an explicit 401 from the refresh endpoint is final.
const doCoreRefresh = async () => {
  let lastErr;
  for (let i = 0; i <= REFRESH_RETRY_DELAYS.length; i += 1) {
    try {
      const { data } = await core.post("/core/auth/refresh");
      return data?.token || data?.accessToken;
    } catch (err) {
      lastErr = err;
      if (!isTransientError(err) || i === REFRESH_RETRY_DELAYS.length) throw err;
      await sleep(REFRESH_RETRY_DELAYS[i]);
    }
  }
  throw lastErr;
};

const endCoreSession = () => {
  clearCoreToken();
  setCoreUser(null);
};

const redirectToLogin = (url = "") => {
  if (String(url).includes("/core/auth/login")) return;
  if (typeof window !== "undefined" && window.location.pathname !== "/login") window.location.href = "/login";
};

core.interceptors.request.use(
  async (config) => {
    let token = getCoreToken();
    if (!token && !isCoreAuthUrl(config.url) && hasCoreSessionHint()) {
      // F5 / fresh tab: memory token is gone, the httpOnly refresh cookie is
      // still valid. If the server is asleep we must NOT fire the request
      // unauthenticated (that would produce a bogus 401) — reject it so the
      // caller can retry; the session stays intact.
      token = await refreshCoreToken();
    }
    if (token) config.headers.Authorization = `Bearer ${token}`;
    return config;
  },
  (error) => Promise.reject(error),
);

core.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;
    const status = error.response?.status;
    const authCall = isCoreAuthUrl(originalRequest?.url);

    // 1) Cold start / transient failure on an idempotent request -> quiet retry.
    //    Never touches the session.
    if (
      originalRequest &&
      isTransientError(error) &&
      error.code !== "ECONNABORTED" &&
      !isAnyCoreAuthUrl(originalRequest.url) &&
      isSafeMethod(originalRequest.method)
    ) {
      const attempt = originalRequest._transientRetries || 0;
      if (attempt < GET_RETRY_DELAYS.length) {
        originalRequest._transientRetries = attempt + 1;
        await sleep(GET_RETRY_DELAYS[attempt]);
        return core(originalRequest);
      }
    }

    // 2) Explicit 401 on a normal call -> try ONE token refresh.
    if (status === 401 && !authCall && originalRequest && !originalRequest._retry) {
      originalRequest._retry = true;
      try {
        const newToken = await refreshCoreToken();
        originalRequest.headers.Authorization = `Bearer ${newToken}`;
        return core(originalRequest);
      } catch (refreshErr) {
        if (isUnauthorizedError(refreshErr)) {
          // The server explicitly rejected the refresh token: session is over.
          endCoreSession();
          redirectToLogin(originalRequest?.url);
          return Promise.reject(error);
        }
        // Network / timeout / 5xx while refreshing: keep the session, just fail
        // this request. The next call (or a page reload) will try again.
        return Promise.reject(refreshErr);
      }
    }

    // 3) Explicit 401 that cannot be recovered (auth endpoint, or a request that
    //    already retried with a fresh token) -> end the session.
    if (status === 401 && (authCall || originalRequest?._retry)) {
      endCoreSession();
      redirectToLogin(originalRequest?.url);
    }

    // Everything else (network error, timeout, 5xx, 4xx) -> plain rejection.
    return Promise.reject(error);
  },
);

// Single-flight refresh: the server rotates the refresh cookie on every use, so
// two parallel refreshes would invalidate each other and log the user out.
export const refreshCoreToken = (fn = doCoreRefresh) => {
  if (!inflight) {
    inflight = Promise.resolve()
      .then(fn)
      .then((token) => {
        if (!token) throw new Error("refresh returned no token");
        accessToken = token;
        return token;
      })
      .finally(() => { inflight = null; });
  }
  return inflight;
};

export default core;
