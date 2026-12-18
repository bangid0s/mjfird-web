import { createHash, timingSafeEqual } from "node:crypto";

/*
  Claude's custom connectors can't send custom headers, so the admin MCP is
  reached at a secret address: /api/mcp/<MCP_ADMIN_KEY>. A Bearer header with
  the same key also works (for scripts / Claude Code).

  Treat the full URL like a password. To revoke access, change MCP_ADMIN_KEY on
  Vercel and redeploy; the old URL stops working at once.
*/

export const MIN_KEY_LENGTH = 32;

function digest(value: string) {
  return createHash("sha256").update(value).digest();
}

/** Constant-time compare (hashing first makes the lengths equal). */
export function keyMatches(given: string | null | undefined, expected: string | null | undefined): boolean {
  if (!given || !expected || expected.length < MIN_KEY_LENGTH) return false;
  return timingSafeEqual(digest(given), digest(expected));
}

export function bearerOf(header: string | null): string | null {
  const match = header?.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}
