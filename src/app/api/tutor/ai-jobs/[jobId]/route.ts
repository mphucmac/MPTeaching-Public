import { NextRequest, NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { cacheGet } from "@/lib/cache";
import { getSupabaseAdmin } from "@/lib/supabase";
import { assertOrgAccess, isSchemaUpgradePending } from "@/lib/tenant";
import type { AiJobRecord } from "../route";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ jobId: string }> }
) {
  const auth = await requireRole("tutor");
  if (auth.errorResponse) return auth.errorResponse;
  const { jobId } = await context.params;

  let job = await cacheGet<AiJobRecord>(`ai-job:${jobId}`);
  if (!job) {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("ai_jobs")
      .select("*")
      .eq("id", jobId)
      .maybeSingle();
    if (error && !isSchemaUpgradePending(error)) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    if (data) job = data as AiJobRecord;
  }

  if (!job) {
    return NextResponse.json({ error: "AI job not found." }, { status: 404 });
  }
  if (!assertOrgAccess(auth.user, job.org_id)) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  return NextResponse.json({ job });
}
