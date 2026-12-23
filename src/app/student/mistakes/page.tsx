"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Loader2 } from "lucide-react";
import MistakeBankPractice from "@/components/MistakeBankPractice";
import { MistakeItem } from "@/types/exam";

export default function StudentMistakesPage() {
  const [mistakes, setMistakes] = useState<MistakeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/student/mistakes")
      .then((r) => r.json())
      .then((d) => {
        if (d.error) setError(d.error);
        else setMistakes((d.mistakes ?? []) as MistakeItem[]);
      })
      .catch(() => setError("Failed to load mistake bank."))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-6 pb-16">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Mistake Bank</h1>
        <p className="text-sm text-slate-600">
          Practice every mistake collected across your reviewed sessions to turn weak spots into strengths.
        </p>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-20 text-slate-500">
          <Loader2 className="h-6 w-6 animate-spin mr-2 text-[#1D4ED8]" />
          Loading your mistake bank...
        </div>
      ) : mistakes.length === 0 ? (
        <div className="rounded-xl border-2 border-dashed border-emerald-200 bg-emerald-50/40 p-12 text-center space-y-3">
          <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-500" />
          <p className="text-base font-bold text-slate-900">No mistakes to review yet!</p>
          <p className="text-xs text-slate-600 max-w-md mx-auto">
            Once your tutor reviews an assignment and enables results, any questions you missed
            will appear here automatically for practice.
          </p>
          <Link
            href="/student"
            className="inline-flex items-center rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
          >
            Back to My Assignments
          </Link>
        </div>
      ) : (
        <MistakeBankPractice mistakes={mistakes} />
      )}
    </div>
  );
}
