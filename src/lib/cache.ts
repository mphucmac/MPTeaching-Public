import { isRedisConfigured } from "./rate-limit";

interface MemoryCacheEntry {
  value: string;
  expiresAt: number;
}

const memoryCache = new Map<string, MemoryCacheEntry>();
const MAX_MEMORY_ENTRIES = 500;

function pruneCache(now: number) {
  if (memoryCache.size <= MAX_MEMORY_ENTRIES) return;
  for (const [k, v] of memoryCache.entries()) {
    if (v.expiresAt <= now) memoryCache.delete(k);
  }
  if (memoryCache.size > MAX_MEMORY_ENTRIES) {
    const firstKey = memoryCache.keys().next().value;
    if (firstKey) memoryCache.delete(firstKey);
  }
}

async function redisFetch<T = unknown>(command: Array<string | number>): Promise<T | null> {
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
    const data = (await res.json()) as { result?: T; error?: string };
    if (data.error) return null;
    return data.result ?? null;
  } catch {
    return null;
  }
}

export async function cacheGet<T>(key: string): Promise<T | null> {
  const namespaced = `lexisforge:cache:${key}`;

  if (isRedisConfigured()) {
    const raw = await redisFetch<string>(["GET", namespaced]);
    if (typeof raw === "string") {
      try {
        return JSON.parse(raw) as T;
      } catch {
        return null;
      }
    }
    if (raw === null) return null;
  }

  const entry = memoryCache.get(namespaced);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    memoryCache.delete(namespaced);
    return null;
  }
  try {
    return JSON.parse(entry.value) as T;
  } catch {
    return null;
  }
}

export async function cacheSet<T>(key: string, value: T, ttlSeconds = 60): Promise<void> {
  const namespaced = `lexisforge:cache:${key}`;
  const serialized = JSON.stringify(value);
  const safeTtl = Math.max(1, Math.floor(ttlSeconds));

  if (isRedisConfigured()) {
    const res = await redisFetch(["SET", namespaced, serialized, "EX", safeTtl]);
    if (res !== null) return;
  }

  const now = Date.now();
  pruneCache(now);
  memoryCache.set(namespaced, {
    value: serialized,
    expiresAt: now + safeTtl * 1000,
  });
}

export async function cacheDel(key: string): Promise<void> {
  const namespaced = `lexisforge:cache:${key}`;
  if (isRedisConfigured()) {
    await redisFetch(["DEL", namespaced]);
  }
  memoryCache.delete(namespaced);
}

export function resetMemoryCache(): void {
  memoryCache.clear();
}
