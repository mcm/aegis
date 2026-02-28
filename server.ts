import { createServer, IncomingMessage, ServerResponse } from "http";
import { randomUUID } from "crypto";
import { parse } from "url";
import next from "next";
import { getProvider, verifyUserCredentials } from "./src/lib/oidc/provider";
import { logEvent, AuditEventType } from "./src/lib/audit/log";
import { createSession, getSession } from "./src/lib/auth/session";
import { checkRateLimit } from "./src/lib/security/rate-limit";
import { checkLockout, recordFailure, clearFailures } from "./src/lib/security/lockout";
import { generateToken, validateToken } from "./src/lib/security/csrf";
import { getUserGroups } from "./src/lib/db/groups";
import { getUserByEmail } from "./src/lib/db/users";
import { evaluateMfaRequired, hasAnyMfaFactor, getUserFactors } from "./src/lib/auth/mfa-policy";
import { generateSecret, verifyCode, verifyCodeSafe, enrollTotp, verifyAndGetTotpSecret, updateTotpLastUsed } from "./src/lib/auth/totp";
import { verifyAuthenticationForUser, verifyRegistrationForUser } from "./src/lib/auth/webauthn";
import { createDeviceTrust, validateDeviceTrust } from "./src/lib/auth/device-trust";
import Redis from "ioredis";

const dev = process.env.NODE_ENV !== "production";
const isProduction = process.env.NODE_ENV === "production";
const secureCookieFlag = isProduction ? "; Secure" : "";
const hostname = "0.0.0.0";
const port = parseInt(process.env.PORT || "3000", 10);
const publicUrl = process.env.OIDC_ISSUER || `http://localhost:${port}`;

// OIDC protocol paths (excluding /interaction which is now handled separately)
const OIDC_PATHS = [
  "/.well-known/openid-configuration",
  "/.well-known/oauth-authorization-server",
  "/auth",
  "/token",
  "/jwks",
  "/session",
  "/me",
  "/device",
  "/request",
  "/reg",
  "/certs",
  "/introspect",
  "/revoke",
  "/userinfo",
  "/end-session",
  "/backchannel",
  "/token/introspection",
  "/token/revocation",
];

function isOidcPath(pathname: string): boolean {
  return OIDC_PATHS.some(
    (p) => pathname === p || pathname.startsWith(p + "/")
  );
}

function getClientIp(req: IncomingMessage): string {
  const forwarded = req.headers["x-forwarded-for"];
  if (forwarded) {
    return (typeof forwarded === "string" ? forwarded : forwarded[0]).split(",")[0].trim();
  }
  return req.socket?.remoteAddress ?? "unknown";
}

async function parseBody(req: IncomingMessage): Promise<Record<string, string>> {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      const params: Record<string, string> = {};
      for (const part of body.split("&")) {
        const eqIdx = part.indexOf("=");
        if (eqIdx === -1) {
          if (part) {
            const k = decodeURIComponent(part.replace(/\+/g, " "));
            params[k] = "";
          }
          continue;
        }
        const k = decodeURIComponent(part.slice(0, eqIdx).replace(/\+/g, " "));
        const v = decodeURIComponent(part.slice(eqIdx + 1).replace(/\+/g, " "));
        if (k) params[k] = v;
      }
      resolve(params);
    });
    req.on("error", reject);
  });
}

async function parseJsonBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(new Error("Invalid JSON"));
      }
    });
    req.on("error", reject);
  });
}

function parseCookies(req: IncomingMessage): Record<string, string> {
  const cookieHeader = req.headers["cookie"] ?? "";
  const cookies: Record<string, string> = {};
  for (const part of cookieHeader.split(";")) {
    const trimmed = part.trim();
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const k = trimmed.slice(0, eqIdx).trim();
    const v = trimmed.slice(eqIdx + 1).trim();
    if (k) cookies[k] = v;
  }
  return cookies;
}

let redisInstance: Redis | null = null;
function getRedis(): Redis {
  if (!redisInstance) {
    redisInstance = new Redis(process.env.REDIS_URL || "redis://localhost:6379");
  }
  return redisInstance;
}

