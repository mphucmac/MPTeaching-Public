"use client";

import React, { useEffect } from "react";
import { Printer, X } from "lucide-react";
import {
  AnswerMap,
  AssignmentRecord,
  ErrorCorrectionPair,
  ExamQuestion,
  GradingMap,
  VocabularyItemRecord,
} from "@/types/exam";

interface StudySheetPrintModalProps {
  open: boolean;
  onClose: () => void;
  assignment: AssignmentRecord;
  studentName?: string;
  answers: AnswerMap;
  grading?: GradingMap;
  showResults: boolean;
  vocabulary: VocabularyItemRecord[];
  objectiveSummary?: { correct: number; total: number } | null;
  writingSummary?: { score: number | null; max: number } | null;
}

function stripTags(html: string): string {
  return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

export default function StudySheetPrintModal({
  open,
  onClose,
  assignment,
  studentName,
  answers,
  grading = {},
  showResults,
  vocabulary,
  objectiveSummary,
  writingSummary,
}: StudySheetPrintModalProps) {
  useEffect(() => {
    if (!open) return;
    document.body.classList.add("printing-study-sheet");
    return () => {
      document.body.classList.remove("printing-study-sheet");
    };
  }, [open]);

  if (!open) return null;

  const wrongRows: Array<{
    sectionTitle: string;
    question: ExamQuestion;
    studentAns: string;
    correction: string;
    note: string;
  }> = [];

  if (showResults) {
    for (const sec of assignment.sections ?? []) {
      for (const q of sec.questions ?? []) {
        if (q.type === "paragraph_writing") continue;
        const g = grading[q.id];
        if (!g) continue;

        const isWrong =
          q.type === "error_correction"
            ? Object.values(g.errorPairDecisions ?? {}).some((d) => d?.decision === "wrong") ||
              (g.correctCount ?? 0) < (g.totalCount ?? 0)
            : g.manualOverride === false || (g.reviewed !== true && g.isCorrect === false);

        if (!isWrong) continue;

        let studentAns = "";
        let correction = g.tutorCorrection?.trim() || q.correctAnswer?.trim() || "";
        const raw = answers[q.id];
        if (q.type === "error_correction") {
          const pairs = Array.isArray(raw) ? (raw as ErrorCorrectionPair[]) : [];
          studentAns = pairs
            .filter((p) => p.mistake || p.correction)
            .map((p) => `${p.mistake} → ${p.correction}`)
            .join("; ");
          if (!correction && q.expectedErrors?.length) {
            correction = q.expectedErrors.map((e) => `${e.mistake} → ${e.correction}`).join("; ");
          }
        } else if (typeof raw === "string") {
          studentAns = raw || "(blank)";
        }

        wrongRows.push({
          sectionTitle: sec.title,
          question: q,
          studentAns: studentAns || "(blank)",
          correction,
          note: g.tutorComment?.trim() || q.explanation?.trim() || "",
        });
      }
    }
  }

  return (
    <div className="print-sheet-overlay fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="print-sheet-container w-full max-w-4xl max-h-[92vh] rounded-2xl border border-slate-200 bg-white shadow-xl flex flex-col overflow-hidden">
        {/* Non-printing Toolbar */}
        <div className="no-print flex items-center justify-between border-b border-slate-200 px-5 py-3.5 bg-slate-50">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Printable Study &amp; Mistake Review Sheet
            </h2>
            <p className="text-xs text-slate-500">
              Click Print / Save as PDF and choose &ldquo;Save as PDF&rdquo; as the destination.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800"
            >
              <Printer className="h-4 w-4" />
              Print / Save as PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Printable Sheet Content */}
        <div className="print-sheet-root overflow-y-auto p-6 sm:p-8 space-y-6 bg-white text-slate-900">
          <div className="border-b-2 border-slate-900 pb-4 flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-widest text-[#1D4ED8]">
                LexisForge — Study Review Sheet
              </p>
              <h1 className="mt-1 text-xl font-bold text-slate-900">{assignment.title}</h1>
              {studentName && (
                <p className="mt-0.5 text-sm text-slate-600">Student: {studentName}</p>
              )}
            </div>
            <div className="text-right text-xs text-slate-600 space-y-0.5">
              <p>Generated: {new Date().toLocaleDateString()}</p>
              {showResults && objectiveSummary && objectiveSummary.total > 0 && (
                <p className="font-bold text-slate-900">
                  Objective: {objectiveSummary.correct}/{objectiveSummary.total} (
                  {Math.round((objectiveSummary.correct / objectiveSummary.total) * 100)}%)
                </p>
              )}
              {showResults && writingSummary && writingSummary.max > 0 && (
                <p className="font-bold text-slate-900">
                  Writing:{" "}
                  {writingSummary.score !== null
                    ? `${writingSummary.score}/${writingSummary.max}`
                    : "Pending"}
                </p>
              )}
            </div>
          </div>

          {/* Section 1: Mistakes & Corrections */}
          <div className="space-y-2.5">
            <h2 className="text-sm font-bold uppercase tracking-wide text-slate-800">
              1. Mistakes &amp; Tutor Corrections ({wrongRows.length})
            </h2>
            {!showResults ? (
              <p className="text-xs text-slate-500 italic">
                Results are currently hidden for this assignment.
              </p>
            ) : wrongRows.length === 0 ? (
              <p className="text-xs text-emerald-700 font-medium">
                No mistakes recorded in this session!
              </p>
            ) : (
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-100 text-left">
                    <th className="border border-slate-300 px-2.5 py-1.5 w-16">Q#</th>
                    <th className="border border-slate-300 px-2.5 py-1.5">Question</th>
                    <th className="border border-slate-300 px-2.5 py-1.5 w-32">Your Answer</th>
                    <th className="border border-slate-300 px-2.5 py-1.5 w-36">Correction</th>
                    <th className="border border-slate-300 px-2.5 py-1.5 w-44">Tutor Note</th>
                  </tr>
                </thead>
                <tbody>
                  {wrongRows.map((row) => (
                    <tr key={row.question.id} className="break-inside-avoid">
                      <td className="border border-slate-300 px-2.5 py-1.5 font-bold align-top">
                        Q{row.question.number}
                      </td>
                      <td className="border border-slate-300 px-2.5 py-1.5 align-top">
                        <p className="text-[10px] font-semibold text-slate-500">
                          {row.sectionTitle}
                        </p>
                        <p>{stripTags(row.question.originalSentence || row.question.prompt)}</p>
                      </td>
                      <td className="border border-slate-300 px-2.5 py-1.5 text-rose-700 align-top">
                        {row.studentAns}
                      </td>
                      <td className="border border-slate-300 px-2.5 py-1.5 font-semibold text-emerald-800 align-top">
                        {row.correction || "—"}
                      </td>
                      <td className="border border-slate-300 px-2.5 py-1.5 text-slate-700 align-top">
                        {row.note || "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {/* Section 2: Session Vocabulary */}
          <div className="space-y-2.5">
            <h2 className="text-sm font-bold uppercase tracking-wide text-slate-800">
              2. Session Vocabulary ({vocabulary.length})
            </h2>
            {vocabulary.length === 0 ? (
              <p className="text-xs text-slate-500 italic">
                No vocabulary items saved for this session yet.
              </p>
            ) : (
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-100 text-left">
                    <th className="border border-slate-300 px-2.5 py-1.5 w-40">Word / Phrase</th>
                    <th className="border border-slate-300 px-2.5 py-1.5 w-24">Type</th>
                    <th className="border border-slate-300 px-2.5 py-1.5 w-44">Meaning</th>
                    <th className="border border-slate-300 px-2.5 py-1.5">Example / Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {vocabulary.map((v) => (
                    <tr key={v.id} className="break-inside-avoid">
                      <td className="border border-slate-300 px-2.5 py-1.5 font-bold align-top">
                        {v.word}
                      </td>
                      <td className="border border-slate-300 px-2.5 py-1.5 text-slate-600 align-top">
                        {v.part_of_speech || "—"}
                      </td>
                      <td className="border border-slate-300 px-2.5 py-1.5 align-top">
                        {v.meaning || "—"}
                      </td>
                      <td className="border border-slate-300 px-2.5 py-1.5 align-top">
                        {v.example && <p className="italic">&ldquo;{v.example}&rdquo;</p>}
                        {v.notes && <p className="text-slate-600">{v.notes}</p>}
                        {!v.example && !v.notes && "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
