import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { evaluateSubmission } from "@/lib/grading";
import { getSupabaseAdmin } from "@/lib/supabase";
import { assertOrgAccess } from "@/lib/tenant";
import { AssignmentPatchSchema, ExamSection, GradingMap } from "@/types/exam";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole("tutor");
  if (auth.errorResponse) return auth.errorResponse;
  const { id } = await context.params;

  const supabase = getSupabaseAdmin();
  const [{ data: assignment, error }, { data: targets }] = await Promise.all([
    supabase.from("assignments").select("*").eq("id", id).maybeSingle(),
    supabase
      .from("assignment_targets")
      .select("class_id, student_id")
      .eq("assignment_id", id),
  ]);

  if (error || !assignment) {
    return NextResponse.json({ error: "Assignment not found." }, { status: 404 });
  }
  if (!assertOrgAccess(auth.user, assignment.org_id as string | null | undefined)) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  return NextResponse.json({
    assignment: {
      ...assignment,
      targetClassIds: (targets ?? []).filter((t) => t.class_id).map((t) => t.class_id),
      targetStudentIds: (targets ?? []).filter((t) => t.student_id).map((t) => t.student_id),
    },
  });
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole("tutor");
  if (auth.errorResponse) return auth.errorResponse;
  const { id } = await context.params;

  const body = await req.json().catch(() => null);
  const parsed = AssignmentPatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid update payload." },
      { status: 400 }
    );
  }

  const supabase = getSupabaseAdmin();
  const { data: currentAssign } = await supabase
    .from("assignments")
    .select("id, org_id")
    .eq("id", id)
    .maybeSingle();
  if (!currentAssign) {
    return NextResponse.json({ error: "Assignment not found." }, { status: 404 });
  }
  if (!assertOrgAccess(auth.user, currentAssign.org_id as string | null | undefined)) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const { targetClassIds, targetStudentIds, ...fields } = parsed.data;

  const updates: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (v !== undefined) updates[k] = v;
  }
  if (fields.strict_exam_mode === true && !fields.mode) {
    updates.mode = "exam";
  }

  if (Object.keys(updates).length > 0) {
    const { error } = await supabase.from("assignments").update(updates).eq("id", id);
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
  }

  // If sections were updated, re-evaluate existing submitted attempts preserving manual tutor grades
  if (fields.sections) {
    const { data: subs } = await supabase
      .from("submissions")
      .select("id, answers, grading")
      .eq("assignment_id", id)
      .eq("status", "submitted");

    for (const sub of subs ?? []) {
      const evaluated = evaluateSubmission(
        fields.sections as ExamSection[],
        sub.answers ?? {},
        (sub.grading ?? {}) as GradingMap
      );
      await supabase
        .from("submissions")
        .update({
          grading: evaluated.grading,
          objective_correct: evaluated.objectiveCorrect,
          objective_total: evaluated.objectiveTotal,
          writing_score: evaluated.writingScore,
          writing_max_score: evaluated.writingMaxScore,
        })
        .eq("id", sub.id);
    }
  }

  if (targetClassIds !== undefined || targetStudentIds !== undefined) {
    await supabase.from("assignment_targets").delete().eq("assignment_id", id);
    const targetRows = [
      ...Array.from(new Set(targetClassIds ?? [])).map((class_id) => ({
        assignment_id: id,
        class_id,
        student_id: null,
      })),
      ...Array.from(new Set(targetStudentIds ?? [])).map((student_id) => ({
        assignment_id: id,
        class_id: null,
        student_id,
      })),
    ];
    if (targetRows.length > 0) {
      await supabase.from("assignment_targets").insert(targetRows);
    }
  }

  const { data: updated } = await supabase
    .from("assignments")
    .select("*")
    .eq("id", id)
    .single();

  return NextResponse.json({ assignment: updated });
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole("tutor");
  if (auth.errorResponse) return auth.errorResponse;
  const { id } = await context.params;

  const supabase = getSupabaseAdmin();
  const { data: existing } = await supabase
    .from("assignments")
    .select("id, org_id")
    .eq("id", id)
    .maybeSingle();
  if (existing && !assertOrgAccess(auth.user, existing.org_id as string | null | undefined)) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }
  const { error } = await supabase.from("assignments").delete().eq("id", id);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
