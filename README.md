# Aegis

Aegis is a self-hosted, single-tenant OpenID Connect (OIDC) identity provider built on Next.js 16, oidc-provider v9, Drizzle ORM, Postgres, and Redis.

It gives you a complete auth stack you can run on your own infrastructure: login, MFA (TOTP + WebAuthn), SSO sessions, an admin portal, user self-service, password reset, and a full audit log.

---

## Table of Contents

- [Prerequisites](#prerequisites)
- [Quick Start](#quick-start)
- [Environment Variables](#environment-variables)
- [Architecture Overview](#architecture-overview)
- [Project Structure](#project-structure)
- [Key Endpoints](#key-endpoints)
- [Database Schema](#database-schema)
- [Development Notes](#development-notes)
- [Production Considerations](#production-considerations)

---

## Prerequisites

- Node.js v22+
- Docker (for Postgres and Redis)
- `tsx` (installed as a dev dependency via npm)

---

## Quick Start

### 1. Start infrastructure services

```bash
docker run -d --name aegis-postgres \
  -e POSTGRES_USER=aegis \
  -e POSTGRES_PASSWORD=aegis_dev_password \
  -e POSTGRES_DB=aegis \
  -p 5432:5432 \
  postgres:16

docker run -d --name aegis-redis \
  -p 6379:6379 \
  redis:7
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure environment

Copy `.env.local` and fill in secrets (see [Environment Variables](#environment-variables)). A working dev configuration is already present in `.env.local` in the repo — the default values connect to the Docker services above.

### 4. Run database migrations

```bash
npm run db:migrate
```

This applies the Drizzle migrations from `src/lib/db/migrations/`.

### 5. Seed development data

```bash
npm run db:seed
```

Creates:
- Admin group (`admin`) with MFA policy `required`
- Admin user `admin@example.com` / `Admin@123456!`
- Test OIDC client (trusted, prints the generated client secret to stdout)

### 6. Start the development server

```bash
npm run dev:server
```

The server watches `server.ts` with `tsx` and reloads on changes. Visit:
- Application: http://localhost:3000
- OIDC discovery: http://localhost:3000/.well-known/openid-configuration

---

## Environment Variables

All variables belong in `.env.local` for local development.

| Variable | Required | Default | Description |
|---|---|---|---|
| `DATABASE_URL` | Yes | `postgresql://aegis:aegis_dev_password@localhost:5432/aegis` | Postgres connection string |
| `REDIS_URL` | Yes | `redis://localhost:6379` | Redis connection string |
| `OIDC_ISSUER` | Yes | `http://localhost:3000` | Public URL of this IdP. Must match the value OIDC clients use for discovery. |
| `OIDC_COOKIE_SECRET` | Yes | dev fallback | 32+ character secret for signing oidc-provider session cookies. Generate with `openssl rand -hex 32`. |
| `SIGNING_KEY_ENCRYPTION_SECRET` | Yes | dev fallback | 32+ character secret used to encrypt the RSA signing key at rest in Postgres. Generate with `openssl rand -hex 32`. |
| `TOTP_ENCRYPTION_SECRET` | Yes | dev fallback | 32+ character secret used to encrypt TOTP secrets at rest in Postgres. Generate with `openssl rand -hex 32`. |
| `DEVICE_TRUST_SECRET` | Yes | dev fallback | 32+ character secret for HMAC-signing device trust cookies. Generate with `openssl rand -hex 32`. |
| `WEBAUTHN_RP_ID` | Yes | `localhost` | WebAuthn relying party ID (the hostname, e.g. `auth.example.com`). |
| `WEBAUTHN_RP_NAME` | No | `Aegis` | Human-readable name shown in WebAuthn prompts. |
| `WEBAUTHN_ORIGIN` | Yes | `http://localhost:3000` | Expected origin for WebAuthn assertions (full URL including scheme). |
| `GLOBAL_MFA_POLICY` | No | `optional` | Global MFA enforcement: `none`, `optional`, or `required`. `optional` defers to per-group policy. |
| `RESEND_API_KEY` | No | `mock` | API key for [Resend](https://resend.com) email. When set to `mock` (or absent), emails are written to `/tmp/aegis-email.log` instead. |
| `EMAIL_FROM` | No | `Aegis <noreply@aegis.local>` | From address used for outgoing emails. |
| `NODE_ENV` | No | `development` | Set to `production` for production builds. |
| `PORT` | No | `3000` | Port the HTTP server listens on. |

---

## Architecture Overview

### Custom Node.js HTTP server (`server.ts`)

Aegis does **not** use `next dev` directly. Instead, `server.ts` creates a plain Node.js HTTP server that mounts both oidc-provider and Next.js on the same port:

```
Incoming request
  │
  ├─ /interaction/:uid*   → handleInteraction() in server.ts
  │                          (login, consent, MFA, enrollment)
  │
  ├─ OIDC protocol paths  → oidc-provider Koa callback
  │  (/auth, /token,         (/.well-known, /jwks, /userinfo,
  │   /jwks, /me, etc.)       /end-session, etc.)
  │
  └─ everything else      → Next.js App Router
```

**Why a custom server?** oidc-provider v9 is Koa-based and uses Node.js streams. Next.js App Router routes use the Web Fetch API (Request/Response). They cannot share the same request handler. The custom server sidesteps this by keeping each framework on its own code path.

### DualAdapter (OIDC storage)

oidc-provider requires an adapter interface to persist its models. Aegis uses a `DualAdapter` that routes based on model type:

- **Redis** (`adapter-redis.ts`) — ephemeral models: `Session`, `AuthorizationCode`, `AccessToken`, `RefreshToken`, `Grant`, `Interaction`, `DeviceCode`
- **Postgres** (`adapter-postgres.ts`) — persistent models: `Client`

This means OIDC tokens survive Redis restarts only as long as they have not expired (by design — they are short-lived). OIDC clients are always in Postgres.

### SSO sessions

Aegis maintains its own session layer separate from oidc-provider's session. When a user logs in successfully, a session record is stored in Redis under `session:<id>` and the session ID is placed in an `aegis_session` HttpOnly cookie.

- **Idle TTL**: 8 hours (sliding, refreshed on activity)
- **Absolute TTL**: 24 hours (hard limit regardless of activity)

The Next.js middleware (`proxy.ts`) calls `/api/session/validate` to verify the session cookie before serving protected routes (`/admin/*`, `/account/*`). This avoids importing Redis-dependent code into the Next.js edge runtime.

### Signing keys

RSA-2048 signing keys are generated on first boot, encrypted with AES-256-GCM using `SIGNING_KEY_ENCRYPTION_SECRET`, and stored in the `signing_keys` table. The key is loaded and decrypted at startup; oidc-provider uses it to sign JWTs. This means rotating the server does not lose the key.

### MFA policy engine

MFA enforcement is evaluated at login time via `evaluateMfaRequired()`:

1. If `GLOBAL_MFA_POLICY=required` → MFA required for everyone.
2. If `GLOBAL_MFA_POLICY=none` → MFA never required.
3. If `GLOBAL_MFA_POLICY=optional` (default) → required if the user belongs to any group with `mfaPolicy=required`.

When MFA is required and the user has no enrolled factors, they are redirected to the MFA enrollment flow. Device trust cookies (`aegis_device_trust`) can bypass the MFA challenge for 30 days on a trusted device.

### Password hashing

Passwords are hashed with **argon2id** (via `@node-rs/argon2`) with 64 MB memory, 3 iterations, 4 threads. Falls back to bcrypt (cost 12) if argon2 is unavailable on the platform.

### CSRF protection

Login and consent forms use the double-submit cookie pattern:
- A random token is HMAC-signed and stored in an `aegis_csrf` HttpOnly cookie as `token.signature`.
- The raw token is embedded as a hidden field in the form.
- On submit, the server re-HMAC-signs the field value and compares to the cookie using `timingSafeEqual`.

---

## Project Structure

```
aegis/src/                         # Repo root (Next.js project root)
├── server.ts                      # Custom HTTP server: mounts oidc-provider + Next.js
├── drizzle.config.ts              # Drizzle ORM config
├── scripts/
│   └── seed.ts                    # Dev seed: admin user, group, test OIDC client
└── src/
    ├── proxy.ts                   # Next.js 16 middleware (route protection for /admin, /account)
    ├── app/
    │   ├── (auth)/                # OIDC interaction pages (served by Next.js, triggered by oidc-provider)
    │   │   ├── login/             # Login form
    │   │   ├── consent/           # OAuth consent form
    │   │   ├── mfa/               # MFA verification (TOTP + WebAuthn)
    │   │   ├── enroll-mfa/        # First-time MFA enrollment
    │   │   └── reset-password/    # Password reset request + token confirmation
    │   ├── (management)/
    │   │   ├── admin/             # Admin portal (requires "admin" group)
    │   │   │   ├── dashboard/     # Stats overview
    │   │   │   ├── users/         # User CRUD
    │   │   │   ├── groups/        # Group CRUD + member management
    │   │   │   ├── applications/  # OIDC client CRUD
    │   │   │   └── audit-log/     # Paginated audit event viewer
    │   │   └── account/           # User self-service (requires login)
    │   │       ├── profile/       # Edit display name, given/family name
    │   │       ├── security/      # Change password, manage TOTP + WebAuthn
    │   │       └── sessions/      # View + revoke active sessions
    │   └── api/
    │       ├── auth/              # Password reset + change, MFA enrollment/removal APIs
    │       ├── session/validate/  # Internal session validation called by proxy.ts
    │       └── webauthn/          # WebAuthn registration/authentication option generation
    └── lib/
        ├── auth/
        │   ├── password.ts        # argon2id hashing, bcrypt fallback, HaveIBeenPwned check
        │   ├── session.ts         # SSO session create/get/refresh/revoke (Redis-backed)
        │   ├── totp.ts            # TOTP secret generation, enrollment, verification
        │   ├── webauthn.ts        # WebAuthn registration + authentication flows
        │   ├── mfa-policy.ts      # MFA requirement evaluation logic
        │   └── device-trust.ts    # 30-day device trust cookie (HMAC-signed)
        ├── db/
        │   ├── schema.ts          # Drizzle table definitions (all tables)
        │   ├── client.ts          # Drizzle/Postgres connection singleton
        │   ├── users.ts           # User CRUD operations
        │   ├── groups.ts          # Group CRUD + membership operations
        │   ├── clients.ts         # OIDC client CRUD + oidc-provider format conversion
        │   ├── audit.ts           # Audit event queries (paginated)
        │   └── dashboard.ts       # Aggregated stats for admin dashboard
        ├── email/
        │   └── resend.ts          # Email sending (Resend API or mock file log)
        ├── oidc/
        │   ├── provider.ts        # oidc-provider instance + findAccount + verifyUserCredentials
        │   ├── adapter.ts         # DualAdapter: routes Client→Postgres, rest→Redis
        │   ├── adapter-redis.ts   # Redis adapter (ephemeral OIDC models)
        │   └── adapter-postgres.ts # Postgres adapter (Client model)
        ├── security/
        │   ├── encryption.ts      # AES-256-GCM encrypt/decrypt (for secrets at rest)
        │   ├── keys.ts            # RSA signing key lifecycle (generate, store, load)
        │   ├── csrf.ts            # CSRF token generation and validation (double-submit)
        │   ├── rate-limit.ts      # Sliding window rate limiting (Redis)
        │   └── lockout.ts         # Account lockout after repeated failures (Redis)
        └── audit/
            └── log.ts             # logEvent() + AuditEventType constants
```

---

## Key Endpoints

### OIDC Protocol Endpoints

These are handled directly by oidc-provider:

| Endpoint | Description |
|---|---|
| `GET /.well-known/openid-configuration` | OIDC discovery document |
| `GET /.well-known/oauth-authorization-server` | OAuth 2.0 server metadata |
| `GET /jwks` | JSON Web Key Set (public keys) |
| `GET /auth` | Authorization endpoint (starts OIDC flow) |
| `POST /token` | Token endpoint (exchange code for tokens) |
| `GET /userinfo` | UserInfo endpoint (requires Bearer token) |
| `POST /introspect` | Token introspection |
| `POST /revoke` | Token revocation |
| `GET /end-session` | RP-initiated logout |

### OIDC Interaction (handled by server.ts, UI served by Next.js)

| Path | Description |
|---|---|
| `GET /interaction/:uid` | Redirects to `/login` or `/consent` depending on prompt type |
| `POST /interaction/:uid/login` | Handles login form submission |
| `POST /interaction/:uid/consent` | Handles consent form submission |
| `POST /interaction/:uid/mfa` | Handles MFA verification (TOTP or WebAuthn) |
| `POST /interaction/:uid/enroll-mfa` | Handles MFA enrollment during login |

### Admin Portal (requires `aegis_session` cookie + `admin` group)

| Path | Description |
|---|---|
| `/admin/dashboard` | Overview stats |
| `/admin/users` | List, create, edit, disable users |
| `/admin/users/:id` | User detail + group membership |
| `/admin/groups` | List, create, edit groups (including MFA policy) |
| `/admin/groups/:id` | Group detail + member list |
| `/admin/applications` | List, create, edit OIDC clients |
| `/admin/applications/:id` | Client detail + redirect URI management |
| `/admin/audit-log` | Paginated audit event log |

### User Self-Service (requires `aegis_session` cookie)

| Path | Description |
|---|---|
| `/account/profile` | Edit display name, given name, family name |
| `/account/security` | Change password; enroll/remove TOTP and WebAuthn |
| `/account/sessions` | View active sessions + individual session revocation |

### Internal API Routes

| Path | Method | Description |
|---|---|---|
| `/api/session/validate` | `GET` | Called by `proxy.ts` to validate session cookie server-side |
| `/api/auth/change-password` | `POST` | Authenticated password change |
| `/api/auth/reset-password` | `POST` | Request password reset email |
| `/api/auth/reset-password/confirm` | `POST` | Complete reset with token |
| `/api/auth/totp/enroll-init` | `POST` | Generate TOTP secret for enrollment |
| `/api/auth/totp/enroll-confirm` | `POST` | Confirm TOTP enrollment with a code |
| `/api/auth/totp/remove` | `POST` | Remove TOTP credential |
| `/api/auth/webauthn/registration-options` | `POST` | Get WebAuthn registration options (authenticated user) |
| `/api/auth/webauthn/verify-registration` | `POST` | Complete WebAuthn credential registration |
| `/api/auth/webauthn/remove` | `POST` | Remove a WebAuthn credential |
| `/api/webauthn/authentication-options` | `POST` | Get WebAuthn authentication options (during login) |
| `/api/webauthn/registration-options` | `POST` | Get WebAuthn registration options (during enrollment at login) |
| `/api/webauthn/verify-registration` | `POST` | Complete WebAuthn registration during login enrollment |

---

## Database Schema

Tables managed by Drizzle ORM migrations:

| Table | Description |
|---|---|
| `users` | User accounts (email, display name, status, password hash) |
| `user_credentials` | Password hash + password reset token (separate from users for security) |
| `groups` | Groups with per-group MFA policy (`none`, `optional`, `required`) |
| `user_groups` | Many-to-many join between users and groups |
| `oidc_clients` | OIDC client registrations (redirect URIs, scopes, grant types, trust flag) |
| `totp_credentials` | Encrypted TOTP secrets per user |
| `webauthn_credentials` | WebAuthn public keys, sign counts, device names |
| `signing_keys` | RSA signing keys (public PEM + AES-encrypted private PEM) |
| `audit_events` | Append-only audit log (event type, user, IP, outcome, metadata) |

Run migrations:

```bash
npm run db:migrate
```

Generate a new migration after schema changes:

```bash
npm run db:generate
```

---

## Development Notes

### Seed credentials

After running `npm run db:seed`:

- **Admin login**: `admin@example.com` / `Admin@123456!`
- The admin account is in the `admin` group, which has `mfaPolicy=required`. You will be prompted to enroll TOTP on first login.
- A test OIDC client is created. The client secret is printed to stdout by the seed script and is also stored encrypted in Postgres. Retrieve it from the admin portal under Applications.

### Mock email

When `RESEND_API_KEY` is absent or set to `mock`, all outgoing emails are appended to `/tmp/aegis-email.log` instead of being sent. This includes password reset links.

To see a password reset link during development:

```bash
tail -f /tmp/aegis-email.log
```

### MFA testing

- **TOTP**: Use any TOTP app (Google Authenticator, Authy, 1Password). The enrollment page shows a QR code.
- **WebAuthn**: Works with platform authenticators (Touch ID, Face ID, Windows Hello) or hardware keys. Requires HTTPS in production (or `localhost` for development).
- To test MFA bypass: add a user to a group with `mfaPolicy=none`.
- To test global enforcement: set `GLOBAL_MFA_POLICY=required` in `.env.local`.

### NPM scripts

| Script | Description |
|---|---|
| `npm run dev:server` | Start development server with hot reload (tsx watch) |
| `npm run build` | Build Next.js for production |
| `npm run start` | Start production server (requires prior `npm run build`) |
| `npm run db:generate` | Generate new Drizzle migration from schema changes |
| `npm run db:migrate` | Apply pending migrations |
| `npm run db:push` | Push schema directly (development only, no migration file) |
| `npm run db:seed` | Seed development data |
| `npm run lint` | Run ESLint |

### Watching logs

Rate limit hits, lockouts, token grants/revocations, and all auth events are written to the `audit_events` table. View them in real time via the admin portal at `/admin/audit-log`.

---

## Production Considerations

1. **Secrets**: Replace all dev fallback secrets (`OIDC_COOKIE_SECRET`, `SIGNING_KEY_ENCRYPTION_SECRET`, `TOTP_ENCRYPTION_SECRET`, `DEVICE_TRUST_SECRET`) with cryptographically random values of at least 32 characters.

2. **OIDC_ISSUER**: Set to the public HTTPS URL of your deployment (e.g. `https://auth.example.com`). This value is embedded in all tokens and cannot be changed without invalidating existing tokens.

3. **HTTPS**: oidc-provider requires HTTPS in production. WebAuthn also requires HTTPS outside of localhost.

4. **Email**: Set `RESEND_API_KEY` to a real Resend API key and configure `EMAIL_FROM` with a verified sender domain.

5. **WebAuthn**: Set `WEBAUTHN_RP_ID` to your hostname (e.g. `auth.example.com`) and `WEBAUTHN_ORIGIN` to your full origin (e.g. `https://auth.example.com`).

6. **Database connections**: The Drizzle client uses a single connection by default. For production, configure connection pooling via PgBouncer or adjust the pool size in `src/lib/db/client.ts`.

7. **Build**: Run `npm run build` before starting. The production start command is `npm run start` (runs `node server.js` after the Next.js build compiles `server.ts`).
