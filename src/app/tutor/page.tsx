import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  FilePlus2,
  FolderOpen,
  Users,
} from "lucide-react";
import { getSupabaseAdmin } from "@/lib/supabase";
import { AnswerMap, ExamSection, GradingMap } from "@/types/exam";
import { countAnsweredProgress, countReviewedProgress } from "@/lib/grading";
import {
  getCurrentVietnamYearMonth,
  getMonthDateRange,
  isMissingTeachingSessionsTable,
} from "@/lib/teaching-sessions";

export const dynamic = "force-dynamic";

function formatShortMonth(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleString("en-US", {
    month: "short",
    timeZone: "UTC",
  });
}

function formatLongMonthYear(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

function formatDayChip(dateStr: string): string {
  const parts = dateStr.split("-");
  if (parts.length !== 3) return dateStr;
  return `${Number(parts[1])}/${Number(parts[2])}`;
}

export default async function TutorDashboardPage() {
  const supabase = getSupabaseAdmin();
  const currentMonth = getCurrentVietnamYearMonth();
  const { start: monthStart, nextStart: monthNextStart } = getMonthDateRange(currentMonth);
  const shortMonth = formatShortMonth(currentMonth);
  const longMonthYear = formatLongMonthYear(currentMonth);

  const [
    { data: students },
    { data: classes },
    { data: memberships },
    { data: assignments },
    { data: targets },
    { data: submissions },
    sessionsRes,
  ] = await Promise.all([
    supabase
      .from("users")
      .select("id, username, full_name, is_active, created_at")
      .eq("role", "student")
      .order("full_name", { ascending: true }),
    supabase.from("classes").select("id, name"),
    supabase.from("class_members").select("class_id, student_id"),
    supabase
      .from("assignments")
      .select("id, title, sections, created_at")
      .order("created_at", { ascending: false }),
    supabase.from("assignment_targets").select("assignment_id, class_id, student_id"),
    supabase
      .from("submissions")
      .select(
        "id, assignment_id, student_id, attempt_number, status, answers, grading, writing_score, writing_max_score, violation_count, updated_at"
      )
      .order("attempt_number", { ascending: false }),
    supabase
      .from("teaching_sessions")
      .select("id, student_id, session_date")
      .gte("session_date", monthStart)
      .lt("session_date", monthNextStart)
      .order("session_date", { ascending: false }),
  ]);

  const teachingSessions =
    sessionsRes.error && isMissingTeachingSessionsTable(sessionsRes.error)
      ? []
      : sessionsRes.data ?? [];

  const classMap = new Map<string, string>();
  for (const c of classes ?? []) {
    classMap.set(c.id, c.name);
  }

  const studentClassesMap = new Map<string, string[]>();
  const studentClassIdsMap = new Map<string, Set<string>>();
  for (const m of memberships ?? []) {
    const idSet = studentClassIdsMap.get(m.student_id) ?? new Set<string>();
    idSet.add(m.class_id);
    studentClassIdsMap.set(m.student_id, idSet);

    const name = classMap.get(m.class_id);
    if (name) {
      const names = studentClassesMap.get(m.student_id) ?? [];
      names.push(name);
      studentClassesMap.set(m.student_id, names);
    }
  }

  const assignmentMap = new Map<string, { id: string; title: string; sections: ExamSection[]; created_at: string }>();
  for (const a of assignments ?? []) {
    assignmentMap.set(a.id, {
      id: a.id,
      title: a.title,
      sections: (a.sections ?? []) as ExamSection[],
      created_at: a.created_at,
    });
  }

  const targetsByStudent = new Map<string, Set<string>>();
  const targetsByClass = new Map<string, Set<string>>();
  for (const t of targets ?? []) {
    if (t.student_id) {
      const s = targetsByStudent.get(t.student_id) ?? new Set<string>();
      s.add(t.assignment_id);
      targetsByStudent.set(t.student_id, s);
    }
    if (t.class_id) {
      const s = targetsByClass.get(t.class_id) ?? new Set<string>();
      s.add(t.assignment_id);
      targetsByClass.set(t.class_id, s);
    }
  }

  const subsByStudentAssignment = new Map<string, NonNullable<typeof submissions>[number]>();
  for (const s of submissions ?? []) {
    const key = `${s.student_id}:${s.assignment_id}`;
    if (!subsByStudentAssignment.has(key)) {
      subsByStudentAssignment.set(key, s);
    }
  }

  const sessionsByStudent = new Map<string, string[]>();
  for (const ts of teachingSessions) {
    const arr = sessionsByStudent.get(ts.student_id) ?? [];
    arr.push(ts.session_date);
    sessionsByStudent.set(ts.student_id, arr);
  }

  const pendingWriting = (submissions ?? []).filter(
    (s) => s.status === "submitted" && (s.writing_max_score ?? 0) > 0 && s.writing_score === null
  ).length;
  const totalViolations = (submissions ?? []).reduce(
    (acc, s) => acc + (s.violation_count ?? 0),
    0
  );

  const studentCards = (students ?? []).map((st) => {
    const assignedIds = new Set<string>(targetsByStudent.get(st.id) ?? []);
    const cIds = studentClassIdsMap.get(st.id);
    if (cIds) {
      for (const cid of cIds) {
        const classAssigns = targetsByClass.get(cid);
        if (classAssigns) {
          for (const aid of classAssigns) assignedIds.add(aid);
        }
      }
    }

    const assignedList = (assignments ?? [])
      .filter((a) => assignedIds.has(a.id))
      .map((a) => assignmentMap.get(a.id)!)
      .filter(Boolean);

    const latestAssignment = assignedList[0] ?? null;
    const latestSub = latestAssignment
      ? subsByStudentAssignment.get(`${st.id}:${latestAssignment.id}`) ?? null
      : null;

    const latestCompletion = latestAssignment
      ? countAnsweredProgress(
          latestAssignment.sections,
          latestSub?.answers as AnswerMap | undefined
        )
      : null;
    const latestReview = latestAssignment
      ? countReviewedProgress(
          latestAssignment.sections,
          latestSub?.grading as GradingMap | undefined
        )
      : null;

    const lessonDates = sessionsByStudent.get(st.id) ?? [];

    return {
      ...st,
      classNames: studentClassesMap.get(st.id) ?? [],
      assignedCount: assignedList.length,
      latestTitle: latestAssignment?.title ?? null,
      latestCompletion,
      latestReview,
      monthlyLessonCount: lessonDates.length,
      monthlyLessonDates: lessonDates,
    };
  });

  const activeStudentsCount = (students ?? []).filter((s) => s.is_active).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Tutor Dashboard</h1>
          <p className="text-sm text-slate-600">
            Select a student to review sessions, track completion %, and log monthly lessons.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <Link
            href="/tutor/students"
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <Users className="h-4 w-4" />
            Manage Students
          </Link>
          <Link
            href="/tutor/assignments/new"
            className="inline-flex items-center gap-2 rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-blue-800"
          >
            <FilePlus2 className="h-4 w-4" />
            New Assignment
          </Link>
        </div>
      </div>

      {/* Stat Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Link
          href="/tutor/students"
          className="group rounded-xl border border-slate-200 bg-white p-5 flex items-start justify-between transition-all hover:border-blue-300 hover:shadow-sm"
        >
          <div>
            <p className="text-xs font-medium text-slate-500">Active Students</p>
            <p className="mt-1 text-3xl font-bold text-slate-900">{activeStudentsCount}</p>
            <p className="mt-1 text-xs font-medium text-[#1D4ED8] group-hover:underline">
              {(classes ?? []).length} classes • View &amp; manage →
            </p>
          </div>
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-50 text-[#1D4ED8]">
            <Users className="h-5 w-5" />
          </span>
        </Link>

        <div className="rounded-xl border border-slate-200 bg-white p-5 flex items-start justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500">Lessons This Month</p>
            <p className="mt-1 text-3xl font-bold text-slate-900">{teachingSessions.length}</p>
            <p className="mt-1 text-xs text-slate-500">{longMonthYear}</p>
          </div>
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
            <CalendarDays className="h-5 w-5" />
          </span>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 flex items-start justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500">Pending Writing Reviews</p>
            <p className="mt-1 text-3xl font-bold text-slate-900">{pendingWriting}</p>
            <p className="mt-1 text-xs text-slate-500">Needs tutor score</p>
          </div>
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-fuchsia-50 text-fuchsia-700">
            <FolderOpen className="h-5 w-5" />
          </span>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 flex items-start justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500">Exam Integrity Events</p>
            <p className="mt-1 text-3xl font-bold text-slate-900">{totalViolations}</p>
            <p className="mt-1 text-xs text-slate-500">Logged tab/screen exits</p>
          </div>
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-amber-50 text-amber-700">
            <AlertTriangle className="h-5 w-5" />
          </span>
        </div>
      </div>

      {/* My Students */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4">
          <h2 className="text-base font-semibold text-slate-900">My Students</h2>
          <div className="flex items-center gap-4 text-xs font-semibold">
            <Link href="/tutor/assignments" className="text-slate-600 hover:text-slate-900">
              All Assignments
            </Link>
            <Link href="/tutor/students" className="text-[#1D4ED8] hover:underline">
              Manage Students →
            </Link>
          </div>
        </div>

        {studentCards.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm text-slate-500">No students added yet.</p>
            <Link
              href="/tutor/students"
              className="inline-flex items-center gap-2 rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
            >
              <Users className="h-4 w-4" />
              Create First Student Account
            </Link>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {studentCards.map((st) => {
              const visibleChips = st.monthlyLessonDates.slice(0, 4);
              const extraChips = Math.max(0, st.monthlyLessonDates.length - visibleChips.length);

              return (
                <Link
                  key={st.id}
                  href={`/tutor/students/${st.id}`}
                  className="flex flex-col gap-3 px-5 py-4 transition-colors hover:bg-slate-50/80 md:flex-row md:items-center md:justify-between"
                >
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-900">{st.full_name}</span>
                      <span className="text-xs text-slate-500">@{st.username}</span>
                      {!st.is_active && (
                        <span className="rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-500">
                          Disabled
                        </span>
                      )}
                      {st.classNames.map((cn) => (
                        <span
                          key={cn}
                          className="rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-[#1D4ED8]"
                        >
                          {cn}
                        </span>
                      ))}
                      <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                        {st.assignedCount} {st.assignedCount === 1 ? "session" : "sessions"}
                      </span>
                    </div>

                    {/* Monthly lessons badge & taught date chips */}
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-semibold ${
                          st.monthlyLessonCount > 0
                            ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                            : "border-slate-200 bg-slate-50 text-slate-500"
                        }`}
                      >
                        <CalendarDays className="h-3 w-3" />
                        {shortMonth}: {st.monthlyLessonCount}{" "}
                        {st.monthlyLessonCount === 1 ? "lesson" : "lessons"}
                      </span>
                      {visibleChips.map((d, idx) => (
                        <span
                          key={`${d}-${idx}`}
                          className="rounded border border-emerald-200 bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-800"
                        >
                          {formatDayChip(d)}
                        </span>
                      ))}
                      {extraChips > 0 && (
                        <span className="text-[10px] font-semibold text-slate-500">
                          +{extraChips} more
                        </span>
                      )}
                    </div>

                    {/* Latest session + compact completion bar */}
                    {st.latestTitle && st.latestCompletion && (
                      <div className="space-y-1 max-w-xl">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="truncate text-slate-600">
                            Latest: <strong className="text-slate-800">{st.latestTitle}</strong>
                          </span>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-semibold text-slate-700 tabular-nums">
                              {st.latestCompletion.answeredCount}/{st.latestCompletion.totalCount} answered (
                              {st.latestCompletion.percent}%)
                            </span>
                            {st.latestReview && st.latestReview.totalCount > 0 && (
                              <span className="rounded-full bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                                {st.latestReview.percent}% reviewed
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                          <div
                            className={`h-full rounded-full transition-all ${
                              st.latestCompletion.percent === 100
                                ? "bg-emerald-500"
                                : "bg-[#1D4ED8]"
                            }`}
                            style={{ width: `${st.latestCompletion.percent}%` }}
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="shrink-0">
                    <span className="inline-flex items-center gap-1.5 rounded-lg bg-blue-50 px-3.5 py-2 text-xs font-semibold text-[#1D4ED8] hover:bg-blue-100">
                      Open Sessions
                      <ArrowRight className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
