import { readFileSync } from "fs";
import { resolve } from "path";

/**
 * Load environment variables from .env.local (for use in custom server,
 * since Next.js auto-loads .env.local only for the Next.js build process).
 */
export function config(): void {
  if (process.env.NODE_ENV === "production") return;

  try {
    const envPath = resolve(process.cwd(), ".env.local");
    const content = readFileSync(envPath, "utf-8");

    for (const line of content.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;

      const eqIdx = trimmed.indexOf("=");
      if (eqIdx === -1) continue;

      const key = trimmed.slice(0, eqIdx).trim();
      const value = trimmed.slice(eqIdx + 1).trim();

      // Only set if not already defined in environment
      if (key && !(key in process.env)) {
        process.env[key] = value;
      }
    }
  } catch {
    // .env.local may not exist in all environments — that's fine
  }
}
