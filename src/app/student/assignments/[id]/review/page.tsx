"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  EyeOff,
  Loader2,
  Printer,
  Radio,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import { subscribeCoReviewChannel } from "@/lib/realtime";
import AudioPlayer, { AudioBookmark } from "@/components/AudioPlayer";
import PassageViewer from "@/components/PassageViewer";
import QuestionRenderer from "@/components/QuestionRenderer";
import SplitPane from "@/components/SplitPane";
import StudySheetPrintModal from "@/components/StudySheetPrintModal";
import VocabularyNotebook from "@/components/VocabularyNotebook";
import { resolveSectionSplitView } from "@/lib/section-layout";
import {
  AssignmentRecord,
  ExamQuestion,
  SECTION_CATEGORY_META,
  SubmissionRecord,
  VocabularyItemRecord,
} from "@/types/exam";

interface AttemptItem {
  id: string;
  attempt_number: number;
  status: string;
  submitted_at: string | null;
  objective_correct?: number;
  objective_total?: number;
  writing_score?: number | null;
  writing_max_score?: number;
}

export default function StudentAssignmentReviewPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const [assignment, setAssignment] = useState<AssignmentRecord | null>(null);
  const [submission, setSubmission] = useState<SubmissionRecord | null>(null);
  const [attempts, setAttempts] = useState<AttemptItem[]>([]);
  const [selectedAttemptId, setSelectedAttemptId] = useState<string>("");
  const [activeSectionIndex, setActiveSectionIndex] = useState(0);
  const [filterMode, setFilterMode] = useState<"all" | "wrong" | "notes">("all");
  const [loading, setLoading] = useState(true);
  const [startingRetry, setStartingRetry] = useState(false);
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [printVocab, setPrintVocab] = useState<VocabularyItemRecord[]>([]);
  const [error, setError] = useState<string | null>(null);

  // Real-time Live Co-Review sync state
  const [tutorIsLive, setTutorIsLive] = useState(false);
  const [followTutor, setFollowTutor] = useState(true);
  const [focusedQuestionId, setFocusedQuestionId] = useState<string | null>(null);

  const applyLiveState = useCallback(
    (payload: {
      isLive?: boolean;
      activeSectionIndex?: number;
      focusedQuestionId?: string | null;
      gradingSnapshot?: Record<string, unknown>;
    }) => {
      const liveNow = Boolean(payload.isLive);
      setTutorIsLive(liveNow);
      if (!liveNow) {
        setFocusedQuestionId(null);
        return;
      }

      if (payload.gradingSnapshot && Object.keys(payload.gradingSnapshot).length > 0) {
        setSubmission((prev) =>
          prev
            ? {
                ...prev,
                grading: {
                  ...(prev.grading ?? {}),
                  ...(payload.gradingSnapshot as Record<string, never>),
                },
              }
            : prev
        );
      }

      if (followTutor) {
        if (typeof payload.activeSectionIndex === "number") {
          setActiveSectionIndex(payload.activeSectionIndex);
        }
        if (payload.focusedQuestionId) {
          setFocusedQuestionId(payload.focusedQuestionId);
          setTimeout(() => {
            const el = document.getElementById(`q-${payload.focusedQuestionId}`);
            el?.scrollIntoView({ behavior: "smooth", block: "center" });
          }, 120);
        }
      }
    },
    [followTutor]
  );

  useEffect(() => {
    if (!submission?.id) return;
    const subId = submission.id;

    const ch = subscribeCoReviewChannel(subId, (msg) => {
      applyLiveState(msg);
    });

    const poll = () => {
      fetch(`/api/live/co-review/${subId}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d?.liveState) applyLiveState(d.liveState);
        })
        .catch(() => {});
    };
    poll();
    const timer = setInterval(poll, 3500);

    return () => {
      clearInterval(timer);
      ch.unsubscribe();
    };
  }, [submission?.id, applyLiveState]);

  const loadAttempt = useCallback(
    (attemptId?: string) => {
      setLoading(true);
      const q = attemptId
        ? `?mode=review&attemptId=${encodeURIComponent(attemptId)}`
        : "?mode=review";
      fetch(`/api/student/assignments/${params.id}${q}`)
        .then((r) => r.json())
        .then((d) => {
          if (d.error) setError(d.error);
          else {
            setAssignment(d.assignment);
            setSubmission(d.submission);
            setAttempts(d.attempts ?? []);
            if (d.submission?.id) setSelectedAttemptId(d.submission.id);
            setActiveSectionIndex(0);
          }
        })
        .catch(() => setError("Failed to load review."))
        .finally(() => setLoading(false));
    },
    [params.id]
  );

  useEffect(() => {
    loadAttempt();
  }, [loadAttempt]);

  const startRetry = async (retryMode: "fresh" | "edit_current" | "wrong_only") => {
    setStartingRetry(true);
    try {
      const res = await fetch(`/api/student/assignments/${params.id}/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ retryMode }),
      });
      if (res.ok) {
        router.push(`/student/assignments/${params.id}`);
      } else {
        const d = await res.json();
        setError(d.error || "Could not start new attempt.");
      }
    } finally {
      setStartingRetry(false);
    }
  };

  const showResults = Boolean(assignment?.show_results);

  const isQuestionWrong = useCallback(
    (q: ExamQuestion) => {
      if (!showResults || !submission?.grading) return false;
      const g = submission.grading[q.id];
      if (!g) return false;
      if (q.type === "paragraph_writing") return false;
      if (q.type === "error_correction") {
        const total = g.totalCount ?? q.expectedErrors?.length ?? q.errorCount ?? 0;
        return (
          Object.values(g.errorPairDecisions ?? {}).some((d) => d?.decision === "wrong") ||
          (submission.status === "submitted" && (g.correctCount ?? 0) < total)
        );
      }
      if (submission.status === "in_progress") {
        return g.reviewed === true && g.manualOverride === false;
      }
      return g.isCorrect === false;
    },
    [showResults, submission]
  );

  const hasQuestionNotes = useCallback(
    (q: ExamQuestion) => {
      if (!showResults || !submission?.grading) return false;
      const g = submission.grading[q.id];
      return Boolean(
        g?.tutorComment?.trim() ||
          g?.tutorCorrection?.trim() ||
          q.explanation?.trim() ||
          (g?.inlineComments?.length ?? 0) > 0
      );
    },
    [showResults, submission]
  );

  const counts = useMemo(() => {
    if (!assignment || !showResults) return { wrong: 0, notes: 0 };
    let wrong = 0;
    let notes = 0;
    for (const sec of assignment.sections ?? []) {
      for (const q of sec.questions ?? []) {
        if (isQuestionWrong(q)) wrong += 1;
        if (hasQuestionNotes(q)) notes += 1;
      }
    }
    return { wrong, notes };
  }, [assignment, showResults, isQuestionWrong, hasQuestionNotes]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 text-slate-500">
        <Loader2 className="h-6 w-6 animate-spin mr-2 text-[#1D4ED8]" />
        Loading your submission...
      </div>
    );
  }

  if (error || !assignment || !submission) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700">
        {error || "No submission found yet."}
      </div>
    );
  }

  const objCorrect = submission.objective_correct ?? 0;
  const objTotal = submission.objective_total ?? 0;
  const pct = objTotal > 0 ? Math.round((objCorrect / objTotal) * 100) : 0;

  const sections = assignment.sections ?? [];
  const safeSectionIdx = Math.min(activeSectionIndex, Math.max(0, sections.length - 1));
  const activeSection = sections[safeSectionIdx] ?? null;
  const activeMeta = activeSection ? SECTION_CATEGORY_META[activeSection.category] : null;

  const visibleQuestions = activeSection
    ? filterMode === "wrong" && showResults
      ? activeSection.questions.filter(isQuestionWrong)
      : filterMode === "notes" && showResults
      ? activeSection.questions.filter(hasQuestionNotes)
      : activeSection.questions
    : [];

  return (
    <div className="space-y-6 pb-16">
      {/* Live Co-Review Banner */}
      {tutorIsLive && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-xs text-rose-900">
          <div className="flex items-center gap-2 font-bold">
            <Radio className="h-4 w-4 text-rose-600 animate-pulse" />
            Live with Tutor — Corrections &amp; focused question sync automatically
            {focusedQuestionId ? " • Focusing highlighted item" : ""}
          </div>
          <button
            type="button"
            onClick={() => setFollowTutor((v) => !v)}
            className={`rounded-lg border px-2.5 py-1 font-semibold ${
              followTutor
                ? "border-rose-400 bg-rose-600 text-white"
                : "border-rose-300 bg-white text-rose-800"
            }`}
          >
            Follow Tutor: {followTutor ? "ON" : "OFF"}
          </button>
        </div>
      )}

      {/* Header Banner */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <Link
              href="/student"
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to My Assignments
            </Link>
            <h1 className="text-2xl font-bold text-slate-900">{assignment.title}</h1>
            {submission.submitted_at ? (
              <p className="text-xs text-slate-500">
                Attempt #{submission.attempt_number} • Submitted{" "}
                {new Date(submission.submitted_at).toLocaleString()}
              </p>
            ) : (
              showResults && (
                <p className="text-xs font-semibold text-indigo-700">
                  In Progress — Tutor Feedback
                </p>
              )
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                try {
                  const res = await fetch(
                    `/api/student/vocabulary?assignmentId=${encodeURIComponent(assignment.id)}`
                  );
                  const d = await res.json();
                  setPrintVocab((d.items ?? []) as VocabularyItemRecord[]);
                } catch {
                  setPrintVocab([]);
                }
                setShowPrintModal(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Printer className="h-3.5 w-3.5" />
              Export PDF
            </button>
            {submission.status === "in_progress" && showResults && (
              <Link
                href={`/student/assignments/${assignment.id}`}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-800"
              >
                Continue Assignment
              </Link>
            )}
            {attempts.length > 1 && (
              <select
                value={selectedAttemptId}
                onChange={(e) => {
                  setSelectedAttemptId(e.target.value);
                  loadAttempt(e.target.value);
                }}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold"
              >
                {attempts.map((a) => (
                  <option key={a.id} value={a.id}>
                    Attempt #{a.attempt_number}
                    {showResults && (a.objective_total ?? 0) > 0
                      ? ` — ${a.objective_correct}/${a.objective_total}`
                      : ""}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {/* Result visibility box */}
        {showResults ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {objTotal > 0 && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">
                  Objective Score
                </p>
                <p className="mt-1 text-3xl font-bold text-emerald-900">
                  {objCorrect} / {objTotal}
                </p>
                <p className="text-sm font-semibold text-emerald-700">{pct}% Correct</p>
              </div>
            )}

            {(submission.writing_max_score ?? 0) > 0 && (
              <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#1D4ED8]">
                  Writing Score
                </p>
                <p className="mt-1 text-3xl font-bold text-slate-900">
                  {submission.writing_score !== null && submission.writing_score !== undefined
                    ? `${submission.writing_score} / ${submission.writing_max_score}`
                    : "Pending"}
                </p>
                <p className="text-xs text-slate-600">
                  {submission.writing_score !== null && submission.writing_score !== undefined
                    ? "Graded by your tutor"
                    : "Awaiting tutor review"}
                </p>
              </div>
            )}
          </div>
        ) : (
          <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <CheckCircle2 className="h-6 w-6 shrink-0 text-emerald-600 mt-0.5" />
            <div>
              <p className="text-base font-bold text-slate-900">Submitted</p>
              <p className="text-xs text-slate-600 flex items-center gap-1.5 mt-0.5">
                <EyeOff className="h-3.5 w-3.5" />
                Your tutor has currently hidden scores and answer keys for this assignment.
              </p>
            </div>
          </div>
        )}

        {/* Retry / Edit actions */}
        {assignment.allow_resubmit && (
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              disabled={startingRetry}
              onClick={() => startRetry("edit_current")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Edit &amp; Resubmit
            </button>

            {showResults && objTotal > 0 && objCorrect < objTotal && (
              <button
                type="button"
                disabled={startingRetry}
                onClick={() => startRetry("wrong_only")}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Retry Wrong Questions Only
              </button>
            )}

            <button
              type="button"
              disabled={startingRetry}
              onClick={() => startRetry("fresh")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60"
            >
              Redo Full Assignment
            </button>
          </div>
        )}
      </div>

      {/* Session Vocabulary & Notes (Shared with Tutor) */}
      <VocabularyNotebook role="student" assignmentId={assignment.id} compact />

      {/* Filter Bar (when results visible) */}
      {showResults && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1 text-xs">
            <button
              type="button"
              onClick={() => setFilterMode("all")}
              className={`rounded-md px-3 py-1.5 font-semibold ${
                filterMode === "all"
                  ? "bg-slate-900 text-white"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              All Questions
            </button>
            <button
              type="button"
              onClick={() => setFilterMode("wrong")}
              className={`rounded-md px-3 py-1.5 font-semibold ${
                filterMode === "wrong"
                  ? "bg-rose-600 text-white"
                  : "text-slate-600 hover:bg-rose-50 hover:text-rose-700"
              }`}
            >
              Wrong Only ({counts.wrong})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode("notes")}
              className={`rounded-md px-3 py-1.5 font-semibold ${
                filterMode === "notes"
                  ? "bg-[#1D4ED8] text-white"
                  : "text-slate-600 hover:bg-blue-50 hover:text-[#1D4ED8]"
              }`}
            >
              With Notes ({counts.notes})
            </button>
          </div>
          {counts.wrong > 0 && (
            <Link
              href="/student/mistakes"
              className="text-xs font-semibold text-[#1D4ED8] hover:underline"
            >
              Practice in Mistake Bank →
            </Link>
          )}
        </div>
      )}

      {/* Section Tabs */}
      {sections.length > 0 && (
        <div className="overflow-x-auto pb-1">
          <div className="inline-flex min-w-full gap-1.5 rounded-xl border border-slate-200 bg-white p-1.5">
            {sections.map((sec, idx) => {
              const isActive = idx === safeSectionIdx;
              const secWrong = showResults
                ? sec.questions.filter(isQuestionWrong).length
                : 0;
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => setActiveSectionIndex(idx)}
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    isActive
                      ? "bg-[#1D4ED8] text-white shadow-xs"
                      : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  <span>
                    {idx + 1}. {sec.title}
                  </span>
                  {showResults && secWrong > 0 && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                        isActive
                          ? "bg-rose-400/40 text-white"
                          : "bg-rose-100 text-rose-700"
                      }`}
                    >
                      {secWrong}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Active Section */}
      {activeSection && activeMeta && (
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <span
              className={`rounded-md border px-2 py-0.5 text-xs font-semibold ${activeMeta.badgeClass}`}
            >
              {activeMeta.shortLabel}
            </span>
            <h2 className="text-base font-bold text-slate-900">{activeSection.title}</h2>
          </div>

          {activeSection.audioUrl && (
            <AudioPlayer
              src={activeSection.audioUrl}
              label={activeSection.title}
              bookmarks={
                showResults
                  ? activeSection.questions
                      .map((q) => {
                        const t = submission.grading?.[q.id]?.audioTimestampSec;
                        if (typeof t !== "number") return null;
                        return { id: q.id, label: `Q${q.number}`, time: t };
                      })
                      .filter((b): b is AudioBookmark => b !== null)
                      .sort((a, b) => a.time - b.time)
                  : []
              }
            />
          )}

          {visibleQuestions.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
              No questions in this section match the selected filter.
            </div>
          ) : (() => {
            const splitView = resolveSectionSplitView(activeSection);
            const questionsBody = (
              <div className="space-y-3">
                {splitView.synthesizedFromPrompts && (
                  <div className="text-xs font-bold uppercase tracking-wide text-slate-500 border-b border-slate-200 pb-2">
                    Answer Sheet
                  </div>
                )}
                {visibleQuestions.map((q) => (
                  <QuestionRenderer
                    key={q.id}
                    question={q}
                    value={submission.answers[q.id]}
                    matchingOptions={activeSection.matchingOptions}
                    mode="review"
                    showResults={showResults}
                    grade={showResults ? submission.grading?.[q.id] : undefined}
                    compactPrompt={splitView.synthesizedFromPrompts}
                  />
                ))}
              </div>
            );

            return splitView.isSplit ? (
              <SplitPane
                heightClassName={activeSection.audioUrl ? "lg:h-[calc(100vh-15.5rem)]" : undefined}
                left={
                  <PassageViewer
                    sectionId={activeSection.id}
                    title={activeSection.title}
                    htmlContent={splitView.leftHtml}
                    highlights={submission.highlights?.[activeSection.id] ?? []}
                    readOnly
                  />
                }
                right={<div className="p-4">{questionsBody}</div>}
              />
            ) : (
              questionsBody
            );
          })()}

          {/* Bottom Prev / Next Section */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
            <button
              type="button"
              disabled={safeSectionIdx === 0}
              onClick={() => {
                setActiveSectionIndex((i) => Math.max(0, i - 1));
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <ChevronLeft className="h-4 w-4" />
              Previous Section
            </button>
            <span className="text-xs font-medium text-slate-500">
              Section {safeSectionIdx + 1} of {sections.length}
            </span>
            <button
              type="button"
              disabled={safeSectionIdx >= sections.length - 1}
              onClick={() => {
                setActiveSectionIndex((i) => Math.min(sections.length - 1, i + 1));
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-[#1D4ED8] px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-40"
            >
              Next Section
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </section>
      )}

      <StudySheetPrintModal
        open={showPrintModal}
        onClose={() => setShowPrintModal(false)}
        assignment={assignment}
        answers={submission.answers ?? {}}
        grading={showResults ? submission.grading : undefined}
        showResults={showResults}
        vocabulary={printVocab}
        objectiveSummary={
          showResults && objTotal > 0 ? { correct: objCorrect, total: objTotal } : null
        }
        writingSummary={
          showResults && (submission.writing_max_score ?? 0) > 0
            ? {
                score: submission.writing_score ?? null,
                max: submission.writing_max_score ?? 0,
              }
            : null
        }
      />
    </div>
  );
}
