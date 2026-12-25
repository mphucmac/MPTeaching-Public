import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { cacheGet, cacheSet } from "@/lib/cache";
import { getSupabaseAdmin } from "@/lib/supabase";
import { isSchemaUpgradePending } from "@/lib/tenant";

const HeartbeatSchema = z.object({
  currentSectionIndex: z.number().int().min(0).default(0),
  answeredCount: z.number().int().min(0).default(0),
  totalCount: z.number().int().min(0).default(0),
});

export interface ProctorSessionCache {
  submission_id: string;
  assignment_id: string;
  student_id: string;
  current_section_index: number;
  answered_count: number;
  total_count: number;
  is_locked: boolean;
  extra_minutes: number;
  force_submit_requested: boolean;
  tutor_notice: string;
  last_heartbeat_at: string;
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole("student");
  if (auth.errorResponse) return auth.errorResponse;
  const { id } = await context.params;

  const body = await req.json().catch(() => null);
  const parsed = HeartbeatSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid heartbeat payload." }, { status: 400 });
  }

  const supabase = getSupabaseAdmin();
  const { data: sub } = await supabase
    .from("submissions")
    .select("id, assignment_id, student_id, status")
    .eq("id", id)
    .maybeSingle();

  if (!sub || sub.student_id !== auth.user.id) {
    return NextResponse.json({ error: "Submission not found." }, { status: 404 });
  }

  const cacheKey = `proctor-hb:${id}`;
  const prevCache = await cacheGet<ProctorSessionCache>(cacheKey);
  const nowIso = new Date().toISOString();

  // Read persisted command state first (if migration 002 is applied)
  let commands = {
    is_locked: prevCache?.is_locked ?? false,
    extra_minutes: prevCache?.extra_minutes ?? 0,
    force_submit_requested: prevCache?.force_submit_requested ?? false,
    tutor_notice: prevCache?.tutor_notice ?? "",
  };

  const { data: existingRow, error: readErr } = await supabase
    .from("proctor_sessions")
    .select("is_locked, extra_minutes, force_submit_requested, tutor_notice")
    .eq("submission_id", id)
    .maybeSingle();

  if (!readErr && existingRow) {
    commands = {
      is_locked: Boolean(existingRow.is_locked),
      extra_minutes: Number(existingRow.extra_minutes ?? 0),
      force_submit_requested: Boolean(existingRow.force_submit_requested),
      tutor_notice: String(existingRow.tutor_notice ?? ""),
    };
  }

  const nextState: ProctorSessionCache = {
    submission_id: id,
    assignment_id: sub.assignment_id,
    student_id: auth.user.id,
    current_section_index: parsed.data.currentSectionIndex,
    answered_count: parsed.data.answeredCount,
    total_count: parsed.data.totalCount,
    ...commands,
    last_heartbeat_at: nowIso,
  };

  await cacheSet(cacheKey, nextState, 300);

  if (!readErr || !isSchemaUpgradePending(readErr)) {
    const { error: upErr } = await supabase.from("proctor_sessions").upsert(
      {
        submission_id: id,
        assignment_id: sub.assignment_id,
        student_id: auth.user.id,
        org_id: auth.user.orgId ?? null,
        current_section_index: nextState.current_section_index,
        answered_count: nextState.answered_count,
        total_count: nextState.total_count,
        is_locked: nextState.is_locked,
        extra_minutes: nextState.extra_minutes,
        force_submit_requested: nextState.force_submit_requested,
        tutor_notice: nextState.tutor_notice,
        last_heartbeat_at: nowIso,
      },
      { onConflict: "submission_id" }
    );
    if (upErr && !isSchemaUpgradePending(upErr)) {
      console.error("proctor_sessions upsert error:", upErr.message);
    }
  }

  return NextResponse.json({
    ok: true,
    commands: {
      isLocked: commands.is_locked,
      extraMinutes: commands.extra_minutes,
      forceSubmitRequested: commands.force_submit_requested,
      tutorNotice: commands.tutor_notice,
    },
  });
}
