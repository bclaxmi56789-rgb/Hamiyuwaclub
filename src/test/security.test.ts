import { describe, it, expect } from "vitest";
import {
  hashSecret,
  isHashedSecret,
  verifySecret,
  checkRateLimit,
  clearRateLimit,
  signRoleToken,
  verifyRoleToken,
} from "../lib/security.server";

describe("security.server", () => {
  it("hashes and verifies secrets with scrypt$", () => {
    const hashed = hashSecret("1234");
    expect(isHashedSecret(hashed)).toBe(true);
    expect(hashed).not.toContain("1234");
    expect(verifySecret("1234", hashed)).toEqual({ matched: true, needsUpgrade: false });
    expect(verifySecret("9999", hashed)).toEqual({ matched: false, needsUpgrade: false });
  });

  it("verifies legacy plaintext secrets and flags upgrade", () => {
    expect(verifySecret("4321", "4321")).toEqual({ matched: true, needsUpgrade: true });
    expect(verifySecret("1111", "4321")).toEqual({ matched: false, needsUpgrade: false });
  });

  it("enforces sliding-window rate limits and clears cleanly", () => {
    const key = `test-limit-${Date.now()}`;
    expect(checkRateLimit(key, 2, 60_000).allowed).toBe(true);
    expect(checkRateLimit(key, 2, 60_000).allowed).toBe(true);
    const blocked = checkRateLimit(key, 2, 60_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSec).toBeGreaterThan(0);

    clearRateLimit(key);
    expect(checkRateLimit(key, 2, 60_000).allowed).toBe(true);
  });

  it("signs and verifies role tokens bound to userId", () => {
    const token = signRoleToken("user-123", "admin", null);
    const verified = verifyRoleToken(token, "user-123");
    expect(verified?.role).toBe("admin");
    expect(verified?.uid).toBe("user-123");

    // Rejects mismatched userId or tampered token
    expect(verifyRoleToken(token, "other-user")).toBeNull();
    expect(verifyRoleToken(`${token}x`, "user-123")).toBeNull();

    // Rejects expired tokens
    const expired = signRoleToken("user-123", "employee", "emp-1", -1000);
    expect(verifyRoleToken(expired, "user-123")).toBeNull();
  });
});
