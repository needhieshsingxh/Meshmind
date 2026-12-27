import { createHash, sign, verify, type KeyObject } from "node:crypto";
import { z } from "zod";

const identifier = z.string().min(1).max(100).regex(/^[\w-]+$/);
const fieldsSchema = z.object({
  agentId: identifier,
  runId: identifier,
  scopeId: identifier,
  action: z.enum(["submit_report", "verify_report", "review", "delegate"]),
  nonce: z.uuid(),
  issuedAt: z.number().int().nonnegative().safe(),
  expiresAt: z.number().int().nonnegative().safe(),
}).strict();
const unsignedSchema = fieldsSchema.extend({ version: z.literal(1), payloadDigest: z.string().regex(/^[a-f0-9]{64}$/) });
const envelopeSchema = unsignedSchema.extend({ signature: z.string().regex(/^[A-Za-z0-9_-]{86}$/) });
type Fields = z.infer<typeof fieldsSchema>;
type Envelope = z.infer<typeof envelopeSchema>;
type Context = Pick<Fields, "agentId" | "runId" | "scopeId" | "action"> & { publicKey: KeyObject; now: number };

function canonical(value: z.infer<ReturnType<typeof z.json>>): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  return "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + canonical(value[key])).join(",") + "}";
}
function bytes(value: unknown) {
  return Buffer.from(canonical(z.json().parse(value)), "utf8");
}
function digest(payload: unknown) {
  return createHash("sha256").update(bytes(payload)).digest("hex");
}
export function fingerprint(publicKey: KeyObject) {
  return createHash("sha256").update(publicKey.export({ type: "spki", format: "der" })).digest("hex");
}
export function signEnvelope(fields: Fields, payload: unknown, privateKey: KeyObject): Envelope {
  if (privateKey.type !== "private" || privateKey.asymmetricKeyType !== "ed25519") throw new Error("Expected Ed25519 private key");
  const unsigned = unsignedSchema.parse({ ...fieldsSchema.parse(fields), version: 1, payloadDigest: digest(payload) });
  return { ...unsigned, signature: sign(null, bytes(unsigned), privateKey).toString("base64url") };
}

// Successful cryptographic verification is NOT authorization or replay consumption.
// The repository must atomically check active run/permissions and consume the nonce before applying any effect.
export function verifyEnvelope(input: unknown, payload: unknown, context: Context):
  { ok: true } | { ok: false; reason: "invalid_envelope" | "scope_mismatch" | "expired" | "payload_mismatch" | "bad_signature" } {
  const parsed = envelopeSchema.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "invalid_envelope" };
  const { signature, ...unsigned } = parsed.data;
  if (unsigned.agentId !== context.agentId || unsigned.runId !== context.runId || unsigned.scopeId !== context.scopeId || unsigned.action !== context.action) return { ok: false, reason: "scope_mismatch" };
  if (unsigned.expiresAt <= context.now || unsigned.issuedAt > context.now + 5000 || unsigned.expiresAt <= unsigned.issuedAt || unsigned.expiresAt - unsigned.issuedAt > 300000) return { ok: false, reason: "expired" };
  try {
    if (unsigned.payloadDigest !== digest(payload)) return { ok: false, reason: "payload_mismatch" };
    if (context.publicKey.type !== "public" || context.publicKey.asymmetricKeyType !== "ed25519" || !verify(null, bytes(unsigned), context.publicKey, Buffer.from(signature, "base64url"))) return { ok: false, reason: "bad_signature" };
  } catch {
    return { ok: false, reason: "invalid_envelope" };
  }
  return { ok: true };
}
