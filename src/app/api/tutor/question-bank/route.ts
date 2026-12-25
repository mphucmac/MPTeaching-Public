import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { aiEmbedText768 } from "@/lib/ai-engine-client";
import { requireRole } from "@/lib/auth";
import { buildSectionFingerprintText } from "@/lib/embeddings";
import { getSupabaseAdmin } from "@/lib/supabase";
import { isSchemaUpgradePending } from "@/lib/tenant";
import { SECTION_CATEGORIES } from "@/types/exam";

const CreateBankItemSchema = z.object({
  title: z.string().trim().min(1, "Title is required.").max(200),
  category: z.enum(SECTION_CATEGORIES),
  cefrLevel: z.enum(["A2", "B1", "B2", "C1", "C2"]).default("C1"),
  tags: z.array(z.string().trim().min(1).max(40)).max(15).default([]),
  isPublic: z.boolean().default(false),
  sectionPayload: z.record(z.string(), z.unknown()),
});

export async function GET(req: NextRequest) {
  const auth = await requireRole("tutor");
  if (auth.errorResponse) return auth.errorResponse;

  const category = req.nextUrl.searchParams.get("category") || "";
  const cefr = req.nextUrl.searchParams.get("cefr") || "";
  const q = (req.nextUrl.searchParams.get("q") || "").trim().toLowerCase();

  const supabase = getSupabaseAdmin();
  let query = supabase
    .from("question_bank_items")
    .select("id, org_id, title, category, cefr_level, tags, source_text, is_public, section_payload, created_at")
    .order("created_at", { ascending: false })
    .limit(100);

  if (auth.user.orgId) {
    query = query.or(`org_id.eq.${auth.user.orgId},is_public.eq.true`);
  }
  if (category) query = query.eq("category", category);
  if (cefr) query = query.eq("cefr_level", cefr);

  const { data, error } = await query;
  if (error) {
    if (isSchemaUpgradePending(error)) {
      return NextResponse.json({ items: [], tableMissing: true });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const items = (data ?? []).filter((row) => {
    if (!q) return true;
    return (
      row.title.toLowerCase().includes(q) ||
      (row.source_text ?? "").toLowerCase().includes(q) ||
      (row.tags ?? []).some((t: string) => t.toLowerCase().includes(q))
    );
  });

  return NextResponse.json({ items, tableMissing: false });
}

export async function POST(req: NextRequest) {
  const auth = await requireRole("tutor");
  if (auth.errorResponse) return auth.errorResponse;

  const body = await req.json().catch(() => null);
  const parsed = CreateBankItemSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid question bank payload." },
      { status: 400 }
    );
  }

  const fingerprint = buildSectionFingerprintText(
    parsed.data.sectionPayload as Record<string, unknown>
  );
  const { engine, embedding } = await aiEmbedText768(
    `${parsed.data.title} ${fingerprint}`
  );

  const supabase = getSupabaseAdmin();
  const { data: created, error } = await supabase
    .from("question_bank_items")
    .insert({
      org_id: auth.user.orgId ?? null,
      created_by: auth.user.id,
      title: parsed.data.title,
      category: parsed.data.category,
      cefr_level: parsed.data.cefrLevel,
      tags: parsed.data.tags,
      section_payload: parsed.data.sectionPayload,
      source_text: fingerprint,
      is_public: parsed.data.isPublic,
      embedding,
    })
    .select("id, org_id, title, category, cefr_level, tags, is_public, created_at")
    .single();

  if (error) {
    if (isSchemaUpgradePending(error)) {
      return NextResponse.json(
        {
          error:
            "Question Bank requires running supabase/migrations/003_v2_ai_engine_pgvector.sql first.",
          tableMissing: true,
        },
        { status: 503 }
      );
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ item: created, embeddingEngine: engine }, { status: 201 });
}
