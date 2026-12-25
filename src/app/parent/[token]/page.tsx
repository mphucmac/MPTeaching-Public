"use client";

import React, { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import {
  BookMarked,
  CalendarDays,
  CheckCircle2,
  GraduationCap,
  Loader2,
  Printer,
  ShieldCheck,
} from "lucide-react";
import ProgressTrendChart from "@/components/ProgressTrendChart";
import ThemeToggle from "@/components/ThemeToggle";
import { SessionTrendPoint, SkillStat } from "@/types/exam";

interface ParentDashboardData {
  student: { fullName: string };
  expiresAt: string;
  month: string;
  attendance: { monthCount: number; monthDates: string[]; totalCount: number };
  vocabulary: { total: number; mastered: number };
  assignments: Array<{
    id: string;
    title: string;
    status: string;
    completionPercent: number;
  }>;
  skillBreakdown: SkillStat[];
  trend: SessionTrendPoint[];
  tuition: { rate: number; currency: string; estimatedTotal: number } | null;
}

export default function ParentPortalPage() {
  const params = useParams<{ token: string }>();
  const [data, setData] = useState<ParentDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/parent/${encodeURIComponent(params.token)}`, { cache: "no-store" })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) setError(d.error || "Invalid or expired link.");
        else setData(d);
      })
      .catch(() => setError("Network error while loading parent report."))
      .finally(() => setLoading(false));
  }, [params.token]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC] text-slate-500">
        <Loader2 className="h-6 w-6 animate-spin mr-2 text-[#1D4ED8]" />
        Loading student progress report...
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC] p-4">
        <div className="max-w-md rounded-2xl border border-rose-200 bg-white p-8 text-center shadow-xs space-y-2">
          <h1 className="text-lg font-bold text-slate-900">Link Unavailable</h1>
          <p className="text-sm text-rose-700">{error || "Report not found."}</p>
        </div>
      </div>
    );
  }

  const vocabPct =
    data.vocabulary.total > 0
      ? Math.round((data.vocabulary.mastered / data.vocabulary.total) * 100)
      : 0;

  return (
    <div className="min-h-screen bg-[#F8FAFC] py-8 px-4 sm:px-6">
      <div className="mx-auto max-w-5xl space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#1D4ED8] text-white">
              <GraduationCap className="h-6 w-6" />
            </span>
            <div>
              <h1 className="text-xl font-bold text-slate-900">
                {data.student.fullName} — Progress Report
              </h1>
              <p className="text-xs text-slate-500 inline-flex items-center gap-1.5 mt-0.5">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                LexisForge Read-Only Parent Portal • Month {data.month}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 print:hidden">
            <ThemeToggle />
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Printer className="h-4 w-4" />
              Print / PDF
            </button>
          </div>
        </header>

        {/* Summary KPIs */}
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
              <CalendarDays className="h-4 w-4 text-[#1D4ED8]" />
              Lessons This Month ({data.month})
            </p>
            <p className="mt-1 text-3xl font-bold text-slate-900">{data.attendance.monthCount}</p>
            <p className="mt-1 text-xs text-slate-500">
              Total logged: {data.attendance.totalCount} lesson(s)
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
              <BookMarked className="h-4 w-4 text-emerald-600" />
              Vocabulary Mastery
            </p>
            <p className="mt-1 text-3xl font-bold text-slate-900">
              {data.vocabulary.mastered} / {data.vocabulary.total}
            </p>
            <p className="mt-1 text-xs text-emerald-700 font-semibold">{vocabPct}% mastered</p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-indigo-600" />
              {data.tuition ? "Estimated Monthly Tuition" : "Assigned Sessions"}
            </p>
            {data.tuition ? (
              <>
                <p className="mt-1 text-2xl font-bold text-slate-900">
                  {data.tuition.estimatedTotal.toLocaleString("en-US")} {data.tuition.currency}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {data.attendance.monthCount} × {data.tuition.rate.toLocaleString("en-US")}{" "}
                  {data.tuition.currency}
                </p>
              </>
            ) : (
              <>
                <p className="mt-1 text-3xl font-bold text-slate-900">{data.assignments.length}</p>
                <p className="mt-1 text-xs text-slate-500">Published assignments</p>
              </>
            )}
          </div>
        </div>

        {/* Progress Trend */}
        {data.trend.length > 0 && <ProgressTrendChart points={data.trend} />}

        {/* Skill Breakdown */}
        {data.skillBreakdown.length > 0 && (
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <h2 className="text-base font-semibold text-slate-900">Skill Accuracy Breakdown</h2>
            <div className="space-y-2.5">
              {data.skillBreakdown.map((s) => (
                <div key={s.category} className="space-y-1">
                  <div className="flex justify-between text-xs font-semibold text-slate-700">
                    <span>{s.label}</span>
                    <span>
                      {s.correct}/{s.total} ({s.percent}%)
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        s.percent >= 80
                          ? "bg-emerald-500"
                          : s.percent >= 50
                          ? "bg-amber-500"
                          : "bg-rose-500"
                      }`}
                      style={{ width: `${s.percent}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Recent Sessions */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
          <h2 className="text-base font-semibold text-slate-900">Assignment Completion</h2>
          <div className="divide-y divide-slate-100">
            {data.assignments.map((a) => (
              <div key={a.id} className="flex items-center justify-between py-2.5 text-sm gap-4">
                <span className="font-medium text-slate-800 truncate">{a.title}</span>
                <span className="shrink-0 text-xs font-bold text-[#1D4ED8]">
                  {a.completionPercent}% done
                </span>
              </div>
            ))}
          </div>
        </div>

        <p className="text-center text-xs text-slate-400">
          Read-only link valid until {new Date(data.expiresAt).toLocaleDateString()} • Powered by LexisForge
        </p>
      </div>
    </div>
  );
}
