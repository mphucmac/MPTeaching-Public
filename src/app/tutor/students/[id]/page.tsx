"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  BookMarked,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  FilePlus2,
  FileText,
  Loader2,
  Lock,
  Pencil,
  Plus,
  Save,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import ParentReportModal from "@/components/ParentReportModal";
import ProgressTrendChart from "@/components/ProgressTrendChart";
import VocabularyNotebook from "@/components/VocabularyNotebook";
import { computeCategoryTrendSeries } from "@/lib/analytics";
import {
  formatCurrency,
  STUDENT_PROFILES_MIGRATION_SQL,
} from "@/lib/student-profile";
import {
  getCurrentVietnamYearMonth,
  getTodayVietnamDate,
  TEACHING_SESSIONS_MIGRATION_SQL,
} from "@/lib/teaching-sessions";
import {
  SECTION_CATEGORY_META,
  SectionCategory,
  SessionTrendPoint,
  SkillStat,
  TeachingSessionRecord,
} from "@/types/exam";

interface StudentInfo {
  id: string;
  username: string;
  full_name: string;
  is_active: boolean;
  classes: { id: string; name: string }[];
}

interface StudentAssignmentRow {
  id: string;
  title: string;
  description: string;
  status: "draft" | "published";
  show_results: boolean;
  strict_exam_mode: boolean;
  due_at: string | null;
  time_limit_minutes: number | null;
  categories: SectionCategory[];
  objectiveCount: number;
  writingCount: number;
  writingMaxScore: number;
  completion: { answeredCount: number; totalCount: number; percent: number };
  reviewProgress: { reviewedCount: number; totalCount: number; percent: number };
  attemptCount: number;
  latestSubmission: {
    id: string;
    attempt_number: number;
    status: "in_progress" | "submitted";
    objective_correct: number;
    objective_total: number;
    writing_score: number | null;
    writing_max_score: number;
    violation_count: number;
    submitted_at: string | null;
    updated_at: string;
  } | null;
}

