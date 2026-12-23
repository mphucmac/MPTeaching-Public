"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Calendar,
  CheckCircle2,
  Clock,
  Loader2,
  ShieldAlert,
} from "lucide-react";
import { SECTION_CATEGORY_META, SectionCategory } from "@/types/exam";

interface StudentAssignmentCard {
  id: string;
  title: string;
  description: string;
  mode: "homework" | "exam";
  show_results: boolean;
  allow_resubmit: boolean;
  due_at: string | null;
  time_limit_minutes: number | null;
  strict_exam_mode: boolean;
  categories: SectionCategory[];
  objectiveCount: number;
  writingCount: number;
  writingMaxScore: number;
  completion: { answeredCount: number; totalCount: number; percent: number };
  hasReviewedFeedback: boolean;
  hasActiveDraft: boolean;
  summary:
    | { status: "not_started"; attemptCount: number }
    | { status: "in_progress"; attemptCount: number; submissionId: string }
    | {
        status: "submitted";
        attemptCount: number;
        submittedAt: string;
        objectiveCorrect?: number;
        objectiveTotal?: number;
        writingScore?: number | null;
        writingMaxScore?: number;
      };
}

export default function StudentDashboardPage() {
  const [assignments, setAssignments] = useState<StudentAssignmentCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<"all" | "pending" | "submitted">("all");

  useEffect(() => {
    fetch("/api/student/assignments")
      .then((r) => r.json())
      .then((d) => setAssignments(d.assignments ?? []))
      .finally(() => setLoading(false));
  }, []);

  const filtered = assignments.filter((a) => {
    if (filter === "pending") return a.summary.status !== "submitted";
    if (filter === "submitted") return a.summary.status === "submitted";
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">My Assignments</h1>
          <p className="text-sm text-slate-600">
            Select an assignment to start, resume your draft, or review completed work.
          </p>
        </div>

        <div className="flex items-center rounded-lg border border-slate-200 bg-white p-1">
          {(["all", "pending", "submitted"] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold capitalize transition-colors ${
                filter === tab
                  ? "bg-[#1D4ED8] text-white"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-20 text-slate-500">
          <Loader2 className="h-6 w-6 animate-spin mr-2 text-[#1D4ED8]" />
          Loading your assignments...
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border-2 border-dashed border-slate-300 bg-white p-12 text-center text-sm text-slate-500">
          No assignments found in this view.
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {filtered.map((a) => {
            const isSubmitted = a.summary.status === "submitted";
            const isInProgress = a.summary.status === "in_progress";
            const pct =
              isSubmitted &&
              a.show_results &&
              "objectiveTotal" in a.summary &&
              (a.summary.objectiveTotal ?? 0) > 0
                ? Math.round(
                    ((a.summary.objectiveCorrect ?? 0) / (a.summary.objectiveTotal ?? 1)) * 100
                  )
                : null;

            return (
              <div
                key={a.id}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4"
              >
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                        isSubmitted
                          ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                          : isInProgress
                          ? "border-blue-200 bg-blue-50 text-blue-700"
                          : "border-slate-200 bg-slate-100 text-slate-600"
                      }`}
                    >
                      {isSubmitted && <CheckCircle2 className="h-3 w-3" />}
                      {isSubmitted ? "Submitted" : isInProgress ? "In Progress" : "Not Started"}
                    </span>

                    {a.strict_exam_mode && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                        <ShieldAlert className="h-3 w-3" />
                        Exam Mode
                      </span>
                    )}
                  </div>

                  <h2 className="text-lg font-bold text-slate-900 leading-snug">{a.title}</h2>
                  {a.description && (
                    <p className="text-xs text-slate-600 line-clamp-2">{a.description}</p>
                  )}

                  <div className="flex flex-wrap gap-1.5">
                    {a.categories.map((cat) => (
                      <span
                        key={cat}
                        className={`rounded border px-2 py-0.5 text-[11px] font-medium ${
                          SECTION_CATEGORY_META[cat]?.badgeClass ?? "bg-slate-50 text-slate-600"
                        }`}
                      >
                        {SECTION_CATEGORY_META[cat]?.shortLabel ?? cat}
                      </span>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 pt-1">
                    <span>
                      {a.objectiveCount} question(s)
                      {a.writingCount > 0 ? ` + ${a.writingCount} writing` : ""}
                    </span>
                    {a.time_limit_minutes && (
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5" />
                        {a.time_limit_minutes} mins
                      </span>
                    )}
                    {a.due_at && (() => {
                      const dueMs = new Date(a.due_at).getTime();
                      const diffMs = dueMs - Date.now();
                      const isOverdue = !isSubmitted && diffMs < 0;
                      const isDueSoon = !isSubmitted && diffMs >= 0 && diffMs <= 48 * 3600 * 1000;
                      return (
                        <span className="inline-flex items-center gap-1.5">
                          <Calendar className="h-3.5 w-3.5" />
                          Due {new Date(a.due_at).toLocaleDateString()}
                          {isOverdue && (
                            <span className="rounded-full bg-rose-100 border border-rose-200 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">
                              Overdue
                            </span>
                          )}
                          {isDueSoon && (
                            <span className="rounded-full bg-amber-100 border border-amber-200 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                              Due Soon
                            </span>
                          )}
                        </span>
                      );
                    })()}
                  </div>

                  {/* Completion Progress Bar */}
                  {a.completion && a.completion.totalCount > 0 && (
                    <div className="pt-1.5 space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-medium text-slate-500">Completion</span>
                        <span
                          className={`font-semibold tabular-nums ${
                            a.completion.percent === 100
                              ? "text-emerald-700"
                              : "text-slate-700"
                          }`}
                        >
                          Answered {a.completion.answeredCount} / {a.completion.totalCount} ·{" "}
                          {a.completion.percent}%
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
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
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
                  <div>
                    {isSubmitted && a.show_results && "objectiveTotal" in a.summary ? (
                      <div className="text-xs space-y-0.5">
                        {(a.summary.objectiveTotal ?? 0) > 0 && (
                          <p className="font-bold text-emerald-700">
                            Objective: {a.summary.objectiveCorrect}/{a.summary.objectiveTotal} ({pct}%)
                          </p>
                        )}
                        {a.writingCount > 0 && (
                          <p className="font-semibold text-[#1D4ED8]">
                            Writing:{" "}
                            {a.summary.writingScore !== null && a.summary.writingScore !== undefined
                              ? `${a.summary.writingScore}/${a.summary.writingMaxScore ?? a.writingMaxScore}`
                              : "Pending review"}
                          </p>
                        )}
                      </div>
                    ) : isSubmitted ? (
                      <span className="text-xs font-medium text-slate-500">
                        Results awaiting release by tutor
                      </span>
                    ) : (
                      <span className="text-xs text-slate-400">Auto-saves continuously</span>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    {isSubmitted ? (
                      <Link
                        href={`/student/assignments/${a.id}/review`}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                      >
                        Review Submission
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    ) : (
                      <>
                        {a.hasReviewedFeedback && (
                          <Link
                            href={`/student/assignments/${a.id}/review`}
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                          >
                            View Feedback
                          </Link>
                        )}
                        <Link
                          href={`/student/assignments/${a.id}`}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800"
                        >
                          {isInProgress ? "Resume" : "Start"}
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
