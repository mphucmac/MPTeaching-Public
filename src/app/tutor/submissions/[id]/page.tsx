"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Bookmark,
  BookMarked,
  CalendarPlus,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  FastForward,
  KeyRound,
  Loader2,
  Play,
  Printer,
  Radio,
  Save,
  Sparkles,
  Square,
  X,
} from "lucide-react";
import { subscribeCoReviewChannel } from "@/lib/realtime";
import AudioPlayer, { AudioBookmark, formatAudioTime } from "@/components/AudioPlayer";
import PassageViewer from "@/components/PassageViewer";
import SplitPane from "@/components/SplitPane";
import StudySheetPrintModal from "@/components/StudySheetPrintModal";
import WritingInlineGrader from "@/components/WritingInlineGrader";
import { countReviewedProgress, evaluateSubmission } from "@/lib/grading";
import { sanitizeHtml } from "@/lib/sanitize";
import { resolveSectionSplitView } from "@/lib/section-layout";
import { getTodayVietnamDate } from "@/lib/teaching-sessions";
import {
  AssignmentRecord,
  countWords,
  ErrorCorrectionPair,
  ErrorPairDecision,
  ExamQuestion,
  GradingMap,
  HighlightItem,
  HighlightMap,
  InlineComment,
  SECTION_CATEGORY_META,
  SubmissionRecord,
  VocabularyItemRecord,
  WritingAnswer,
} from "@/types/exam";

interface AttemptSummary {
  id: string;
  attempt_number: number;
  status: string;
  objective_correct: number;
  objective_total: number;
  writing_score: number | null;
  writing_max_score: number;
  violation_count: number;
  submitted_at: string | null;
}

const TFNG_CHOICES: Record<"tf" | "tfng" | "ynng", string[]> = {
  tf: ["True", "False"],
  tfng: ["True", "False", "Not Given"],
  ynng: ["Yes", "No", "Not Given"],
};

