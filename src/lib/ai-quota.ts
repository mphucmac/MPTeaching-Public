import { NextResponse } from "next/server";

export type AiQuotaBucket = "parse" | "grade" | "embed";

export interface AiQuotaResult {
  allowed: boolean;
  used: number;
  limit: number;
  remaining: number;
  resetInSeconds: number;
  backend: "redis" | "memory";
}

const DEFAULT_LIMITS: Record<AiQuotaBucket, number> = {
  parse: 15,
  grade: 30,
  embed: 60,
};

const ENV_KEYS: Record<AiQuotaBucket, string> = {
  parse: "AI_DAILY_PARSE_LIMIT",
  grade: "AI_DAILY_GRADE_LIMIT",
  embed: "AI_DAILY_EMBED_LIMIT",
};

const memoryBuckets = new Map<string, number>();

function getLimitForBucket(bucket: AiQuotaBucket, customLimit?: number): number {
  if (typeof customLimit === "number" && customLimit > 0) return Math.floor(customLimit);
  const raw = process.env[ENV_KEYS[bucket]]?.trim();
  const parsed = raw ? Number.parseInt(raw, 10) : NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_LIMITS[bucket];
}

function getUtcDayStamp(): { dayKey: string; resetInSeconds: number } {
  const now = new Date();
  const dayKey = now.toISOString().slice(0, 10);
  const nextMidnightUtc = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 1,
    0,
    0,
    0
  );
  const resetInSeconds = Math.max(60, Math.ceil((nextMidnightUtc - now.getTime()) / 1000));
  return { dayKey, resetInSeconds };
}

function isRedisConfigured(): boolean {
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

export async function consumeAiQuota(
  orgScopeKey: string,
  bucket: AiQuotaBucket,
  customLimit?: number
): Promise<AiQuotaResult> {
  const limit = getLimitForBucket(bucket, customLimit);
  const { dayKey, resetInSeconds } = getUtcDayStamp();
  const safeScope = (orgScopeKey || "anonymous").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80);
  const key = `lexisforge:aiq:${bucket}:${dayKey}:${safeScope}`;

  if (isRedisConfigured()) {
    const currentRaw = await upstashCommand<number>(["GET", key]);
    if (currentRaw !== null) {
      const current = Number(currentRaw) || 0;
      if (current >= limit) {
        return {
          allowed: false,
          used: current,
          limit,
          remaining: 0,
          resetInSeconds,
          backend: "redis",
        };
      }
      const nextRaw = await upstashCommand<number>(["INCR", key]);
      if (nextRaw !== null) {
        const next = Number(nextRaw) || current + 1;
        if (next === 1) {
          await upstashCommand(["EXPIRE", key, resetInSeconds + 60]);
        }
        return {
          allowed: next <= limit,
          used: Math.min(next, limit),
          limit,
          remaining: Math.max(0, limit - next),
          resetInSeconds,
          backend: "redis",
        };
      }
    }
  }

  // In-memory fallback (used when Upstash Redis is not configured)
  if (memoryBuckets.size > 500) {
    for (const k of memoryBuckets.keys()) {
      if (!k.includes(`:${dayKey}:`)) memoryBuckets.delete(k);
    }
  }

  const current = memoryBuckets.get(key) ?? 0;
  if (current >= limit) {
    return {
      allowed: false,
      used: current,
      limit,
      remaining: 0,
      resetInSeconds,
      backend: "memory",
    };
  }
  const next = current + 1;
  memoryBuckets.set(key, next);
  return {
    allowed: true,
    used: next,
    limit,
    remaining: Math.max(0, limit - next),
    resetInSeconds,
    backend: "memory",
  };
}

export function resetAiQuotas(): void {
  memoryBuckets.clear();
}

export function aiQuotaExceededResponse(quota: AiQuotaResult, label: string): NextResponse {
  return NextResponse.json(
    {
      error: `Daily ${label} quota reached (${quota.used}/${quota.limit}). Limit resets at 00:00 UTC.`,
      quota: {
        used: quota.used,
        limit: quota.limit,
        remaining: quota.remaining,
        resetInSeconds: quota.resetInSeconds,
      },
    },
    {
      status: 429,
      headers: {
        "Retry-After": String(quota.resetInSeconds),
        "X-AI-Quota-Limit": String(quota.limit),
        "X-AI-Quota-Remaining": String(quota.remaining),
      },
    }
  );
}
