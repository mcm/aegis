import { createHash } from "crypto";

const ARGON2_OPTIONS = {
  memoryCost: 65536,
  timeCost: 3,
  parallelism: 4,
};

export async function hashPassword(plain: string): Promise<string> {
  try {
    const argon2 = await import("@node-rs/argon2");
    return argon2.hash(plain, {
      ...ARGON2_OPTIONS,
      algorithm: 2, // Argon2id
    });
  } catch {
    const bcrypt = await import("bcryptjs");
    const hashFn = (bcrypt as unknown as { default?: { hash: typeof bcrypt.hash } }).default?.hash ?? bcrypt.hash;
    return hashFn(plain, 12);
  }
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  try {
    const argon2 = await import("@node-rs/argon2");
    return argon2.verify(hash, plain);
  } catch {
    const bcrypt = await import("bcryptjs");
    const compareFn = (bcrypt as unknown as { default?: { compare: typeof bcrypt.compare } }).default?.compare ?? bcrypt.compare;
    return compareFn(plain, hash);
  }
}

export async function checkBreached(password: string): Promise<boolean> {
  const sha1 = createHash("sha1").update(password).digest("hex").toUpperCase();
  const prefix = sha1.slice(0, 5);
  const suffix = sha1.slice(5);
  try {
    const response = await fetch(`https://api.pwnedpasswords.com/range/${prefix}`, {
      headers: { "Add-Padding": "true" },
    });
    if (!response.ok) return false;
    const text = await response.text();
    for (const line of text.split("\n")) {
      const [hashSuffix, countStr] = line.split(":");
      if (hashSuffix?.trim().toUpperCase() === suffix) {
        return parseInt(countStr?.trim() ?? "0", 10) > 0;
      }
    }
    return false;
  } catch {
    return false;
  }
}