export default function TutorSubmissionGradingPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const [assignment, setAssignment] = useState<AssignmentRecord | null>(null);
  const [submission, setSubmission] = useState<SubmissionRecord | null>(null);
  const [student, setStudent] = useState<{
    id: string;
    full_name: string;
    username: string;
  } | null>(null);
  const [attempts, setAttempts] = useState<AttemptSummary[]>([]);
  const [gradingDraft, setGradingDraft] = useState<GradingMap>({});
  const gradingDraftRef = useRef<GradingMap>({});

  // Strictly OFF by default so screen-sharing never leaks official keys or auto-grades
  const [showKeyHelper, setShowKeyHelper] = useState(false);

  const [activeSectionIndex, setActiveSectionIndex] = useState(0);
  const [filterMode, setFilterMode] = useState<"all" | "unreviewed" | "wrong">("all");
  const [tutorHighlights, setTutorHighlights] = useState<HighlightMap>({});
  const [togglingResults, setTogglingResults] = useState(false);

  // Auto-save state
  const [dirtySeq, setDirtySeq] = useState(0);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Quick lesson log button state
  const [loggingLesson, setLoggingLesson] = useState(false);
  const [lessonLogged, setLessonLogged] = useState(false);
  const [lessonLogError, setLessonLogError] = useState<string | null>(null);

  // Inline "+ Save to Vocab" mini-form state
  const [vocabOpenQId, setVocabOpenQId] = useState<string | null>(null);
  const [vocabWord, setVocabWord] = useState("");
  const [vocabPos, setVocabPos] = useState("");
  const [vocabMeaning, setVocabMeaning] = useState("");
  const [vocabExample, setVocabExample] = useState("");
  const [vocabSaving, setVocabSaving] = useState(false);
  const [vocabSavedIds, setVocabSavedIds] = useState<Record<string, boolean>>({});
  const [vocabError, setVocabError] = useState<string | null>(null);

  // Listening Timestamp pin & PDF Study Sheet modal state
  const audioCurrentTimeRef = useRef<number>(0);
  const [audioSeekRequest, setAudioSeekRequest] = useState<{
    time: number;
    seq: number;
  } | null>(null);
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [sessionVocabForPrint, setSessionVocabForPrint] = useState<VocabularyItemRecord[]>([]);

  // Live Co-Review state (Realtime Broadcast + REST sync)
  const [isLiveSync, setIsLiveSync] = useState(false);
  const [focusedQuestionId, setFocusedQuestionId] = useState<string | null>(null);
  const coReviewChannelRef = useRef<ReturnType<typeof subscribeCoReviewChannel> | null>(null);

  // AI Writing Rubric Grader state
  const [aiGradingQId, setAiGradingQId] = useState<string | null>(null);
  const [aiRubricByQId, setAiRubricByQId] = useState<
    Record<
      string,
      {
        rubric: {
          engine: string;
          overall_score: number;
          max_score: number;
          ielts_band: number;
          cefr_band: string;
          criteria: {
            task_response: number;
            coherence_cohesion: number;
            lexical_resource: number;
            grammatical_accuracy: number;
          };
          summary: string;
          improved_rewrite: string;
        };
        inlineComments: InlineComment[];
      }
    >
  >({});

  const runAiWritingGrader = async (qId: string) => {
    setAiGradingQId(qId);
    try {
      const res = await fetch(`/api/tutor/submissions/${params.id}/ai-grade-writing`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ questionId: qId }),
      });
      const data = await res.json();
      if (res.ok && data.rubric) {
        setAiRubricByQId((prev) => ({
          ...prev,
          [qId]: {
            rubric: data.rubric,
            inlineComments: (data.inlineComments ?? []) as InlineComment[],
          },
        }));
      }
    } finally {
      setAiGradingQId(null);
    }
  };

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const pushLiveCoReview = useCallback(
    async (overrides?: {
      isLive?: boolean;
      activeSectionIndex?: number;
      focusedQuestionId?: string | null;
      gradingSnapshot?: GradingMap;
    }) => {
      const nextLive = overrides?.isLive ?? isLiveSync;
      const nextSec = overrides?.activeSectionIndex ?? activeSectionIndex;
      const nextFocus =
        overrides?.focusedQuestionId !== undefined
          ? overrides.focusedQuestionId
          : focusedQuestionId;
      const nextGrading = overrides?.gradingSnapshot ?? gradingDraftRef.current;

      // Only broadcast reviewed entries when sharing live
      const reviewedOnly: GradingMap = {};
      for (const [qid, gr] of Object.entries(nextGrading)) {
        if (gr && gr.reviewed) reviewedOnly[qid] = gr;
      }

      const payload = {
        isLive: nextLive,
        activeSectionIndex: nextSec,
        focusedQuestionId: nextFocus,
        gradingSnapshot: reviewedOnly,
        sentAt: new Date().toISOString(),
      };

      void coReviewChannelRef.current?.broadcast(payload);
      await fetch(`/api/live/co-review/${params.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }).catch(() => {});
    },
    [params.id, isLiveSync, activeSectionIndex, focusedQuestionId]
  );

  useEffect(() => {
    const ch = subscribeCoReviewChannel(params.id, () => {});
    coReviewChannelRef.current = ch;
    return () => {
      ch.unsubscribe();
      coReviewChannelRef.current = null;
    };
  }, [params.id]);

  // Sync section changes automatically while Live Co-Review is ON
  useEffect(() => {
    if (!isLiveSync) return;
    void pushLiveCoReview({ isLive: true, activeSectionIndex });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSectionIndex, isLiveSync]);

  useEffect(() => {
    gradingDraftRef.current = gradingDraft;
  }, [gradingDraft]);

  useEffect(() => {
    setLoading(true);
    fetch(`/api/tutor/submissions/${params.id}`)
      .then((r) => r.json())
      .then((d) => {
        if (d.error) setError(d.error);
        else {
          const loadedGrading = (d.submission?.grading ?? {}) as GradingMap;
          setAssignment(d.assignment as AssignmentRecord);
          setSubmission(d.submission);
          setStudent(d.student);
          setAttempts(d.attempts ?? []);
          setGradingDraft(loadedGrading);
          gradingDraftRef.current = loadedGrading;
          setTutorHighlights((d.submission?.highlights ?? {}) as HighlightMap);
          setActiveSectionIndex(0);
          setSaveState("idle");
        }
      })
      .catch(() => setError("Failed to load submission."))
      .finally(() => setLoading(false));
  }, [params.id]);

  const persistGrades = useCallback(async () => {
    setSaveState("saving");
    setError(null);
    try {
      const res = await fetch(`/api/tutor/submissions/${params.id}/grade`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          grading: gradingDraftRef.current,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSaveState("error");
        setError(data.error || "Failed to save grades.");
      } else {
        setSubmission(data.submission);
        setSaveState("saved");
        if (isLiveSync) {
          void pushLiveCoReview({ isLive: true, gradingSnapshot: gradingDraftRef.current });
        }
      }
    } catch {
      setSaveState("error");
    }
  }, [params.id, isLiveSync, pushLiveCoReview]);

  // Debounced auto-save (~650ms) whenever user edits gradingDraft
  useEffect(() => {
    if (dirtySeq === 0) return;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    setSaveState("saving");
    saveTimerRef.current = setTimeout(() => {
      void persistGrades();
    }, 650);
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [dirtySeq, persistGrades]);

  const updateGrading = useCallback(
    (updater: (prev: GradingMap) => GradingMap) => {
      setGradingDraft((prev) => {
        const next = updater(prev);
        gradingDraftRef.current = next;
        return next;
      });
      setDirtySeq((n) => n + 1);
    },
    []
  );

  const patchQuestionGrade = (qId: string, patch: Partial<GradingMap[string]>) => {
    updateGrading((prev) => ({
      ...prev,
      [qId]: {
        ...(prev[qId] ?? {}),
        ...patch,
      },
    }));
  };

  // Toggle binary [✓] / [✗] decision; clicking active state resets to neutral
  const toggleBinaryDecision = (qId: string, target: boolean) => {
    updateGrading((prev) => {
      const cur = prev[qId] ?? {};
      const isAlreadySet = cur.reviewed && cur.manualOverride === target;
      if (isAlreadySet) {
        return {
          ...prev,
          [qId]: {
            ...cur,
            manualOverride: null,
            reviewed: false,
          },
        };
      }
      return {
        ...prev,
        [qId]: {
          ...cur,
          manualOverride: target,
          reviewed: true,
          ...(target ? { tutorCorrection: "" } : {}),
        },
      };
    });
  };

  // Live choice click in MCQ / TFNG / Matching
  const handleChoiceOptionClick = (
    qId: string,
    chosenLabel: string,
    studentVal: string
  ) => {
    const isStudentPick =
      studentVal.trim().toLowerCase() === chosenLabel.trim().toLowerCase();
    updateGrading((prev) => {
      const cur = prev[qId] ?? {};
      if (isStudentPick) {
        return {
          ...prev,
          [qId]: {
            ...cur,
            manualOverride: true,
            reviewed: true,
            tutorCorrection: "",
          },
        };
      }
      return {
        ...prev,
        [qId]: {
          ...cur,
          manualOverride: false,
          reviewed: true,
          tutorCorrection: chosenLabel,
        },
      };
    });
  };

  const updateErrorPairDecision = (
    qId: string,
    pairIdx: number,
    patch: Partial<ErrorPairDecision>,
    totalSlots: number
  ) => {
    updateGrading((prev) => {
      const cur = prev[qId] ?? {};
      const existingDecisions = cur.errorPairDecisions ?? {};
      const curPair = existingDecisions[pairIdx] ?? { decision: null };
      const nextPair: ErrorPairDecision = {
        ...curPair,
        ...patch,
      };
      const nextDecisions: Record<number, ErrorPairDecision> = {
        ...existingDecisions,
        [pairIdx]: nextPair,
      };

      let correctCount = 0;
      let anyDecision = false;
      for (const d of Object.values(nextDecisions)) {
        if (d?.decision === "correct") {
          correctCount += 1;
          anyDecision = true;
        } else if (d?.decision === "wrong") {
          anyDecision = true;
        }
      }

      return {
        ...prev,
        [qId]: {
          ...cur,
          errorPairDecisions: nextDecisions,
          manualErrorCorrectCount: anyDecision
            ? Math.max(0, Math.min(totalSlots, correctCount))
            : null,
          reviewed: anyDecision,
        },
      };
    });
  };

  const toggleSectionReviewed = (questions: ExamQuestion[], markReviewed: boolean) => {
    updateGrading((prev) => {
      const next = { ...prev };
      for (const q of questions) {
        next[q.id] = {
          ...(next[q.id] ?? {}),
          reviewed: markReviewed,
        };
      }
      return next;
    });
  };

  const liveEvaluation = useMemo(() => {
    if (!assignment || !submission) return null;
    return evaluateSubmission(assignment.sections, submission.answers ?? {}, gradingDraft);
  }, [assignment, submission, gradingDraft]);

  const confirmedSummary = useMemo(() => {
    if (!assignment) return { confirmedCorrect: 0, confirmedTotal: 0 };
    let confirmedCorrect = 0;
    let confirmedTotal = 0;
    for (const sec of assignment.sections) {
      for (const q of sec.questions) {
        if (q.type === "paragraph_writing") continue;
        const g = gradingDraft[q.id];
        if (!g?.reviewed) continue;
        if (q.type === "error_correction") {
          const total = q.expectedErrors?.length || q.errorCount || 0;
          const decisions = g.errorPairDecisions ?? {};
          const decided = Object.values(decisions).filter(
            (d) => d?.decision === "correct" || d?.decision === "wrong"
          );
          if (decided.length > 0) {
            confirmedTotal += decided.length;
            confirmedCorrect += decided.filter((d) => d?.decision === "correct").length;
          } else if (typeof g.manualErrorCorrectCount === "number") {
            confirmedTotal += total;
            confirmedCorrect += g.manualErrorCorrectCount;
          }
        } else if (typeof g.manualOverride === "boolean") {
          confirmedTotal += 1;
          if (g.manualOverride) confirmedCorrect += 1;
        }
      }
    }
    return { confirmedCorrect, confirmedTotal };
  }, [assignment, gradingDraft]);

  const handleToggleResults = async () => {
    if (!assignment || togglingResults) return;
    setTogglingResults(true);
    const next = !assignment.show_results;
    setAssignment({ ...assignment, show_results: next });
    try {
      const res = await fetch(`/api/tutor/assignments/${assignment.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ show_results: next }),
      });
      if (!res.ok) {
        setAssignment({ ...assignment, show_results: !next });
      }
    } catch {
      setAssignment({ ...assignment, show_results: !next });
    } finally {
      setTogglingResults(false);
    }
  };

  const handleLogTodayLesson = async () => {
    if (!student || !assignment || loggingLesson || lessonLogged) return;
    setLoggingLesson(true);
    setLessonLogError(null);
    try {
      const res = await fetch(`/api/tutor/students/${student.id}/sessions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionDate: getTodayVietnamDate(),
          assignmentId: assignment.id,
          notes: `Reviewed ${assignment.title}`,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setLessonLogError(data.error || "Could not log lesson.");
      } else {
        setLessonLogged(true);
      }
    } catch {
      setLessonLogError("Network error while logging lesson.");
    } finally {
      setLoggingLesson(false);
    }
  };

  const handleManualSave = () => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    void persistGrades();
  };

  const openVocabForm = (qId: string) => {
    if (vocabOpenQId === qId) {
      setVocabOpenQId(null);
      setVocabError(null);
      return;
    }
    setVocabOpenQId(qId);
    setVocabWord("");
    setVocabPos("");
    setVocabMeaning("");
    setVocabExample("");
    setVocabError(null);
  };

  const handleSaveVocabForQuestion = async (qId: string) => {
    if (!student || !assignment || !vocabWord.trim()) return;
    setVocabSaving(true);
    setVocabError(null);
    try {
      const res = await fetch(`/api/tutor/students/${student.id}/vocabulary`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          word: vocabWord.trim(),
          part_of_speech: vocabPos.trim(),
          meaning: vocabMeaning.trim(),
          example: vocabExample.trim(),
          assignmentId: assignment.id,
          questionId: qId,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setVocabError(data.error || "Could not save vocabulary item.");
        return;
      }
      setVocabSavedIds((prev) => ({ ...prev, [qId]: true }));
      setVocabOpenQId(null);
      setVocabWord("");
      setVocabPos("");
      setVocabMeaning("");
      setVocabExample("");
    } catch {
      setVocabError("Network error while saving word.");
    } finally {
      setVocabSaving(false);
    }
  };

  const handleOpenPrintModal = async () => {
    if (student && assignment) {
      try {
        const res = await fetch(
          `/api/tutor/students/${student.id}/vocabulary?assignmentId=${encodeURIComponent(
            assignment.id
          )}`
        );
        const data = await res.json();
        setSessionVocabForPrint((data.items ?? []) as VocabularyItemRecord[]);
      } catch {
        setSessionVocabForPrint([]);
      }
    }
    setShowPrintModal(true);
  };

  const renderVocabQuickAction = (
    qId: string,
    hasAudio: boolean,
    audioTimestampSec?: number | null
  ) => (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {hasAudio &&
            (typeof audioTimestampSec === "number" ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-sky-300 bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-800">
                <button
                  type="button"
                  onClick={() =>
                    setAudioSeekRequest((prev) => ({
                      time: audioTimestampSec,
                      seq: (prev?.seq ?? 0) + 1,
                    }))
                  }
                  className="inline-flex items-center gap-1 hover:text-[#1D4ED8]"
                  title="Jump audio to this timestamp"
                >
                  <Play className="h-3 w-3" />
                  {formatAudioTime(audioTimestampSec)}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    patchQuestionGrade(qId, { audioTimestampSec: null })
                  }
                  className="ml-0.5 text-sky-500 hover:text-rose-600"
                  title="Remove timestamp"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ) : (
              <button
                type="button"
                onClick={() =>
                  patchQuestionGrade(qId, {
                    audioTimestampSec: Math.floor(audioCurrentTimeRef.current),
                  })
                }
                className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50/70 px-2 py-1 text-[11px] font-semibold text-sky-800 hover:bg-sky-100"
                title="Pin current audio playback position to this question"
              >
                <Bookmark className="h-3 w-3" />
                Pin Audio Time
              </button>
            ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {vocabSavedIds[qId] && (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
              <Check className="h-3 w-3" />
              Saved to Vocab
            </span>
          )}
          <button
            type="button"
            onClick={() => openVocabForm(qId)}
            className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50/70 px-2.5 py-1 text-[11px] font-semibold text-[#1D4ED8] hover:bg-blue-100"
          >
            <BookMarked className="h-3 w-3" />
            {vocabOpenQId === qId ? "Close Vocab Form" : "+ Save to Vocab"}
          </button>
        </div>
      </div>
      {vocabOpenQId === qId && (
        <div className="rounded-lg border border-blue-200 bg-blue-50/40 p-3 space-y-2">
          <div className="grid gap-2 sm:grid-cols-12">
            <input
              type="text"
              value={vocabWord}
              onChange={(e) => setVocabWord(e.target.value)}
              placeholder="Word / Phrase *"
              className="sm:col-span-4 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold focus:border-[#1D4ED8] focus:outline-none"
            />
            <input
              type="text"
              value={vocabPos}
              onChange={(e) => setVocabPos(e.target.value)}
              placeholder="Type (n./v./idiom)"
              className="sm:col-span-3 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-[#1D4ED8] focus:outline-none"
            />
            <input
              type="text"
              value={vocabMeaning}
              onChange={(e) => setVocabMeaning(e.target.value)}
              placeholder="Meaning / Translation"
              className="sm:col-span-5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-[#1D4ED8] focus:outline-none"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={vocabExample}
              onChange={(e) => setVocabExample(e.target.value)}
              placeholder="Example sentence (optional)"
              className="flex-1 min-w-[180px] rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-[#1D4ED8] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => {
                setVocabOpenQId(null);
                setVocabError(null);
              }}
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={vocabSaving || !vocabWord.trim()}
              onClick={() => void handleSaveVocabForQuestion(qId)}
              className="inline-flex items-center gap-1 rounded-md bg-[#1D4ED8] px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
            >
              {vocabSaving && <Loader2 className="h-3 w-3 animate-spin" />}
              Save
            </button>
          </div>
          {vocabError && <p className="text-[11px] font-medium text-rose-700">{vocabError}</p>}
        </div>
      )}
    </div>
  );

  const updateSectionHighlights = (sectionId: string, nextItems: HighlightItem[]) => {
    setTutorHighlights((prev) => ({ ...prev, [sectionId]: nextItems }));
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 text-slate-500">
        <Loader2 className="h-6 w-6 animate-spin mr-2 text-[#1D4ED8]" />
        Loading teaching studio...
      </div>
    );
  }

  if (error && !submission) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700">
        {error}
      </div>
    );
  }

  if (!assignment || !submission || !student || !liveEvaluation) return null;

  const sections = assignment.sections ?? [];
  const safeSectionIdx = Math.min(activeSectionIndex, Math.max(0, sections.length - 1));
  const activeSection = sections[safeSectionIdx] ?? null;

  const reviewProgress = countReviewedProgress(sections, gradingDraft);
  const unreviewedCount = Math.max(0, reviewProgress.totalCount - reviewProgress.reviewedCount);

  const jumpToNextUnreviewed = () => {
    let targetSecIdx = -1;
    let targetId: string | null = null;
    for (let i = 0; i < sections.length; i++) {
      const sec = sections[i];
      for (const q of sec.questions) {
        if (!gradingDraft[q.id]?.reviewed) {
          targetSecIdx = i;
          targetId = q.id;
          break;
        }
      }
      if (targetId) break;
    }
    if (!targetId || targetSecIdx === -1) return;
    setActiveSectionIndex(targetSecIdx);
    if (filterMode === "wrong") setFilterMode("all");
    setTimeout(() => {
      document.getElementById(`tutor-q-${targetId}`)?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
    }, 80);
  };

  const isQuestionMarkedWrong = (q: ExamQuestion) => {
    const g = gradingDraft[q.id];
    if (!g?.reviewed) return false;
    if (q.type === "paragraph_writing") return false;
    if (q.type === "error_correction") {
      return Object.values(g.errorPairDecisions ?? {}).some((d) => d?.decision === "wrong");
    }
    return g.manualOverride === false;
  };

  const renderReviewedToggle = (qId: string, isReviewed: boolean) => (
    <button
      type="button"
      onClick={() => patchQuestionGrade(qId, { reviewed: !isReviewed })}
      title={isReviewed ? "Click to unmark as reviewed" : "Mark this question as reviewed"}
      className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-semibold transition-colors ${
        isReviewed
          ? "border-indigo-300 bg-indigo-50 text-indigo-700 hover:bg-indigo-100"
          : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50"
      }`}
    >
      {isReviewed ? (
        <CheckSquare className="h-3.5 w-3.5 text-indigo-600" />
      ) : (
        <Square className="h-3.5 w-3.5 text-slate-400" />
      )}
      {isReviewed ? "Reviewed" : "Mark"}
    </button>
  );

  const renderQuestionCard = (
    q: ExamQuestion,
    matchingOptions?: { label: string; text: string }[],
    hasAudio = false,
    compactPrompt = false
  ) => {
    const g = gradingDraft[q.id] ?? {};
    const ans = submission.answers[q.id];

    // --- Paragraph Writing ---
    if (q.type === "paragraph_writing") {
      const writingVal: WritingAnswer =
        ans && typeof ans === "object" && !Array.isArray(ans)
          ? (ans as WritingAnswer)
          : { text: typeof ans === "string" ? ans : "" };
      const maxScore = q.maxScore ?? 10;

      return (
        <div
          id={`tutor-q-${q.id}`}
          key={q.id}
          className={`rounded-xl border bg-white p-5 space-y-4 ${
            g.reviewed ? "border-indigo-300 ring-1 ring-indigo-100" : "border-slate-200"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div className="space-y-1">
              <span className="text-xs font-bold text-fuchsia-700 uppercase">
                Q{q.number} • Paragraph Writing ({countWords(writingVal.text)} words)
              </span>
              <div
                className="text-sm text-slate-700"
                dangerouslySetInnerHTML={{ __html: sanitizeHtml(q.prompt) }}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {renderReviewedToggle(q.id, Boolean(g.reviewed))}
              <label className="text-xs font-semibold text-slate-600 ml-1">Score:</label>
              <input
                type="number"
                min={0}
                max={maxScore}
                step={0.5}
                value={g.writingScore ?? ""}
                onChange={(e) =>
                  patchQuestionGrade(q.id, {
                    writingScore: e.target.value === "" ? null : Number(e.target.value),
                    ...(e.target.value !== "" ? { reviewed: true } : {}),
                  })
                }
                placeholder="-"
                className="w-20 rounded-lg border border-blue-300 bg-blue-50/40 px-2.5 py-1.5 text-sm font-bold text-[#1D4ED8] focus:outline-none"
              />
              <span className="text-sm font-semibold text-slate-500">/ {maxScore}</span>
            </div>
          </div>

          <WritingInlineGrader
            text={writingVal.text}
            comments={(g.inlineComments ?? []) as InlineComment[]}
            onCommentsChange={(next) => patchQuestionGrade(q.id, { inlineComments: next })}
          />

          {/* AI Writing Rubric Grader panel */}
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-800">
                <Sparkles className="h-4 w-4 text-indigo-600" />
                AI Writing Rubric Grader (4 IELTS Criteria)
              </div>
              <button
                type="button"
                disabled={aiGradingQId === q.id || !writingVal.text.trim()}
                onClick={() => void runAiWritingGrader(q.id)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {aiGradingQId === q.id ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                Analyze Essay
              </button>
            </div>

            {aiRubricByQId[q.id] && (() => {
              const { rubric, inlineComments } = aiRubricByQId[q.id];
              return (
                <div className="rounded-lg border border-indigo-200 bg-white p-3.5 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-[#1D4ED8] px-2.5 py-0.5 font-bold text-white">
                        {rubric.overall_score} / {rubric.max_score}
                      </span>
                      <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 font-bold text-emerald-700">
                        IELTS {rubric.ielts_band} • {rubric.cefr_band}
                      </span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                        {rubric.engine}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const existing = (g.inlineComments ?? []) as InlineComment[];
                        patchQuestionGrade(q.id, {
                          writingScore: rubric.overall_score,
                          reviewed: true,
                          tutorComment: rubric.summary,
                          inlineComments: [...existing, ...inlineComments],
                        });
                      }}
                      className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      Apply Score &amp; {inlineComments.length} Inline Note(s)
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {[
                      ["Task Response", rubric.criteria.task_response],
                      ["Coherence", rubric.criteria.coherence_cohesion],
                      ["Lexical", rubric.criteria.lexical_resource],
                      ["Grammar", rubric.criteria.grammatical_accuracy],
                    ].map(([lbl, val]) => (
                      <div key={String(lbl)} className="rounded-lg bg-slate-50 border border-slate-200 p-2 text-center">
                        <p className="text-[10px] font-semibold text-slate-500">{lbl}</p>
                        <p className="text-sm font-bold text-slate-900">{val} / 9</p>
                      </div>
                    ))}
                  </div>
                  <p className="text-slate-700">{rubric.summary}</p>
                  {rubric.improved_rewrite && (
                    <div className="rounded-lg bg-blue-50/70 border border-blue-200 p-2.5 text-slate-700">
                      <strong className="text-[#1D4ED8]">C1+ Tip:</strong> {rubric.improved_rewrite}
                    </div>
                  )}
                </div>
              );
            })()}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Overall Writing Comment (Optional)
            </label>
            <textarea
              rows={2}
              value={g.tutorComment ?? ""}
              onChange={(e) => patchQuestionGrade(q.id, { tutorComment: e.target.value })}
              placeholder="Summarize strengths and next steps..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#1D4ED8] focus:outline-none"
            />
          </div>
        </div>
      );
    }

    // --- Error Correction (Per-row [✓] / [✗] + inline correction) ---
    if (q.type === "error_correction") {
      const pairs = Array.isArray(ans) ? (ans as ErrorCorrectionPair[]) : [];
      const totalSlots = q.errorCount || q.expectedErrors?.length || Math.max(pairs.length, 5);
      const rowCount = Math.max(pairs.length, totalSlots);
      const pairDecisions = g.errorPairDecisions ?? {};

      return (
        <div
          id={`tutor-q-${q.id}`}
          key={q.id}
          className={`rounded-xl border bg-white p-4 space-y-3 ${
            g.reviewed ? "border-indigo-300 ring-1 ring-indigo-100" : "border-slate-200"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-bold text-slate-900">
              Error Correction ({totalSlots} items)
            </span>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {renderReviewedToggle(q.id, Boolean(g.reviewed))}
              {typeof g.manualErrorCorrectCount === "number" && (
                <span className="rounded-md bg-slate-100 px-2 py-1 font-bold text-slate-800">
                  Confirmed: {g.manualErrorCorrectCount} / {totalSlots}
                </span>
              )}
            </div>
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase tracking-wide">
                <tr>
                  <th className="w-10 px-3 py-2 text-left font-semibold">#</th>
                  <th className="px-3 py-2 text-left font-semibold">Student Mistake</th>
                  <th className="px-3 py-2 text-left font-semibold">Student Correction</th>
                  <th className="w-24 px-3 py-2 text-right font-semibold">Mark</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {Array.from({ length: rowCount }, (_, idx) => {
                  const p = pairs[idx] ?? { mistake: "", correction: "" };
                  const dec = pairDecisions[idx];
                  const isCorrectRow = dec?.decision === "correct";
                  const isWrongRow = dec?.decision === "wrong";
                  const rowBg = isCorrectRow
                    ? "bg-emerald-50/50"
                    : isWrongRow
                    ? "bg-rose-50/50"
                    : "bg-white";

                  return (
                    <React.Fragment key={idx}>
                      <tr className={rowBg}>
                        <td className="px-3 py-2 font-semibold text-slate-500">{idx + 1}</td>
                        <td className="px-3 py-2 text-slate-900">
                          {p.mistake || <span className="italic text-slate-400">(blank)</span>}
                        </td>
                        <td className="px-3 py-2 font-medium text-slate-900">
                          {p.correction || <span className="italic text-slate-400">(blank)</span>}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                updateErrorPairDecision(
                                  q.id,
                                  idx,
                                  { decision: isCorrectRow ? null : "correct" },
                                  totalSlots
                                )
                              }
                              title="Mark correct"
                              className={`flex h-7 w-7 items-center justify-center rounded-md border transition-colors ${
                                isCorrectRow
                                  ? "border-emerald-600 bg-emerald-600 text-white"
                                  : "border-slate-200 bg-white text-slate-500 hover:border-emerald-400 hover:bg-emerald-50 hover:text-emerald-700"
                              }`}
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateErrorPairDecision(
                                  q.id,
                                  idx,
                                  { decision: isWrongRow ? null : "wrong" },
                                  totalSlots
                                )
                              }
                              title="Mark wrong"
                              className={`flex h-7 w-7 items-center justify-center rounded-md border transition-colors ${
                                isWrongRow
                                  ? "border-rose-600 bg-rose-600 text-white"
                                  : "border-slate-200 bg-white text-slate-500 hover:border-rose-400 hover:bg-rose-50 hover:text-rose-700"
                              }`}
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                      {isWrongRow && (
                        <tr className="bg-rose-50/30">
                          <td colSpan={4} className="px-3 py-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-[11px] font-semibold text-rose-700 shrink-0">
                                Correction #{idx + 1}:
                              </span>
                              <input
                                type="text"
                                value={dec?.tutorCorrection ?? ""}
                                onChange={(e) =>
                                  updateErrorPairDecision(
                                    q.id,
                                    idx,
                                    { decision: "wrong", tutorCorrection: e.target.value },
                                    totalSlots
                                  )
                                }
                                placeholder="e.g. suit → suits"
                                className="flex-1 min-w-[180px] rounded-md border border-rose-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                              />
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          {showKeyHelper && (q.expectedErrors?.length ?? 0) > 0 && (
            <div className="rounded-lg border border-dashed border-amber-300 bg-amber-50/60 p-3 space-y-1 text-xs">
              <p className="font-bold text-amber-900 flex items-center gap-1.5">
                <KeyRound className="h-3.5 w-3.5" />
                Private Key Helper (Hidden when Key Helper is OFF)
              </p>
              <div className="grid gap-1 sm:grid-cols-2">
                {(q.expectedErrors ?? []).map((e, idx) => (
                  <div key={idx} className="text-slate-700">
                    <span className="text-slate-400 mr-1">{idx + 1}.</span>
                    <span className="line-through text-rose-700">{e.mistake}</span>
                    <span className="mx-1 text-slate-400">→</span>
                    <strong className="text-emerald-800">{e.correction}</strong>
                  </div>
                ))}
              </div>
            </div>
          )}

          <input
            type="text"
            value={g.tutorComment ?? ""}
            onChange={(e) => patchQuestionGrade(q.id, { tutorComment: e.target.value })}
            placeholder="Optional note for this Error Correction task..."
            className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs focus:border-[#1D4ED8] focus:outline-none"
          />
          {renderVocabQuickAction(q.id, hasAudio, g.audioTimestampSec)}
        </div>
      );
    }

    // --- Objective Questions (Screen-Share Safe Neutral Default!) ---
    const studentVal = typeof ans === "string" ? ans : "";
    const isConfirmedCorrect = Boolean(g.reviewed && g.manualOverride === true);
    const isConfirmedWrong = Boolean(g.reviewed && g.manualOverride === false);
    const isNeutral = !isConfirmedCorrect && !isConfirmedWrong;

    const isMcq = q.type === "mcq" && (q.options?.length ?? 0) > 0;
    const isTfng = q.type === "tfng";
    const isMatching = q.type === "matching";
    const isChoiceQuestion = isMcq || isTfng || isMatching;

    const officialKey = (q.correctAnswer ?? "").trim();
    const correctionVal = (g.tutorCorrection ?? "").trim();

    const cardBorder = isConfirmedCorrect
      ? "border-emerald-300 bg-emerald-50/30"
      : isConfirmedWrong
      ? "border-rose-300 bg-rose-50/30"
      : "border-slate-200 bg-white";

    const numBadgeStyle = isConfirmedCorrect
      ? "bg-emerald-600 text-white"
      : isConfirmedWrong
      ? "bg-rose-600 text-white"
      : "bg-slate-100 text-slate-700 border border-slate-200";

    return (
      <div
        id={`tutor-q-${q.id}`}
        key={q.id}
        className={`rounded-xl border p-4 space-y-3 transition-colors ${cardBorder}`}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <span
              className={`mt-0.5 inline-flex h-6 min-w-[2rem] shrink-0 items-center justify-center rounded px-1.5 text-xs font-bold ${numBadgeStyle}`}
            >
              {q.number}
            </span>
            <div className="min-w-0 flex-1 space-y-1.5 text-sm">
              {compactPrompt && (q.type === "fill_blank" || q.type === "short_answer") ? (
                <span className="text-xs font-bold text-slate-600">
                  Answer for Blank ({q.number})
                </span>
              ) : (
                <div
                  className="option-html text-slate-900 font-medium leading-relaxed"
                  dangerouslySetInnerHTML={{
                    __html: sanitizeHtml(q.originalSentence || q.prompt),
                  }}
                />
              )}
              {q.keyword && (
                <span className="inline-block rounded bg-slate-100 border border-slate-200 px-1.5 py-0.5 text-[11px] font-bold text-slate-700">
                  {q.keyword}
                </span>
              )}
              {q.rootWord && (
                <span className="inline-block rounded bg-violet-50 border border-violet-200 px-1.5 py-0.5 text-[11px] font-bold text-violet-800 ml-1">
                  {q.rootWord}
                </span>
              )}
            </div>
          </div>

          {/* Crisp [✓] and [✗] confirmation buttons + Live Focus */}
          <div className="flex items-center gap-1.5 shrink-0">
            {isLiveSync && (
              <button
                type="button"
                onClick={() => {
                  setFocusedQuestionId(q.id);
                  void pushLiveCoReview({ isLive: true, focusedQuestionId: q.id });
                }}
                title="Highlight & scroll student screen to this question"
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-bold transition-colors ${
                  focusedQuestionId === q.id
                    ? "border-blue-500 bg-[#1D4ED8] text-white"
                    : "border-blue-200 bg-blue-50 text-[#1D4ED8] hover:bg-blue-100"
                }`}
              >
                <Radio className="h-3 w-3" />
                Focus
              </button>
            )}
            <button
              type="button"
              onClick={() => toggleBinaryDecision(q.id, true)}
              title={isConfirmedCorrect ? "Reset to neutral" : "Confirm Correct"}
              className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border font-bold transition-colors ${
                isConfirmedCorrect
                  ? "border-emerald-600 bg-emerald-600 text-white shadow-xs"
                  : "border-slate-200 bg-white text-slate-500 hover:border-emerald-400 hover:bg-emerald-50 hover:text-emerald-700"
              }`}
            >
              <Check className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => toggleBinaryDecision(q.id, false)}
              title={isConfirmedWrong ? "Reset to neutral" : "Mark Wrong"}
              className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border font-bold transition-colors ${
                isConfirmedWrong
                  ? "border-rose-600 bg-rose-600 text-white shadow-xs"
                  : "border-slate-200 bg-white text-slate-500 hover:border-rose-400 hover:bg-rose-50 hover:text-rose-700"
              }`}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* MCQ Option Cards — neutral blue for student pick until tutor clicks [✓]/[✗] or another option */}
        {isMcq && (
          <div className="grid gap-2 sm:grid-cols-2">
            {(q.options ?? []).map((opt) => {
              const isStudentPick =
                studentVal.trim().toUpperCase() === opt.label.trim().toUpperCase();
              const isTutorCorrectionPick =
                isConfirmedWrong &&
                correctionVal.toUpperCase() === opt.label.trim().toUpperCase();

              let cardStyle =
                "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50";
              let circleStyle = "border-slate-300 text-slate-600";
              let badge: React.ReactNode = null;

              if (isConfirmedCorrect && isStudentPick) {
                cardStyle = "border-emerald-500 bg-emerald-50 text-emerald-950 ring-1 ring-emerald-500";
                circleStyle = "border-emerald-600 bg-emerald-600 text-white";
                badge = (
                  <span className="ml-auto shrink-0 rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                    ✓ Correct
                  </span>
                );
              } else if (isTutorCorrectionPick) {
                cardStyle = "border-emerald-500 bg-emerald-50 text-emerald-950 ring-1 ring-emerald-500";
                circleStyle = "border-emerald-600 bg-emerald-600 text-white";
                badge = (
                  <span className="ml-auto shrink-0 rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                    ✓ Correction
                  </span>
                );
              } else if (isConfirmedWrong && isStudentPick) {
                cardStyle = "border-rose-400 bg-rose-50 text-rose-950 ring-1 ring-rose-300";
                circleStyle = "border-rose-600 bg-rose-600 text-white";
                badge = (
                  <span className="ml-auto shrink-0 rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                    ✗ Student
                  </span>
                );
              } else if (isNeutral && isStudentPick) {
                cardStyle = "border-[#1D4ED8] bg-blue-50 text-slate-900 ring-1 ring-[#1D4ED8]";
                circleStyle = "border-[#1D4ED8] bg-[#1D4ED8] text-white";
                badge = (
                  <span className="ml-auto shrink-0 rounded bg-[#1D4ED8] px-1.5 py-0.5 text-[10px] font-bold text-white">
                    Student&apos;s Pick
                  </span>
                );
              }

              return (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => handleChoiceOptionClick(q.id, opt.label, studentVal)}
                  className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-left text-sm transition-colors ${cardStyle}`}
                >
                  <span
                    className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-xs font-bold ${circleStyle}`}
                  >
                    {opt.label}
                  </span>
                  <span
                    className="option-html leading-snug flex-1 min-w-0"
                    dangerouslySetInnerHTML={{ __html: sanitizeHtml(opt.text) }}
                  />
                  {badge}
                </button>
              );
            })}
          </div>
        )}

        {/* TFNG pills */}
        {isTfng && (
          <div className="flex flex-wrap gap-2">
            {TFNG_CHOICES[q.tfngMode ?? "tfng"].map((choice) => {
              const isStudentPick =
                studentVal.trim().toLowerCase() === choice.toLowerCase();
              const isTutorCorrectionPick =
                isConfirmedWrong &&
                correctionVal.toLowerCase() === choice.toLowerCase();

              let style = "border-slate-200 bg-white text-slate-700 hover:bg-slate-50";
              if (isConfirmedCorrect && isStudentPick) {
                style = "border-emerald-600 bg-emerald-600 text-white shadow-xs";
              } else if (isTutorCorrectionPick) {
                style = "border-emerald-600 bg-emerald-600 text-white shadow-xs";
              } else if (isConfirmedWrong && isStudentPick) {
                style = "border-rose-500 bg-rose-50 text-rose-800 ring-1 ring-rose-400";
              } else if (isNeutral && isStudentPick) {
                style = "border-[#1D4ED8] bg-blue-50 text-[#1D4ED8] ring-1 ring-[#1D4ED8]";
              }

              return (
                <button
                  key={choice}
                  type="button"
                  onClick={() => handleChoiceOptionClick(q.id, choice, studentVal)}
                  className={`inline-flex items-center gap-1 rounded-lg border px-3.5 py-1.5 text-xs font-semibold transition-colors ${style}`}
                >
                  {(isConfirmedCorrect && isStudentPick) || isTutorCorrectionPick ? "✓ " : ""}
                  {isConfirmedWrong && isStudentPick ? "✗ " : ""}
                  {choice}
                  {isStudentPick ? " (Student)" : ""}
                </button>
              );
            })}
          </div>
        )}

        {/* Matching pills */}
        {isMatching && (
          <div className="flex flex-wrap gap-1.5">
            {(q.options?.length ? q.options : matchingOptions ?? []).map((opt) => {
              const isStudentPick =
                studentVal.trim().toUpperCase() === opt.label.trim().toUpperCase();
              const isTutorCorrectionPick =
                isConfirmedWrong &&
                correctionVal.toUpperCase() === opt.label.trim().toUpperCase();

              let style = "border-slate-200 bg-white text-slate-700 hover:bg-slate-50";
              if (isConfirmedCorrect && isStudentPick) {
                style = "border-emerald-600 bg-emerald-600 text-white";
              } else if (isTutorCorrectionPick) {
                style = "border-emerald-600 bg-emerald-600 text-white";
              } else if (isConfirmedWrong && isStudentPick) {
                style = "border-rose-500 bg-rose-50 text-rose-800 ring-1 ring-rose-400";
              } else if (isNeutral && isStudentPick) {
                style = "border-[#1D4ED8] bg-blue-50 text-[#1D4ED8] ring-1 ring-[#1D4ED8]";
              }

              return (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => handleChoiceOptionClick(q.id, opt.label, studentVal)}
                  title={opt.text}
                  className={`min-w-[2.5rem] rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors ${style}`}
                >
                  {(isConfirmedCorrect && isStudentPick) || isTutorCorrectionPick ? "✓ " : ""}
                  {opt.label}
                  {isStudentPick ? " *" : ""}
                </button>
              );
            })}
          </div>
        )}

        {/* Student Answer Box for text-based questions */}
        {!isChoiceQuestion && (
          <div
            className={`rounded-lg border px-3 py-2 text-xs ${
              isConfirmedCorrect
                ? "border-emerald-200 bg-emerald-50/70"
                : isConfirmedWrong
                ? "border-rose-200 bg-rose-50/70"
                : "border-slate-200 bg-slate-50"
            }`}
          >
            <span className="text-slate-500 block mb-0.5">Student Answer</span>
            <strong
              className={
                isConfirmedCorrect
                  ? "text-emerald-900"
                  : isConfirmedWrong
                  ? "text-rose-800"
                  : "text-slate-900"
              }
            >
              {studentVal || "(blank)"}
            </strong>
          </div>
        )}

        {/* Inline Tutor Correction Row when marked [✗] */}
        {isConfirmedWrong && (
          <div className="rounded-lg border border-rose-200 bg-white px-3 py-2 space-y-1.5">
            <label className="block text-[11px] font-bold text-rose-700">
              Tutor Correction
              {isChoiceQuestion && !correctionVal
                ? " (click the right option above or type below)"
                : ""}
            </label>
            <input
              type="text"
              value={g.tutorCorrection ?? ""}
              onChange={(e) =>
                patchQuestionGrade(q.id, {
                  tutorCorrection: e.target.value,
                  manualOverride: false,
                  reviewed: true,
                })
              }
              placeholder={
                isChoiceQuestion
                  ? "Click an option above or type a correction note..."
                  : "Type the correct answer..."
              }
              className="w-full rounded-md border border-rose-300 px-2.5 py-1.5 text-xs font-semibold text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
            />
          </div>
        )}

        {/* Discreet Private Key Helper (ONLY visible when Key Helper toggle is ON) */}
        {showKeyHelper && officialKey && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-amber-300 bg-amber-50/60 px-3 py-1.5 text-xs">
            <span className="text-amber-900">
              <strong className="mr-1">Private Key:</strong>
              {officialKey}
            </span>
            <button
              type="button"
              onClick={() =>
                patchQuestionGrade(q.id, {
                  tutorCorrection: officialKey,
                  manualOverride: false,
                  reviewed: true,
                })
              }
              className="rounded border border-amber-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
            >
              Copy to correction
            </button>
          </div>
        )}

        <input
          type="text"
          value={g.tutorComment ?? ""}
          onChange={(e) => patchQuestionGrade(q.id, { tutorComment: e.target.value })}
          placeholder="Optional tutor comment / vocab note..."
          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs focus:border-[#1D4ED8] focus:outline-none"
        />
        {renderVocabQuickAction(q.id, hasAudio, g.audioTimestampSec)}
      </div>
    );
  };

  const activeSecMeta = activeSection ? SECTION_CATEGORY_META[activeSection.category] : null;
  const activeSecReviewed = activeSection
    ? activeSection.questions.filter((q) => gradingDraft[q.id]?.reviewed).length
    : 0;
  const activeSecTotal = activeSection?.questions.length ?? 0;
  const allActiveSecReviewed = activeSecTotal > 0 && activeSecReviewed === activeSecTotal;

  const visibleQuestions = activeSection
    ? filterMode === "wrong"
      ? activeSection.questions.filter(isQuestionMarkedWrong)
      : filterMode === "unreviewed"
      ? activeSection.questions.filter((q) => !gradingDraft[q.id]?.reviewed)
      : activeSection.questions
    : [];

  return (
    <div className="space-y-4 pb-20">
      {/* Sticky Header */}
      <div className="sticky top-16 z-20 rounded-xl border border-slate-200 bg-white/95 p-4 shadow-sm backdrop-blur space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <Link
              href={`/tutor/students/${student.id}`}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to {student.full_name}
            </Link>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-bold text-slate-900">{student.full_name}</h1>
              <span className="text-xs font-medium text-slate-500 truncate max-w-[280px]">
                • {assignment.title}
              </span>
              {attempts.length > 1 && (
                <select
                  value={submission.id}
                  onChange={(e) => router.push(`/tutor/submissions/${e.target.value}`)}
                  className="rounded-lg border border-slate-300 bg-white px-2 py-0.5 text-xs font-medium"
                >
                  {attempts.map((a) => (
                    <option key={a.id} value={a.id}>
                      Attempt #{a.attempt_number} ({a.status})
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
              <span className="font-semibold text-slate-800">
                Confirmed: {confirmedSummary.confirmedCorrect} / {confirmedSummary.confirmedTotal} reviewed
              </span>
              {showKeyHelper && liveEvaluation.objectiveTotal > 0 && (
                <span className="rounded bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                  Auto-Key Score: {liveEvaluation.objectiveCorrect}/{liveEvaluation.objectiveTotal} (
                  {liveEvaluation.objectivePercent}%)
                </span>
              )}
              {liveEvaluation.writingMaxScore > 0 && (
                <span>
                  Writing:{" "}
                  <strong className="text-[#1D4ED8]">
                    {liveEvaluation.writingScore !== null &&
                    liveEvaluation.writingScore !== undefined
                      ? `${liveEvaluation.writingScore}/${liveEvaluation.writingMaxScore}`
                      : "Pending"}
                  </strong>
                </span>
              )}
              {/* Live Auto-save status indicator */}
              {saveState === "saving" && (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Saving...
                </span>
              )}
              {saveState === "saved" && (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                  <CheckCircle2 className="h-3 w-3" />
                  All changes saved ✓
                </span>
              )}
              {saveState === "error" && (
                <span className="text-[11px] font-semibold text-rose-700">
                  Save failed — click Save Now
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* 3-way filter */}
            <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5">
              <button
                type="button"
                onClick={() => setFilterMode("all")}
                className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                  filterMode === "all"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                All
              </button>
              <button
                type="button"
                onClick={() => setFilterMode("unreviewed")}
                className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                  filterMode === "unreviewed"
                    ? "bg-indigo-600 text-white shadow-xs"
                    : "text-slate-600 hover:text-indigo-700"
                }`}
              >
                Unreviewed ({unreviewedCount})
              </button>
              <button
                type="button"
                onClick={() => setFilterMode("wrong")}
                className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                  filterMode === "wrong"
                    ? "bg-rose-600 text-white shadow-xs"
                    : "text-slate-600 hover:text-rose-700"
                }`}
              >
                Wrong Only
              </button>
            </div>

            {/* Live Co-Review Sync toggle */}
            <button
              type="button"
              onClick={() => {
                const next = !isLiveSync;
                setIsLiveSync(next);
                void pushLiveCoReview({
                  isLive: next,
                  activeSectionIndex,
                  focusedQuestionId: next ? focusedQuestionId : null,
                });
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition-colors ${
                isLiveSync
                  ? "border-rose-400 bg-rose-600 text-white shadow-xs"
                  : "border-indigo-200 bg-indigo-50 text-indigo-800 hover:bg-indigo-100"
              }`}
              title="Sync section, focused question & reviewed marks to student screen in real time"
            >
              <Radio className={`h-3.5 w-3.5 ${isLiveSync ? "animate-pulse" : ""}`} />
              {isLiveSync ? "LIVE Sync ON" : "Go Live"}
            </button>

            {/* Discreet Key Helper toggle — defaults strictly OFF */}
            <button
              type="button"
              onClick={() => setShowKeyHelper((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                showKeyHelper
                  ? "border-amber-300 bg-amber-50 text-amber-900"
                  : "border-slate-200 bg-slate-50 text-slate-500 hover:text-slate-700"
              }`}
              title="Toggle private answer key hints (keep OFF when screen-sharing)"
            >
              <KeyRound className="h-3.5 w-3.5" />
              Key Helper: {showKeyHelper ? "ON" : "OFF"}
            </button>

            {/* 1-Click Log Today's Lesson */}
            <button
              type="button"
              disabled={loggingLesson || lessonLogged}
              onClick={handleLogTodayLesson}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                lessonLogged
                  ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-emerald-50 hover:border-emerald-300 hover:text-emerald-800"
              }`}
            >
              {loggingLesson ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : lessonLogged ? (
                <Check className="h-3.5 w-3.5" />
              ) : (
                <CalendarPlus className="h-3.5 w-3.5" />
              )}
              {lessonLogged ? "Lesson Logged ✓" : "Log Today's Lesson"}
            </button>

            {/* 1-Click Show Results Toggle */}
            <button
              type="button"
              disabled={togglingResults}
              onClick={handleToggleResults}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                assignment.show_results
                  ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                  : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
              }`}
            >
              {assignment.show_results ? (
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

            <button
              type="button"
              onClick={() => void handleOpenPrintModal()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Printer className="h-3.5 w-3.5" />
              Export PDF
            </button>

            <button
              type="button"
              disabled={saveState === "saving"}
              onClick={handleManualSave}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
            >
              {saveState === "saving" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              Save Now
            </button>
          </div>
        </div>

        {/* Review Progress Bar Row */}
        {reviewProgress.totalCount > 0 && (
          <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-2.5">
            <span className="text-xs font-semibold text-slate-700 shrink-0">
              Review Progress:{" "}
              <span
                className={
                  reviewProgress.percent === 100 ? "text-emerald-700" : "text-indigo-700"
                }
              >
                {reviewProgress.reviewedCount} / {reviewProgress.totalCount} (
                {reviewProgress.percent}%)
              </span>
            </span>
            <div className="h-2 flex-1 min-w-[140px] overflow-hidden rounded-full bg-slate-200">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  reviewProgress.percent === 100 ? "bg-emerald-500" : "bg-indigo-600"
                }`}
                style={{ width: `${reviewProgress.percent}%` }}
              />
            </div>
            {unreviewedCount > 0 ? (
              <button
                type="button"
                onClick={jumpToNextUnreviewed}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 border border-indigo-200 px-2.5 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 shrink-0"
              >
                <FastForward className="h-3.5 w-3.5" />
                Resume Unreviewed
              </button>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-xs font-semibold text-emerald-700 shrink-0">
                <CheckCircle2 className="h-3.5 w-3.5" />
                All Reviewed
              </span>
            )}
          </div>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      {lessonLogError && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
          {lessonLogError}
        </div>
      )}

      {/* Integrity Violation Log */}
      {submission.violation_count > 0 || (submission.violations?.length ?? 0) > 0 ? (
        <section className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 space-y-2">
          <h2 className="flex items-center gap-2 text-sm font-bold text-amber-900">
            <AlertTriangle className="h-4 w-4 text-amber-600" />
            Exam Integrity Log ({submission.violation_count} major warning(s))
          </h2>
          {submission.auto_submitted_reason && (
            <p className="text-xs font-semibold text-rose-700">
              Auto-submitted: {submission.auto_submitted_reason}
            </p>
          )}
          <div className="max-h-40 overflow-y-auto space-y-1 text-xs text-amber-900">
            {(submission.violations ?? []).map((v, idx) => (
              <div key={idx} className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-amber-700">
                  {new Date(v.timestamp).toLocaleTimeString()}
                </span>
                <span className="font-semibold uppercase">[{v.type.replace(/_/g, " ")}]</span>
                <span>{v.detail}</span>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* Section Tabs Bar (renders 1 section at a time for fast live teaching) */}
      {sections.length > 0 && (
        <div className="overflow-x-auto pb-1">
          <div className="inline-flex min-w-full gap-1.5 rounded-xl border border-slate-200 bg-white p-1.5">
            {sections.map((sec, idx) => {
              const secRev = sec.questions.filter((q) => gradingDraft[q.id]?.reviewed).length;
              const secTot = sec.questions.length;
              const isDone = secTot > 0 && secRev === secTot;
              const isActive = idx === safeSectionIdx;

              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => setActiveSectionIndex(idx)}
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    isActive
                      ? "bg-[#1D4ED8] text-white shadow-xs"
                      : isDone
                      ? "bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                      : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  <span>
                    {idx + 1}. {sec.title}
                  </span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                      isActive
                        ? "bg-white/20 text-white"
                        : isDone
                        ? "bg-emerald-200/80 text-emerald-900"
                        : "bg-slate-200 text-slate-700"
                    }`}
                  >
                    {secRev}/{secTot}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Active Section ONLY */}
      {activeSection && activeSecMeta && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`rounded-md border px-2 py-0.5 text-xs font-semibold ${activeSecMeta.badgeClass}`}
              >
                {activeSecMeta.shortLabel}
              </span>
              <h2 className="text-base font-bold text-slate-900">{activeSection.title}</h2>
              <span
                className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                  allActiveSecReviewed
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : "border-indigo-200 bg-indigo-50 text-indigo-700"
                }`}
              >
                {activeSecReviewed}/{activeSecTotal} reviewed
              </span>
            </div>

            <button
              type="button"
              onClick={() =>
                toggleSectionReviewed(activeSection.questions, !allActiveSecReviewed)
              }
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
                allActiveSecReviewed
                  ? "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  : "border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100"
              }`}
            >
              {allActiveSecReviewed ? (
                <>
                  <Square className="h-3.5 w-3.5" />
                  Unmark Section
                </>
              ) : (
                <>
                  <CheckSquare className="h-3.5 w-3.5" />
                  Mark Section Reviewed
                </>
              )}
            </button>
          </div>

          {activeSection.audioUrl && (
            <AudioPlayer
              src={activeSection.audioUrl}
              label={activeSection.title}
              seekRequest={audioSeekRequest}
              onTimeChange={(sec) => {
                audioCurrentTimeRef.current = sec;
              }}
              bookmarks={activeSection.questions
                .map((q) => {
                  const t = gradingDraft[q.id]?.audioTimestampSec;
                  if (typeof t !== "number") return null;
                  return { id: q.id, label: `Q${q.number}`, time: t };
                })
                .filter((b): b is AudioBookmark => b !== null)
                .sort((a, b) => a.time - b.time)}
            />
          )}

          {visibleQuestions.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
              No questions in this section match the current filter ({filterMode}).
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
                {activeSection.matchingOptions && activeSection.matchingOptions.length > 0 && (
                  <div className="rounded-lg border border-sky-200 bg-sky-50/50 p-3 text-xs space-y-1">
                    {activeSection.matchingOptions.map((opt) => (
                      <p key={opt.label}>
                        <strong className="text-sky-900 mr-1">{opt.label}.</strong>
                        {opt.text}
                      </p>
                    ))}
                  </div>
                )}
                {visibleQuestions.map((q) =>
                  renderQuestionCard(
                    q,
                    activeSection.matchingOptions,
                    Boolean(activeSection.audioUrl),
                    splitView.synthesizedFromPrompts
                  )
                )}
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
                    highlights={tutorHighlights[activeSection.id] ?? []}
                    onHighlightsChange={(next) =>
                      updateSectionHighlights(activeSection.id, next)
                    }
                  />
                }
                right={<div className="p-4">{questionsBody}</div>}
              />
            ) : (
              questionsBody
            );
          })()}

          {/* Bottom Prev / Next Section Navigation */}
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
        studentName={student.full_name}
        answers={submission.answers ?? {}}
        grading={gradingDraft}
        showResults={true}
        vocabulary={sessionVocabForPrint}
        objectiveSummary={
          liveEvaluation.objectiveTotal > 0
            ? {
                correct: confirmedSummary.confirmedCorrect,
                total: confirmedSummary.confirmedTotal,
              }
            : null
        }
        writingSummary={
          liveEvaluation.writingMaxScore > 0
            ? {
                score: liveEvaluation.writingScore,
                max: liveEvaluation.writingMaxScore,
              }
            : null
        }
      />
    </div>
  );
}
