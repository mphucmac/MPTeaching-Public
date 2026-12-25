import { NextResponse } from "next/server";
import { isRedisConfigured } from "@/lib/rate-limit";
import { isSupabaseConfigured } from "@/lib/supabase";

export const dynamic = "force-dynamic";

export async function GET() {
  const aiEngineUrl = process.env.AI_ENGINE_URL?.trim() || "";
  return NextResponse.json({
    status: "ok",
    app: "LexisForge",
    version: "2.0.0-phase1",
    timestamp: new Date().toISOString(),
    services: {
      supabase: isSupabaseConfigured() ? "configured" : "unconfigured",
      redis: isRedisConfigured() ? "upstash_rest" : "in_memory_fallback",
      aiEngine: aiEngineUrl ? "configured" : "ts_fallback",
    },
  });
}
