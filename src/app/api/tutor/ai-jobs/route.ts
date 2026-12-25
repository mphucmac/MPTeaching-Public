import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { aiQuotaExceededResponse, consumeAiQuota } from "@/lib/ai-quota";
import { parseExamDocumentsWithAI } from "@/lib/ai-parser";
import { cacheGet, cacheSet } from "@/lib/cache";
import { getSupabaseAdmin } from "@/lib/supabase";
import { isSchemaUpgradePending } from "@/lib/tenant";

const CreateJobSchema = z.object({
  jobType: z.enum(["parse_document"]).default("parse_document"),
  rawText: z.string().min(1, "Document text is required.").max(120_000),
  filename: z.string().max(200).optional(),
});

export interface AiJobRecord {
  id: string;
  org_id: string | null;
  job_type: string;
  status: "queued" | "processing" | "completed" | "failed";
  progress: number;
  stage: string;
  input_meta: Record<string, unknown>;
  result: unknown;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

async function saveJobState(job: AiJobRecord) {
  await cacheSet(`ai-job:${job.id}`, job, 3600);
  const supabase = getSupabaseAdmin();
  const { error } = await supabase.from("ai_jobs").upsert(
    {
      id: job.id,
      org_id: job.org_id,
      job_type: job.job_type,
      status: job.status,
      progress: job.progress,
      stage: job.stage,
      input_meta: job.input_meta,
      result: job.result,
      error_message: job.error_message,
      updated_at: job.updated_at,
    },
    { onConflict: "id" }
  );
  if (error && !isSchemaUpgradePending(error)) {
    console.error("ai_jobs upsert warning:", error.message);
  }
}

export async function GET() {
  const auth = await requireRole("tutor");
  if (auth.errorResponse) return auth.errorResponse;

  const supabase = getSupabaseAdmin();
  let query = supabase
    .from("ai_jobs")
    .select("id, org_id, job_type, status, progress, stage, input_meta, error_message, created_at, updated_at")
    .order("created_at", { ascending: false })
    .limit(20);
  if (auth.user.orgId) query = query.eq("org_id", auth.user.orgId);

  const { data, error } = await query;
  if (error) {
    if (isSchemaUpgradePending(error)) return NextResponse.json({ jobs: [] });
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ jobs: data ?? [] });
}

export async function POST(req: NextRequest) {
  const auth = await requireRole("tutor");
  if (auth.errorResponse) return auth.errorResponse;

  const quota = await consumeAiQuota(auth.user.orgId ?? auth.user.id, "parse");
  if (!quota.allowed) {
    return aiQuotaExceededResponse(quota, "AI document parsing");
  }

  const body = await req.json().catch(() => null);
  const parsed = CreateJobSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid AI job payload." },
      { status: 400 }
    );
  }

  const jobId = crypto.randomUUID();
  const now = new Date().toISOString();
  const job: AiJobRecord = {
    id: jobId,
    org_id: auth.user.orgId ?? null,
    job_type: parsed.data.jobType,
    status: "queued",
    progress: 10,
    stage: "Queued for AI parsing",
    input_meta: {
      filename: parsed.data.filename ?? "pasted-exam.txt",
      chars: parsed.data.rawText.length,
    },
    result: null,
    error_message: null,
    created_at: now,
    updated_at: now,
  };

  await saveJobState(job);

  // Run async pipeline (detached promise; cached + DB-backed for instant polling)
  void (async () => {
    try {
      job.status = "processing";
      job.progress = 35;
      job.stage = "Extracting sections & normalizing MCQ options";
      job.updated_at = new Date().toISOString();
      await saveJobState(job);

      const parsedOut = await parseExamDocumentsWithAI(
        {
          filename: parsed.data.filename ?? "exam.txt",
          mimeType: "text/plain",
          buffer: Buffer.from(parsed.data.rawText, "utf8"),
        },
        null
      );
      const sections = parsedOut.sections;
      job.status = "completed";
      job.progress = 100;
      job.stage = `Completed (${sections.length} section(s))`;
      job.result = { sections };
      job.updated_at = new Date().toISOString();
      await saveJobState(job);
    } catch (err) {
      job.status = "failed";
      job.progress = 100;
      job.stage = "Failed";
      job.error_message = err instanceof Error ? err.message : "Parsing failed";
      job.updated_at = new Date().toISOString();
      await saveJobState(job);
    }
  })();

  // Return immediately with 202 Accepted (caller polls GET /api/tutor/ai-jobs/[jobId])
  const latest = (await cacheGet<AiJobRecord>(`ai-job:${jobId}`)) ?? job;
  return NextResponse.json({ job: latest }, { status: 202 });
}
