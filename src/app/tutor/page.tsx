import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  FilePlus2,
  FolderOpen,
  Users,
} from "lucide-react";
import { getCurrentUser } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase";
import { getOrgMemberUserIds, isSchemaUpgradePending } from "@/lib/tenant";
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
  const currentUser = await getCurrentUser();
  const orgId = currentUser?.orgId;
  const supabase = getSupabaseAdmin();
  const currentMonth = getCurrentVietnamYearMonth();
  const { start: monthStart, nextStart: monthNextStart } = getMonthDateRange(currentMonth);
  const shortMonth = formatShortMonth(currentMonth);
  const longMonthYear = formatLongMonthYear(currentMonth);

  const orgStudentIds = orgId
    ? await getOrgMemberUserIds(orgId, ["student"]).catch(() => null)
    : null;

  let studentsData: Array<{
    id: string;
    username: string;
    full_name: string;
    is_active: boolean;
    created_at: string;
  }> = [];

  if (orgStudentIds === null || orgStudentIds.length > 0) {
    let studentsQuery = supabase
      .from("users")
      .select("id, username, full_name, is_active, created_at")
      .eq("role", "student")
      .order("full_name", { ascending: true });
    if (orgStudentIds !== null) {
      studentsQuery = studentsQuery.in("id", orgStudentIds);
    }
    const { data } = await studentsQuery;
    studentsData = (data ?? []) as typeof studentsData;
  }

  let classesQuery = supabase.from("classes").select("id, name, invite_code");
  if (orgId) classesQuery = classesQuery.eq("org_id", orgId);
  let { data: classesRaw, error: classesErr } = await classesQuery;
  if (classesErr && isSchemaUpgradePending(classesErr)) {
    const fb = await supabase.from("classes").select("id, name");
    classesRaw = (fb.data ?? []).map((c) => ({ ...c, invite_code: null }));
  }
  const classes = (classesRaw ?? []) as Array<{ id: string; name: string; invite_code?: string | null }>;

  let assignQuery = supabase
    .from("assignments")
    .select("id, title, sections, created_at")
    .order("created_at", { ascending: false });
  if (orgId) assignQuery = assignQuery.eq("org_id", orgId);
  let { data: assignmentsRaw, error: assignErr } = await assignQuery;
  if (assignErr && isSchemaUpgradePending(assignErr)) {
    const fb = await supabase
      .from("assignments")
      .select("id, title, sections, created_at")
      .order("created_at", { ascending: false });
    assignmentsRaw = fb.data;
  }
  const assignments = (assignmentsRaw ?? []) as Array<{
    id: string;
    title: string;
    sections: unknown;
    created_at: string;
  }>;

  const studentIds = studentsData.map((s) => s.id);
  const assignmentIds = assignments.map((a) => a.id);

  const [membershipsRes, targetsRes, submissionsRes, sessionsRes] = await Promise.all([
    studentIds.length > 0
      ? supabase.from("class_members").select("class_id, student_id").in("student_id", studentIds)
      : Promise.resolve({ data: [] as Array<{ class_id: string; student_id: string }> }),
    assignmentIds.length > 0
      ? supabase
          .from("assignment_targets")
          .select("assignment_id, class_id, student_id")
          .in("assignment_id", assignmentIds)
      : Promise.resolve({
          data: [] as Array<{ assignment_id: string; class_id: string | null; student_id: string | null }>,
        }),
    studentIds.length > 0
      ? supabase
          .from("submissions")
          .select(
            "id, assignment_id, student_id, attempt_number, status, answers, grading, writing_score, writing_max_score, violation_count, updated_at"
          )
          .in("student_id", studentIds)
          .order("attempt_number", { ascending: false })
      : Promise.resolve({
          data: [] as Array<{
            id: string;
            assignment_id: string;
            student_id: string;
            attempt_number: number;
            status: string;
            answers: unknown;
            grading: unknown;
            writing_score: number | null;
            writing_max_score: number;
            violation_count: number;
            updated_at: string;
          }>,
        }),
    studentIds.length > 0
      ? supabase
          .from("teaching_sessions")
          .select("id, student_id, session_date")
          .in("student_id", studentIds)
          .gte("session_date", monthStart)
          .lt("session_date", monthNextStart)
          .order("session_date", { ascending: false })
      : Promise.resolve({
          data: [] as Array<{ id: string; student_id: string; session_date: string }>,
          error: null,
        }),
  ]);

  const students = studentsData;
  const memberships = membershipsRes.data ?? [];
  const targets = targetsRes.data ?? [];
  const submissions = submissionsRes.data ?? [];
  const starterInviteCode = classes.find((c) => Boolean(c.invite_code))?.invite_code ?? null;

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
    <div className="space-y-7">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[#282E3E]">Dashboard</h1>
          <p className="text-sm text-[#586380] mt-0.5">
            Track your students, review sessions, and log lessons in one place.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <Link
            href="/tutor/students"
            className="inline-flex items-center gap-2 rounded-xl border border-[#EDEFF4] bg-white px-4 py-2.5 text-sm font-bold text-[#282E3E] shadow-[0_2px_8px_rgba(40,46,62,0.04)] hover:bg-[#F6F7FB]"
          >
            <Users className="h-4 w-4 text-[#4255FF]" />
            Students
          </Link>
          <Link
            href="/tutor/assignments/new"
            className="inline-flex items-center gap-2 rounded-xl bg-[#4255FF] px-4 py-2.5 text-sm font-bold text-white shadow-[0_3px_10px_rgba(66,85,255,0.24)] hover:bg-[#3546E0]"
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
          className="qz-card qz-card-hover group rounded-2xl p-5 flex items-start justify-between"
        >
          <div>
            <p className="text-xs font-semibold text-[#586380]">Active Students</p>
            <p className="mt-1.5 text-3xl font-extrabold text-[#282E3E] tabular-nums">{activeStudentsCount}</p>
            <p className="mt-1 text-xs font-semibold text-[#4255FF] group-hover:underline">
              {(classes ?? []).length} classes →
            </p>
          </div>
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#EEF0FF] text-[#4255FF]">
            <Users className="h-5 w-5" />
          </span>
        </Link>

        <div className="qz-card rounded-2xl p-5 flex items-start justify-between">
          <div>
            <p className="text-xs font-semibold text-[#586380]">Lessons This Month</p>
            <p className="mt-1.5 text-3xl font-extrabold text-[#282E3E] tabular-nums">{teachingSessions.length}</p>
            <p className="mt-1 text-xs text-[#586380]">{longMonthYear}</p>
          </div>
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#F6F7FB] text-[#586380]">
            <CalendarDays className="h-5 w-5" />
          </span>
        </div>

        <div className="qz-card rounded-2xl p-5 flex items-start justify-between">
          <div>
            <p className="text-xs font-semibold text-[#586380]">Pending Reviews</p>
            <p className="mt-1.5 text-3xl font-extrabold text-[#282E3E] tabular-nums">{pendingWriting}</p>
            <p className="mt-1 text-xs text-[#586380]">Writing tasks</p>
          </div>
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#F6F7FB] text-[#586380]">
            <FolderOpen className="h-5 w-5" />
          </span>
        </div>

        <div className="qz-card rounded-2xl p-5 flex items-start justify-between">
          <div>
            <p className="text-xs font-semibold text-[#586380]">Integrity Events</p>
            <p className="mt-1.5 text-3xl font-extrabold text-[#282E3E] tabular-nums">{totalViolations}</p>
            <p className="mt-1 text-xs text-[#586380]">Exam tab exits</p>
          </div>
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#F6F7FB] text-[#586380]">
            <AlertTriangle className="h-5 w-5" />
          </span>
        </div>
      </div>

      {/* My Students */}
      <section className="qz-card rounded-2xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDEFF4] px-6 py-4">
          <h2 className="text-base font-extrabold text-[#282E3E]">My Students</h2>
          <div className="flex items-center gap-4 text-xs font-bold">
            <Link href="/tutor/assignments" className="text-[#586380] hover:text-[#282E3E]">
              All Assignments
            </Link>
            <Link href="/tutor/students" className="text-[#4255FF] hover:underline">
              Manage →
            </Link>
          </div>
        </div>

        {studentCards.length === 0 ? (
          <div className="p-6 sm:p-8 space-y-5">
            <div className="space-y-1">
              <p className="text-xs font-bold uppercase tracking-wider text-[#4255FF]">
                Getting Started · 60-Second Setup
              </p>
              <h3 className="text-lg font-extrabold text-[#282E3E]">
                Welcome! Three quick steps to launch your first class.
              </h3>
              <p className="text-sm text-[#586380]">
                Your workspace is completely isolated. Invite students or publish your starter draft to begin.
              </p>
            </div>

            <div className="grid gap-4 md:grid-cols-3">
              <div className="rounded-2xl border border-[#EDEFF4] bg-[#F6F7FB] p-4 space-y-2.5 flex flex-col justify-between">
                <div className="space-y-1">
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#4255FF] text-xs font-bold text-white">
                    1
                  </span>
                  <p className="text-sm font-bold text-[#282E3E]">Share Invite Code</p>
                  <p className="text-xs text-[#586380]">
                    Students join your class using this code on the Join Class tab.
                  </p>
                  {starterInviteCode && (
                    <p className="inline-block rounded-lg border border-[#D9DDE8] bg-white px-2.5 py-1 font-mono text-xs font-bold text-[#4255FF]">
                      {starterInviteCode}
                    </p>
                  )}
                </div>
                <Link
                  href="/tutor/students"
                  className="text-xs font-bold text-[#4255FF] hover:underline"
                >
                  Open Students &amp; Classes →
                </Link>
              </div>

              <div className="rounded-2xl border border-[#EDEFF4] bg-[#F6F7FB] p-4 space-y-2.5 flex flex-col justify-between">
                <div className="space-y-1">
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#4255FF] text-xs font-bold text-white">
                    2
                  </span>
                  <p className="text-sm font-bold text-[#282E3E]">Review Starter Assignment</p>
                  <p className="text-xs text-[#586380]">
                    We created a sample Reading &amp; Vocabulary draft so you can preview the split-screen flow.
                  </p>
                </div>
                <Link
                  href="/tutor/assignments"
                  className="text-xs font-bold text-[#4255FF] hover:underline"
                >
                  View Assignments ({assignments.length}) →
                </Link>
              </div>

              <div className="rounded-2xl border border-[#EDEFF4] bg-[#F6F7FB] p-4 space-y-2.5 flex flex-col justify-between">
                <div className="space-y-1">
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#4255FF] text-xs font-bold text-white">
                    3
                  </span>
                  <p className="text-sm font-bold text-[#282E3E]">Upload Word or PDF Exam</p>
                  <p className="text-xs text-[#586380]">
                    Turn any worksheet into an interactive, auto-graded test in under a minute.
                  </p>
                </div>
                <Link
                  href="/tutor/assignments/new"
                  className="text-xs font-bold text-[#4255FF] hover:underline"
                >
                  New Assignment →
                </Link>
              </div>
            </div>
          </div>
        ) : (
          <div className="divide-y divide-[#EDEFF4]">
            {studentCards.map((st) => {
              const visibleChips = st.monthlyLessonDates.slice(0, 4);
              const extraChips = Math.max(0, st.monthlyLessonDates.length - visibleChips.length);
              const initials = String(st.full_name || st.username || "S")
                .split(/\s+/)
                .slice(0, 2)
                .map((p: string) => p[0]?.toUpperCase() ?? "")
                .join("");

              return (
                <Link
                  key={st.id}
                  href={`/tutor/students/${st.id}`}
                  className="flex flex-col gap-3 px-6 py-4 transition-colors hover:bg-[#F6F7FB] md:flex-row md:items-center md:justify-between"
                >
                  <div className="min-w-0 flex-1 flex items-start gap-3.5">
                    <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#EEF0FF] text-xs font-extrabold text-[#4255FF]">
                      {initials}
                    </span>
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-[#282E3E]">{st.full_name}</span>
                        <span className="text-xs text-[#586380]">@{st.username}</span>
                        {!st.is_active && (
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-500">
                            Disabled
                          </span>
                        )}
                        {st.classNames.map((cn) => (
                          <span
                            key={cn}
                            className="rounded-md bg-[#EEF0FF] px-2 py-0.5 text-[11px] font-semibold text-[#4255FF]"
                          >
                            {cn}
                          </span>
                        ))}
                        <span className="text-[11px] font-medium text-[#586380]">
                          {st.assignedCount} {st.assignedCount === 1 ? "session" : "sessions"}
                        </span>
                      </div>

                      {/* Monthly lessons badge & taught date chips */}
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold ${
                            st.monthlyLessonCount > 0
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-[#F6F7FB] text-[#586380]"
                          }`}
                        >
                          <CalendarDays className="h-3 w-3" />
                          {shortMonth}: {st.monthlyLessonCount}{" "}
                          {st.monthlyLessonCount === 1 ? "lesson" : "lessons"}
                        </span>
                        {visibleChips.map((d, idx) => (
                          <span
                            key={`${d}-${idx}`}
                            className="rounded border border-[#EDEFF4] bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#586380]"
                          >
                            {formatDayChip(d)}
                          </span>
                        ))}
                        {extraChips > 0 && (
                          <span className="text-[10px] font-semibold text-[#586380]">
                            +{extraChips} more
                          </span>
                        )}
                      </div>

                      {/* Latest session + compact completion bar */}
                      {st.latestTitle && st.latestCompletion && (
                        <div className="space-y-1 max-w-xl pt-0.5">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="truncate text-[#586380]">
                              Latest: <strong className="text-[#282E3E]">{st.latestTitle}</strong>
                            </span>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="font-semibold text-[#282E3E] tabular-nums">
                                {st.latestCompletion.answeredCount}/{st.latestCompletion.totalCount} (
                                {st.latestCompletion.percent}%)
                              </span>
                              {st.latestReview && st.latestReview.totalCount > 0 && (
                                <span className="rounded-full bg-[#EEF0FF] px-2 py-0.5 text-[10px] font-bold text-[#4255FF]">
                                  {st.latestReview.percent}% reviewed
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#EDEFF4]">
                            <div
                              className={`h-full rounded-full transition-all ${
                                st.latestCompletion.percent === 100
                                  ? "bg-emerald-500"
                                  : "bg-[#4255FF]"
                              }`}
                              style={{ width: `${st.latestCompletion.percent}%` }}
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="shrink-0">
                    <span className="inline-flex items-center gap-1.5 rounded-xl bg-[#EEF0FF] px-3.5 py-2 text-xs font-bold text-[#4255FF]">
                      Open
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
