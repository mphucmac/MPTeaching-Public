import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { cacheGet, cacheSet } from "@/lib/cache";
import { countAnsweredProgress } from "@/lib/grading";
import { getSupabaseAdmin } from "@/lib/supabase";
import { assertOrgAccess, isSchemaUpgradePending } from "@/lib/tenant";
import { AnswerMap, ExamSection } from "@/types/exam";
import type { ProctorSessionCache } from "@/app/api/student/submissions/[id]/heartbeat/route";

const ProctorCommandSchema = z.object({
  submissionId: z.string().uuid(),
  action: z.enum(["lock", "unlock", "force_submit", "extend_time", "notice"]),
  extraMinutes: z.number().int().min(1).max(120).optional(),
  notice: z.string().max(500).optional(),
});

const ONLINE_THRESHOLD_MS = 25_000;

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole("tutor");
  if (auth.errorResponse) return auth.errorResponse;
  const { id: assignmentId } = await context.params;

  const supabase = getSupabaseAdmin();
  const { data: assignment, error: aErr } = await supabase
    .from("assignments")
    .select("id, org_id, title, strict_exam_mode, time_limit_minutes, max_violations, sections")
    .eq("id", assignmentId)
    .maybeSingle();

  if (aErr || !assignment) {
    return NextResponse.json({ error: "Assignment not found." }, { status: 404 });
  }
  if (!assertOrgAccess(auth.user, assignment.org_id as string | null | undefined)) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const sections = (assignment.sections ?? []) as ExamSection[];

  const [{ data: targets }, { data: submissions }, { data: dbProctors, error: pErr }] =
    await Promise.all([
      supabase
        .from("assignment_targets")
        .select("student_id, class_id")
        .eq("assignment_id", assignmentId),
      supabase
        .from("submissions")
        .select("id, student_id, attempt_number, status, answers, violation_count, violations, started_at, submitted_at, updated_at")
        .eq("assignment_id", assignmentId)
        .order("attempt_number", { ascending: false }),
      supabase.from("proctor_sessions").select("*").eq("assignment_id", assignmentId),
    ]);

  const classIds = (targets ?? []).map((t) => t.class_id).filter(Boolean) as string[];
  const directStudentIds = (targets ?? []).map((t) => t.student_id).filter(Boolean) as string[];
  let classStudentIds: string[] = [];
  if (classIds.length > 0) {
    const { data: cm } = await supabase
      .from("class_members")
      .select("student_id")
      .in("class_id", classIds);
    classStudentIds = (cm ?? []).map((r) => r.student_id);
  }

  const subStudentIds = (submissions ?? []).map((s) => s.student_id);
  const allStudentIds = Array.from(
    new Set([...directStudentIds, ...classStudentIds, ...subStudentIds])
  );

  const { data: students } =
    allStudentIds.length > 0
      ? await supabase
          .from("users")
          .select("id, username, full_name")
          .in("id", allStudentIds)
          .order("full_name", { ascending: true })
      : { data: [] };

  const proctorBySub = new Map<string, ProctorSessionCache>();
  if (!pErr && dbProctors) {
    for (const row of dbProctors) {
      proctorBySub.set(row.submission_id, {
        submission_id: row.submission_id,
        assignment_id: row.assignment_id,
        student_id: row.student_id,
        current_section_index: Number(row.current_section_index ?? 0),
        answered_count: Number(row.answered_count ?? 0),
        total_count: Number(row.total_count ?? 0),
        is_locked: Boolean(row.is_locked),
        extra_minutes: Number(row.extra_minutes ?? 0),
        force_submit_requested: Boolean(row.force_submit_requested),
        tutor_notice: String(row.tutor_notice ?? ""),
        last_heartbeat_at: row.last_heartbeat_at,
      });
    }
  }

  const nowMs = Date.now();
  const roster = await Promise.all(
    (students ?? []).map(async (stu) => {
      const studentSubs = (submissions ?? []).filter((s) => s.student_id === stu.id);
      const latest =
        studentSubs.find((s) => s.status === "in_progress") ?? studentSubs[0] ?? null;

      if (!latest) {
        return {
          student: stu,
          status: "not_started" as const,
          submissionId: null,
          isOnline: false,
          currentSectionIndex: 0,
          answeredCount: 0,
          totalCount: countAnsweredProgress(sections, {}).totalCount,
          violationCount: 0,
          isLocked: false,
          extraMinutes: 0,
          forceSubmitRequested: false,
          tutorNotice: "",
          lastHeartbeatAt: null,
          submittedAt: null,
        };
      }

      const cached = await cacheGet<ProctorSessionCache>(`proctor-hb:${latest.id}`);
      const live = cached ?? proctorBySub.get(latest.id) ?? null;
      const fallbackProg = countAnsweredProgress(
        sections,
        (latest.answers ?? {}) as AnswerMap
      );
      const hbMs = live?.last_heartbeat_at ? new Date(live.last_heartbeat_at).getTime() : 0;
      const isOnline =
        latest.status === "in_progress" && hbMs > 0 && nowMs - hbMs <= ONLINE_THRESHOLD_MS;

      return {
        student: stu,
        status: latest.status as "in_progress" | "submitted",
        submissionId: latest.id,
        isOnline,
        currentSectionIndex: live?.current_section_index ?? 0,
        answeredCount: live?.answered_count ?? fallbackProg.answeredCount,
        totalCount: live?.total_count || fallbackProg.totalCount,
        violationCount: Number(latest.violation_count ?? 0),
        isLocked: Boolean(live?.is_locked),
        extraMinutes: Number(live?.extra_minutes ?? 0),
        forceSubmitRequested: Boolean(live?.force_submit_requested),
        tutorNotice: live?.tutor_notice ?? "",
        lastHeartbeatAt: live?.last_heartbeat_at ?? null,
        submittedAt: latest.submitted_at ?? null,
      };
    })
  );

  return NextResponse.json({
    assignment: {
      id: assignment.id,
      title: assignment.title,
      strict_exam_mode: assignment.strict_exam_mode,
      time_limit_minutes: assignment.time_limit_minutes,
      max_violations: assignment.max_violations,
      sectionCount: sections.length,
      sectionTitles: sections.map((s) => s.title),
    },
    roster,
  });
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole("tutor");
  if (auth.errorResponse) return auth.errorResponse;
  const { id: assignmentId } = await context.params;

  const body = await req.json().catch(() => null);
  const parsed = ProctorCommandSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid proctor command." },
      { status: 400 }
    );
  }

  const supabase = getSupabaseAdmin();
  const { data: assignment } = await supabase
    .from("assignments")
    .select("id, org_id")
    .eq("id", assignmentId)
    .maybeSingle();

  if (!assignment || !assertOrgAccess(auth.user, assignment.org_id as string | null | undefined)) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const { data: sub } = await supabase
    .from("submissions")
    .select("id, assignment_id, student_id")
    .eq("id", parsed.data.submissionId)
    .eq("assignment_id", assignmentId)
    .maybeSingle();

  if (!sub) {
    return NextResponse.json({ error: "Submission not found." }, { status: 404 });
  }

  const cacheKey = `proctor-hb:${sub.id}`;
  const prevCache = await cacheGet<ProctorSessionCache>(cacheKey);
  const { data: existingRow, error: readErr } = await supabase
    .from("proctor_sessions")
    .select("*")
    .eq("submission_id", sub.id)
    .maybeSingle();

  const current: ProctorSessionCache = prevCache ??
    (!readErr && existingRow
      ? {
          submission_id: sub.id,
          assignment_id: assignmentId,
          student_id: sub.student_id,
          current_section_index: Number(existingRow.current_section_index ?? 0),
          answered_count: Number(existingRow.answered_count ?? 0),
          total_count: Number(existingRow.total_count ?? 0),
          is_locked: Boolean(existingRow.is_locked),
          extra_minutes: Number(existingRow.extra_minutes ?? 0),
          force_submit_requested: Boolean(existingRow.force_submit_requested),
          tutor_notice: String(existingRow.tutor_notice ?? ""),
          last_heartbeat_at: existingRow.last_heartbeat_at,
        }
      : {
          submission_id: sub.id,
          assignment_id: assignmentId,
          student_id: sub.student_id,
          current_section_index: 0,
          answered_count: 0,
          total_count: 0,
          is_locked: false,
          extra_minutes: 0,
          force_submit_requested: false,
          tutor_notice: "",
          last_heartbeat_at: new Date().toISOString(),
        });

  if (parsed.data.action === "lock") current.is_locked = true;
  if (parsed.data.action === "unlock") current.is_locked = false;
  if (parsed.data.action === "force_submit") current.force_submit_requested = true;
  if (parsed.data.action === "extend_time") {
    current.extra_minutes += parsed.data.extraMinutes ?? 5;
  }
  if (parsed.data.action === "notice") {
    current.tutor_notice = (parsed.data.notice ?? "").trim();
  }

  await cacheSet(cacheKey, current, 600);

  if (!readErr || !isSchemaUpgradePending(readErr)) {
    const { error: upErr } = await supabase.from("proctor_sessions").upsert(
      {
        submission_id: sub.id,
        assignment_id: assignmentId,
        student_id: sub.student_id,
        org_id: assignment.org_id ?? auth.user.orgId ?? null,
        current_section_index: current.current_section_index,
        answered_count: current.answered_count,
        total_count: current.total_count,
        is_locked: current.is_locked,
        extra_minutes: current.extra_minutes,
        force_submit_requested: current.force_submit_requested,
        tutor_notice: current.tutor_notice,
        last_heartbeat_at: current.last_heartbeat_at,
      },
      { onConflict: "submission_id" }
    );
    if (upErr && !isSchemaUpgradePending(upErr)) {
      console.error("proctor_sessions command upsert error:", upErr.message);
    }
  }

  return NextResponse.json({ ok: true, state: current });
}
