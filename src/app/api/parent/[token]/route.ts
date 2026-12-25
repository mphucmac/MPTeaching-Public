import { NextRequest, NextResponse } from "next/server";
import { computeSessionTrend, computeSkillBreakdown } from "@/lib/analytics";
import { countAnsweredProgress } from "@/lib/grading";
import { verifyParentShareToken } from "@/lib/parent-token";
import { getSupabaseAdmin } from "@/lib/supabase";
import { AnswerMap, ExamSection, GradingMap } from "@/types/exam";

export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  const payload = await verifyParentShareToken(token);
  if (!payload) {
    return NextResponse.json(
      { error: "This parent report link is invalid or has expired." },
      { status: 401 }
    );
  }

  const supabase = getSupabaseAdmin();
  const studentId = payload.studentId;

  const { data: student } = await supabase
    .from("users")
    .select("id, full_name")
    .eq("id", studentId)
    .eq("role", "student")
    .maybeSingle();

  if (!student) {
    return NextResponse.json({ error: "Student not found." }, { status: 404 });
  }

  const [{ data: memberships }, { data: sessions }, { data: vocab }, { data: profile }] =
    await Promise.all([
      supabase.from("class_members").select("class_id").eq("student_id", studentId),
      supabase
        .from("teaching_sessions")
        .select("session_date")
        .eq("student_id", studentId)
        .order("session_date", { ascending: false }),
      supabase.from("vocabulary_items").select("mastered").eq("student_id", studentId),
      payload.includeTuition
        ? supabase
            .from("student_profiles")
            .select("tuition_rate, currency")
            .eq("student_id", studentId)
            .maybeSingle()
        : Promise.resolve({ data: null }),
    ]);

  const classIds = (memberships ?? []).map((m) => m.class_id);
  const tq = supabase.from("assignment_targets").select("assignment_id");
  const { data: targets } =
    classIds.length > 0
      ? await tq.or(`student_id.eq.${studentId},class_id.in.(${classIds.join(",")})`)
      : await tq.eq("student_id", studentId);

  const assignIds = Array.from(new Set((targets ?? []).map((t) => t.assignment_id)));

  const { data: assignments } =
    assignIds.length > 0
      ? await supabase
          .from("assignments")
          .select("id, title, show_results, sections, created_at")
          .in("id", assignIds)
          .eq("status", "published")
          .order("created_at", { ascending: false })
      : { data: [] };

  const { data: submissions } =
    assignIds.length > 0
      ? await supabase
          .from("submissions")
          .select("assignment_id, status, answers, grading, attempt_number")
          .eq("student_id", studentId)
          .in("assignment_id", assignIds)
          .order("attempt_number", { ascending: false })
      : { data: [] };

  const latestSubMap = new Map<string, { status: string; answers: AnswerMap; grading: GradingMap }>();
  for (const s of submissions ?? []) {
    if (!latestSubMap.has(s.assignment_id)) {
      latestSubMap.set(s.assignment_id, {
        status: s.status,
        answers: (s.answers ?? {}) as AnswerMap,
        grading: (s.grading ?? {}) as GradingMap,
      });
    }
  }

  // Strictly only include reviewed grades for show_results=true assignments
  const skillInputs: Array<{ sections: ExamSection[]; answers: AnswerMap; grading: GradingMap; status: "in_progress" | "submitted" }> = [];
  const assignmentRows = (assignments ?? []).map((a) => {
    const secs = (a.sections ?? []) as ExamSection[];
    const sub = latestSubMap.get(a.id);
    const completion = countAnsweredProgress(secs, sub?.answers);
    if (sub && a.show_results) {
      skillInputs.push({
        sections: secs,
        answers: sub.answers,
        grading: sub.grading,
        status: sub.status as "in_progress" | "submitted",
      });
    }
    return {
      id: a.id,
      title: a.title,
      createdAt: a.created_at,
      status: sub?.status ?? "not_started",
      completionPercent: completion.percent,
      sections: secs,
      answers: sub?.answers ?? {},
      grading: a.show_results ? sub?.grading ?? {} : {},
    };
  });

  const skillBreakdown = computeSkillBreakdown(skillInputs);
  const trend = computeSessionTrend(
    assignmentRows
      .filter((a) => a.status === "in_progress" || a.status === "submitted")
      .map((a) => ({
        assignmentId: a.id,
        title: a.title,
        createdAt: a.createdAt,
        sections: a.sections,
        answers: a.answers,
        grading: a.grading,
        status: a.status as "in_progress" | "submitted",
      }))
  );

  const nowMonth = new Date().toISOString().slice(0, 7);
  const allDates = (sessions ?? []).map((s) => s.session_date);
  const monthDates = allDates.filter((d) => d.startsWith(nowMonth));
  const vocabTotal = (vocab ?? []).length;
  const vocabMastered = (vocab ?? []).filter((v) => v.mastered).length;

  return NextResponse.json({
    student: { fullName: student.full_name },
    expiresAt: payload.expiresAt,
    month: nowMonth,
    attendance: {
      monthCount: monthDates.length,
      monthDates,
      totalCount: allDates.length,
    },
    vocabulary: {
      total: vocabTotal,
      mastered: vocabMastered,
    },
    assignments: assignmentRows.map((a) => ({
      id: a.id,
      title: a.title,
      status: a.status,
      completionPercent: a.completionPercent,
    })),
    skillBreakdown,
    trend,
    tuition:
      payload.includeTuition && profile
        ? {
            rate: Number(profile.tuition_rate ?? 0),
            currency: String(profile.currency ?? "VND"),
            estimatedTotal: Number(profile.tuition_rate ?? 0) * monthDates.length,
          }
        : null,
  });
}
