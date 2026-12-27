import { createHash, randomBytes, timingSafeEqual, createCipheriv, createDecipheriv } from "node:crypto";

const tokenRegex = /^[A-Za-z0-9_-]{43}$/;
export function tokenHash(token: string) {
  return tokenRegex.test(token) ? createHash("sha256").update(token).digest("hex") : null;
}
export function newToken() {
  const token = randomBytes(32).toString("base64url");
  const hash = tokenHash(token);
  if (!hash) throw new Error("Token encoding failed");
  return { token, hash };
}
export function constantTimeCode(actual: string, expected: string) {
  if (actual.length > 256 || expected.length < 16) return false;
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(actual), digest(expected));
}
export function isSameOrigin(origin: string | null, configured: string | undefined) {
  if (!origin || !configured) return false;
  try {
    const expected = new URL(configured);
    const given = new URL(origin);
    return ["https:", "http:"].includes(expected.protocol) && expected.origin === configured && given.origin === origin && given.origin === expected.origin;
  } catch {
    return false;
  }
}
function secretKey(secret: string) {
  if (!tokenRegex.test(secret)) throw new Error("AGENT_KEY_SECRET must be 32 random bytes in base64url");
  const key = Buffer.from(secret, "base64url");
  if (key.length !== 32 || key.toString("base64url") !== secret) throw new Error("Invalid key encoding");
  return key;
}
export function encryptKey(privateKey: string, context: string, secret: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secretKey(secret), iv);
  cipher.setAAD(Buffer.from("meshmind-agent-v1:" + context));
  const ciphertext = Buffer.concat([cipher.update(privateKey, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), ciphertext].map(x => x.toString("base64url")).join(".");
}
export function decryptKey(value: string, context: string, secret: string) {
  const parts = value.split(".");
  if (parts.length !== 3) throw new Error("Malformed encrypted key");
  const [iv, tag, ciphertext] = parts.map(part => Buffer.from(part, "base64url"));
  if (iv.length !== 12 || tag.length !== 16 || ciphertext.length < 1 || ciphertext.length > 2048) throw new Error("Malformed encrypted key");
  const decipher = createDecipheriv("aes-256-gcm", secretKey(secret), iv);
  decipher.setAAD(Buffer.from("meshmind-agent-v1:" + context));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}
