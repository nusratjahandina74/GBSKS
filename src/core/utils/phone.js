// International phone validation for Donor Registration (any country).
// Accepts: "+43 660 1234567", "+1 (415) 555-0123", "+44 7700 900123", "+8801819151895",
// "0043…" (00 prefix) and a local Bangladesh mobile "01819151895" (→ +8801819151895).
// Rule: "+" followed by 7–16 digits (spaces, dashes, dots and brackets are ignored).
export function normalizePhone(raw) {
  let p = String(raw ?? "").trim().replace(/[\s\-().]/g, "");
  if (p.startsWith("00")) p = `+${p.slice(2)}`;
  if (/^01\d{9}$/.test(p)) p = `+88${p}`; // local BD mobile → +880…
  return p;
}

export const INTL_PHONE_RE = /^\+\d{7,16}$/;

export function isValidInternationalPhone(raw) {
  return INTL_PHONE_RE.test(normalizePhone(raw));
}

export const PHONE_ERROR = "Enter a valid phone number with country code, e.g. +43 660 1234567, +1 415 555 0123, +44 7700 900123 or +880 1819 151895.";
