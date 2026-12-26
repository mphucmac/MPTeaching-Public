"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  CheckCircle2,
  Clock,
  Loader2,
  Lock,
  Radio,
  Send,
  X,
} from "lucide-react";
import { subscribeProctorChannel } from "@/lib/realtime";
import AudioPlayer from "@/components/AudioPlayer";
import ExamGuard from "@/components/ExamGuard";
import PassageViewer from "@/components/PassageViewer";
import QuestionRenderer from "@/components/QuestionRenderer";
import SplitPane from "@/components/SplitPane";
import { resolveSectionSplitView } from "@/lib/section-layout";
import {
  AnswerMap,
  AnswerValue,
  AssignmentRecord,
  countWords,
  ErrorCorrectionPair,
  HighlightItem,
  HighlightMap,
  SECTION_CATEGORY_META,
  SubmissionRecord,
  WritingAnswer,
} from "@/types/exam";

function isQuestionAnswered(val: AnswerValue | undefined): boolean {
  if (!val) return false;
  if (typeof val === "string") return val.trim().length > 0;
  if (Array.isArray(val)) {
    return val.some((p: ErrorCorrectionPair) => p.mistake.trim() && p.correction.trim());
  }
  return countWords((val as WritingAnswer).text || "") > 0;
}

function formatCountdown(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) {
    return `${h}:${m.toString().padStart(2, "0")}:${sec.toString().padStart(2, "0")}`;
  }
  return `${m.toString().padStart(2, "0")}:${sec.toString().padStart(2, "0")}`;
}

