import { NextRequest, NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { countAssignmentItems } from "@/lib/grading";
import { getSupabaseAdmin } from "@/lib/supabase";
import { isSchemaUpgradePending } from "@/lib/tenant";
import { AssignmentPayloadSchema, ExamSection } from "@/types/exam";

export async function GET() {
  const auth = await requireRole("tutor");
  if (auth.errorResponse) return auth.errorResponse;

  const supabase = getSupabaseAdmin();
  let assignQuery = supabase.from("assignments").select("*").order("created_at", { ascending: false });
  if (auth.user.orgId) {
    assignQuery = assignQuery.eq("org_id", auth.user.orgId);
  }

  let { data: assignments, error } = await assignQuery;
  if (error && isSchemaUpgradePending(error)) {
    const fallback = await supabase
      .from("assignments")
      .select("*")
      .order("created_at", { ascending: false });
    assignments = fallback.data;
    error = fallback.error;
  }

  const [{ data: targets }, { data: submissions }] = await Promise.all([
    supabase.from("assignment_targets").select("assignment_id, class_id, student_id"),
    supabase
      .from("submissions")
      .select("assignment_id, student_id, status, attempt_number, violation_count"),
  ]);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const targetClassesMap = new Map<string, string[]>();
  const targetStudentsMap = new Map<string, string[]>();
  for (const t of targets ?? []) {
    if (t.class_id) {
      const arr = targetClassesMap.get(t.assignment_id) ?? [];
      arr.push(t.class_id);
      targetClassesMap.set(t.assignment_id, arr);
    }
    if (t.student_id) {
      const arr = targetStudentsMap.get(t.assignment_id) ?? [];
      arr.push(t.student_id);
      targetStudentsMap.set(t.assignment_id, arr);
    }
  }

  const submittedStudentsMap = new Map<string, Set<string>>();
  const violationCountMap = new Map<string, number>();
  for (const s of submissions ?? []) {
    if (s.status === "submitted") {
      const set = submittedStudentsMap.get(s.assignment_id) ?? new Set<string>();
      set.add(s.student_id);
      submittedStudentsMap.set(s.assignment_id, set);
    }
    if ((s.violation_count ?? 0) > 0) {
      violationCountMap.set(
        s.assignment_id,
        (violationCountMap.get(s.assignment_id) ?? 0) + (s.violation_count ?? 0)
      );
    }
  }

  return NextResponse.json({
    assignments: (assignments ?? []).map((a) => {
      const { sections: rawSections, ...rest } = a;
      const sections = (rawSections ?? []) as ExamSection[];
      const counts = countAssignmentItems(sections);
      return {
        ...rest,
        ...counts,
        sectionCount: sections.length,
        categories: Array.from(new Set(sections.map((s) => s.category))),
        targetClassIds: targetClassesMap.get(a.id) ?? [],
        targetStudentIds: targetStudentsMap.get(a.id) ?? [],
        submittedCount: submittedStudentsMap.get(a.id)?.size ?? 0,
        totalViolations: violationCountMap.get(a.id) ?? 0,
      };
    }),
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireRole("tutor");
  if (auth.errorResponse) return auth.errorResponse;

  const body = await req.json().catch(() => null);
  const parsed = AssignmentPayloadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid assignment data." },
      { status: 400 }
    );
  }

  const supabase = getSupabaseAdmin();
  const { targetClassIds, targetStudentIds, ...fields } = parsed.data;

  const insertPayload: Record<string, unknown> = {
    title: fields.title,
    description: fields.description,
    mode: fields.strict_exam_mode ? "exam" : fields.mode,
    status: fields.status,
    show_results: fields.show_results,
    allow_resubmit: fields.allow_resubmit,
    due_at: fields.due_at || null,
    time_limit_minutes: fields.time_limit_minutes || null,
    strict_exam_mode: fields.strict_exam_mode,
    max_violations: fields.max_violations ?? 3,
    sections: fields.sections,
    created_by: auth.user.id,
  };
  if (auth.user.orgId) {
    insertPayload.org_id = auth.user.orgId;
  }

  let { data: created, error } = await supabase
    .from("assignments")
    .insert(insertPayload)
    .select("*")
    .single();

  if (error && isSchemaUpgradePending(error)) {
    delete insertPayload.org_id;
    const fallback = await supabase
      .from("assignments")
      .insert(insertPayload)
      .select("*")
      .single();
    created = fallback.data;
    error = fallback.error;
  }

  if (error || !created) {
    return NextResponse.json(
      { error: error?.message || "Failed to create assignment." },
      { status: 500 }
    );
  }

  const targetRows = [
    ...Array.from(new Set(targetClassIds)).map((class_id) => ({
      assignment_id: created.id,
      class_id,
      student_id: null,
    })),
    ...Array.from(new Set(targetStudentIds)).map((student_id) => ({
      assignment_id: created.id,
      class_id: null,
      student_id,
    })),
  ];

  if (targetRows.length > 0) {
    await supabase.from("assignment_targets").insert(targetRows);
  }

  return NextResponse.json({ assignment: created }, { status: 201 });
}
