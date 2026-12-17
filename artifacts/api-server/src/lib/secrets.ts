import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { logger } from "./logger";

/**
 * Encrypts saved credentials with AES-256-GCM. The key comes from SECRETS_KEY
 * in the environment, never from the database, so a copy of the database alone
 * does not reveal the Daraja keys.
 */
let warned = false;
function key(): Buffer {
  const raw = process.env.SECRETS_KEY;
  if (!raw) {
    if (process.env.NODE_ENV === "production") throw new Error("SECRETS_KEY must be set to store payment credentials");
    if (!warned) {
      logger.warn("SECRETS_KEY is not set; using a development-only key");
      warned = true;
    }
    return createHash("sha256").update("drivevault-development-only").digest();
  }
  return createHash("sha256").update(raw).digest();
}

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `v1:${iv.toString("base64")}:${c.getAuthTag().toString("base64")}:${body.toString("base64")}`;
}

export function decryptSecret(stored: string | null | undefined): string | null {
  if (!stored) return null;
  const [v, iv, tag, body] = stored.split(":");
  if (v !== "v1" || !iv || !tag || !body) return null;
  try {
    const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64"));
    d.setAuthTag(Buffer.from(tag, "base64"));
    return Buffer.concat([d.update(Buffer.from(body, "base64")), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}
