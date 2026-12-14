import core, {
  setCoreToken, setCoreUser, getCoreUser, getCoreRole, clearCoreToken,
  isTransientError, isUnauthorizedError, sleep,
} from "./coreClient.js";

// ---------------------------------------------------------------------------
// Core identity/session helpers for the enterprise portals.
//
// SESSION SAFETY RULE: local session data is cleared ONLY on an explicit 401
// from the server. Cold starts (network error / timeout / 500 / 502 / 503 / 504)
// are retried and never log the user out.
// ---------------------------------------------------------------------------

// Retries `fn` while the server looks like it is still waking up. Any
// non-transient error (including 401) is thrown immediately.
const COLD_START_DELAYS = [1500, 3000, 5000, 8000, 10000];
const withColdStartRetry = async (fn, delays = COLD_START_DELAYS) => {
  let lastErr;
  for (let i = 0; i <= delays.length; i += 1) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (!isTransientError(err) || i === delays.length) throw err;
      await sleep(delays[i]);
    }
  }
  throw lastErr;
};

// Logs in through the UNIFIED gateway. `scope` (core | training | medical) is
// passed to the backend so project-scoped login portals never fall back to the
// school login. Returns the raw payload so the caller can tell a core login
// (scope === "core") from the federated school login.
export const coreLogin = async (email, password, scope) => {
  // Login has no side effects until it succeeds, so it is safe to retry while
  // the backend is cold-starting. A wrong password (401) is NOT retried.
  const res = await withColdStartRetry(
    () => core.post("/core/auth/login", { email, password, scope }),
    [1500, 3000, 5000],
  );
  const data = res.data || {};
  if (data.scope === "core" && data.token) {
    setCoreToken(data.token);
    if (data.user) setCoreUser(data.user);
    else {
      // Never wipe the stored user because the payload had none — load it now so a
      // reload (F5) still finds a session.
      try { const me = await core.get("/core/auth/me"); if (me.data?.user) setCoreUser(me.data.user); } catch { /* coreMe() will retry later */ }
    }
  }
  return data;
};

// Donor self-registration (public).
export const donorRegister = (payload) =>
  core.post("/public/donor/register", payload).then((r) => r.data);

export const coreLogout = () => {
  core.post("/core/auth/logout").catch(() => {});
  clearCoreToken();
  setCoreUser(null);
};

// Restores the session on page load (F5).
//  - success            -> fresh user, cached
//  - explicit 401       -> thrown; coreClient already ended the session
//  - cold start / net   -> retried with back-off; if the server is STILL not
//                          reachable we fall back to the cached user so the
//                          admin is NOT logged out. Only when there is no
//                          cached user at all is the error thrown.
export const coreMe = async () => {
  try {
    const res = await withColdStartRetry(() => core.get("/core/auth/me"));
    const user = res.data?.user;
    if (user) setCoreUser(user);
    return user;
  } catch (err) {
    if (isUnauthorizedError(err)) throw err;
    const cached = getCoreUser();
    if (cached) return cached;
    throw err;
  }
};

// My Profile -> Change Password. Server verifies currentPassword, hashes + saves
// newPassword and clears mustChangePassword.
export const coreChangePassword = (currentPassword, newPassword) =>
  core.patch("/core/auth/change-password", { currentPassword, newPassword }).then((r) => r.data);

// My Profile -> Personal Information. Updates the logged-in identity's name +
// phone, then refreshes the stored user immediately so the header / dropdown
// show the new name without a reload.
export const coreUpdateProfile = async ({ name, phone }) => {
  const res = await core.patch("/core/auth/profile", { name, phone });
  const data = res.data || {};
  if (data.user) {
    setCoreUser({ ...(getCoreUser() || {}), ...data.user });
    try { window.dispatchEvent(new Event("core-user-updated")); } catch { /* non-browser */ }
  }
  return data;
};

export { getCoreUser, getCoreRole, isTransientError, isUnauthorizedError };

// The "home" path for a core role/project — mirrors the backend project mapping.
export const coreRoleHomePath = (user = getCoreUser()) => {
  if (!user) return "/login";
  const role = String(user.role || "").toLowerCase();
  const project = String(user.project || "").toLowerCase();

  if (role === "donor") return "/donor/dashboard";
  if (role === "superadmin" || role === "branchadmin") return "/core";
  if (project === "training" || ["trainingadmin", "trainer", "trainee"].includes(role)) return "/training";
  if (project === "medical" || ["medicaladmin", "doctor", "nurse", "pharmacist", "receptionist", "patient"].includes(role)) return "/medical";
  return "/core";
};

// Convenience: is the current core user a donor?
export const isDonor = (user = getCoreUser()) => String(user?.role || "").toLowerCase() === "donor";

// ---------------- Donor dashboard & donation API --------------------------
export const getDonorProfile = () => core.get("/core/donor/profile").then((r) => r.data);
export const getDonorDonations = () => core.get("/core/donor/donations").then((r) => r.data);
export const getDonorImpact = () => core.get("/core/donor/impact").then((r) => r.data);
export const getDonationReceiptUrl = (id) => `${core.defaults?.baseURL || ""}/core/donor/donations/${id}/receipt`;
export const createDonorDonation = (payload) => core.post("/core/donor/donations", payload).then((r) => r.data);
export const initiateAamarPay = (donationId) => core.post(`/core/donor/donations/${donationId}/pay/aamarpay`).then((r) => r.data);
export const addDonationImpact = (donationId, payload) => core.post(`/core/donations/${donationId}/impact`, payload).then((r) => r.data);
