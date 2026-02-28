import Redis from "ioredis";

let redisClient: Redis | null = null;

function getRedis(): Redis {
  if (!redisClient) {
    redisClient = new Redis(process.env.REDIS_URL || "redis://localhost:6379");
  }
  return redisClient;
}

// Models that are "grantable" (linked to a grant ID)
const grantable = new Set([
  "AccessToken",
  "AuthorizationCode",
  "RefreshToken",
  "DeviceCode",
  "BackchannelAuthenticationRequest",
]);

export class RedisAdapter {
  private name: string;

  constructor(name: string) {
    this.name = name;
  }

  key(id: string): string {
    return `oidc:${this.name}:${id}`;
  }

  grantKey(grantId: string): string {
    return `oidc:grants:${grantId}`;
  }

  sessionUidKey(uid: string): string {
    return `oidc:sessionUid:${uid}`;
  }

  userCodeKey(userCode: string): string {
    return `oidc:userCode:${userCode}`;
  }

  async upsert(
    id: string,
    payload: Record<string, unknown>,
    expiresIn: number
  ): Promise<void> {
    const redis = getRedis();
    const key = this.key(id);
    const data = JSON.stringify(payload);

    const multi = redis.multi();

    if (expiresIn) {
      multi.setex(key, Math.ceil(expiresIn), data);
    } else {
      multi.set(key, data);
    }

    // Track by grantId for revokeByGrantId (only for grantable models)
    if (grantable.has(this.name) && payload.grantId) {
      const grantKey = this.grantKey(payload.grantId as string);
      multi.sadd(grantKey, key);
      if (expiresIn) {
        multi.expire(grantKey, Math.ceil(expiresIn));
      }
    }

    // Track by uid for findByUid (Sessions)
    if (this.name === "Session" && payload.uid) {
      const uidKey = this.sessionUidKey(payload.uid as string);
      multi.set(uidKey, id);
      if (expiresIn) {
        multi.expire(uidKey, Math.ceil(expiresIn));
      }
    }

    // Track by userCode for findByUserCode (device flow)
    if (payload.userCode) {
      const userCodeKey = this.userCodeKey(payload.userCode as string);
      multi.set(userCodeKey, id);
      if (expiresIn) {
        multi.expire(userCodeKey, Math.ceil(expiresIn));
      }
    }

    await multi.exec();
  }

  async find(id: string): Promise<Record<string, unknown> | undefined> {
    const redis = getRedis();
    const data = await redis.get(this.key(id));
    if (!data) return undefined;
    return JSON.parse(data) as Record<string, unknown>;
  }

  async findByUserCode(
    userCode: string
  ): Promise<Record<string, unknown> | undefined> {
    const redis = getRedis();
    const id = await redis.get(this.userCodeKey(userCode));
    if (!id) return undefined;
    return this.find(id);
  }

  async findByUid(uid: string): Promise<Record<string, unknown> | undefined> {
    const redis = getRedis();
    const id = await redis.get(this.sessionUidKey(uid));
    if (!id) return undefined;
    return this.find(id);
  }

  async consume(id: string): Promise<void> {
    // The memory adapter sets consumed as a field on the stored object.
    // Since we store JSON as a string, we need to fetch, update, and re-store.
    const redis = getRedis();
    const key = this.key(id);
    const data = await redis.get(key);
    if (!data) return;

    const payload = JSON.parse(data) as Record<string, unknown>;
    payload.consumed = Math.floor(Date.now() / 1000);

    // Preserve the existing TTL
    const ttl = await redis.ttl(key);
    if (ttl > 0) {
      await redis.setex(key, ttl, JSON.stringify(payload));
    } else {
      await redis.set(key, JSON.stringify(payload));
    }
  }

  async destroy(id: string): Promise<void> {
    const redis = getRedis();
    await redis.del(this.key(id));
  }

  async revokeByGrantId(grantId: string): Promise<void> {
    const redis = getRedis();
    const grantKey = this.grantKey(grantId);
    const keys = await redis.smembers(grantKey);
    if (keys.length > 0) {
      await redis.del(...keys, grantKey);
    } else {
      await redis.del(grantKey);
    }
  }
}
