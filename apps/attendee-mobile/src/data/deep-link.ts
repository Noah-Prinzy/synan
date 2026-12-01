/**
 * Deep-link and server-origin helpers for Synan Attendee Mobile.
 * Accepts universal links (`https://synan.vercel.app/#t=...`, `/auth?t=...`), custom scheme links
 * (`synan://auth?t=...`, `synan://#t=...`), or raw pasted sign-in tokens.
 */

const RAW_TOKEN_RE = /^[A-Za-z0-9_-]{16,256}$/;

/** Extracts a magic-link token from a deep link URL, web URL, or pasted token string. */
export function extractSignInToken(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (RAW_TOKEN_RE.test(trimmed)) return trimmed;

  try {
    const parsed = new URL(trimmed);
    const fromQuery = parsed.searchParams.get("t") ?? parsed.searchParams.get("token");
    if (fromQuery && RAW_TOKEN_RE.test(fromQuery.trim())) return fromQuery.trim();

    if (parsed.hash) {
      const hashBody = parsed.hash.replace(/^#/, "");
      const hashParams = new URLSearchParams(hashBody);
      const fromHash = hashParams.get("t") ?? hashParams.get("token");
      if (fromHash && RAW_TOKEN_RE.test(fromHash.trim())) return fromHash.trim();
    }
  } catch {
    // Fall through to loose extraction below for partial fragments like `#t=abc...`
  }

  const loose = /(?:^|[#?&])(?:t|token)=([A-Za-z0-9_-]{16,256})(?:&|$)/.exec(trimmed);
  return loose ? loose[1]! : null;
}

/** Normalizes a Synan API origin (removes trailing slashes and accidental `/api/v1` suffix). */
export function normalizeApiOrigin(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  return trimmed.replace(/\/api\/v1$/i, "");
}