export default function StudentAssignmentWorkspacePage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();

  const [assignment, setAssignment] = useState<AssignmentRecord | null>(null);
  const [submission, setSubmission] = useState<SubmissionRecord | null>(null);
  const [answers, setAnswers] = useState<AnswerMap>({});
  const [highlights, setHighlights] = useState<HighlightMap>({});
  const [activeSectionIdx, setActiveSectionIdx] = useState(0);
  const [loading, setLoading] = useState(true);
  const [savingState, setSavingState] = useState<"idle" | "saving" | "saved">("idle");
  const [submitting, setSubmitting] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Live Proctor remote control state
  const [isLockedByProctor, setIsLockedByProctor] = useState(false);
  const [extraMinutes, setExtraMinutes] = useState(0);
  const [proctorNotice, setProctorNotice] = useState<string>("");
  const activeSectionIdxRef = useRef(activeSectionIdx);
  activeSectionIdxRef.current = activeSectionIdx;

  const answersRef = useRef(answers);
  const highlightsRef = useRef(highlights);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoSubmittedRef = useRef(false);

  answersRef.current = answers;
  highlightsRef.current = highlights;

  // Load assignment and auto-start or resume draft
  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        const res = await fetch(`/api/student/assignments/${params.id}`);
        const data = await res.json();
        if (!res.ok) {
          setError(data.error || "Could not load assignment.");
          return;
        }
        if (cancelled) return;
        setAssignment(data.assignment);

        if (data.activeDraft) {
          setSubmission(data.activeDraft);
          setAnswers(data.activeDraft.answers ?? {});
          setHighlights(data.activeDraft.highlights ?? {});
        } else {
          // Start a fresh attempt
          const startRes = await fetch(`/api/student/assignments/${params.id}/start`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ retryMode: "fresh" }),
          });
          const startData = await startRes.json();
          if (!startRes.ok) {
            // If resubmission is disallowed, go to review page
            router.replace(`/student/assignments/${params.id}/review`);
            return;
          }
          if (cancelled) return;
          setSubmission(startData.submission);
          setAnswers(startData.submission.answers ?? {});
          setHighlights(startData.submission.highlights ?? {});
        }
      } catch {
        setError("Network error while loading workspace.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    init();
    return () => {
      cancelled = true;
    };
  }, [params.id, router]);

  // Debounced autosave
  const scheduleAutosave = useCallback(
    (nextAnswers: AnswerMap, nextHighlights: HighlightMap) => {
      if (!submission || submission.status !== "in_progress") return;
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      setSavingState("saving");
      saveTimerRef.current = setTimeout(async () => {
        try {
          const res = await fetch(`/api/student/submissions/${submission.id}/autosave`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ answers: nextAnswers, highlights: nextHighlights }),
          });
          if (res.ok) setSavingState("saved");
        } catch {
          setSavingState("idle");
        }
      }, 650);
    },
    [submission]
  );

  const handleSubmit = useCallback(
    async (autoReason?: string) => {
      if (!submission || autoSubmittedRef.current) return;
      if (
        !autoReason &&
        !confirm("Are you sure you want to submit your answers?")
      ) {
        return;
      }
      autoSubmittedRef.current = true;
      setSubmitting(true);
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);

      try {
        await fetch(`/api/student/submissions/${submission.id}/submit`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            answers: answersRef.current,
            highlights: highlightsRef.current,
            autoSubmittedReason: autoReason,
          }),
        });
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        }
        router.push(`/student/assignments/${params.id}/review`);
      } catch {
        autoSubmittedRef.current = false;
        setSubmitting(false);
        setError("Submit failed. Please check your connection and try again.");
      }
    },
    [submission, params.id, router]
  );

  // Countdown timer (honors tutor remote +extraMinutes extensions)
  useEffect(() => {
    if (!assignment?.time_limit_minutes || !submission) return;
    const totalMs = (assignment.time_limit_minutes + extraMinutes) * 60 * 1000;
    const startedMs = new Date(submission.started_at).getTime();

    const tick = () => {
      const left = Math.max(0, Math.floor((startedMs + totalMs - Date.now()) / 1000));
      setRemainingSeconds(left);
      if (left <= 0 && !autoSubmittedRef.current) {
        handleSubmit("Time limit expired");
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [assignment?.time_limit_minutes, extraMinutes, submission, handleSubmit]);

  // Live Exam Proctor heartbeat & remote command channel
  useEffect(() => {
    if (!assignment || !submission || submission.status !== "in_progress") return;

    const sendHeartbeat = () => {
      const totalCount = assignment.sections.reduce((acc, s) => acc + s.questions.length, 0);
      const answeredCount = assignment.sections.reduce(
        (acc, s) => acc + s.questions.filter((q) => isQuestionAnswered(answersRef.current[q.id])).length,
        0
      );
      fetch(`/api/student/submissions/${submission.id}/heartbeat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentSectionIndex: activeSectionIdxRef.current,
          answeredCount,
          totalCount,
        }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          const cmd = d?.commands;
          if (!cmd) return;
          setIsLockedByProctor(Boolean(cmd.isLocked));
          if (typeof cmd.extraMinutes === "number") setExtraMinutes(cmd.extraMinutes);
          if (cmd.tutorNotice) setProctorNotice(String(cmd.tutorNotice));
          if (cmd.forceSubmitRequested && !autoSubmittedRef.current) {
            void handleSubmit("Submitted remotely by exam proctor");
          }
        })
        .catch(() => {});
    };

    const ch = subscribeProctorChannel(assignment.id, {
      onCommand: (cmd) => {
        if (cmd.targetSubmissionId !== submission.id) return;
        if (cmd.action === "lock") setIsLockedByProctor(true);
        if (cmd.action === "unlock") setIsLockedByProctor(false);
        if (cmd.action === "extend_time") {
          setExtraMinutes((m) => m + (cmd.extraMinutes ?? 5));
        }
        if (cmd.action === "notice" && cmd.notice) setProctorNotice(cmd.notice);
        if (cmd.action === "force_submit" && !autoSubmittedRef.current) {
          void handleSubmit("Submitted remotely by exam proctor");
        }
      },
    });

    sendHeartbeat();
    const timer = setInterval(sendHeartbeat, 10_000);
    return () => {
      clearInterval(timer);
      ch.unsubscribe();
    };
  }, [assignment, submission, handleSubmit]);

  const updateAnswer = (qId: string, val: AnswerValue) => {
    setAnswers((prev) => {
      const next = { ...prev, [qId]: val };
      scheduleAutosave(next, highlightsRef.current);
      return next;
    });
  };

  const updateSectionHighlights = (sectionId: string, nextItems: HighlightItem[]) => {
    setHighlights((prev) => {
      const next = { ...prev, [sectionId]: nextItems };
      scheduleAutosave(answersRef.current, next);
      return next;
    });
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24 text-slate-500">
        <Loader2 className="h-6 w-6 animate-spin mr-2 text-[#1D4ED8]" />
        Preparing your assignment workspace...
      </div>
    );
  }

  if (error || !assignment || !submission) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700">
        {error || "Assignment unavailable."}
      </div>
    );
  }

  const sections = assignment.sections;
  const activeSection = sections[activeSectionIdx] ?? sections[0];
  const isLowTime = remainingSeconds !== null && remainingSeconds <= 300;

  return (
    <ExamGuard
      active={Boolean(assignment.strict_exam_mode)}
      submissionId={submission.id}
      maxViolations={assignment.max_violations ?? 3}
      initialViolationCount={submission.violation_count ?? 0}
      onAutoSubmit={(reason) => handleSubmit(reason)}
    >
      <div className="space-y-4 pb-24">
        {/* Proctor Lock Overlay */}
        {isLockedByProctor && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/80 backdrop-blur-sm p-6">
            <div className="max-w-md rounded-2xl border border-rose-300 bg-white p-8 text-center shadow-2xl space-y-3">
              <Lock className="mx-auto h-10 w-10 text-rose-600" />
              <h2 className="text-xl font-bold text-slate-900">Exam Paused by Proctor</h2>
              <p className="text-sm text-slate-600">
                Your session is temporarily locked. Please wait for your tutor to resume the exam.
              </p>
            </div>
          </div>
        )}

        {/* Proctor Notice Banner */}
        {proctorNotice && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-indigo-300 bg-indigo-50 px-4 py-2.5 text-xs font-semibold text-indigo-900">
            <span className="inline-flex items-center gap-2">
              <Radio className="h-4 w-4 text-indigo-600 animate-pulse" />
              Proctor Notice: {proctorNotice}
            </span>
            <button
              type="button"
              onClick={() => setProctorNotice("")}
              className="rounded p-1 hover:bg-indigo-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Top Exam Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-5 py-3 shadow-xs">
          <div className="min-w-0">
            <h1 className="truncate text-base sm:text-lg font-bold text-slate-900">
              {assignment.title}
            </h1>
            <div className="flex items-center gap-3 text-xs text-slate-500">
              <span>
                Section {activeSectionIdx + 1} of {sections.length}
              </span>
              {savingState === "saving" && <span className="text-blue-600">Saving draft...</span>}
              {savingState === "saved" && (
                <span className="inline-flex items-center gap-1 text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Draft saved
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-3">
            {remainingSeconds !== null && (
              <div
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-mono text-sm font-bold tabular-nums ${
                  isLowTime
                    ? "border-rose-300 bg-rose-50 text-rose-700"
                    : "border-slate-200 bg-slate-50 text-slate-800"
                }`}
              >
                <Clock className="h-4 w-4" />
                {formatCountdown(remainingSeconds)}
              </div>
            )}

            <button
              type="button"
              disabled={submitting}
              onClick={() => handleSubmit()}
              className="inline-flex items-center gap-2 rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
            >
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              Submit
            </button>
          </div>
        </div>

        {/* Section Tabs */}
        {sections.length > 1 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {sections.map((sec, idx) => {
              const meta = SECTION_CATEGORY_META[sec.category];
              const answeredCount = sec.questions.filter((q) =>
                isQuestionAnswered(answers[q.id])
              ).length;
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => setActiveSectionIdx(idx)}
                  className={`shrink-0 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                    idx === activeSectionIdx
                      ? "border-[#1D4ED8] bg-[#1D4ED8] text-white"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  {meta.shortLabel}
                  <span
                    className={`ml-1.5 rounded px-1.5 py-0.5 text-[10px] ${
                      idx === activeSectionIdx ? "bg-white/20 text-white" : "bg-slate-100 text-slate-500"
                    }`}
                  >
                    {answeredCount}/{sec.questions.length}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Active Section Body */}
        {activeSection && (
          <div className="space-y-4">
            {/* Audio bar for Listening */}
            {activeSection.audioUrl && (
              <AudioPlayer src={activeSection.audioUrl} label={activeSection.title} />
            )}

            {/* Split-screen OR Single-column (Listening Part 1 always uses 2 columns) */}
            {(() => {
              const splitView = resolveSectionSplitView(activeSection);
              if (splitView.isSplit) {
                return (
                  <SplitPane
                    heightClassName={activeSection.audioUrl ? "lg:h-[calc(100vh-15.5rem)]" : undefined}
                    left={
                      <PassageViewer
                        sectionId={activeSection.id}
                        title={activeSection.title}
                        htmlContent={splitView.leftHtml}
                        highlights={highlights[activeSection.id] ?? []}
                        onHighlightsChange={(next) =>
                          updateSectionHighlights(activeSection.id, next)
                        }
                      />
                    }
                    right={
                      <div className="p-5 space-y-3">
                        {splitView.synthesizedFromPrompts && (
                          <div className="text-xs font-bold uppercase tracking-wide text-slate-500 border-b border-slate-200 pb-2">
                            Answer Sheet
                          </div>
                        )}
                        {!splitView.synthesizedFromPrompts &&
                          (activeSection.instructions || activeSection.wordLimitHint) && (
                            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs text-slate-700 space-y-1">
                              {activeSection.instructions && <p>{activeSection.instructions}</p>}
                              {activeSection.wordLimitHint && (
                                <p className="font-bold text-[#1D4ED8]">{activeSection.wordLimitHint}</p>
                              )}
                            </div>
                          )}
                        {activeSection.matchingOptions && activeSection.matchingOptions.length > 0 && (
                          <div className="rounded-lg border border-sky-200 bg-sky-50/50 p-3 text-xs space-y-1">
                            {activeSection.matchingOptions.map((opt) => (
                              <p key={opt.label}>
                                <strong className="text-sky-900">{opt.label}.</strong> {opt.text}
                              </p>
                            ))}
                          </div>
                        )}
                        {activeSection.questions.map((q) => (
                          <QuestionRenderer
                            key={q.id}
                            question={q}
                            value={answers[q.id]}
                            onChange={(val) => updateAnswer(q.id, val)}
                            matchingOptions={activeSection.matchingOptions}
                            mode="doing"
                            compactPrompt={splitView.synthesizedFromPrompts}
                          />
                        ))}
                      </div>
                    }
                  />
                );
              }

              return (
                <div className="space-y-4">
                  {(activeSection.instructions || activeSection.wordLimitHint) && (
                    <div className="rounded-xl border border-slate-200 bg-white px-5 py-3.5 text-sm text-slate-700 space-y-1">
                      {activeSection.instructions && <p>{activeSection.instructions}</p>}
                      {activeSection.wordLimitHint && (
                        <p className="text-xs font-bold text-[#1D4ED8]">{activeSection.wordLimitHint}</p>
                      )}
                    </div>
                  )}

                  {activeSection.matchingOptions && activeSection.matchingOptions.length > 0 && (
                    <div className="rounded-xl border border-sky-200 bg-sky-50/50 p-4 text-sm space-y-1.5">
                      {activeSection.matchingOptions.map((opt) => (
                        <p key={opt.label}>
                          <strong className="text-sky-900 mr-1.5">{opt.label}.</strong>
                          {opt.text}
                        </p>
                      ))}
                    </div>
                  )}

                  <div className="space-y-3">
                    {activeSection.questions.map((q) => (
                      <QuestionRenderer
                        key={q.id}
                        question={q}
                        value={answers[q.id]}
                        onChange={(val) => updateAnswer(q.id, val)}
                        matchingOptions={activeSection.matchingOptions}
                        mode="doing"
                      />
                    ))}
                  </div>
                </div>
              );
            })()}
          </div>
        )}

        {/* IELTS-style Bottom Question Navigator */}
        {activeSection && activeSection.questions.length > 1 && (
          <div className="fixed bottom-0 left-0 right-0 z-20 border-t border-slate-200 bg-white/95 backdrop-blur px-4 py-2.5">
            <div className="mx-auto flex max-w-7xl items-center gap-2 overflow-x-auto">
              <span className="text-xs font-semibold text-slate-500 shrink-0 mr-1">
                Questions:
              </span>
              {activeSection.questions.map((q) => {
                const done = isQuestionAnswered(answers[q.id]);
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => {
                      document.getElementById(`q-${q.id}`)?.scrollIntoView({
                        behavior: "smooth",
                        block: "center",
                      });
                    }}
                    className={`h-7 min-w-[2rem] shrink-0 rounded border px-2 text-xs font-bold transition-colors ${
                      done
                        ? "border-[#1D4ED8] bg-[#1D4ED8] text-white"
                        : "border-slate-300 bg-white text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    {q.number}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </ExamGuard>
  );
}
