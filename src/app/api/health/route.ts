import { NextResponse } from "next/server";
import { buildAiEngineUrl } from "@/lib/ai-engine-client";
import { isRedisConfigured } from "@/lib/rate-limit";
import { isSupabaseConfigured } from "@/lib/supabase";

export const dynamic = "force-dynamic";

export async function GET() {
  const aiEngineUrl = process.env.AI_ENGINE_URL?.trim() || "";
  let aiStatus: "healthy" | "unreachable" | "ts_fallback" = aiEngineUrl ? "unreachable" : "ts_fallback";

  if (aiEngineUrl) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3000);
    try {
      const res = await fetch(buildAiEngineUrl(aiEngineUrl, "health"), {
        signal: ctrl.signal,
        cache: "no-store",
      });
      aiStatus = res.ok ? "healthy" : "unreachable";
    } catch {
      aiStatus = "unreachable";
    } finally {
      clearTimeout(timer);
    }
  }

  return NextResponse.json({
    status: "ok",
    app: "LexisForge",
    version: "2.0.0",
    timestamp: new Date().toISOString(),
    features: {
      multiTenant: true,
      realtimeClassroom: true,
      fsrsSpacedRepetition: true,
      aiWritingRubricGrader: true,
      pgvectorQuestionBank: true,
      parentPortal: true,
    },
    services: {
      supabase: isSupabaseConfigured() ? "configured" : "unconfigured",
      jwtSecret: (process.env.APP_JWT_SECRET?.trim().length ?? 0) >= 16 ? "configured" : "missing_or_short",
      demoMode: process.env.DEMO_MODE?.trim().toLowerCase() === "true",
      redis: isRedisConfigured() ? "upstash_rest" : "in_memory_fallback",
      aiEngine: aiStatus,
    },
  });
}
