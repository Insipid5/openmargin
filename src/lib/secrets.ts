import "server-only";
import { decryptWithAny, encrypt } from "@/lib/crypto";
import { appSecret, previousSecrets } from "@/lib/env";

/** Encrypts a stored credential with the current APP_SECRET. */
export function encryptSecret(plaintext: string): string {
  return encrypt(plaintext, appSecret());
}

/** Decrypts a stored credential with APP_SECRET, falling back to APP_SECRET_PREVIOUS during a rotation. */
export function decryptSecret(payload: string): string {
  return decryptWithAny(payload, [appSecret(), ...previousSecrets()]);
}
