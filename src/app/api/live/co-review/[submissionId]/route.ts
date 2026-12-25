import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser, requireRole } from "@/lib/auth";
import { cacheGet, cacheSet } from "@/lib/cache";
import { getSupabaseAdmin } from "@/lib/supabase";
import { assertOrgAccess, isSchemaUpgradePending } from "@/lib/tenant";
import { GradingMap } from "@/types/exam";

const CoReviewPostSchema = z.object({
  isLive: z.boolean(),
  activeSectionIndex: z.number().int().min(0).default(0),
  focusedQuestionId: z.string().nullable().default(null),
  tutorNote: z.string().max(1000).optional().default(""),
  gradingSnapshot: z.record(z.string(), z.unknown()).optional(),
});

interface LiveReviewPayload {
  submission_id: string;
  assignment_id: string;
  isLive: boolean;
  activeSectionIndex: number;
  focusedQuestionId: string | null;
  tutorNote: string;
  gradingSnapshot: GradingMap;
  updatedAt: string;
}

function filterReviewedOnly(grading: GradingMap | undefined): GradingMap {
  if (!grading) return {};
  const filtered: GradingMap = {};
  for (const [qId, g] of Object.entries(grading)) {
    if (g && g.reviewed === true) {
      filtered[qId] = g;
    }
  }
  return filtered;
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ submissionId: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }
  const { submissionId } = await context.params;

  const supabase = getSupabaseAdmin();
  const { data: sub } = await supabase
    .from("submissions")
    .select("id, assignment_id, student_id")
    .eq("id", submissionId)
    .maybeSingle();

  if (!sub) {
    return NextResponse.json({ error: "Submission not found." }, { status: 404 });
  }

  const { data: assign } = await supabase
    .from("assignments")
    .select("id, org_id, show_results")
    .eq("id", sub.assignment_id)
    .maybeSingle();

  if (user.role === "student" && sub.student_id !== user.id) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }
  if (user.role === "tutor" && !assertOrgAccess(user, assign?.org_id as string | null | undefined)) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const cacheKey = `live-review:${submissionId}`;
  let state: LiveReviewPayload | null = await cacheGet<LiveReviewPayload>(cacheKey);

  if (!state) {
    const { data: row, error } = await supabase
      .from("live_review_states")
      .select("*")
      .eq("submission_id", submissionId)
      .maybeSingle();

    if (!error && row) {
      state = {
        submission_id: row.submission_id,
        assignment_id: row.assignment_id,
        isLive: Boolean(row.is_live),
        activeSectionIndex: Number(row.active_section_index ?? 0),
        focusedQuestionId: row.focused_question_id ?? null,
        tutorNote: row.tutor_note ?? "",
        gradingSnapshot: (row.grading_snapshot ?? {}) as GradingMap,
        updatedAt: row.updated_at,
      };
    }
  }

  if (!state) {
    return NextResponse.json({ liveState: null });
  }

  // Strictly enforce Screen-Share Safe privacy for students:
  // If results are hidden and NOT live, never expose gradingSnapshot.
  // Even when live, only expose explicitly reviewed items!
  if (user.role === "student") {
    const allowFull = Boolean(assign?.show_results);
    const safeGrading = allowFull
      ? state.isLive
        ? filterReviewedOnly(state.gradingSnapshot)
        : state.gradingSnapshot
      : state.isLive
      ? filterReviewedOnly(state.gradingSnapshot)
      : {};

    return NextResponse.json({
      liveState: {
        ...state,
        gradingSnapshot: safeGrading,
      },
    });
  }

  return NextResponse.json({ liveState: state });
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ submissionId: string }> }
) {
  const auth = await requireRole("tutor");
  if (auth.errorResponse) return auth.errorResponse;
  const { submissionId } = await context.params;

  const body = await req.json().catch(() => null);
  const parsed = CoReviewPostSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid live review payload." },
      { status: 400 }
    );
  }

  const supabase = getSupabaseAdmin();
  const { data: sub } = await supabase
    .from("submissions")
    .select("id, assignment_id")
    .eq("id", submissionId)
    .maybeSingle();

  if (!sub) {
    return NextResponse.json({ error: "Submission not found." }, { status: 404 });
  }

  const { data: assign } = await supabase
    .from("assignments")
    .select("id, org_id")
    .eq("id", sub.assignment_id)
    .maybeSingle();

  if (!assertOrgAccess(auth.user, assign?.org_id as string | null | undefined)) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const nowIso = new Date().toISOString();
  const gradingSnapshot = (parsed.data.gradingSnapshot ?? {}) as GradingMap;
  const state: LiveReviewPayload = {
    submission_id: submissionId,
    assignment_id: sub.assignment_id,
    isLive: parsed.data.isLive,
    activeSectionIndex: parsed.data.activeSectionIndex,
    focusedQuestionId: parsed.data.focusedQuestionId,
    tutorNote: parsed.data.tutorNote,
    gradingSnapshot,
    updatedAt: nowIso,
  };

  await cacheSet(`live-review:${submissionId}`, state, 3600);

  const upsertRow: Record<string, unknown> = {
    submission_id: submissionId,
    assignment_id: sub.assignment_id,
    org_id: assign?.org_id ?? auth.user.orgId ?? null,
    is_live: state.isLive,
    active_section_index: state.activeSectionIndex,
    focused_question_id: state.focusedQuestionId,
    tutor_note: state.tutorNote,
    grading_snapshot: state.gradingSnapshot,
    updated_at: nowIso,
  };

  const { error: dbErr } = await supabase
    .from("live_review_states")
    .upsert(upsertRow, { onConflict: "submission_id" });

  if (dbErr && !isSchemaUpgradePending(dbErr)) {
    console.error("live_review_states upsert error:", dbErr.message);
  }

  return NextResponse.json({ liveState: state });
}
