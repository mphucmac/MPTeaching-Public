interface RateLimitBucket {
  timestamps: number[];
}

const loginBuckets = new Map<string, RateLimitBucket>();
const MAX_TRACKED_KEYS = 500;

function pruneExpired(now: number, windowMs: number) {
  if (loginBuckets.size <= MAX_TRACKED_KEYS) return;
  for (const [k, bucket] of loginBuckets.entries()) {
    const fresh = bucket.timestamps.filter((t) => now - t < windowMs);
    if (fresh.length === 0) loginBuckets.delete(k);
    else bucket.timestamps = fresh;
  }
}

export function checkLoginRateLimit(
  key: string,
  maxAttempts = 10,
  windowMs = 15 * 60 * 1000
): { allowed: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  const bucket = loginBuckets.get(key);
  if (!bucket) return { allowed: true, retryAfterSeconds: 0 };

  const recent = bucket.timestamps.filter((t) => now - t < windowMs);
  if (recent.length === 0) {
    loginBuckets.delete(key);
    return { allowed: true, retryAfterSeconds: 0 };
  }
  bucket.timestamps = recent;

  if (recent.length >= maxAttempts) {
    const oldestInWindow = recent[0];
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((windowMs - (now - oldestInWindow)) / 1000)
    );
    return { allowed: false, retryAfterSeconds };
  }

  return { allowed: true, retryAfterSeconds: 0 };
}

export function recordFailedLogin(
  key: string,
  windowMs = 15 * 60 * 1000
): void {
  const now = Date.now();
  pruneExpired(now, windowMs);
  const bucket = loginBuckets.get(key);
  if (!bucket) {
    loginBuckets.set(key, { timestamps: [now] });
    return;
  }
  bucket.timestamps = [...bucket.timestamps.filter((t) => now - t < windowMs), now];
}

export function clearLoginRateLimit(key: string): void {
  loginBuckets.delete(key);
}

export function resetAllRateLimits(): void {
  loginBuckets.clear();
}

// ---------------------------------------------------------------------------
// Distributed Rate Limiting via Upstash Redis REST (with In-Memory Fallback)
// ---------------------------------------------------------------------------

export function isRedisConfigured(): boolean {
  const url = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  return Boolean(url && token);
}

async function upstashCommand<T = unknown>(command: Array<string | number>): Promise<T | null> {
  const baseUrl = process.env.UPSTASH_REDIS_REST_URL?.trim().replace(/\/+$/, "");
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (!baseUrl || !token) return null;

  try {
    const res = await fetch(baseUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(command),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { result?: T; error?: string };
    if (json.error) return null;
    return json.result ?? null;
  } catch {
    return null;
  }
}

export async function checkRateLimitDistributed(
  key: string,
  maxAttempts = 10,
  windowMs = 15 * 60 * 1000
): Promise<{ allowed: boolean; retryAfterSeconds: number; backend: "redis" | "memory" }> {
  if (isRedisConfigured()) {
    const redisKey = `lexisforge:rl:${key}`;
    const count = await upstashCommand<number>(["GET", redisKey]);
    if (count !== null) {
      const numeric = Number(count) || 0;
      if (numeric >= maxAttempts) {
        const pttl = await upstashCommand<number>(["PTTL", redisKey]);
        const retryAfterSeconds =
          typeof pttl === "number" && pttl > 0
            ? Math.max(1, Math.ceil(pttl / 1000))
            : Math.ceil(windowMs / 1000);
        return { allowed: false, retryAfterSeconds, backend: "redis" };
      }
      return { allowed: true, retryAfterSeconds: 0, backend: "redis" };
    }
  }

  const local = checkLoginRateLimit(key, maxAttempts, windowMs);
  return { ...local, backend: "memory" };
}

export async function recordRateLimitFailureDistributed(
  key: string,
  windowMs = 15 * 60 * 1000
): Promise<void> {
  if (isRedisConfigured()) {
    const redisKey = `lexisforge:rl:${key}`;
    const nextCount = await upstashCommand<number>(["INCR", redisKey]);
    if (nextCount !== null) {
      if (Number(nextCount) === 1) {
        await upstashCommand(["PEXPIRE", redisKey, windowMs]);
      }
      return;
    }
  }
  recordFailedLogin(key, windowMs);
}

export async function clearRateLimitDistributed(key: string): Promise<void> {
  if (isRedisConfigured()) {
    await upstashCommand(["DEL", `lexisforge:rl:${key}`]);
  }
  clearLoginRateLimit(key);
}
