"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Eye,
  EyeOff,
  Loader2,
  Radio,
  ShieldAlert,
} from "lucide-react";

interface RowItem {
  student: { id: string; username: string; full_name: string; is_active: boolean };
  attemptCount: number;
  submittedAttemptCount: number;
  status: "submitted" | "in_progress" | "not_started";
  latestSubmission: {
    id: string;
    attempt_number: number;
    status: string;
    objective_correct: number;
    objective_total: number;
    writing_score: number | null;
    writing_max_score: number;
    reviewed_count?: number;
    review_total?: number;
    violation_count: number;
    auto_submitted_reason: string | null;
    submitted_at: string | null;
    updated_at: string;
  } | null;
}

interface AssignmentMeta {
  id: string;
  title: string;
  show_results: boolean;
  strict_exam_mode: boolean;
  max_violations: number;
  objectiveCount: number;
  writingCount: number;
  writingMaxScore: number;
}

export default function AssignmentSubmissionsPage() {
  const params = useParams<{ id: string }>();
  const [assignment, setAssignment] = useState<AssignmentMeta | null>(null);
  const [rows, setRows] = useState<RowItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    fetch(`/api/tutor/assignments/${params.id}/submissions`)
      .then((r) => r.json())
      .then((d) => {
        if (d.error) setError(d.error);
        else {
          setAssignment(d.assignment);
          setRows(d.rows ?? []);
        }
      })
      .catch(() => setError("Failed to load submissions."))
      .finally(() => setLoading(false));
  }, [params.id]);

  useEffect(() => {
    load();
  }, [load]);

  const toggleResults = async () => {
    if (!assignment) return;
    const next = !assignment.show_results;
    setAssignment({ ...assignment, show_results: next });
    const res = await fetch(`/api/tutor/assignments/${assignment.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ show_results: next }),
    });
    if (!res.ok) load();
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 text-slate-500">
        <Loader2 className="h-6 w-6 animate-spin mr-2 text-[#1D4ED8]" />
        Loading submissions...
      </div>
    );
  }

  if (error || !assignment) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700">
        {error || "Assignment not found."}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <Link
            href="/tutor/assignments"
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Assignments
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold text-slate-900">{assignment.title}</h1>
            {assignment.strict_exam_mode && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                <ShieldAlert className="h-3.5 w-3.5" />
                Strict Exam
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500">
            {assignment.objectiveCount} objective item(s)
            {assignment.writingCount > 0 ? ` • Writing Max: ${assignment.writingMaxScore}` : ""}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/tutor/assignments/${assignment.id}/proctor`}
            className="inline-flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2 text-sm font-semibold text-indigo-800 hover:bg-indigo-100 transition-colors"
          >
            <Radio className="h-4 w-4 text-indigo-600" />
            Live Proctor
          </Link>

          <button
            type="button"
            onClick={toggleResults}
            className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-sm font-semibold transition-colors ${
              assignment.show_results
                ? "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            {assignment.show_results ? (
              <>
                <Eye className="h-4 w-4" />
                Results Visible to Students
              </>
            ) : (
              <>
                <EyeOff className="h-4 w-4" />
                Results Hidden from Students
              </>
            )}
          </button>
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500 border-b border-slate-200">
            <tr>
              <th className="px-4 py-3 text-left font-semibold">Student</th>
              <th className="px-4 py-3 text-left font-semibold">Status</th>
              <th className="px-4 py-3 text-left font-semibold">Objective Score</th>
              <th className="px-4 py-3 text-left font-semibold">Writing Score</th>
              <th className="px-4 py-3 text-left font-semibold">Review Progress</th>
              <th className="px-4 py-3 text-left font-semibold">Integrity</th>
              <th className="px-4 py-3 text-left font-semibold">Attempts</th>
              <th className="px-4 py-3 text-right font-semibold">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center text-slate-500">
                  No students are assigned to this assignment yet. Edit the assignment to select Classes or Students.
                </td>
              </tr>
            ) : (
              rows.map((row) => {
                const sub = row.latestSubmission;
                const objTotal = sub?.objective_total ?? assignment.objectiveCount;
                const objCorrect = sub?.objective_correct ?? 0;
                const pct = objTotal > 0 ? Math.round((objCorrect / objTotal) * 100) : 0;

                return (
                  <tr key={row.student.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900">{row.student.full_name}</p>
                      <p className="text-xs text-slate-500">@{row.student.username}</p>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                          row.status === "submitted"
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                            : row.status === "in_progress"
                            ? "bg-blue-50 text-blue-700 border-blue-200"
                            : "bg-slate-100 text-slate-500 border-slate-200"
                        }`}
                      >
                        {row.status === "submitted"
                          ? "Submitted"
                          : row.status === "in_progress"
                          ? "In Progress"
                          : "Not Started"}
                      </span>
                      {sub?.auto_submitted_reason && (
                        <p className="mt-1 text-[11px] text-rose-600">{sub.auto_submitted_reason}</p>
                      )}
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-800">
                      {sub && row.status === "submitted" && objTotal > 0 ? (
                        <span>
                          {objCorrect}/{objTotal}{" "}
                          <span className="text-xs text-slate-500">({pct}%)</span>
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-800">
                      {assignment.writingCount > 0 && sub && row.status === "submitted" ? (
                        sub.writing_score !== null ? (
                          <span className="text-[#1D4ED8] font-semibold">
                            {sub.writing_score} / {sub.writing_max_score || assignment.writingMaxScore}
                          </span>
                        ) : (
                          <span className="text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-0.5">
                            Pending Review
                          </span>
                        )
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {sub && row.status === "submitted" && (sub.review_total ?? 0) > 0 ? (
                        (() => {
                          const revDone = sub.reviewed_count ?? 0;
                          const revTotal = sub.review_total ?? 0;
                          const revPct = revTotal > 0 ? Math.round((revDone / revTotal) * 100) : 0;
                          const isComplete = revDone >= revTotal && revTotal > 0;
                          return (
                            <div className="min-w-[110px] space-y-1">
                              <div className="flex items-center justify-between text-[11px] font-semibold">
                                <span
                                  className={
                                    isComplete
                                      ? "text-emerald-700"
                                      : revDone > 0
                                      ? "text-indigo-700"
                                      : "text-slate-500"
                                  }
                                >
                                  {isComplete ? `✓ Done (${revDone}/${revTotal})` : `${revDone}/${revTotal} (${revPct}%)`}
                                </span>
                              </div>
                              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                                <div
                                  className={`h-full rounded-full transition-all ${
                                    isComplete
                                      ? "bg-emerald-500"
                                      : revDone > 0
                                      ? "bg-indigo-600"
                                      : "bg-slate-300"
                                  }`}
                                  style={{ width: `${revPct}%` }}
                                />
                              </div>
                            </div>
                          );
                        })()
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {sub && sub.violation_count > 0 ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-rose-50 border border-rose-200 px-2 py-0.5 text-xs font-semibold text-rose-700">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          {sub.violation_count} warning(s)
                        </span>
                      ) : (
                        <span className="text-xs text-slate-400">Clean</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-600">{row.attemptCount}</td>
                    <td className="px-4 py-3 text-right">
                      {sub ? (
                        <Link
                          href={`/tutor/submissions/${sub.id}`}
                          className="inline-flex items-center rounded-lg bg-[#1D4ED8] px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800"
                        >
                          {row.status === "submitted" ? "Review & Grade" : "View Draft"}
                        </Link>
                      ) : (
                        <span className="text-xs text-slate-400">No attempt</span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
