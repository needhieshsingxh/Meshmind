import { describe, expect, it } from "vitest";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { signEnvelope, verifyEnvelope } from "../src/domain/signatures";

const now = Date.parse("2026-12-27T14:00:00Z");
const agent = generateKeyPairSync("ed25519");
const attacker = generateKeyPairSync("ed25519");
const context = { agentId: "nova", runId: "run-1", scopeId: "fixture", action: "submit_report" as const, publicKey: agent.publicKey, now };
const payload = { count: 2, flaggedIds: ["S-001"] };
const fields = { agentId: context.agentId, runId: context.runId, scopeId: context.scopeId, action: context.action, nonce: randomUUID(), issuedAt: now, expiresAt: now + 60000 };

describe("signed agent messages", () => {
  it("accepts the registered key and commits to structured payload regardless of object key order", () => {
    const signed = signEnvelope(fields, payload, agent.privateKey);
    expect(verifyEnvelope(signed, { flaggedIds: ["S-001"], count: 2 }, context)).toEqual({ ok: true });
  });
  it("rejects impersonation and modified payloads", () => {
    expect(verifyEnvelope(signEnvelope(fields, payload, attacker.privateKey), payload, context)).toEqual({ ok: false, reason: "bad_signature" });
    expect(verifyEnvelope(signEnvelope(fields, payload, agent.privateKey), { ...payload, count: 3 }, context)).toEqual({ ok: false, reason: "payload_mismatch" });
  });
  it("rejects cross-run and cross-scope replay, expired envelopes, and wrong action", () => {
    const signed = signEnvelope(fields, payload, agent.privateKey);
    expect(verifyEnvelope(signed, payload, { ...context, runId: "run-2" })).toEqual({ ok: false, reason: "scope_mismatch" });
    expect(verifyEnvelope(signed, payload, { ...context, scopeId: "other" })).toEqual({ ok: false, reason: "scope_mismatch" });
    expect(verifyEnvelope(signed, payload, { ...context, action: "review" })).toEqual({ ok: false, reason: "scope_mismatch" });
    expect(verifyEnvelope(signed, payload, { ...context, now: now + 60001 })).toEqual({ ok: false, reason: "expired" });
  });
  it("fails closed on malformed envelopes", () => {
    expect(verifyEnvelope({ version: 999 }, payload, context)).toEqual({ ok: false, reason: "invalid_envelope" });
  });
});
