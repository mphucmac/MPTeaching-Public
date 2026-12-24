"use client";

import React, { useState } from "react";
import { CheckCircle2, ChevronDown, ChevronUp, MessageSquare, XCircle } from "lucide-react";
import { gradeObjectiveText } from "@/lib/grading";
import { sanitizeHtml } from "@/lib/sanitize";
import {
  AnswerValue,
  countWords,
  ErrorCorrectionPair,
  ExamOption,
  ExamQuestion,
  QuestionGrade,
  WritingAnswer,
} from "@/types/exam";
import WritingInlineGrader from "./WritingInlineGrader";

interface QuestionRendererProps {
  question: ExamQuestion;
  value: AnswerValue | undefined;
  onChange?: (value: AnswerValue) => void;
  matchingOptions?: ExamOption[];
  mode: "doing" | "review";
  showResults?: boolean;
  grade?: QuestionGrade;
  compactPrompt?: boolean;
}

const TFNG_CHOICES: Record<"tf" | "tfng" | "ynng", string[]> = {
  tf: ["True", "False"],
  tfng: ["True", "False", "Not Given"],
  ynng: ["Yes", "No", "Not Given"],
};

export default function QuestionRenderer({
  question,
  value,
  onChange,
  matchingOptions = [],
  mode,
  showResults = false,
  grade,
  compactPrompt = false,
}: QuestionRendererProps) {
  const isReadOnly = mode === "review" || !onChange;
  const revealFeedback = mode === "review" && showResults && Boolean(grade);
  const [showOutline, setShowOutline] = useState(false);

  const badgeTone = revealFeedback
    ? question.type === "paragraph_writing"
      ? "bg-blue-50 text-blue-700 border-blue-200"
      : question.type === "error_correction"
      ? (grade?.correctCount ?? 0) === (grade?.totalCount ?? 0)
        ? "bg-emerald-50 text-emerald-700 border-emerald-200"
        : "bg-amber-50 text-amber-800 border-amber-200"
      : grade?.isCorrect
      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
      : "bg-rose-50 text-rose-700 border-rose-200"
    : "bg-slate-100 text-slate-700 border-slate-200";

  const renderFeedbackBanner = () => {
    if (!revealFeedback) return null;
    if (question.type === "paragraph_writing") {
      return (
        <div className="mt-3 rounded-lg border border-blue-200 bg-blue-50/70 px-3.5 py-2.5 text-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-blue-900">Writing Score</span>
            <span className="font-bold text-[#1D4ED8]">
              {grade?.writingScore !== null && grade?.writingScore !== undefined
                ? `${grade.writingScore} / ${grade.writingMaxScore ?? question.maxScore ?? 10}`
                : "Pending Tutor Review"}
            </span>
          </div>
          {grade?.tutorComment && (
            <p className="mt-1.5 text-slate-700 whitespace-pre-wrap">{grade.tutorComment}</p>
          )}
          {question.sampleAnswer && (
            <details className="mt-2">
              <summary className="cursor-pointer text-xs font-semibold text-[#1D4ED8]">
                View Sample Answer
              </summary>
              <p className="mt-1.5 text-xs text-slate-700 whitespace-pre-wrap font-serif leading-relaxed">
                {question.sampleAnswer}
              </p>
            </details>
          )}
        </div>
      );
    }

    if (question.type === "error_correction") {
      return (
        <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-3 text-sm space-y-2">
          <div className="flex items-center justify-between font-semibold text-slate-800">
            <span>Error Correction Score</span>
            <span>
              {grade?.correctCount ?? 0} / {grade?.totalCount ?? question.expectedErrors?.length ?? 0}
            </span>
          </div>
          {question.expectedErrors && question.expectedErrors.length > 0 && (
            <div className="pt-1">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5">
                Accepted Answer Key
              </p>
              <div className="grid gap-1 sm:grid-cols-2">
                {question.expectedErrors.map((err, idx) => (
                  <div
                    key={idx}
                    className="rounded-md border border-emerald-200 bg-emerald-50/70 px-2.5 py-1.5 text-xs text-emerald-900"
                  >
                    {err.lineNumber ? <span className="font-semibold mr-1">L{err.lineNumber}:</span> : null}
                    <span className="line-through text-rose-700">{err.mistake}</span>
                    <span className="mx-1.5 text-slate-400">→</span>
                    <span className="font-semibold text-emerald-800">{err.correction}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
          {question.explanation && (
            <p className="text-xs text-slate-700 border-t border-slate-200 pt-2 whitespace-pre-wrap">
              <strong>Note:</strong> {question.explanation}
            </p>
          )}
          {grade?.tutorComment && (
            <p className="flex items-start gap-1.5 text-xs text-blue-800 bg-blue-50 border border-blue-200 rounded-md px-2.5 py-1.5">
              <MessageSquare className="h-3.5 w-3.5 mt-0.5 shrink-0" />
              <span>{grade.tutorComment}</span>
            </p>
          )}
        </div>
      );
    }

    return (
      <div
        className={`mt-3 rounded-lg border px-3.5 py-2.5 text-sm space-y-1.5 ${
          grade?.isCorrect
            ? "border-emerald-200 bg-emerald-50/70 text-emerald-900"
            : "border-rose-200 bg-rose-50/70 text-rose-900"
        }`}
      >
        <div className="flex items-center gap-2 font-semibold">
          {grade?.isCorrect ? (
            <>
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              Correct
            </>
          ) : (
            <>
              <XCircle className="h-4 w-4 text-rose-600" />
              Incorrect
            </>
          )}
        </div>
        {!grade?.isCorrect && grade?.tutorCorrection?.trim() && (
          <p className="text-xs text-slate-800">
            <strong>Tutor&apos;s Correction:</strong>{" "}
            <span className="font-semibold text-emerald-800">{grade.tutorCorrection}</span>
          </p>
        )}
        {!grade?.isCorrect &&
          question.correctAnswer?.trim() &&
          question.correctAnswer.trim() !== grade?.tutorCorrection?.trim() && (
            <p className="text-xs text-slate-800">
              <strong>Answer Key:</strong>{" "}
              <span className="font-semibold text-emerald-800">{question.correctAnswer}</span>
            </p>
          )}
        {question.explanation && (
          <p className="text-xs text-slate-700 whitespace-pre-wrap">
            <strong>Explanation:</strong> {question.explanation}
          </p>
        )}
        {grade?.tutorComment && (
          <p className="flex items-start gap-1.5 text-xs text-blue-800 bg-white/80 border border-blue-200 rounded-md px-2.5 py-1.5">
            <MessageSquare className="h-3.5 w-3.5 mt-0.5 shrink-0" />
            <span>{grade.tutorComment}</span>
          </p>
        )}
      </div>
    );
  };

  // --- Render Error Correction (Dedicated 2-column table) ---
  if (question.type === "error_correction") {
    const count = question.errorCount || question.expectedErrors?.length || 5;
    const rawPairs = Array.isArray(value) ? value : [];
    const pairs: ErrorCorrectionPair[] = Array.from({ length: count }, (_, i) => ({
      lineNumber: rawPairs[i]?.lineNumber ?? "",
      mistake: rawPairs[i]?.mistake ?? "",
      correction: rawPairs[i]?.correction ?? "",
    }));

    const updatePair = (idx: number, field: keyof ErrorCorrectionPair, val: string) => {
      if (!onChange) return;
      const next = pairs.map((p, i) => (i === idx ? { ...p, [field]: val } : p));
      onChange(next);
    };

    return (
      <div id={`q-${question.id}`} className="rounded-xl border border-slate-200 bg-white p-4">
        {question.prompt && (
          <div
            className="option-html text-sm font-medium text-slate-800 mb-3"
            dangerouslySetInnerHTML={{ __html: sanitizeHtml(question.prompt) }}
          />
        )}

        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-600">
              <tr>
                <th className="w-10 px-3 py-2.5 text-left font-semibold">#</th>
                {question.requireLineNumber && (
                  <th className="w-20 px-3 py-2.5 text-left font-semibold">Line</th>
                )}
                <th className="px-3 py-2.5 text-left font-semibold">Error (Wrong Word / Phrase)</th>
                <th className="px-3 py-2.5 text-left font-semibold">Correction</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {question.exampleError && (question.exampleError.mistake || question.exampleError.correction) && (
                <tr className="bg-slate-50/70 text-slate-500">
                  <td className="px-3 py-2 font-semibold">{question.exampleError.lineNumber || "0"}</td>
                  {question.requireLineNumber && (
                    <td className="px-3 py-2 italic">{question.exampleError.lineNumber || "-"}</td>
                  )}
                  <td className="px-3 py-2 line-through italic">{question.exampleError.mistake}</td>
                  <td className="px-3 py-2 font-medium text-slate-700 italic">
                    {question.exampleError.correction}
                    <span className="ml-2 text-[11px] not-italic text-slate-400">(example)</span>
                  </td>
                </tr>
              )}

              {pairs.map((pair, idx) => {
                const pairRes = revealFeedback
                  ? grade?.pairResults?.find((r) => r.index === idx)
                  : undefined;
                const rowClass = pairRes
                  ? pairRes.isCorrect
                    ? "bg-emerald-50/50"
                    : "bg-rose-50/50"
                  : "bg-white";

                const pairTutorCorrection = revealFeedback
                  ? grade?.errorPairDecisions?.[idx]?.tutorCorrection?.trim()
                  : "";

                return (
                  <React.Fragment key={idx}>
                    <tr className={rowClass}>
                      <td className="px-3 py-2 font-semibold text-slate-600">
                        <span className="inline-flex items-center gap-1">
                          {idx + 1}
                          {pairRes &&
                            (pairRes.isCorrect ? (
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                            ) : (
                              <XCircle className="h-3.5 w-3.5 text-rose-500" />
                            ))}
                        </span>
                      </td>
                      {question.requireLineNumber && (
                        <td className="px-2 py-1.5">
                          <input
                            type="text"
                            disabled={isReadOnly}
                            value={pair.lineNumber ?? ""}
                            onChange={(e) => updatePair(idx, "lineNumber", e.target.value)}
                            placeholder="Line"
                            className="w-16 rounded-md border border-slate-300 px-2 py-1.5 text-sm focus:border-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-blue-100 disabled:bg-slate-50"
                          />
                        </td>
                      )}
                      <td className="px-2 py-1.5">
                        <input
                          type="text"
                          disabled={isReadOnly}
                          value={pair.mistake}
                          onChange={(e) => updatePair(idx, "mistake", e.target.value)}
                          placeholder="e.g. suit"
                          className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm focus:border-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-blue-100 disabled:bg-slate-50"
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          type="text"
                          disabled={isReadOnly}
                          value={pair.correction}
                          onChange={(e) => updatePair(idx, "correction", e.target.value)}
                          placeholder="e.g. suits"
                          className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm focus:border-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-blue-100 disabled:bg-slate-50"
                        />
                      </td>
                    </tr>
                    {pairTutorCorrection && (
                      <tr className="bg-emerald-50/60">
                        <td
                          colSpan={question.requireLineNumber ? 4 : 3}
                          className="px-3 py-1.5 text-xs font-semibold text-emerald-800"
                        >
                          → Tutor&apos;s Correction: {pairTutorCorrection}
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>

        <p className="mt-2 text-xs text-slate-500">
          Order does not matter — each correct (Error → Correction) pair earns credit.
        </p>

        {renderFeedbackBanner()}
      </div>
    );
  }

  // --- Render Paragraph / Essay Writing ---
  if (question.type === "paragraph_writing") {
    const writingVal: WritingAnswer =
      value && typeof value === "object" && !Array.isArray(value)
        ? (value as WritingAnswer)
        : { outline: "", text: typeof value === "string" ? value : "" };

    const words = countWords(writingVal.text);
    const minW = question.minWords ?? 0;
    const maxW = question.maxWords ?? 0;
    const inRange =
      (minW === 0 || words >= minW) && (maxW === 0 || words <= maxW);

    return (
      <div id={`q-${question.id}`} className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className={`inline-flex items-center rounded-md border px-2.5 py-0.5 text-xs font-bold ${badgeTone}`}>
              Q{question.number}
            </span>
            <span className="text-xs font-semibold uppercase tracking-wide text-fuchsia-700 bg-fuchsia-50 border border-fuchsia-200 rounded-md px-2 py-0.5">
              Paragraph Writing
            </span>
          </div>
          <div className="flex items-center gap-2 text-xs">
            {(minW > 0 || maxW > 0) && (
              <span className="rounded-md bg-slate-100 px-2 py-1 font-medium text-slate-700">
                Target: {minW > 0 && maxW > 0 ? `${minW}–${maxW} words` : minW > 0 ? `Min ${minW} words` : `Max ${maxW} words`}
              </span>
            )}
            <span className="rounded-md bg-blue-50 px-2 py-1 font-semibold text-[#1D4ED8]">
              Max Score: {question.maxScore ?? 10}
            </span>
          </div>
        </div>

        <div
          className="passage-prose rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-[15px]"
          dangerouslySetInnerHTML={{ __html: sanitizeHtml(question.prompt) }}
        />

        {/* Optional Outline Scratchpad */}
        {!isReadOnly && (
          <div className="rounded-lg border border-slate-200 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowOutline((v) => !v)}
              className="flex w-full items-center justify-between bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <span>Quick Outline / Planning Notes (Optional, not graded)</span>
              {showOutline ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>
            {showOutline && (
              <textarea
                rows={3}
                value={writingVal.outline ?? ""}
                onChange={(e) =>
                  onChange?.({ ...writingVal, outline: e.target.value })
                }
                placeholder="- Main viewpoint&#10;- Reason 1 + example&#10;- Reason 2 + example"
                className="w-full border-t border-slate-200 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-inset focus:ring-blue-100"
              />
            )}
          </div>
        )}

        {/* Writing area OR inline-annotated review view */}
        {mode === "review" && showResults && (grade?.inlineComments?.length ?? 0) > 0 ? (
          <div>
            <div className="mb-2 flex items-center justify-between text-xs text-slate-500">
              <span>Your submission with tutor inline feedback</span>
              <span className="font-semibold text-slate-700">{words} words</span>
            </div>
            <WritingInlineGrader
              text={writingVal.text}
              comments={grade?.inlineComments ?? []}
              readOnly
            />
          </div>
        ) : (
          <div>
            <textarea
              rows={10}
              disabled={isReadOnly}
              spellCheck={false}
              value={writingVal.text}
              onChange={(e) =>
                onChange?.({ ...writingVal, text: e.target.value })
              }
              placeholder="Write your paragraph here..."
              className="w-full rounded-lg border border-slate-300 px-4 py-3 font-serif text-[15.5px] leading-relaxed text-slate-900 focus:border-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-blue-100 disabled:bg-slate-50"
            />
            <div className="mt-1.5 flex items-center justify-between text-xs">
              <span className="text-slate-500">
                Draft auto-saves continuously while you type.
              </span>
              <span
                className={`font-semibold tabular-nums ${
                  words === 0
                    ? "text-slate-500"
                    : inRange
                    ? "text-emerald-700"
                    : "text-amber-700"
                }`}
              >
                Word Count: {words}
                {minW > 0 && maxW > 0 ? ` / ${minW}–${maxW}` : ""}
                {words > 0 && !inRange && (minW > 0 || maxW > 0) ? " (outside target range)" : ""}
              </span>
            </div>
          </div>
        )}

        {renderFeedbackBanner()}
      </div>
    );
  }

  // --- Standard Question Wrapper for MCQ / TFNG / Fill Blank / Matching / Transformation / Short Answer ---
  const textValue = typeof value === "string" ? value : "";

  return (
    <div id={`q-${question.id}`} className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex items-start gap-3">
        <span
          className={`mt-0.5 inline-flex h-7 min-w-[2.25rem] shrink-0 items-center justify-center rounded-md border px-2 text-xs font-bold ${badgeTone}`}
        >
          {question.number}
        </span>

        <div className="flex-1 min-w-0 space-y-2.5">
          {question.type === "sentence_transformation" ? (
            <div className="space-y-2.5">
              <p className="text-[15px] font-medium text-slate-900 leading-relaxed">
                {question.originalSentence || question.prompt}
              </p>
              {question.keyword && (
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-500">Key word (do not change):</span>
                  <span className="rounded-md border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-xs font-bold tracking-wider text-rose-800">
                    {question.keyword}
                  </span>
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 p-3 border border-slate-200">
                <span className="font-bold text-[#1D4ED8]">→</span>
                {question.starterText && (
                  <span className="text-sm font-medium text-slate-800">{question.starterText}</span>
                )}
                <input
                  type="text"
                  disabled={isReadOnly}
                  value={textValue}
                  onChange={(e) => onChange?.(e.target.value)}
                  placeholder="Type your rewritten answer..."
                  className="flex-1 min-w-[200px] rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-blue-100 disabled:bg-slate-100"
                />
                {question.endingText && (
                  <span className="text-sm font-medium text-slate-800">{question.endingText}</span>
                )}
              </div>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-baseline gap-2">
                {!(compactPrompt && (question.type === "fill_blank" || question.type === "short_answer")) &&
                  question.prompt && (
                    <div
                      className="option-html text-[15px] text-slate-900 leading-relaxed"
                      dangerouslySetInnerHTML={{ __html: sanitizeHtml(question.prompt) }}
                    />
                  )}
                {compactPrompt && (question.type === "fill_blank" || question.type === "short_answer") && (
                  <span className="text-xs font-semibold text-slate-500">
                    Answer for ({question.number})
                  </span>
                )}
                {question.rootWord && (
                  <span className="inline-flex items-center rounded-md border border-violet-200 bg-violet-50 px-2 py-0.5 text-xs font-bold tracking-wide text-violet-800">
                    {question.rootWord}
                  </span>
                )}
              </div>

              {question.hint && (
                <p className="text-xs italic text-slate-500">{question.hint}</p>
              )}

              {/* MCQ */}
              {question.type === "mcq" && (
                <div className="grid gap-2 sm:grid-cols-2">
                  {(question.options ?? []).map((opt) => {
                    const effectiveKey =
                      grade?.tutorCorrection?.trim() || question.correctAnswer?.trim() || "";
                    const selected = textValue.trim().toUpperCase() === opt.label.trim().toUpperCase();
                    const isKeyChoice =
                      revealFeedback &&
                      Boolean(effectiveKey) &&
                      gradeObjectiveText(opt.label, effectiveKey);

                    let btnClass = "border-slate-200 bg-white text-slate-700 hover:bg-slate-50";
                    let circleClass = "border-slate-300 text-slate-600";
                    let indicator: React.ReactNode = null;

                    if (revealFeedback && isKeyChoice) {
                      btnClass = "border-emerald-500 bg-emerald-50 text-emerald-950 ring-1 ring-emerald-500";
                      circleClass = "border-emerald-600 bg-emerald-600 text-white";
                      indicator = (
                        <span className="ml-auto shrink-0 text-[11px] font-bold text-emerald-700">
                          {selected ? "✓ You & Correct" : "✓ Correct"}
                        </span>
                      );
                    } else if (revealFeedback && selected && !isKeyChoice && effectiveKey) {
                      btnClass = "border-rose-400 bg-rose-50 text-rose-950 ring-1 ring-rose-300";
                      circleClass = "border-rose-600 bg-rose-600 text-white";
                      indicator = (
                        <span className="ml-auto shrink-0 text-[11px] font-bold text-rose-700">
                          ✗ Your pick
                        </span>
                      );
                    } else if (selected) {
                      btnClass = "border-[#1D4ED8] bg-blue-50 text-slate-900 ring-1 ring-[#1D4ED8]";
                      circleClass = "border-[#1D4ED8] bg-[#1D4ED8] text-white";
                    }

                    return (
                      <button
                        key={opt.label}
                        type="button"
                        disabled={isReadOnly}
                        onClick={() => onChange?.(opt.label)}
                        className={`flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-left text-sm transition-colors ${btnClass} disabled:cursor-default`}
                      >
                        <span
                          className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-xs font-bold ${circleClass}`}
                        >
                          {opt.label}
                        </span>
                        <span
                          className="option-html leading-snug flex-1 min-w-0"
                          dangerouslySetInnerHTML={{ __html: sanitizeHtml(opt.text) }}
                        />
                        {indicator}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* TFNG / TF / YNNG */}
              {question.type === "tfng" && (
                <div className="flex flex-wrap gap-2">
                  {TFNG_CHOICES[question.tfngMode ?? "tfng"].map((choice) => {
                    const effectiveKey =
                      grade?.tutorCorrection?.trim() || question.correctAnswer?.trim() || "";
                    const selected = textValue.trim().toLowerCase() === choice.toLowerCase();
                    const isKeyChoice =
                      revealFeedback &&
                      Boolean(effectiveKey) &&
                      gradeObjectiveText(choice, effectiveKey);

                    let pillClass = "border-slate-200 bg-white text-slate-700 hover:bg-slate-50";
                    if (revealFeedback && isKeyChoice) {
                      pillClass = "border-emerald-600 bg-emerald-600 text-white shadow-xs";
                    } else if (revealFeedback && selected && !isKeyChoice && effectiveKey) {
                      pillClass = "border-rose-500 bg-rose-50 text-rose-800 ring-1 ring-rose-400";
                    } else if (selected) {
                      pillClass = "border-[#1D4ED8] bg-[#1D4ED8] text-white shadow-xs";
                    }

                    return (
                      <button
                        key={choice}
                        type="button"
                        disabled={isReadOnly}
                        onClick={() => onChange?.(choice)}
                        className={`rounded-lg border px-4 py-2 text-sm font-semibold transition-colors ${pillClass} disabled:cursor-default`}
                      >
                        {revealFeedback && isKeyChoice && "✓ "}
                        {revealFeedback && selected && !isKeyChoice && effectiveKey && "✗ "}
                        {choice}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Matching */}
              {question.type === "matching" && (
                <div className="flex flex-wrap gap-1.5">
                  {(question.options?.length ? question.options : matchingOptions).map((opt) => {
                    const effectiveKey =
                      grade?.tutorCorrection?.trim() || question.correctAnswer?.trim() || "";
                    const selected = textValue.trim().toUpperCase() === opt.label.trim().toUpperCase();
                    const isKeyChoice =
                      revealFeedback &&
                      Boolean(effectiveKey) &&
                      gradeObjectiveText(opt.label, effectiveKey);

                    let pillClass = "border-slate-200 bg-white text-slate-700 hover:bg-slate-50";
                    if (revealFeedback && isKeyChoice) {
                      pillClass = "border-emerald-600 bg-emerald-600 text-white";
                    } else if (revealFeedback && selected && !isKeyChoice && effectiveKey) {
                      pillClass = "border-rose-500 bg-rose-50 text-rose-800 ring-1 ring-rose-400";
                    } else if (selected) {
                      pillClass = "border-[#1D4ED8] bg-[#1D4ED8] text-white";
                    }

                    return (
                      <button
                        key={opt.label}
                        type="button"
                        disabled={isReadOnly}
                        onClick={() => onChange?.(opt.label)}
                        title={opt.text}
                        className={`min-w-[2.5rem] rounded-lg border px-3 py-1.5 text-sm font-bold transition-colors ${pillClass} disabled:cursor-default`}
                      >
                        {revealFeedback && isKeyChoice && "✓ "}
                        {revealFeedback && selected && !isKeyChoice && effectiveKey && "✗ "}
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Fill Blank / Short Answer */}
              {(question.type === "fill_blank" || question.type === "short_answer") && (
                <input
                  type="text"
                  disabled={isReadOnly}
                  value={textValue}
                  onChange={(e) => onChange?.(e.target.value)}
                  placeholder="Type your answer..."
                  className="w-full max-w-md rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-blue-100 disabled:bg-slate-50"
                />
              )}
            </>
          )}

          {renderFeedbackBanner()}
        </div>
      </div>
    </div>
  );
}
