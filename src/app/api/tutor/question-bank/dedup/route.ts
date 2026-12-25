import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { aiEmbedText768 } from "@/lib/ai-engine-client";
import { aiQuotaExceededResponse, consumeAiQuota } from "@/lib/ai-quota";
import { requireRole } from "@/lib/auth";
import { buildSectionFingerprintText, cosineSimilarity, embedTextOffline768 } from "@/lib/embeddings";
import { getSupabaseAdmin } from "@/lib/supabase";
import { isSchemaUpgradePending } from "@/lib/tenant";

const DedupRequestSchema = z.object({
  title: z.string().optional().default(""),
  passage: z.string().optional().default(""),
  text: z.string().optional().default(""),
  questions: z.array(z.record(z.string(), z.unknown())).optional().default([]),
  threshold: z.number().min(0.2).max(0.99).optional().default(0.55),
});

export async function POST(req: NextRequest) {
  const auth = await requireRole("tutor");
  if (auth.errorResponse) return auth.errorResponse;

  const body = await req.json().catch(() => null);
  const parsed = DedupRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid dedup check payload." }, { status: 400 });
  }

  const fingerprint =
    parsed.data.text.trim() ||
    buildSectionFingerprintText({
      title: parsed.data.title,
      passage: parsed.data.passage,
      questions: parsed.data.questions as never[],
    });

  if (!fingerprint) {
    return NextResponse.json({ matches: [], hasDuplicate: false });
  }

  const quota = await consumeAiQuota(auth.user.orgId ?? auth.user.id, "embed");
  if (!quota.allowed) {
    return aiQuotaExceededResponse(quota, "semantic duplicate check");
  }

  const { engine, embedding } = await aiEmbedText768(fingerprint);
  const supabase = getSupabaseAdmin();

  // Primary path: pgvector HNSW RPC match_question_bank
  if (auth.user.orgId) {
    const { data: rpcMatches, error: rpcErr } = await supabase.rpc("match_question_bank", {
      query_embedding: embedding,
      match_org_id: auth.user.orgId,
      match_threshold: parsed.data.threshold,
      match_count: 5,
    });
    if (!rpcErr && Array.isArray(rpcMatches)) {
      return NextResponse.json({
        engine: `pgvector+${engine}`,
        hasDuplicate: rpcMatches.length > 0,
        matches: rpcMatches.map((m: Record<string, unknown>) => ({
          id: m.id,
          title: m.title,
          category: m.category,
          cefr_level: m.cefr_level,
          similarity: Math.round(Number(m.similarity) * 1000) / 1000,
          source: "question_bank",
        })),
      });
    }
    if (rpcErr && !isSchemaUpgradePending(rpcErr)) {
      console.error("match_question_bank RPC warning:", rpcErr.message);
    }
  }

  // Fallback: cosine similarity against existing assignments in this org
  let assignQuery = supabase.from("assignments").select("id, title, sections").limit(50);
  if (auth.user.orgId) assignQuery = assignQuery.eq("org_id", auth.user.orgId);
  const { data: assigns } = await assignQuery;

  const qVec = embedTextOffline768(fingerprint);
  const matches: Array<{
    id: string;
    title: string;
    category: string;
    similarity: number;
    source: string;
  }> = [];

  for (const a of assigns ?? []) {
    for (const sec of (a.sections ?? []) as Array<Record<string, unknown>>) {
      const text = buildSectionFingerprintText(sec as never);
      if (!text) continue;
      const sim = cosineSimilarity(qVec, embedTextOffline768(text));
      if (sim >= parsed.data.threshold) {
        matches.push({
          id: `${a.id}:${sec.id}`,
          title: `${a.title} — ${sec.title}`,
          category: String(sec.category ?? ""),
          similarity: Math.round(sim * 1000) / 1000,
          source: "existing_assignment",
        });
      }
    }
  }
  matches.sort((a, b) => b.similarity - a.similarity);

  return NextResponse.json({
    engine: "cosine_fallback",
    hasDuplicate: matches.length > 0,
    matches: matches.slice(0, 5),
  });
}
