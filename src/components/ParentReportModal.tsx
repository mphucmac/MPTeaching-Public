"use client";

import React, { useMemo, useState } from "react";
import { Check, Copy, FileText, Link2, Loader2, X } from "lucide-react";
import { formatMonthlyParentReport } from "@/lib/analytics";
import { SkillStat } from "@/types/exam";

interface ParentReportModalProps {
  open: boolean;
  onClose: () => void;
  studentId?: string;
  studentName: string;
  month: string;
  lessonDates: string[];
  assignments: Array<{
    title: string;
    completionPercent: number;
    status: string;
  }>;
  skillBreakdown: SkillStat[];
  vocabTotal: number;
  vocabMastered: number;
  tuitionRate?: number;
  currency?: string;
}

export default function ParentReportModal({
  open,
  onClose,
  studentId,
  studentName,
  month,
  lessonDates,
  assignments,
  skillBreakdown,
  vocabTotal,
  vocabMastered,
  tuitionRate = 0,
  currency = "VND",
}: ParentReportModalProps) {
  const [lang, setLang] = useState<"vi" | "en">("vi");
  const [includeTuition, setIncludeTuition] = useState(false);
  const [tutorRemarks, setTutorRemarks] = useState("");
  const [copied, setCopied] = useState(false);
  const [generatingLink, setGeneratingLink] = useState(false);
  const [parentLink, setParentLink] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const handleGenerateLink = async () => {
    if (!studentId) return;
    setGeneratingLink(true);
    try {
      const res = await fetch(`/api/tutor/students/${studentId}/parent-link`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ includeTuition, expiresInDays: 30 }),
      });
      const data = await res.json();
      if (res.ok && data.url) {
        setParentLink(data.url);
      }
    } finally {
      setGeneratingLink(false);
    }
  };

  const reportText = useMemo(
    () =>
      formatMonthlyParentReport({
        lang,
        studentName,
        month,
        lessonDates,
        assignments,
        skillBreakdown,
        vocabTotal,
        vocabMastered,
        tutorRemarks,
        includeTuition,
        tuitionRate,
        currency,
      }),
    [
      lang,
      studentName,
      month,
      lessonDates,
      assignments,
      skillBreakdown,
      vocabTotal,
      vocabMastered,
      tutorRemarks,
      includeTuition,
      tuitionRate,
      currency,
    ]
  );

  if (!open) return null;

  const handleCopy = async () => {
    await navigator.clipboard.writeText(reportText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2200);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs">
      <div className="w-full max-w-2xl rounded-2xl border border-slate-200 bg-white shadow-xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2">
            <FileText className="h-5 w-5 text-[#1D4ED8]" />
            <div>
              <h2 className="text-base font-bold text-slate-900">Monthly Parent Report</h2>
              <p className="text-xs text-slate-500">
                Ready to paste into Zalo or Messenger for {studentName}.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="overflow-y-auto p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-600">Report Language</span>
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setLang("vi")}
                className={`rounded-md px-3 py-1 font-semibold ${
                  lang === "vi"
                    ? "bg-[#1D4ED8] text-white"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Tiếng Việt
              </button>
              <button
                type="button"
                onClick={() => setLang("en")}
                className={`rounded-md px-3 py-1 font-semibold ${
                  lang === "en"
                    ? "bg-[#1D4ED8] text-white"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                English
              </button>
            </div>
          </div>

          {tuitionRate > 0 && (
            <label className="inline-flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2 text-xs font-medium text-emerald-900 cursor-pointer">
              <input
                type="checkbox"
                checked={includeTuition}
                onChange={(e) => setIncludeTuition(e.target.checked)}
              />
              Include Monthly Tuition ({lessonDates.length} × {tuitionRate.toLocaleString("en-US")}{" "}
              {currency})
            </label>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Tutor Remarks (Optional)
            </label>
            <textarea
              rows={2}
              value={tutorRemarks}
              onChange={(e) => setTutorRemarks(e.target.value)}
              placeholder={
                lang === "vi"
                  ? "Ví dụ: Con nắm chắc từ vựng, cần chú ý kỹ hơn phần Error Correction..."
                  : "e.g. Strong vocabulary progress; focus on Error Correction next month..."
              }
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-[#1D4ED8] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Report Preview
            </label>
            <pre className="whitespace-pre-wrap rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs leading-relaxed font-sans text-slate-800">
              {reportText}
            </pre>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
          <div className="flex flex-wrap items-center gap-2">
            {studentId && (
              <button
                type="button"
                disabled={generatingLink}
                onClick={() => void handleGenerateLink()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50"
              >
                {generatingLink ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Link2 className="h-3.5 w-3.5" />
                )}
                Live 30-Day Parent Link
              </button>
            )}
            {parentLink && (
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(parentLink);
                  setCopiedLink(true);
                  setTimeout(() => setCopiedLink(false), 2000);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
              >
                {copiedLink ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedLink ? "Link Copied!" : "Copy Share URL"}
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            Close
          </button>
          <button
            type="button"
            onClick={() => void handleCopy()}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white transition-colors ${
              copied ? "bg-emerald-600" : "bg-[#1D4ED8] hover:bg-blue-800"
            }`}
          >
            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            {copied ? "Copied ✓" : "Copy Report"}
          </button>
          </div>
        </div>
      </div>
    </div>
  );
}
