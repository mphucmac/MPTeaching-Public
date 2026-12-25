"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Eye,
  EyeOff,
  FilePlus2,
  Loader2,
  Pencil,
  ShieldAlert,
  Trash2,
  Users,
} from "lucide-react";
import { SECTION_CATEGORY_META, SectionCategory } from "@/types/exam";

interface AssignmentListItem {
  id: string;
  title: string;
  status: "draft" | "published";
  show_results: boolean;
  strict_exam_mode: boolean;
  time_limit_minutes: number | null;
  due_at: string | null;
  objectiveCount: number;
  writingCount: number;
  writingMaxScore: number;
  categories: SectionCategory[];
  submittedCount: number;
  totalViolations: number;
  created_at: string;
}

export default function TutorAssignmentsPage() {
  const [items, setItems] = useState<AssignmentListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    fetch("/api/tutor/assignments")
      .then((r) => r.json())
      .then((d) => {
        if (d.error) setError(d.error);
        else setItems(d.assignments ?? []);
      })
      .catch(() => setError("Failed to load assignments."))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const toggleResults = async (item: AssignmentListItem) => {
    const next = !item.show_results;
    setItems((prev) =>
      prev.map((a) => (a.id === item.id ? { ...a, show_results: next } : a))
    );
    const res = await fetch(`/api/tutor/assignments/${item.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ show_results: next }),
    });
    if (!res.ok) {
      load();
    }
  };

  const handleDelete = async (item: AssignmentListItem) => {
    if (!confirm(`Delete "${item.title}" and all student submissions?`)) return;
    const res = await fetch(`/api/tutor/assignments/${item.id}`, { method: "DELETE" });
    if (res.ok) {
      setItems((prev) => prev.filter((a) => a.id !== item.id));
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[#282E3E]">Assignments</h1>
          <p className="text-sm text-[#586380] mt-0.5">
            Toggle result visibility anytime — even after students have submitted.
          </p>
        </div>
        <Link
          href="/tutor/assignments/new"
          className="inline-flex items-center gap-2 rounded-xl bg-[#4255FF] px-4 py-2.5 text-sm font-bold text-white shadow-[0_3px_10px_rgba(66,85,255,0.24)] hover:bg-[#3546E0]"
        >
          <FilePlus2 className="h-4 w-4" />
          New Assignment
        </Link>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-16 text-[#586380]">
          <Loader2 className="h-6 w-6 animate-spin mr-2 text-[#4255FF]" />
          Loading assignments...
        </div>
      ) : items.length === 0 ? (
        <div className="qz-card rounded-2xl p-12 text-center space-y-3">
          <p className="text-[#586380] font-medium">No assignments created yet.</p>
          <Link
            href="/tutor/assignments/new"
            className="inline-flex items-center gap-2 rounded-xl bg-[#4255FF] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#3546E0]"
          >
            <FilePlus2 className="h-4 w-4" />
            Create Your First Assignment
          </Link>
        </div>
      ) : (
        <div className="grid gap-4">
          {items.map((a) => (
            <div
              key={a.id}
              className="qz-card qz-card-hover rounded-2xl p-5 space-y-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/tutor/assignments/${a.id}/submissions`}
                      className="text-lg font-bold text-[#282E3E] hover:text-[#4255FF]"
                    >
                      {a.title}
                    </Link>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase ${
                        a.status === "published"
                          ? "bg-[#EEF0FF] text-[#4255FF]"
                          : "bg-slate-100 text-slate-500"
                      }`}
                    >
                      {a.status}
                    </span>
                    {a.strict_exam_mode && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                        <ShieldAlert className="h-3 w-3" />
                        Strict Exam
                        {a.time_limit_minutes ? ` • ${a.time_limit_minutes}m` : ""}
                      </span>
                    )}
                  </div>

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

                  <p className="text-xs text-slate-500">
                    {a.objectiveCount} objective item(s)
                    {a.writingCount > 0 ? ` • ${a.writingCount} writing task(s) (max ${a.writingMaxScore})` : ""}
                    {" • "}
                    {a.submittedCount} student(s) submitted
                    {a.totalViolations > 0 && (
                      <span className="ml-2 font-semibold text-amber-700">
                        • {a.totalViolations} integrity warning(s)
                      </span>
                    )}
                  </p>
                </div>

                {/* Single-switch Show Results toggle */}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => toggleResults(a)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                      a.show_results
                        ? "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                        : "border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100"
                    }`}
                    title="Toggle whether students see score, right/wrong marks, and answers"
                  >
                    {a.show_results ? (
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

                  <Link
                    href={`/tutor/assignments/${a.id}/submissions`}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#4255FF] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#3546E0]"
                  >
                    <Users className="h-3.5 w-3.5" />
                    Submissions
                  </Link>

                  <Link
                    href={`/tutor/assignments/${a.id}/edit`}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Edit
                  </Link>

                  <button
                    type="button"
                    onClick={() => handleDelete(a)}
                    className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50"
                    title="Delete assignment"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