async function handleInteraction(
  provider: Awaited<ReturnType<typeof getProvider>>,
  req: IncomingMessage,
  res: ServerResponse,
  uid: string,
  method: string,
  subpath: string
): Promise<void> {
  try {
    if (method === "GET") {
      // Check for existing SSO session cookie
      const cookies = parseCookies(req);
      const ssoSessionId = cookies["aegis_session"];

      if (ssoSessionId) {
        const existingSession = await getSession(ssoSessionId);
        if (existingSession) {
          // Check if this is a login interaction — if so, auto-complete it
          const details = await provider.interactionDetails(req, res);
          if (details.prompt.name === "login") {
            // Check MFA requirement for SSO auto-complete
            const { required: mfaRequired } = await evaluateMfaRequired(
              existingSession.userId,
              existingSession.groups
            );

            if (mfaRequired) {
              const deviceTrustCookie = cookies["aegis_device_trust"];
              const deviceTrusted =
                deviceTrustCookie &&
                validateDeviceTrust(deviceTrustCookie, existingSession.userId);

              if (!deviceTrusted) {
                // Store pending login state
                await getRedis().setex(`mfa:pending_login:${uid}`, 300, existingSession.userId);

                logEvent({
                  eventType: AuditEventType.MFA_CHALLENGE,
                  userId: existingSession.userId,
                  ipAddress: getClientIp(req),
                  outcome: 'success',
                }).catch(console.error);

                const factors = await getUserFactors(existingSession.userId);
                const methods = [
                  factors.totp ? "totp" : null,
                  factors.webauthn.length > 0 ? "webauthn" : null,
                ]
                  .filter(Boolean)
                  .join(",");

                const { cookie: csrfCookie, field: csrfField } = generateToken();
                res.writeHead(302, {
                  "Set-Cookie": `aegis_csrf=${csrfCookie}; HttpOnly; SameSite=Strict; Path=/${secureCookieFlag}`,
                  Location: `/mfa?uid=${uid}&methods=${methods}&csrfToken=${encodeURIComponent(csrfField)}`,
                });
                res.end();
                return;
              }
            }

            await provider.interactionFinished(
              req,
              res,
              { login: { accountId: existingSession.userId } },
              { mergeWithLastSubmission: false }
            );
            return;
          }
        }
      }

      // Generate CSRF token for the login/consent page
      const { cookie: csrfCookie, field: csrfField } = generateToken();

      // Get interaction details to determine prompt type
      const details = await provider.interactionDetails(req, res);
      const prompt = details.prompt.name;

      // Set CSRF cookie BEFORE writing headers
      const csrfCookieHeader = `aegis_csrf=${csrfCookie}; HttpOnly; SameSite=Strict; Path=/${secureCookieFlag}`;

      if (prompt === "login") {
        res.writeHead(302, {
          "Set-Cookie": csrfCookieHeader,
          Location: `/login?uid=${uid}&csrfToken=${encodeURIComponent(csrfField)}`,
        });
        res.end();
      } else if (prompt === "consent") {
        res.writeHead(302, {
          "Set-Cookie": csrfCookieHeader,
          Location: `/consent?uid=${uid}&csrfToken=${encodeURIComponent(csrfField)}`,
        });
        res.end();
      } else {
        res.writeHead(400, { "Content-Type": "text/plain" });
        res.end(`Unknown prompt: ${prompt}`);
      }
    } else if (method === "POST" && subpath === "/login") {
      const body = await parseBody(req);
      const { email, password } = body;
      const ip = getClientIp(req);
      const userAgent = req.headers["user-agent"] ?? null;

      // 1. Validate CSRF token
      const cookies = parseCookies(req);
      const csrfCookieValue = cookies["aegis_csrf"] ?? "";
      const csrfFieldValue = body["csrf_token"] ?? "";

      if (!validateToken(csrfCookieValue, csrfFieldValue)) {
        res.writeHead(403, { "Content-Type": "text/plain" });
        res.end("CSRF validation failed");
        return;
      }

      // 2. Check lockout
      const lockoutResult = await checkLockout(email);
      if (lockoutResult.locked) {
        res.writeHead(302, {
          Location: `/login?uid=${uid}&locked=1`,
        });
        res.end();
        return;
      }

      // 3. Check rate limits
      const emailRateLimit = await checkRateLimit("email", email, 5, 60);
      if (!emailRateLimit.allowed) {
        res.writeHead(302, {
          Location: `/login?uid=${uid}&error=rate_limited`,
        });
        res.end();
        return;
      }

      const ipRateLimit = await checkRateLimit("ip", ip, 20, 60);
      if (!ipRateLimit.allowed) {
        res.writeHead(302, {
          Location: `/login?uid=${uid}&error=rate_limited`,
        });
        res.end();
        return;
      }

      // 4. Verify credentials
      const account = await verifyUserCredentials(email, password);
      if (!account) {
        // Record failure for lockout tracking
        await recordFailure(email);

        // Log failed login attempt
        await logEvent({
          eventType: AuditEventType.LOGIN_FAILURE,
          ipAddress: ip,
          userAgent,
          outcome: "failure",
          metadata: { email },
        });

        // Redirect back to login with error (re-generate CSRF for next attempt)
        const { cookie: newCsrfCookie, field: newCsrfField } = generateToken();
        res.writeHead(302, {
          "Set-Cookie": `aegis_csrf=${newCsrfCookie}; HttpOnly; SameSite=Strict; Path=/${secureCookieFlag}`,
          Location: `/login?uid=${uid}&error=invalid_credentials&csrfToken=${encodeURIComponent(newCsrfField)}`,
        });
        res.end();
        return;
      }

      // 5. Successful auth — clear lockout failures
      await clearFailures(email);

      // 6. Log successful login
      await logEvent({
        userId: account.accountId,
        eventType: AuditEventType.LOGIN_SUCCESS,
        ipAddress: ip,
        userAgent,
        outcome: "success",
        metadata: { email },
      });

      // 7. Get user groups
      const userGroupObjects = await getUserGroups(account.accountId);
      const groupNames = userGroupObjects.map((g) => g.name);

      // 8. Check MFA requirement
      const { required: mfaRequired } = await evaluateMfaRequired(account.accountId, groupNames);

      if (mfaRequired) {
        const deviceTrustCookie = parseCookies(req)["aegis_device_trust"];
        const deviceTrusted =
          deviceTrustCookie && validateDeviceTrust(deviceTrustCookie, account.accountId);

        if (!deviceTrusted) {
          // Store pending login in Redis
          await getRedis().setex(`mfa:pending_login:${uid}`, 300, account.accountId);

          logEvent({
            eventType: AuditEventType.MFA_CHALLENGE,
            userId: account.accountId,
            ipAddress: ip,
            outcome: 'success',
          }).catch(console.error);

          const hasFactors = await hasAnyMfaFactor(account.accountId);
          const { cookie: newCsrfCookie, field: newCsrfField } = generateToken();

          // Create SSO session (partial — MFA not yet complete)
          const sessionId = await createSession(
            account.accountId,
            { ipAddress: ip, userAgent: userAgent ?? "" },
            groupNames
          );
          const cookiesToSet = [
            `aegis_session=${sessionId}; HttpOnly; SameSite=Lax; Path=/; Max-Age=86400${secureCookieFlag}`,
            `aegis_csrf=${newCsrfCookie}; HttpOnly; SameSite=Strict; Path=/${secureCookieFlag}`,
          ];

          if (!hasFactors) {
            // No MFA factors yet — redirect to enrollment
            // Get user email for TOTP secret generation
            const user = await getUserByEmail(email);
            if (user) {
              const totpData = await generateSecret(user.email);
              await getRedis().setex(
                `mfa:pending_totp:${uid}`,
                300,
                JSON.stringify(totpData)
              );
            }

            res.setHeader("Set-Cookie", cookiesToSet);
            res.writeHead(302, {
              Location: `/enroll-mfa?uid=${uid}&csrfToken=${encodeURIComponent(newCsrfField)}`,
            });
            res.end();
          } else {
            // Has MFA factors — redirect to MFA verification
            const factors = await getUserFactors(account.accountId);
            const methods = [
              factors.totp ? "totp" : null,
              factors.webauthn.length > 0 ? "webauthn" : null,
            ]
              .filter(Boolean)
              .join(",");

            res.setHeader("Set-Cookie", cookiesToSet);
            res.writeHead(302, {
              Location: `/mfa?uid=${uid}&methods=${methods}&csrfToken=${encodeURIComponent(newCsrfField)}`,
            });
            res.end();
          }
          return;
        }
      }

      // MFA not required or device trusted — proceed normally

      // 9. Create SSO session
      const sessionId = await createSession(
        account.accountId,
        { ipAddress: ip, userAgent: userAgent ?? "" },
        groupNames
      );

      // 10. Set session cookie BEFORE calling interactionFinished
      res.setHeader("Set-Cookie", [
        `aegis_session=${sessionId}; HttpOnly; SameSite=Lax; Path=/; Max-Age=86400${secureCookieFlag}`,
      ]);

      const result = {
        login: {
          accountId: account.accountId,
        },
      };
      await provider.interactionFinished(req, res, result, {
        mergeWithLastSubmission: false,
      });

    } else if (method === "POST" && subpath === "/mfa") {
      // Handle MFA verification (TOTP or WebAuthn)
      const redis = getRedis();
      const oidcAccountId = await redis.get(`mfa:pending_login:${uid}`);
      const portalAccountId = oidcAccountId ? null : await redis.get(`portal:mfa:pending:${uid}`);
      const accountId = oidcAccountId ?? portalAccountId;
      const isPortalFlow = !oidcAccountId && !!portalAccountId;

      if (!accountId) {
        res.writeHead(302, {
          Location: `/login?uid=${uid}&error=expired`,
        });
        res.end();
        return;
      }

      // Rate limit MFA attempts: 5 per minute per user, 20 per minute per IP
      const clientIp = getClientIp(req);
      const [mfaEmailRate, mfaIpRate] = await Promise.all([
        checkRateLimit("email", `mfa:${accountId}`, 5, 60),
        checkRateLimit("ip", `mfa:${clientIp}`, 20, 60),
      ]);
      if (!mfaEmailRate.allowed || !mfaIpRate.allowed) {
        const contentType = req.headers["content-type"] || "";
        if (contentType.includes("application/json")) {
          res.writeHead(429, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Too many MFA attempts. Please wait and try again." }));
        } else {
          res.writeHead(302, {
            Location: `/mfa?uid=${uid}&error=rate_limited`,
          });
          res.end();
        }
        return;
      }

      const contentType = req.headers["content-type"] || "";
      let mfaType: string;
      let code: string | undefined;
      let trustDevice = false;
      let webauthnResponse: unknown;

      if (contentType.includes("application/json")) {
        const jsonBody = (await parseJsonBody(req)) as Record<string, unknown>;

        // CSRF validation for JSON requests (csrf_token in body)
        const csrfFieldValue = (jsonBody["csrf_token"] as string) ?? "";
        const cookies = parseCookies(req);
        const csrfCookieValue = cookies["aegis_csrf"] ?? "";
        if (!csrfFieldValue || !validateToken(csrfCookieValue, csrfFieldValue)) {
          res.writeHead(403, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "CSRF validation failed" }));
          return;
        }

        mfaType = (jsonBody["type"] as string) ?? "";
        webauthnResponse = jsonBody["response"];
      } else {
        const body = await parseBody(req);

        // CSRF validation
        const cookies = parseCookies(req);
        const csrfCookieValue = cookies["aegis_csrf"] ?? "";
        const csrfFieldValue = body["csrf_token"] ?? "";
        if (!validateToken(csrfCookieValue, csrfFieldValue)) {
          res.writeHead(403, { "Content-Type": "text/plain" });
          res.end("CSRF validation failed");
          return;
        }

        mfaType = body["type"] ?? "";
        code = body["code"];
        trustDevice = body["trust_device"] === "1";
      }

      let mfaVerified = false;

      if (mfaType === "totp") {
        const secret = await verifyAndGetTotpSecret(accountId);
        if (secret && code && await verifyCodeSafe(accountId, secret, code)) {
          await updateTotpLastUsed(accountId);
          mfaVerified = true;
          logEvent({
            eventType: AuditEventType.MFA_SUCCESS,
            userId: accountId,
            ipAddress: getClientIp(req),
            outcome: 'success',
            metadata: { method: 'totp' },
          }).catch(console.error);
        }
      } else if (mfaType === "webauthn") {
        const result = await verifyAuthenticationForUser(
          accountId,
          webauthnResponse as any
        );
        mfaVerified = result.verified;
        if (result.verified) {
          logEvent({
            eventType: AuditEventType.MFA_SUCCESS,
            userId: accountId,
            ipAddress: getClientIp(req),
            outcome: 'success',
            metadata: { method: 'webauthn' },
          }).catch(console.error);
        }
      }

      if (!mfaVerified) {
        logEvent({
          eventType: AuditEventType.MFA_FAILURE,
          userId: accountId,
          ipAddress: getClientIp(req),
          outcome: 'failure',
          metadata: { method: mfaType },
        }).catch(console.error);

        if (contentType.includes("application/json")) {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ verified: false, error: "mfa_failed" }));
        } else {
          const { cookie: newCsrfCookie, field: newCsrfField } = generateToken();
          res.writeHead(302, {
            "Set-Cookie": `aegis_csrf=${newCsrfCookie}; HttpOnly; SameSite=Strict; Path=/${secureCookieFlag}`,
            Location: `/mfa?uid=${uid}&error=invalid_code&csrfToken=${encodeURIComponent(newCsrfField)}`,
          });
          res.end();
        }
        return;
      }

      // MFA verified — clear pending state and complete login
      const cookiesToSet: string[] = [];
      if (trustDevice) {
        const { cookieValue, maxAge } = createDeviceTrust(accountId);
        cookiesToSet.push(
          `aegis_device_trust=${cookieValue}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secureCookieFlag}`
        );
      }

      if (isPortalFlow) {
        // Portal flow: create session and redirect to dashboard
        await redis.del(`portal:mfa:pending:${uid}`);
        const userGroupObjects = await getUserGroups(accountId);
        const groupNames = userGroupObjects.map((g) => g.name);
        const sessionId = await createSession(
          accountId,
          { ipAddress: getClientIp(req), userAgent: req.headers["user-agent"] ?? "" },
          groupNames
        );
        cookiesToSet.unshift(
          `aegis_session=${sessionId}; HttpOnly; SameSite=Lax; Path=/; Max-Age=86400${secureCookieFlag}`
        );
        if (contentType.includes("application/json")) {
          res.setHeader("Set-Cookie", cookiesToSet);
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ verified: true, redirect: "/admin/dashboard" }));
        } else {
          res.setHeader("Set-Cookie", cookiesToSet);
          res.writeHead(302, { Location: "/admin/dashboard" });
          res.end();
        }
        return;
      }

      // OIDC flow: complete the interaction
      await redis.del(`mfa:pending_login:${uid}`);

      if (cookiesToSet.length > 0) {
        res.setHeader("Set-Cookie", cookiesToSet);
      }

      if (contentType.includes("application/json")) {
        // For JSON requests, send redirect URL and let client handle it
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ verified: true }));
        return;
      }

      // Complete the OIDC interaction
      await provider.interactionFinished(
        req,
        res,
        { login: { accountId } },
        { mergeWithLastSubmission: false }
      );

    } else if (method === "POST" && subpath === "/enroll-totp-init") {
      // Generate TOTP secret and store in Redis, then redirect to enrollment page
      const body = await parseBody(req);
      const cookies = parseCookies(req);
      const csrfCookieValue = cookies["aegis_csrf"] ?? "";
      const csrfFieldValue = body["csrf_token"] ?? "";

      if (!validateToken(csrfCookieValue, csrfFieldValue)) {
        res.writeHead(403, { "Content-Type": "text/plain" });
        res.end("CSRF validation failed");
        return;
      }

      const redis = getRedis();
      const oidcInitAccountId = await redis.get(`mfa:pending_login:${uid}`);
      const portalInitAccountId = oidcInitAccountId ? null : await redis.get(`portal:mfa:pending:${uid}`);
      const accountId = oidcInitAccountId ?? portalInitAccountId;

      if (!accountId) {
        res.writeHead(302, {
          Location: `/login?uid=${uid}&error=expired`,
        });
        res.end();
        return;
      }

      // Get user email
      const { getUserById } = await import("./src/lib/db/users");
      const user = await getUserById(accountId);

      if (!user) {
        res.writeHead(302, {
          Location: `/login?uid=${uid}&error=expired`,
        });
        res.end();
        return;
      }

      const totpData = await generateSecret(user.email);
      await redis.setex(`mfa:pending_totp:${uid}`, 300, JSON.stringify(totpData));

      const { cookie: newCsrfCookie, field: newCsrfField } = generateToken();
      res.writeHead(302, {
        "Set-Cookie": `aegis_csrf=${newCsrfCookie}; HttpOnly; SameSite=Strict; Path=/${secureCookieFlag}`,
        Location: `/enroll-mfa?uid=${uid}&csrfToken=${encodeURIComponent(newCsrfField)}`,
      });
      res.end();

    } else if (method === "POST" && subpath === "/enroll-mfa") {
      // Handle MFA enrollment (TOTP verification or WebAuthn registration)
      const redis = getRedis();
      const oidcEnrollAccountId = await redis.get(`mfa:pending_login:${uid}`);
      const portalEnrollAccountId = oidcEnrollAccountId ? null : await redis.get(`portal:mfa:pending:${uid}`);
      const accountId = oidcEnrollAccountId ?? portalEnrollAccountId;
      const isPortalEnrollFlow = !oidcEnrollAccountId && !!portalEnrollAccountId;

      if (!accountId) {
        res.writeHead(302, {
          Location: `/login?uid=${uid}&error=expired`,
        });
        res.end();
        return;
      }

      const contentType = req.headers["content-type"] || "";
      let enrollType: string;
      let code: string | undefined;
      let deviceName: string | undefined;
      let webauthnResponse: unknown;

      if (contentType.includes("application/json")) {
        const jsonBody = (await parseJsonBody(req)) as Record<string, unknown>;

        const csrfFieldValue = (jsonBody["csrf_token"] as string) ?? "";
        const cookies = parseCookies(req);
        const csrfCookieValue = cookies["aegis_csrf"] ?? "";
        if (!csrfFieldValue || !validateToken(csrfCookieValue, csrfFieldValue)) {
          res.writeHead(403, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "CSRF validation failed" }));
          return;
        }

        enrollType = (jsonBody["type"] as string) ?? "";
        deviceName = (jsonBody["deviceName"] as string) ?? "Security Key";
        webauthnResponse = jsonBody["response"];
      } else {
        const body = await parseBody(req);
        const cookies = parseCookies(req);
        const csrfCookieValue = cookies["aegis_csrf"] ?? "";
        const csrfFieldValue = body["csrf_token"] ?? "";

        if (!validateToken(csrfCookieValue, csrfFieldValue)) {
          res.writeHead(403, { "Content-Type": "text/plain" });
          res.end("CSRF validation failed");
          return;
        }

        enrollType = body["type"] ?? "";
        code = body["code"];
      }

      if (enrollType === "totp") {
        // Retrieve the pending TOTP secret
        const pendingData = await redis.get(`mfa:pending_totp:${uid}`);
        if (!pendingData) {
          const { cookie: newCsrfCookie, field: newCsrfField } = generateToken();
          res.writeHead(302, {
            "Set-Cookie": `aegis_csrf=${newCsrfCookie}; HttpOnly; SameSite=Strict; Path=/${secureCookieFlag}`,
            Location: `/enroll-mfa?uid=${uid}&error=enrollment_failed&csrfToken=${encodeURIComponent(newCsrfField)}`,
          });
          res.end();
          return;
        }

        const { secret } = JSON.parse(pendingData) as { secret: string; uri: string; qrDataUrl: string };

        if (!code || !await verifyCodeSafe(accountId, secret, code)) {
          const { cookie: newCsrfCookie, field: newCsrfField } = generateToken();
          res.writeHead(302, {
            "Set-Cookie": `aegis_csrf=${newCsrfCookie}; HttpOnly; SameSite=Strict; Path=/${secureCookieFlag}`,
            Location: `/enroll-mfa?uid=${uid}&error=invalid_code&csrfToken=${encodeURIComponent(newCsrfField)}`,
          });
          res.end();
          return;
        }

        // Enroll the TOTP secret
        await enrollTotp(accountId, secret);
        await redis.del(`mfa:pending_totp:${uid}`);

        logEvent({
          eventType: AuditEventType.MFA_ENROLLED,
          userId: accountId,
          ipAddress: getClientIp(req),
          outcome: 'success',
          metadata: { method: 'totp' },
        }).catch(console.error);

        if (isPortalEnrollFlow) {
          await redis.del(`portal:mfa:pending:${uid}`);
          const userGroupObjects = await getUserGroups(accountId);
          const groupNames = userGroupObjects.map((g) => g.name);
          const sessionId = await createSession(
            accountId,
            { ipAddress: getClientIp(req), userAgent: req.headers["user-agent"] ?? "" },
            groupNames
          );
          res.setHeader("Set-Cookie", [
            `aegis_session=${sessionId}; HttpOnly; SameSite=Lax; Path=/; Max-Age=86400${secureCookieFlag}`,
          ]);
          res.writeHead(302, { Location: "/admin/dashboard" });
          res.end();
          return;
        }

        await redis.del(`mfa:pending_login:${uid}`);

        // Complete the OIDC interaction
        await provider.interactionFinished(
          req,
          res,
          { login: { accountId } },
          { mergeWithLastSubmission: false }
        );

      } else if (enrollType === "webauthn") {
        const result = await verifyRegistrationForUser(
          accountId,
          deviceName || "Security Key",
          webauthnResponse as any
        );

        if (!result.verified) {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ verified: false, error: "enrollment_failed" }));
          return;
        }

        logEvent({
          eventType: AuditEventType.MFA_ENROLLED,
          userId: accountId,
          ipAddress: getClientIp(req),
          outcome: 'success',
          metadata: { method: 'webauthn' },
        }).catch(console.error);

        if (isPortalEnrollFlow) {
          await redis.del(`portal:mfa:pending:${uid}`);
          const userGroupObjects = await getUserGroups(accountId);
          const groupNames = userGroupObjects.map((g) => g.name);
          const sessionId = await createSession(
            accountId,
            { ipAddress: getClientIp(req), userAgent: req.headers["user-agent"] ?? "" },
            groupNames
          );
          res.setHeader("Set-Cookie", [
            `aegis_session=${sessionId}; HttpOnly; SameSite=Lax; Path=/; Max-Age=86400${secureCookieFlag}`,
          ]);
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ verified: true, redirect: "/admin/dashboard" }));
          return;
        }

        await redis.del(`mfa:pending_login:${uid}`);

        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ verified: true }));

      } else {
        res.writeHead(400, { "Content-Type": "text/plain" });
        res.end("Invalid enrollment type");
      }

    } else if (method === "POST" && subpath === "/consent") {
      // 1. Validate CSRF token
      const cookies = parseCookies(req);
      const body = await parseBody(req);
      const csrfCookieValue = cookies["aegis_csrf"] ?? "";
      const csrfFieldValue = body["csrf_token"] ?? "";

      if (!validateToken(csrfCookieValue, csrfFieldValue)) {
        res.writeHead(403, { "Content-Type": "text/plain" });
        res.end("CSRF validation failed");
        return;
      }

      const details = await provider.interactionDetails(req, res);
      const ip = getClientIp(req);
      const userAgent = req.headers["user-agent"] ?? null;

      let grant: InstanceType<typeof provider.Grant>;

      if (details.grantId) {
        const existingGrant = await provider.Grant.find(details.grantId);
        if (!existingGrant) {
          throw new Error(`Grant not found: ${details.grantId}`);
        }
        grant = existingGrant;
      } else {
        grant = new provider.Grant({
          accountId: (details.session as { accountId: string }).accountId,
          clientId: (details.params as { client_id: string }).client_id,
        });
      }

      const scopes = body.scopes?.split(" ") ?? [];
      if (scopes.length > 0) {
        grant.addOIDCScope(scopes.join(" "));
      }

      const grantId = await grant.save();

      // Log consent granted
      const sessionAccountId = (details.session as { accountId: string }).accountId;
      const clientId = (details.params as { client_id: string }).client_id;
      await logEvent({
        userId: sessionAccountId,
        eventType: AuditEventType.CONSENT_GRANTED,
        ipAddress: ip,
        userAgent,
        outcome: "success",
        metadata: { clientId, scopes },
      });

      const result = {
        consent: {
          grantId,
        },
      };
      await provider.interactionFinished(req, res, result, {
        mergeWithLastSubmission: true,
      });
    } else {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Not found");
    }
  } catch (err: unknown) {
    console.error("[interaction] Error:", err);
    if (!res.headersSent) {
      res.writeHead(500, { "Content-Type": "text/plain" });
      res.end("Internal error");
    }
  }
}

