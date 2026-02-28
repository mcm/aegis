import { createHmac, randomBytes, timingSafeEqual } from "crypto";

const CSRF_SECRET =
  process.env.CSRF_SECRET ||
  process.env.OIDC_COOKIE_SECRET ||
  "csrf-dev-secret";

function sign(token: string): string {
  return createHmac("sha256", CSRF_SECRET).update(token).digest("hex");
}

export interface CsrfTokenPair {
  cookie: string; // token.signature — stored in HttpOnly cookie
  field: string;  // raw token — embedded as hidden form field
}

/**
 * Generate a CSRF token pair.
 * - cookie: "token.hmac" stored as an HttpOnly cookie
 * - field: raw token embedded in the form as a hidden field
 *
 * On validation, we re-HMAC the field value and compare to the cookie's signature.
 */
export function generateToken(): CsrfTokenPair {
  const token = randomBytes(32).toString("hex");
  const signature = sign(token);
  return {
    cookie: `${token}.${signature}`,
    field: token,
  };
}

/**
 * Validate CSRF token.
 * @param cookie  Value of the aegis_csrf cookie (token.signature)
 * @param field   Value of the hidden csrf_token form field (raw token)
 */
export function validateToken(cookie: string, field: string): boolean {
  if (!cookie || !field) return false;

  const dotIndex = cookie.lastIndexOf(".");
  if (dotIndex === -1) return false;

  const cookieToken = cookie.slice(0, dotIndex);
  const cookieSignature = cookie.slice(dotIndex + 1);

  // Verify HMAC
  const expectedSignature = sign(cookieToken);

  let signaturesMatch: boolean;
  try {
    signaturesMatch = timingSafeEqual(
      Buffer.from(cookieSignature, "hex"),
      Buffer.from(expectedSignature, "hex")
    );
  } catch {
    return false;
  }

  if (!signaturesMatch) return false;

  // Compare token to field value
  let tokensMatch: boolean;
  try {
    tokensMatch = timingSafeEqual(
      Buffer.from(cookieToken),
      Buffer.from(field)
    );
  } catch {
    return false;
  }

  return tokensMatch;
}
