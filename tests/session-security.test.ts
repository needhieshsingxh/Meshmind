import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { newToken, tokenHash, isSameOrigin, encryptKey, decryptKey, constantTimeCode } from "../src/domain/session-security";

describe("guest session and encrypted key boundaries", () => {
  it("generates independent 256-bit session tokens and stores only hashes", () => {
    const a = newToken(), b = newToken();
    expect(a.token).not.toBe(b.token);
    expect(a.hash).toBe(tokenHash(a.token));
    expect(a.hash).not.toBe(a.token);
    expect(tokenHash("weak")).toBeNull();
  });
  it("requires the exact configured origin, not a substring or URL path", () => {
    const origin = "https://meshmind.example";
    expect(isSameOrigin(origin, origin)).toBe(true);
    expect(isSameOrigin(null, origin)).toBe(false);
    expect(isSameOrigin("https://meshmind.example.evil.test", origin)).toBe(false);
    expect(isSameOrigin(origin + "/path", origin)).toBe(false);
  });
  it("uses authenticated encryption and binds the key to its session/agent", () => {
    const secret = randomBytes(32).toString("base64url");
    const encrypted = encryptKey("fixture-private-key", "session:agent", secret);
    expect(encrypted).not.toContain("fixture-private-key");
    expect(decryptKey(encrypted, "session:agent", secret)).toBe("fixture-private-key");
    expect(() => decryptKey(encrypted, "different:agent", secret)).toThrow();
    expect(() => decryptKey(encrypted, "session:agent", randomBytes(32).toString("base64url"))).toThrow();
  });
  it("compares access code with fixed length digest, rejects unsafe configuration", () => {
    expect(constantTimeCode("demo-code-with-16-chars", "demo-code-with-16-chars")).toBe(true);
    expect(constantTimeCode("wrong", "demo-code-with-16-chars")).toBe(false);
    expect(constantTimeCode("short", "short")).toBe(false);
  });
});