async function handlePortalLogin(
  req: IncomingMessage,
  res: ServerResponse,
  method: string
): Promise<void> {
  // GET — let Next.js render the page
  if (method !== "POST") {
    // Next.js will handle the GET via its own routing; this branch shouldn't be hit
    // because only POST comes here (GET falls through to Next.js handle below).
    // But be safe:
    res.writeHead(405, { "Content-Type": "text/plain" });
    res.end("Method Not Allowed");
    return;
  }

  try {
    const body = await parseBody(req);
    const { email, password } = body;
    const ip = getClientIp(req);
    const userAgent = req.headers["user-agent"] ?? null;

    // CSRF validation
    const cookies = parseCookies(req);
    const csrfCookieValue = cookies["aegis_csrf"] ?? "";
    const csrfFieldValue = body["csrf_token"] ?? "";
    if (!validateToken(csrfCookieValue, csrfFieldValue)) {
      res.writeHead(302, { Location: "/portal/login?error=csrf" });
      res.end();
      return;
    }

    // Rate limiting
    const [emailRate, ipRate] = await Promise.all([
      checkRateLimit("email", email, 5, 60),
      checkRateLimit("ip", ip, 20, 60),
    ]);
    if (!emailRate.allowed || !ipRate.allowed) {
      res.writeHead(302, { Location: "/portal/login?error=rate_limited" });
      res.end();
      return;
    }

    // Account lockout
    const lockout = await checkLockout(email);
    if (lockout.locked) {
      res.writeHead(302, { Location: "/portal/login?error=locked" });
      res.end();
      return;
    }

    const { verifyUserCredentials } = await import("./src/lib/oidc/provider");
    const account = await verifyUserCredentials(email, password);

    if (!account) {
      await recordFailure(email);
      await logEvent({
        eventType: AuditEventType.LOGIN_FAILURE,
        ipAddress: ip,
        userAgent,
        outcome: "failure",
        metadata: { email, source: "portal" },
      });
      res.writeHead(302, { Location: "/portal/login?error=invalid_credentials" });
      res.end();
      return;
    }

    await clearFailures(email);

    const userGroupObjects = await getUserGroups(account.accountId);
    const groupNames = userGroupObjects.map((g) => g.name);

    await logEvent({
      userId: account.accountId,
      eventType: AuditEventType.LOGIN_SUCCESS,
      ipAddress: ip,
      userAgent,
      outcome: "success",
      metadata: { email, source: "portal" },
    });

    // Check MFA requirement
    const { required: mfaRequired } = await evaluateMfaRequired(account.accountId, groupNames);
    if (mfaRequired) {
      const portalCookies = parseCookies(req);
      const deviceTrustCookie = portalCookies["aegis_device_trust"];
      const deviceTrusted = deviceTrustCookie && validateDeviceTrust(deviceTrustCookie, account.accountId);

      if (!deviceTrusted) {
        const nonce = randomUUID();
        const redis = getRedis();
        await redis.setex(`portal:mfa:pending:${nonce}`, 300, account.accountId);
        const { cookie: csrfCookie, field: csrfField } = generateToken();

        const hasFactors = await hasAnyMfaFactor(account.accountId);
        if (!hasFactors) {
          // No MFA factors enrolled — redirect to enrollment
          const user = await getUserByEmail(email);
          if (user) {
            const totpData = await generateSecret(user.email);
            await redis.setex(`mfa:pending_totp:${nonce}`, 300, JSON.stringify(totpData));
          }
          logEvent({
            eventType: AuditEventType.MFA_CHALLENGE,
            userId: account.accountId,
            ipAddress: ip,
            outcome: "success",
          }).catch(console.error);
          res.writeHead(302, {
            "Set-Cookie": `aegis_csrf=${csrfCookie}; HttpOnly; SameSite=Strict; Path=/${secureCookieFlag}`,
            Location: `/enroll-mfa?uid=${nonce}&csrfToken=${encodeURIComponent(csrfField)}`,
          });
          res.end();
          return;
        }

        // Has factors — redirect to MFA verification
        const factors = await getUserFactors(account.accountId);
        const methods = [
          factors.totp ? "totp" : null,
          factors.webauthn.length > 0 ? "webauthn" : null,
        ].filter(Boolean).join(",");

        logEvent({
          eventType: AuditEventType.MFA_CHALLENGE,
          userId: account.accountId,
          ipAddress: ip,
          outcome: "success",
        }).catch(console.error);
        res.writeHead(302, {
          "Set-Cookie": `aegis_csrf=${csrfCookie}; HttpOnly; SameSite=Strict; Path=/${secureCookieFlag}`,
          Location: `/mfa?uid=${nonce}&methods=${methods}&csrfToken=${encodeURIComponent(csrfField)}`,
        });
        res.end();
        return;
      }
    }

    const sessionId = await createSession(
      account.accountId,
      { ipAddress: ip, userAgent: userAgent ?? "" },
      groupNames
    );

    res.writeHead(302, {
      "Set-Cookie": `aegis_session=${sessionId}; HttpOnly; SameSite=Lax; Path=/; Max-Age=86400${secureCookieFlag}`,
      Location: "/admin/dashboard",
    });
    res.end();
  } catch (err) {
    console.error("[portal-login] Error:", err);
    res.writeHead(302, { Location: "/portal/login?error=server_error" });
    res.end();
  }
}

