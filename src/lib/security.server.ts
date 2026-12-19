import {
  createHmac,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import { getRequest } from "@tanstack/react-start/server";

const SCRYPT_PREFIX = "scrypt$";
const SCRYPT_KEYLEN = 64;

// Ephemeral fallback ensures tokens still verify within a single server instance
// if no explicit secret env var is configured.
const EPHEMERAL_FALLBACK = randomBytes(32).toString("hex");

function getRoleSigningSecret(): string {
  return (
    process.env["HAMI_ROLE_TOKEN_SECRET"] ||
    process.env["SUPABASE_SERVICE_ROLE_KEY"] ||
    process.env["LOVABLE_CRON_SECRET"] ||
    EPHEMERAL_FALLBACK
  );
}

/**
 * Hashes a password or PIN with a random 16-byte salt using scrypt.
 */
export function hashSecret(plain: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(plain, salt, SCRYPT_KEYLEN).toString("hex");
  return `${SCRYPT_PREFIX}${salt}$${derived}`;
}

export function isHashedSecret(stored: string): boolean {
  return stored.startsWith(SCRYPT_PREFIX);
}

/**
 * Constant-time verification supporting both scrypt$ hashes and legacy plaintext rows.
 * Sets `needsUpgrade: true` when a legacy plaintext value matches so callers can
 * transparently upgrade it to an scrypt hash.
 */
export function verifySecret(
  plain: string,
  stored: string,
): { matched: boolean; needsUpgrade: boolean } {
  if (!stored) return { matched: false, needsUpgrade: false };

  if (stored.startsWith(SCRYPT_PREFIX)) {
    const parts = stored.slice(SCRYPT_PREFIX.length).split("$");
    const salt = parts[0] || "";
    const hashHex = parts[1] || "";
    if (!salt || !hashHex) return { matched: false, needsUpgrade: false };
    try {
      const expected = Buffer.from(hashHex, "hex");
      const actual = scryptSync(plain, salt, expected.length);
      if (actual.length !== expected.length) {
        return { matched: false, needsUpgrade: false };
      }
      return { matched: timingSafeEqual(actual, expected), needsUpgrade: false };
    } catch {
      return { matched: false, needsUpgrade: false };
    }
  }

  // Legacy plaintext comparison (constant-time via SHA-256 digest equal-length compare)
  const a = createHmac("sha256", "legacy").update(plain).digest();
  const b = createHmac("sha256", "legacy").update(stored).digest();
  const matched = timingSafeEqual(a, b);
  return { matched, needsUpgrade: matched };
}

// ── Sliding-window rate limiter ──────────────────────────────────────────────
const rateBuckets = new Map<string, number[]>();

export function checkRateLimit(
  key: string,
  maxAttempts: number,
  windowMs: number,
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const cutoff = now - windowMs;
  const timestamps = (rateBuckets.get(key) || []).filter((t) => t > cutoff);

  if (timestamps.length >= maxAttempts) {
    const oldest = timestamps[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    rateBuckets.set(key, timestamps);
    return { allowed: false, retryAfterSec };
  }

  timestamps.push(now);
  rateBuckets.set(key, timestamps);

  // Periodic cleanup to keep memory bounded
  if (rateBuckets.size > 2000) {
    for (const [k, list] of rateBuckets.entries()) {
      if (list.every((t) => t <= cutoff)) rateBuckets.delete(k);
    }
  }
  return { allowed: true, retryAfterSec: 0 };
}

export function clearRateLimit(key: string): void {
  rateBuckets.delete(key);
}

// ── Signed Role Unlock Token (Admin vs Employee) ─────────────────────────────
export interface RoleTokenPayload {
  uid: string;
  role: "admin" | "employee";
  emp: string | null;
  exp: number;
}

export function signRoleToken(
  uid: string,
  role: "admin" | "employee",
  emp: string | null = null,
  ttlMs = 12 * 60 * 60 * 1000,
): string {
  const payload: RoleTokenPayload = {
    uid,
    role,
    emp,
    exp: Date.now() + ttlMs,
  };
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = createHmac("sha256", getRoleSigningSecret())
    .update(body)
    .digest("base64url");
  return `${body}.${sig}`;
}

export function verifyRoleToken(
  token: string | null | undefined,
  expectedUid: string,
): RoleTokenPayload | null {
  if (!token) return null;
  const dot = token.indexOf(".");
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!body || !sig) return null;

  const expectedSig = createHmac("sha256", getRoleSigningSecret())
    .update(body)
    .digest("base64url");

  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as RoleTokenPayload;
    if (
      !parsed ||
      parsed.uid !== expectedUid ||
      (parsed.role !== "admin" && parsed.role !== "employee") ||
      typeof parsed.exp !== "number" ||
      parsed.exp < Date.now()
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function getRequestRolePayload(expectedUid: string): RoleTokenPayload | null {
  const req = getRequest();
  const token = req?.headers?.get("x-hami-role-token");
  return verifyRoleToken(token, expectedUid);
}

export function assertAdminRole(expectedUid: string): void {
  const payload = getRequestRolePayload(expectedUid);
  if (!payload || payload.role !== "admin") {
    throw new Error("Admin अनुमति आवश्यक छ। कृपया Admin PIN मार्फत पुन: अनलक गर्नुहोस्।");
  }
}

export function getClientIpHint(): string {
  const req = getRequest();
  const fwd = req?.headers?.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0]?.trim() || "unknown";
  return req?.headers?.get("x-real-ip") || "unknown";
}
