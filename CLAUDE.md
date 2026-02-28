# Aegis

Next.js identity provider (OIDC/OAuth2) with a custom Node.js server that handles interaction routes.

## Project structure

- `src/app/` — Next.js app router pages and API routes
- `src/lib/` — Auth, DB, OIDC, and security helpers
- `server.ts` — Custom HTTP server; handles `/interaction/:uid/*`, `/portal/login`, `/portal/logout`, and proxies OIDC protocol paths to oidc-provider. **Login, MFA, and consent flows live here, not in Next.js routes.**
- `docker-compose.yml` (project root `../`) — runs `aegis-app`, `postgres`, and `redis`

## After making any code changes, rebuild and restart the app container

```bash
cd /home/coder/projects/aegis
docker compose up -d --build aegis
```

Postgres and Redis are stateful services — don't rebuild them unless their config changed.

## Tech stack

- Next.js 16 / React 19 / Tailwind v4 / shadcn (new-york, zinc base)
- oidc-provider v9 for OIDC/OAuth2
- Drizzle ORM + Postgres
- ioredis for sessions and MFA pending state
- @simplewebauthn for passkey registration and authentication

## Dark mode

Uses `@media (prefers-color-scheme: dark)` — no `.dark` class toggle, no theme provider.

## MFA pending state (Redis keys)

- `mfa:pending_login:{uid}` — OIDC interaction flow (uid = oidc-provider interaction UID)
- `portal:mfa:pending:{nonce}` — Portal direct login flow (nonce = randomUUID)
- Both keys are checked everywhere MFA state is read (mfa page, auth options endpoint, server.ts handlers)
