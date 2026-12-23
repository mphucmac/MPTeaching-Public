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