function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function formatMonthLabel(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

function formatFullDate(dateStr: string): string {
  const parts = dateStr.split("-").map(Number);
  if (parts.length !== 3) return dateStr;
  return new Date(Date.UTC(parts[0], parts[1] - 1, parts[2])).toLocaleDateString(
    "en-US",
    { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }
  );
}

export default function TutorStudentHubPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const currentMonth = getCurrentVietnamYearMonth();

  const [student, setStudent] = useState<StudentInfo | null>(null);
  const [assignments, setAssignments] = useState<StudentAssignmentRow[]>([]);
  const [skillBreakdown, setSkillBreakdown] = useState<SkillStat[]>([]);
  const [sessionTrend, setSessionTrend] = useState<SessionTrendPoint[]>([]);
  const [trendCategory, setTrendCategory] = useState<SectionCategory | "overall">("overall");
  const [mistakeCount, setMistakeCount] = useState(0);
  const [hubTab, setHubTab] = useState<"sessions" | "vocabulary">("sessions");
  const [vocabCounts, setVocabCounts] = useState<{ total: number; mastered: number }>({
    total: 0,
    mastered: 0,
  });
  const [showReportModal, setShowReportModal] = useState(false);

  // Private Tutor Notes & Tuition Rate state
  const [profileMissing, setProfileMissing] = useState(false);
  const [privateNotes, setPrivateNotes] = useState("");
  const [scheduleNote, setScheduleNote] = useState("");
  const [tuitionRate, setTuitionRate] = useState<number>(0);
  const [currency, setCurrency] = useState("VND");
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileSaved, setProfileSaved] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [copiedProfileSql, setCopiedProfileSql] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Monthly Teaching Log state
  const [selectedMonth, setSelectedMonth] = useState(currentMonth);
  const [sessions, setSessions] = useState<TeachingSessionRecord[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [tableMissing, setTableMissing] = useState(false);
  const [logDate, setLogDate] = useState(getTodayVietnamDate());
  const [logAssignmentId, setLogAssignmentId] = useState("");
  const [logNotes, setLogNotes] = useState("");
  const [loggingLesson, setLoggingLesson] = useState(false);
  const [logError, setLogError] = useState<string | null>(null);
  const [copiedSql, setCopiedSql] = useState(false);

  const [openingAssignmentId, setOpeningAssignmentId] = useState<string | null>(null);

  const loadAssignments = useCallback(() => {
    setLoading(true);
    fetch(`/api/tutor/students/${params.id}/assignments`)
      .then((r) => r.json())
      .then((d) => {
        if (d.error) setError(d.error);
        else {
          setStudent(d.student);
          setAssignments(d.assignments ?? []);
          setSkillBreakdown((d.skillBreakdown ?? []) as SkillStat[]);
          setSessionTrend((d.sessionTrend ?? []) as SessionTrendPoint[]);
          setMistakeCount(d.mistakeCount ?? 0);
        }
      })
      .catch(() => setError("Failed to load student sessions."))
      .finally(() => setLoading(false));
  }, [params.id]);

  const loadSessions = useCallback(
    (month: string) => {
      setSessionsLoading(true);
      fetch(`/api/tutor/students/${params.id}/sessions?month=${encodeURIComponent(month)}`)
        .then((r) => r.json())
        .then((d) => {
          if (d.error) {
            setLogError(d.error);
          } else {
            setSessions(d.sessions ?? []);
            setTableMissing(Boolean(d.tableMissing));
          }
        })
        .catch(() => setLogError("Failed to load teaching log."))
        .finally(() => setSessionsLoading(false));
    },
    [params.id]
  );

  useEffect(() => {
    loadAssignments();
  }, [loadAssignments]);

  useEffect(() => {
    loadSessions(selectedMonth);
  }, [loadSessions, selectedMonth]);

  // Preload vocab count & private tutor profile
  useEffect(() => {
    fetch(`/api/tutor/students/${params.id}/vocabulary`)
      .then((r) => r.json())
      .then((d) => {
        const list = (d.items ?? []) as Array<{ mastered: boolean }>;
        setVocabCounts({
          total: list.length,
          mastered: list.filter((x) => x.mastered).length,
        });
      })
      .catch(() => {});

    fetch(`/api/tutor/students/${params.id}/profile`)
      .then((r) => r.json())
      .then((d) => {
        if (d.tableMissing) setProfileMissing(true);
        if (d.profile) {
          setPrivateNotes(d.profile.private_notes ?? "");
          setScheduleNote(d.profile.schedule_note ?? "");
          setTuitionRate(Number(d.profile.tuition_rate ?? 0));
          setCurrency(d.profile.currency || "VND");
        }
      })
      .catch(() => {});
  }, [params.id]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setProfileSaved(false);
    setProfileError(null);
    try {
      const res = await fetch(`/api/tutor/students/${params.id}/profile`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          private_notes: privateNotes,
          schedule_note: scheduleNote,
          tuition_rate: Math.max(0, Math.round(Number(tuitionRate) || 0)),
          currency: currency.trim() || "VND",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.tableMissing) setProfileMissing(true);
        setProfileError(data.error || "Could not save private notes.");
        return;
      }
      setProfileSaved(true);
      setTimeout(() => setProfileSaved(false), 2200);
    } catch {
      setProfileError("Network error while saving profile.");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleCopyProfileSql = async () => {
    await navigator.clipboard.writeText(STUDENT_PROFILES_MIGRATION_SQL);
    setCopiedProfileSql(true);
    setTimeout(() => setCopiedProfileSql(false), 2000);
  };

  const handleLogLesson = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoggingLesson(true);
    setLogError(null);
    try {
      const res = await fetch(`/api/tutor/students/${params.id}/sessions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionDate: logDate,
          assignmentId: logAssignmentId || null,
          notes: logNotes,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.tableMissing) setTableMissing(true);
        setLogError(data.error || "Could not log lesson.");
        return;
      }
      setLogNotes("");
      setLogAssignmentId("");
      const targetMonth = logDate.slice(0, 7);
      if (targetMonth !== selectedMonth) {
        setSelectedMonth(targetMonth);
      } else {
        loadSessions(selectedMonth);
      }
    } catch {
      setLogError("Network error while logging lesson.");
    } finally {
      setLoggingLesson(false);
    }
  };

  const handleDeleteSession = async (sessionId: string) => {
    const res = await fetch(`/api/tutor/students/${params.id}/sessions/${sessionId}`, {
      method: "DELETE",
    });
    if (res.ok) {
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
    }
  };

  const handleCopySql = async () => {
    await navigator.clipboard.writeText(TEACHING_SESSIONS_MIGRATION_SQL);
    setCopiedSql(true);
    setTimeout(() => setCopiedSql(false), 2000);
  };

  const handleToggleResults = async (a: StudentAssignmentRow) => {
    const next = !a.show_results;
    setAssignments((prev) =>
      prev.map((x) => (x.id === a.id ? { ...x, show_results: next } : x))
    );
    const res = await fetch(`/api/tutor/assignments/${a.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ show_results: next }),
    });
    if (!res.ok) {
      setAssignments((prev) =>
        prev.map((x) => (x.id === a.id ? { ...x, show_results: !next } : x))
      );
    }
  };

  const handleOpenTeachReview = async (a: StudentAssignmentRow) => {
    if (a.latestSubmission?.id) {
      router.push(`/tutor/submissions/${a.latestSubmission.id}`);
      return;
    }
    setOpeningAssignmentId(a.id);
    try {
      const res = await fetch(`/api/tutor/students/${params.id}/assignments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ assignmentId: a.id }),
      });
      const data = await res.json();
      if (res.ok && data.submission?.id) {
        router.push(`/tutor/submissions/${data.submission.id}`);
      } else {
        setError(data.error || "Could not open session.");
      }
    } finally {
      setOpeningAssignmentId(null);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 text-slate-500">
        <Loader2 className="h-6 w-6 animate-spin mr-2 text-[#1D4ED8]" />
        Loading student hub...
      </div>
    );
  }

  if (error || !student) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700">
        {error || "Student not found."}
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-16">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5">
          <Link
            href="/tutor"
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Dashboard
          </Link>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold text-slate-900">{student.full_name}</h1>
            <span className="text-sm text-slate-500">@{student.username}</span>
            {!student.is_active && (
              <span className="rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-500">
                Disabled
              </span>
            )}
          </div>
          {student.classes.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {student.classes.map((c) => (
                <span
                  key={c.id}
                  className="rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-xs font-medium text-[#1D4ED8]"
                >
                  {c.name}
                </span>
              ))}
            </div>
          )}
        </div>

        <Link
          href={`/tutor/assignments/new?studentId=${student.id}`}
          className="inline-flex items-center gap-2 rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-blue-800"
        >
          <FilePlus2 className="h-4 w-4" />
          New Assignment
        </Link>
      </div>

      {/* Hub Tabs */}
      <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 text-sm">
        <button
          type="button"
          onClick={() => setHubTab("sessions")}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
            hubTab === "sessions"
              ? "bg-[#1D4ED8] text-white shadow-xs"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <BarChart3 className="h-4 w-4" />
          Sessions &amp; Analytics
        </button>
        <button
          type="button"
          onClick={() => setHubTab("vocabulary")}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
            hubTab === "vocabulary"
              ? "bg-[#1D4ED8] text-white shadow-xs"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <BookMarked className="h-4 w-4" />
          Vocabulary Notebook ({vocabCounts.total})
        </button>
      </div>

      {hubTab === "vocabulary" ? (
        <VocabularyNotebook
          role="tutor"
          studentId={student.id}
          assignmentOptions={assignments.map((a) => ({ id: a.id, title: a.title }))}
          onCountChange={(total, mastered) => setVocabCounts({ total, mastered })}
        />
      ) : (
        <>
      {/* Card 1: Monthly Teaching Log */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <CalendarDays className="h-5 w-5 text-emerald-600" />
            <h2 className="text-base font-semibold text-slate-900">Monthly Teaching Log</h2>
            <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-700">
              {sessions.length} {sessions.length === 1 ? "lesson" : "lessons"}
            </span>
            {tuitionRate > 0 && (
              <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-bold text-amber-800">
                Est. Tuition: {formatCurrency(sessions.length * tuitionRate, currency)}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowReportModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-[#1D4ED8] hover:bg-blue-100"
            >
              <FileText className="h-3.5 w-3.5" />
              Parent Report
            </button>
            <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedMonth((m) => shiftMonth(m, -1))}
              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50"
              title="Previous month"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="min-w-[130px] text-center text-sm font-semibold text-slate-900">
              {formatMonthLabel(selectedMonth)}
            </span>
            <button
              type="button"
              onClick={() => setSelectedMonth((m) => shiftMonth(m, 1))}
              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50"
              title="Next month"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            {selectedMonth !== currentMonth && (
              <button
                type="button"
                onClick={() => setSelectedMonth(currentMonth)}
                className="ml-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-[#1D4ED8] hover:bg-blue-100"
              >
                This Month
              </button>
            )}
            </div>
          </div>
        </div>

        <div className="p-5 space-y-4">
          {tableMissing && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 space-y-2.5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex items-start gap-2 text-xs text-amber-900">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                  <div>
                    <p className="font-bold">One-time Supabase Setup Required</p>
                    <p className="mt-0.5">
                      Run this SQL snippet once in Supabase Dashboard → SQL Editor to enable the
                      Monthly Teaching Log.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCopySql}
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                >
                  {copiedSql ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedSql ? "Copied!" : "Copy SQL"}
                </button>
              </div>
              <pre className="overflow-x-auto rounded-lg border border-amber-200 bg-white p-3 text-[11px] font-mono text-slate-800">
                {TEACHING_SESSIONS_MIGRATION_SQL}
              </pre>
            </div>
          )}

          {logError && !tableMissing && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {logError}
            </div>
          )}

          {/* Quick + Log Lesson Form */}
          <form onSubmit={handleLogLesson} className="grid gap-2.5 sm:grid-cols-12 items-end">
            <div className="sm:col-span-3">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Lesson Date
              </label>
              <input
                type="date"
                required
                value={logDate}
                onChange={(e) => setLogDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>

            <div className="sm:col-span-4">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Linked Session (Optional)
              </label>
              <select
                value={logAssignmentId}
                onChange={(e) => setLogAssignmentId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-[#1D4ED8] focus:outline-none"
              >
                <option value="">None</option>
                {assignments.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.title}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-3">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Note (Optional)
              </label>
              <input
                type="text"
                value={logNotes}
                onChange={(e) => setLogNotes(e.target.value)}
                placeholder="Optional note (e.g. Reviewed BVN 21)"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <button
                type="submit"
                disabled={loggingLesson}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                {loggingLesson ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Plus className="h-3.5 w-3.5" />
                )}
                Log Lesson
              </button>
            </div>
          </form>

          {/* Taught Dates List */}
          {sessionsLoading ? (
            <div className="flex items-center gap-2 py-4 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin text-emerald-600" />
              Loading logged lessons...
            </div>
          ) : sessions.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-200 bg-slate-50/70 px-4 py-5 text-center text-xs text-slate-500">
              No lessons logged in {formatMonthLabel(selectedMonth)}.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
              {sessions.map((ts) => (
                <div
                  key={ts.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs hover:bg-slate-50/70"
                >
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-800">
                      <CalendarDays className="h-3 w-3" />
                      {formatFullDate(ts.session_date)}
                    </span>
                    {ts.assignmentTitle && (
                      <span className="rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 font-medium text-[#1D4ED8] truncate max-w-[260px]">
                        {ts.assignmentTitle}
                      </span>
                    )}
                    {ts.notes && <span className="text-slate-600">{ts.notes}</span>}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteSession(ts.id)}
                    className="rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    title="Delete lesson log entry"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Card 1.2: Private Tutor Notes & Tuition Rate (Tutor Only) */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-slate-600" />
            <h2 className="text-sm font-semibold text-slate-900">
              Private Tutor Notes &amp; Tuition
            </h2>
            <span className="rounded-full bg-slate-100 border border-slate-200 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-500">
              Tutor Only
            </span>
          </div>
          {profileSaved && (
            <span className="text-xs font-semibold text-emerald-700">Saved ✓</span>
          )}
        </div>
        <form onSubmit={handleSaveProfile} className="p-5 space-y-3">
          {profileMissing && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 space-y-2 text-xs text-amber-900">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold">
                  Run this SQL snippet once in Supabase SQL Editor to enable Private Notes &amp; Tuition.
                </span>
                <button
                  type="button"
                  onClick={handleCopyProfileSql}
                  className="inline-flex items-center gap-1 rounded border border-amber-300 bg-white px-2 py-0.5 font-semibold"
                >
                  {copiedProfileSql ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  {copiedProfileSql ? "Copied!" : "Copy SQL"}
                </button>
              </div>
              <pre className="overflow-x-auto rounded bg-white p-2 text-[10px] font-mono text-slate-800 border border-amber-200">
                {STUDENT_PROFILES_MIGRATION_SQL}
              </pre>
            </div>
          )}
          {profileError && !profileMissing && (
            <p className="text-xs font-medium text-rose-700">{profileError}</p>
          )}
          <div className="grid gap-3 sm:grid-cols-12">
            <div className="sm:col-span-5">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Weekly Schedule
              </label>
              <input
                type="text"
                value={scheduleNote}
                onChange={(e) => setScheduleNote(e.target.value)}
                placeholder="e.g. Mon & Thu · 19:30–21:00"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Rate per Lesson
              </label>
              <input
                type="number"
                min={0}
                step={10000}
                value={tuitionRate || ""}
                onChange={(e) => setTuitionRate(Number(e.target.value) || 0)}
                placeholder="e.g. 300000"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Currency
              </label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-[#1D4ED8] focus:outline-none"
              >
                <option value="VND">VND</option>
                <option value="USD">USD</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Private Notes (Target exam, strengths, reminders)
            </label>
            <textarea
              rows={2}
              value={privateNotes}
              onChange={(e) => setPrivateNotes(e.target.value)}
              placeholder="Visible only to you — never shared with students."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-[#1D4ED8] focus:outline-none"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingProfile}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {savingProfile ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              Save Private Notes
            </button>
          </div>
        </form>
      </section>

      {/* Card 1.5: Analytics Grid (Progress Trend + Skill Breakdown) */}
      <div className="grid gap-6 lg:grid-cols-2">
        <ProgressTrendChart
          points={sessionTrend}
          selectedCategory={trendCategory}
          onSelectCategory={setTrendCategory}
        />

        {skillBreakdown.length > 0 && (() => {
          const seriesMap = new Map(
            computeCategoryTrendSeries(sessionTrend).map((s) => [s.category, s])
          );
          return (
            <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4">
                <div className="flex items-center gap-2">
                  <BarChart3 className="h-5 w-5 text-[#1D4ED8]" />
                  <h2 className="text-base font-semibold text-slate-900">Skill Breakdown</h2>
                </div>
                <span className="rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-700">
                  {mistakeCount} confirmed {mistakeCount === 1 ? "mistake" : "mistakes"}
                </span>
              </div>
              <div className="p-4 grid gap-2">
                {skillBreakdown.map((sk) => {
                  const series = seriesMap.get(sk.category);
                  const isSelected = trendCategory === sk.category;
                  const barColor =
                    sk.percent >= 80
                      ? "bg-emerald-500"
                      : sk.percent >= 60
                      ? "bg-amber-500"
                      : "bg-rose-500";
                  const textColor =
                    sk.percent >= 80
                      ? "text-emerald-700"
                      : sk.percent >= 60
                      ? "text-amber-700"
                      : "text-rose-700";
                  return (
                    <button
                      key={sk.category}
                      type="button"
                      onClick={() =>
                        setTrendCategory((prev) =>
                          prev === sk.category ? "overall" : sk.category
                        )
                      }
                      className={`w-full text-left rounded-lg border px-3 py-2 space-y-1 transition-colors ${
                        isSelected
                          ? "border-[#1D4ED8] bg-blue-50/60 ring-1 ring-[#1D4ED8]"
                          : "border-transparent hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs gap-2">
                        <span className="font-semibold text-slate-800 flex items-center gap-1.5">
                          {sk.shortLabel}
                          {series && series.deltaPercent !== null && (
                            <span
                              className={`text-[10px] font-bold ${
                                series.deltaPercent > 0
                                  ? "text-emerald-700"
                                  : series.deltaPercent < 0
                                  ? "text-rose-700"
                                  : "text-slate-400"
                              }`}
                            >
                              {series.deltaPercent > 0
                                ? `+${series.deltaPercent}%↑`
                                : series.deltaPercent < 0
                                ? `${series.deltaPercent}%↓`
                                : "0%"}
                            </span>
                          )}
                        </span>
                        <span className={`font-bold tabular-nums ${textColor}`}>
                          {sk.correct}/{sk.total} ({sk.percent}%)
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                        <div
                          className={`h-full rounded-full transition-all ${barColor}`}
                          style={{ width: `${sk.percent}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
                <p className="text-[11px] text-slate-400 px-3 pt-1">
                  Click any skill above to inspect its session-by-session trend chart.
                </p>
              </div>
            </section>
          );
        })()}
      </div>

      {/* Card 2: Assigned Sessions */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-slate-900">
          Assigned Sessions ({assignments.length})
        </h2>

        {assignments.length === 0 ? (
          <div className="rounded-xl border-2 border-dashed border-slate-300 bg-white p-10 text-center space-y-3">
            <p className="text-sm text-slate-500">
              No sessions assigned to {student.full_name} yet.
            </p>
            <Link
              href={`/tutor/assignments/new?studentId=${student.id}`}
              className="inline-flex items-center gap-2 rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
            >
              <FilePlus2 className="h-4 w-4" />
              Create First Assignment
            </Link>
          </div>
        ) : (
          <div className="grid gap-4">
            {assignments.map((a) => {
              const subStatus = a.latestSubmission?.status ?? "not_started";
              const isOpening = openingAssignmentId === a.id;

              return (
                <div
                  key={a.id}
                  className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-bold text-slate-900">{a.title}</h3>
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                            subStatus === "submitted"
                              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                              : subStatus === "in_progress"
                              ? "border-blue-200 bg-blue-50 text-[#1D4ED8]"
                              : "border-slate-200 bg-slate-100 text-slate-600"
                          }`}
                        >
                          {subStatus === "submitted"
                            ? "Submitted"
                            : subStatus === "in_progress"
                            ? "In Progress"
                            : "Not Started"}
                        </span>
                        {a.strict_exam_mode && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                            <ShieldAlert className="h-3 w-3" />
                            Exam Mode
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {a.categories.map((cat) => (
                          <span
                            key={cat}
                            className={`rounded border px-2 py-0.5 text-[11px] font-medium ${
                              SECTION_CATEGORY_META[cat]?.badgeClass ??
                              "bg-slate-50 text-slate-600"
                            }`}
                          >
                            {SECTION_CATEGORY_META[cat]?.shortLabel ?? cat}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleToggleResults(a)}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                          a.show_results
                            ? "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                            : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                        }`}
                      >
                        {a.show_results ? (
                          <>
                            <Eye className="h-3.5 w-3.5" />
                            Results: Visible
                          </>
                        ) : (
                          <>
                            <EyeOff className="h-3.5 w-3.5" />
                            Results: Hidden
                          </>
                        )}
                      </button>

                      <Link
                        href={`/tutor/assignments/${a.id}/edit`}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit
                      </Link>

                      <button
                        type="button"
                        disabled={isOpening}
                        onClick={() => handleOpenTeachReview(a)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
                      >
                        {isOpening ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <>
                            Teach / Review
                            <ArrowRight className="h-3.5 w-3.5" />
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Dual Progress Bars */}
                  <div className="grid gap-3 border-t border-slate-100 pt-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-600">Student Progress</span>
                        <span
                          className={`font-semibold tabular-nums ${
                            a.completion.percent === 100
                              ? "text-emerald-700"
                              : "text-slate-800"
                          }`}
                        >
                          {a.completion.answeredCount}/{a.completion.totalCount} answered (
                          {a.completion.percent}%)
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                        <div
                          className={`h-full rounded-full transition-all ${
                            a.completion.percent === 100
                              ? "bg-emerald-500"
                              : "bg-[#1D4ED8]"
                          }`}
                          style={{ width: `${a.completion.percent}%` }}
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-600">Tutor Reviewed</span>
                        <span
                          className={`font-semibold tabular-nums ${
                            a.reviewProgress.percent === 100
                              ? "text-emerald-700"
                              : "text-indigo-700"
                          }`}
                        >
                          {a.reviewProgress.reviewedCount}/{a.reviewProgress.totalCount}{" "}
                          questions ({a.reviewProgress.percent}%)
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                        <div
                          className={`h-full rounded-full transition-all ${
                            a.reviewProgress.percent === 100
                              ? "bg-emerald-500"
                              : "bg-indigo-600"
                          }`}
                          style={{ width: `${a.reviewProgress.percent}%` }}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
        </>
      )}

      <ParentReportModal
        open={showReportModal}
        onClose={() => setShowReportModal(false)}
        studentId={student.id}
        studentName={student.full_name}
        month={selectedMonth}
        lessonDates={sessions.map((s) => s.session_date)}
        assignments={assignments.map((a) => ({
          title: a.title,
          completionPercent: a.completion.percent,
          status: a.latestSubmission?.status ?? "not_started",
        }))}
        skillBreakdown={skillBreakdown}
        vocabTotal={vocabCounts.total}
        vocabMastered={vocabCounts.mastered}
        tuitionRate={tuitionRate}
        currency={currency}
      />
    </div>
  );
}
