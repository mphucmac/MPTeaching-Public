"use client";

import React, { useMemo, useState } from "react";
import {
  CheckCircle2,
  Eye,
  MessageSquare,
  RotateCcw,
  XCircle,
} from "lucide-react";
import { gradeObjectiveText } from "@/lib/grading";
import { sanitizeHtml } from "@/lib/sanitize";
import {
  ErrorCorrectionPair,
  MistakeItem,
  SECTION_CATEGORY_META,
  SectionCategory,
} from "@/types/exam";

interface MistakeBankPracticeProps {
  mistakes: MistakeItem[];
}

const TFNG_CHOICES: Record<"tf" | "tfng" | "ynng", string[]> = {
  tf: ["True", "False"],
  tfng: ["True", "False", "Not Given"],
  ynng: ["Yes", "No", "Not Given"],
};

export default function MistakeBankPractice({ mistakes }: MistakeBankPracticeProps) {
  const [mode, setMode] = useState<"test" | "review">("test");
  const [selectedAssignment, setSelectedAssignment] = useState("all");
  const [selectedCategory, setSelectedCategory] = useState<SectionCategory | "all">("all");

  // Local self-test attempt state keyed by MistakeItem.id
  const [retryInputs, setRetryInputs] = useState<Record<string, string>>({});
  const [checkedState, setCheckedState] = useState<
    Record<string, "correct" | "wrong" | "revealed">
  >({});

  const assignmentOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of mistakes) map.set(m.assignmentId, m.assignmentTitle);
    return Array.from(map.entries()).map(([id, title]) => ({ id, title }));
  }, [mistakes]);

  const categories = useMemo(() => {
    return Array.from(new Set(mistakes.map((m) => m.category)));
  }, [mistakes]);

  const filtered = useMemo(() => {
    return mistakes.filter((m) => {
      if (selectedAssignment !== "all" && m.assignmentId !== selectedAssignment) return false;
      if (selectedCategory !== "all" && m.category !== selectedCategory) return false;
      return true;
    });
  }, [mistakes, selectedAssignment, selectedCategory]);

  const retriedCorrect = Object.values(checkedState).filter((s) => s === "correct").length;
  const retriedTotal = Object.values(checkedState).filter(
    (s) => s === "correct" || s === "wrong"
  ).length;

  const getExpectedDisplay = (m: MistakeItem): string => {
    const tc = m.grade.tutorCorrection?.trim();
    const key = m.question.correctAnswer?.trim();
    return tc || key || "";
  };

  const handleCheck = (m: MistakeItem) => {
    const guess = (retryInputs[m.id] ?? "").trim();
    if (!guess) return;
    const tc = m.grade.tutorCorrection?.trim();
    const key = m.question.correctAnswer?.trim();
    const isOk =
      (tc ? gradeObjectiveText(guess, tc) : false) ||
      (key ? gradeObjectiveText(guess, key) : false);
    setCheckedState((prev) => ({
      ...prev,
      [m.id]: isOk ? "correct" : "wrong",
    }));
  };

  const handleResetTest = () => {
    setRetryInputs({});
    setCheckedState({});
  };

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setMode("test")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-semibold ${
                mode === "test"
                  ? "bg-[#1D4ED8] text-white shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Self-Test Mode
            </button>
            <button
              type="button"
              onClick={() => setMode("review")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-semibold ${
                mode === "review"
                  ? "bg-slate-900 text-white shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Eye className="h-3.5 w-3.5" />
              Review Mode
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            {mode === "test" && retriedTotal > 0 && (
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 font-bold text-emerald-800">
                Retried &amp; Correct: {retriedCorrect} / {retriedTotal}
              </span>
            )}
            {mode === "test" && Object.keys(checkedState).length > 0 && (
              <button
                type="button"
                onClick={handleResetTest}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-600 hover:bg-slate-50"
              >
                Reset
              </button>
            )}
            <select
              value={selectedAssignment}
              onChange={(e) => setSelectedAssignment(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium"
            >
              <option value="all">All Sessions ({mistakes.length})</option>
              {assignmentOptions.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.title}
                </option>
              ))}
            </select>
          </div>
        </div>

        {categories.length > 1 && (
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedCategory("all")}
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                selectedCategory === "all"
                  ? "border-slate-900 bg-slate-900 text-white"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              All Skills
            </button>
            {categories.map((cat) => {
              const meta = SECTION_CATEGORY_META[cat];
              const active = selectedCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                    active
                      ? "border-[#1D4ED8] bg-[#1D4ED8] text-white"
                      : `${meta?.badgeClass ?? "bg-slate-50 text-slate-600 border-slate-200"} hover:opacity-80`
                  }`}
                >
                  {meta?.shortLabel ?? cat}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Mistake Cards */}
      {filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
          No mistakes match the selected filter.
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((m) => {
            const meta = SECTION_CATEGORY_META[m.category];
            const q = m.question;
            const status = checkedState[m.id];
            const expectedDisplay = getExpectedDisplay(m);
            const guess = retryInputs[m.id] ?? "";
            const isMcq = q.type === "mcq" && (q.options?.length ?? 0) > 0;
            const isTfng = q.type === "tfng";
            const isMatching = q.type === "matching";
            const isChoice = isMcq || isTfng || isMatching;

            return (
              <div
                key={m.id}
                className={`rounded-xl border bg-white p-4 space-y-3 ${
                  mode === "test" && status === "correct"
                    ? "border-emerald-300 bg-emerald-50/20"
                    : mode === "test" && status === "wrong"
                    ? "border-rose-300 bg-rose-50/20"
                    : "border-slate-200"
                }`}
              >
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span
                    className={`rounded border px-2 py-0.5 font-semibold ${
                      meta?.badgeClass ?? "bg-slate-50 text-slate-600"
                    }`}
                  >
                    {meta?.shortLabel ?? m.category}
                  </span>
                  <span className="font-semibold text-slate-700">{m.assignmentTitle}</span>
                  <span className="text-slate-400">• {m.sectionTitle}</span>
                  <span className="ml-auto rounded bg-slate-100 px-1.5 py-0.5 font-bold text-slate-600">
                    Q{q.number}
                  </span>
                </div>

                {/* Question Prompt */}
                <div className="text-sm font-medium text-slate-900 leading-relaxed">
                  <div
                    className="option-html"
                    dangerouslySetInnerHTML={{
                      __html: sanitizeHtml(q.originalSentence || q.prompt),
                    }}
                  />
                  {q.keyword && (
                    <span className="mt-1 inline-block rounded bg-rose-50 border border-rose-200 px-1.5 py-0.5 text-[11px] font-bold text-rose-800">
                      {q.keyword}
                    </span>
                  )}
                  {q.rootWord && (
                    <span className="mt-1 inline-block rounded bg-violet-50 border border-violet-200 px-1.5 py-0.5 text-[11px] font-bold text-violet-800">
                      {q.rootWord}
                    </span>
                  )}
                </div>

                {/* Error Correction display (always shows pairs cleanly) */}
                {q.type === "error_correction" ? (
                  <div className="space-y-2 text-xs">
                    {mode === "review" || status === "revealed" ? (
                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1.5">
                        {(Array.isArray(m.studentAnswer)
                          ? (m.studentAnswer as ErrorCorrectionPair[])
                          : []
                        ).map((p, idx) => {
                          const dec = m.grade.errorPairDecisions?.[idx];
                          if (dec?.decision !== "wrong" && mode === "review" && !p.mistake && !p.correction) {
                            return null;
                          }
                          return (
                            <div key={idx} className="space-y-0.5">
                              <p className={dec?.decision === "wrong" ? "text-rose-700" : "text-slate-700"}>
                                #{idx + 1}: {p.mistake || "(blank)"} → {p.correction || "(blank)"}
                              </p>
                              {dec?.tutorCorrection && (
                                <p className="pl-4 font-semibold text-emerald-700">
                                  ✓ Correction: {dec.tutorCorrection}
                                </p>
                              )}
                            </div>
                          );
                        })}
                        {(q.expectedErrors ?? []).length > 0 && (
                          <div className="pt-2 border-t border-slate-200 space-y-1">
                            <p className="font-bold text-emerald-800">Answer Key:</p>
                            {(q.expectedErrors ?? []).map((e, idx) => (
                              <p key={idx} className="text-emerald-900">
                                <span className="line-through text-rose-600">{e.mistake}</span> →{" "}
                                <strong>{e.correction}</strong>
                              </p>
                            ))}
                          </div>
                        )}
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          setCheckedState((prev) => ({ ...prev, [m.id]: "revealed" }))
                        }
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Reveal Corrections
                      </button>
                    )}
                  </div>
                ) : mode === "review" ? (
                  /* --- REVIEW MODE --- */
                  <div className="space-y-2 text-xs">
                    {isMcq && (
                      <div className="grid gap-1.5 sm:grid-cols-2">
                        {(q.options ?? []).map((opt) => (
                          <div
                            key={opt.label}
                            className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-slate-700"
                          >
                            <strong className="mr-1">{opt.label}.</strong>
                            <span
                              className="option-html"
                              dangerouslySetInnerHTML={{ __html: sanitizeHtml(opt.text) }}
                            />
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="grid gap-2 sm:grid-cols-2">
                      <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-800">
                        <span className="block text-[10px] font-bold uppercase text-rose-600">
                          Your Previous Answer
                        </span>
                        <strong>
                          {typeof m.studentAnswer === "string" && m.studentAnswer
                            ? m.studentAnswer
                            : "(blank)"}
                        </strong>
                      </div>
                      <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-900">
                        <span className="block text-[10px] font-bold uppercase text-emerald-700">
                          Correct Answer
                        </span>
                        <strong>{expectedDisplay || "(see tutor note)"}</strong>
                      </div>
                    </div>
                  </div>
                ) : (
                  /* --- SELF-TEST MODE --- */
                  <div className="space-y-2.5">
                    {isMcq && (
                      <div className="grid gap-2 sm:grid-cols-2">
                        {(q.options ?? []).map((opt) => {
                          const picked =
                            guess.trim().toUpperCase() === opt.label.trim().toUpperCase();
                          return (
                            <button
                              key={opt.label}
                              type="button"
                              onClick={() =>
                                setRetryInputs((prev) => ({ ...prev, [m.id]: opt.label }))
                              }
                              className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
                                picked
                                  ? "border-[#1D4ED8] bg-blue-50 text-slate-900 ring-1 ring-[#1D4ED8]"
                                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                              }`}
                            >
                              <strong className="shrink-0">{opt.label}.</strong>
                              <span
                                className="option-html"
                                dangerouslySetInnerHTML={{ __html: sanitizeHtml(opt.text) }}
                              />
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {isTfng && (
                      <div className="flex flex-wrap gap-2">
                        {TFNG_CHOICES[q.tfngMode ?? "tfng"].map((choice) => {
                          const picked =
                            guess.trim().toLowerCase() === choice.toLowerCase();
                          return (
                            <button
                              key={choice}
                              type="button"
                              onClick={() =>
                                setRetryInputs((prev) => ({ ...prev, [m.id]: choice }))
                              }
                              className={`rounded-lg border px-3.5 py-1.5 text-xs font-semibold ${
                                picked
                                  ? "border-[#1D4ED8] bg-[#1D4ED8] text-white"
                                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                              }`}
                            >
                              {choice}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {isMatching && (
                      <div className="flex flex-wrap gap-1.5">
                        {(q.options?.length ? q.options : m.matchingOptions ?? []).map((opt) => {
                          const picked =
                            guess.trim().toUpperCase() === opt.label.trim().toUpperCase();
                          return (
                            <button
                              key={opt.label}
                              type="button"
                              title={opt.text}
                              onClick={() =>
                                setRetryInputs((prev) => ({ ...prev, [m.id]: opt.label }))
                              }
                              className={`min-w-[2.5rem] rounded-lg border px-3 py-1.5 text-xs font-bold ${
                                picked
                                  ? "border-[#1D4ED8] bg-[#1D4ED8] text-white"
                                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {!isChoice && (
                      <input
                        type="text"
                        value={guess}
                        onChange={(e) =>
                          setRetryInputs((prev) => ({ ...prev, [m.id]: e.target.value }))
                        }
                        onKeyDown={(e) => {
                          if (e.key === "Enter") handleCheck(m);
                        }}
                        placeholder="Type your retry answer..."
                        className="w-full max-w-md rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-[#1D4ED8] focus:outline-none"
                      />
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      {expectedDisplay && (
                        <button
                          type="button"
                          onClick={() => handleCheck(m)}
                          disabled={!guess.trim()}
                          className="rounded-lg bg-[#1D4ED8] px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
                        >
                          Check Answer
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setCheckedState((prev) => ({ ...prev, [m.id]: "revealed" }))
                        }
                        className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Reveal Answer
                      </button>
                    </div>

                    {status && (
                      <div
                        className={`rounded-lg border px-3 py-2 text-xs space-y-1 ${
                          status === "correct"
                            ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                            : status === "wrong"
                            ? "border-rose-200 bg-rose-50 text-rose-900"
                            : "border-slate-200 bg-slate-50 text-slate-800"
                        }`}
                      >
                        <div className="flex items-center gap-1.5 font-bold">
                          {status === "correct" ? (
                            <>
                              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                              Correct! Great improvement.
                            </>
                          ) : status === "wrong" ? (
                            <>
                              <XCircle className="h-4 w-4 text-rose-600" />
                              Not quite yet — try again or review the correction:
                            </>
                          ) : (
                            <>Answer Revealed:</>
                          )}
                        </div>
                        {expectedDisplay && (
                          <p>
                            <strong>Correct Answer:</strong>{" "}
                            <span className="font-semibold text-emerald-800">
                              {expectedDisplay}
                            </span>
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Tutor Comment (visible in review mode OR after checking/revealing) */}
                {(mode === "review" || Boolean(status)) && m.grade.tutorComment && (
                  <p className="flex items-start gap-1.5 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs text-blue-900">
                    <MessageSquare className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                    <span>{m.grade.tutorComment}</span>
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
