import { RedisAdapter } from "./adapter-redis";
import { PostgresAdapter } from "./adapter-postgres";

// Models stored persistently in Postgres
const POSTGRES_MODELS = new Set(["Client"]);

type AdapterDelegate = RedisAdapter | PostgresAdapter;

/**
 * DualAdapter routes oidc-provider model persistence to the appropriate backend:
 * - "Client" model → PostgresAdapter (persistent, survives Redis restarts)
 * - All other models → RedisAdapter (ephemeral: Session, AuthorizationCode, AccessToken,
 *   RefreshToken, Grant, Interaction, DeviceCode, etc.)
 *
 * This matches the access pattern: clients are long-lived configuration; tokens are short-lived.
 */
export class DualAdapter {
  private delegate: AdapterDelegate;

  constructor(name: string) {
    if (POSTGRES_MODELS.has(name)) {
      this.delegate = new PostgresAdapter(name);
    } else {
      this.delegate = new RedisAdapter(name);
    }
  }

  upsert(id: string, payload: Record<string, unknown>, expiresIn: number) {
    return this.delegate.upsert(id, payload, expiresIn);
  }

  find(id: string) {
    return this.delegate.find(id);
  }

  findByUserCode(userCode: string) {
    return this.delegate.findByUserCode(userCode);
  }

  findByUid(uid: string) {
    return this.delegate.findByUid(uid);
  }

  consume(id: string) {
    return this.delegate.consume(id);
  }

  destroy(id: string) {
    return this.delegate.destroy(id);
  }

  revokeByGrantId(grantId: string) {
    return this.delegate.revokeByGrantId(grantId);
  }
}