async function handlePortalLogout(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  const cookies = parseCookies(req);
  const sessionId = cookies["aegis_session"];
  if (sessionId) {
    const { revokeSession } = await import("./src/lib/auth/session");
    await revokeSession(sessionId).catch(console.error);
  }
  res.writeHead(302, {
    "Set-Cookie": `aegis_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secureCookieFlag}`,
    Location: "/portal/login",
  });
  res.end();
}

async function main() {
  const app = next({ dev, hostname, port });
  const handle = app.getRequestHandler();

  await app.prepare();
  console.log("[server] Next.js prepared");

  const provider = await getProvider();
  console.log("[server] OIDC provider initialized");

  // Add oidc-provider event listeners for audit logging
  provider.on("grant.success", (ctx: any) => {
    const accountId = ctx.oidc?.session?.accountId ?? ctx.oidc?.account?.accountId ?? null;
    const clientId = ctx.oidc?.client?.clientId ?? null;
    const ip = ctx.request?.ip ?? null;
    logEvent({
      userId: accountId,
      eventType: AuditEventType.TOKEN_GRANTED,
      ipAddress: ip,
      outcome: "success",
      metadata: { clientId },
    }).catch((err) => console.error("[audit] grant.success log failed:", err));
  });

  provider.on("grant.revoked", (ctx: any, grantId: string) => {
    logEvent({
      eventType: AuditEventType.TOKEN_REVOKED,
      userId: ctx.oidc?.session?.accountId,
      ipAddress: getClientIp(ctx.req),
      outcome: "success",
      metadata: { clientId: ctx.oidc?.client?.clientId, grantId },
    }).catch(console.error);
  });

  const server = createServer(
    async (req: IncomingMessage, res: ServerResponse) => {
      try {
        const parsedUrl = parse(req.url || "/", true);
        const pathname = parsedUrl.pathname || "/";
        const method = req.method?.toUpperCase() ?? "GET";

        // Interaction handler: GET /interaction/:uid, POST /interaction/:uid/login, etc.
        const interactionMatch = pathname.match(/^\/interaction\/([^/]+)(\/.*)?$/);
        if (interactionMatch) {
          const uid = interactionMatch[1];
          const subpath = interactionMatch[2] ?? "";
          return handleInteraction(provider, req, res, uid, method, subpath);
        }

        // Portal login — POST handled here, GET ensures CSRF cookie is set then proxies to Next.js
        if (pathname === "/portal/login") {
          if (method === "POST") {
            return handlePortalLogin(req, res, method);
          }
          // GET: if no CSRF cookie yet, set one and redirect back to the same path.
          // The page reads the token directly from the cookie via cookies(), no URL param needed.
          const cookies = parseCookies(req);
          if (!cookies["aegis_csrf"]) {
            const { cookie: csrfCookie } = generateToken();
            const parsedPortalUrl = parse(req.url || "/", true);
            const errorParam = parsedPortalUrl.query["error"] ? `?error=${parsedPortalUrl.query["error"]}` : "";
            res.writeHead(302, {
              "Set-Cookie": `aegis_csrf=${csrfCookie}; HttpOnly; SameSite=Strict; Path=/${secureCookieFlag}`,
              Location: `/portal/login${errorParam}`,
            });
            res.end();
            return;
          }
          // CSRF cookie present — fall through to Next.js to render
        }

        // Portal logout
        if (pathname === "/portal/logout") {
          return handlePortalLogout(req, res);
        }

        // Route OIDC protocol requests to oidc-provider
        if (isOidcPath(pathname)) {
          return provider.callback()(req, res);
        }

        // Everything else goes to Next.js
        return handle(req, res, parsedUrl);
      } catch (err) {
        console.error("[server] Unhandled error:", err);
        res.writeHead(500, { "Content-Type": "text/plain" });
        res.end("Internal server error");
      }
    }
  );

  server.listen(port, hostname, () => {
    console.log(
      `> Ready on ${publicUrl} (${dev ? "development" : "production"})`
    );
    console.log(
      `> OIDC discovery: ${publicUrl}/.well-known/openid-configuration`
    );
    console.log(`> JWKS: ${publicUrl}/jwks`);
  });
}

main().catch((err) => {
  console.error("[server] Fatal error:", err);
  process.exit(1);
});
