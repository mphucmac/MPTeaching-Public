"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Database,
  Loader2,
  Plus,
  Search,
  Sparkles,
} from "lucide-react";
import { SECTION_CATEGORIES, SECTION_CATEGORY_META, SectionCategory } from "@/types/exam";

interface BankItem {
  id: string;
  title: string;
  category: SectionCategory;
  cefr_level: string;
  tags: string[];
  is_public: boolean;
  source_text: string;
  created_at: string;
}

interface DedupMatch {
  id: string;
  title: string;
  category: string;
  similarity: number;
  source: string;
}

export default function QuestionBankPage() {
  const [items, setItems] = useState<BankItem[]>([]);
  const [tableMissing, setTableMissing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [cefrFilter, setCefrFilter] = useState("");

  // Save new template state
  const [showAdd, setShowAdd] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newCategory, setNewCategory] = useState<SectionCategory>("reading");
  const [newCefr, setNewCefr] = useState<"B1" | "B2" | "C1" | "C2">("C1");
  const [newTags, setNewTags] = useState("");
  const [newPassage, setNewPassage] = useState("");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  // Semantic dedup checker state
  const [dedupText, setDedupText] = useState("");
  const [checkingDedup, setCheckingDedup] = useState(false);
  const [dedupResult, setDedupResult] = useState<{
    engine: string;
    hasDuplicate: boolean;
    matches: DedupMatch[];
  } | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    const params = new URLSearchParams();
    if (categoryFilter) params.set("category", categoryFilter);
    if (cefrFilter) params.set("cefr", cefrFilter);
    if (search.trim()) params.set("q", search.trim());

    fetch(`/api/tutor/question-bank?${params.toString()}`)
      .then((r) => r.json())
      .then((d) => {
        setItems(d.items ?? []);
        setTableMissing(Boolean(d.tableMissing));
      })
      .finally(() => setLoading(false));
  }, [categoryFilter, cefrFilter, search]);

  useEffect(() => {
    load();
  }, [load]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setSaving(true);
    setMsg(null);
    try {
      const res = await fetch("/api/tutor/question-bank", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: newTitle.trim(),
          category: newCategory,
          cefrLevel: newCefr,
          tags: newTags
            .split(",")
            .map((t) => t.trim())
            .filter(Boolean),
          sectionPayload: {
            title: newTitle.trim(),
            category: newCategory,
            passage: newPassage.trim(),
            questions: [],
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMsg(data.error || "Could not save item.");
      } else {
        setNewTitle("");
        setNewTags("");
        setNewPassage("");
        setShowAdd(false);
        setMsg(`Saved & indexed with 768-dim embedding (${data.embeddingEngine}).`);
        load();
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDedupCheck = async () => {
    if (!dedupText.trim()) return;
    setCheckingDedup(true);
    setDedupResult(null);
    try {
      const res = await fetch("/api/tutor/question-bank/dedup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: dedupText.trim(), threshold: 0.4 }),
      });
      const data = await res.json();
      if (res.ok) setDedupResult(data);
    } finally {
      setCheckingDedup(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Database className="h-6 w-6 text-[#1D4ED8]" />
            <h1 className="text-2xl font-bold text-slate-900">
              Question Bank &amp; Semantic Dedup
            </h1>
          </div>
          <p className="text-sm text-slate-600">
            Reusable C1/C2 exam sections indexed with 768-dim <code>pgvector</code> embeddings to detect duplicate passages automatically.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowAdd((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#1D4ED8] px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
        >
          <Plus className="h-4 w-4" />
          Save Section
        </button>
      </div>

      {tableMissing && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 flex items-start gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
          <span>
            Run <code>supabase/migrations/003_v2_ai_engine_pgvector.sql</code> in Supabase SQL Editor to enable persistent <code>pgvector</code> storage. Semantic dedup currently falls back to live cosine matching against existing assignments.
          </span>
        </div>
      )}

      {msg && (
        <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs font-semibold text-[#1D4ED8]">
          {msg}
        </div>
      )}

      {showAdd && (
        <form
          onSubmit={handleAdd}
          className="rounded-xl border border-blue-200 bg-white p-5 space-y-3 shadow-xs"
        >
          <h2 className="text-sm font-bold text-slate-900">Index New Section into Bank</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <input
              type="text"
              required
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Section title (e.g. Grand Union Canal)"
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <select
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value as SectionCategory)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              {SECTION_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {SECTION_CATEGORY_META[c].label}
                </option>
              ))}
            </select>
            <select
              value={newCefr}
              onChange={(e) => setNewCefr(e.target.value as "B1" | "B2" | "C1" | "C2")}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              {["B1", "B2", "C1", "C2"].map((lv) => (
                <option key={lv} value={lv}>
                  CEFR {lv}
                </option>
              ))}
            </select>
          </div>
          <input
            type="text"
            value={newTags}
            onChange={(e) => setNewTags(e.target.value)}
            placeholder="Tags (comma-separated, e.g. IELTS, Transport, C1)"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <textarea
            rows={4}
            value={newPassage}
            onChange={(e) => setNewPassage(e.target.value)}
            placeholder="Paste passage or question stem to generate its semantic vector..."
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Save &amp; Embed
            </button>
          </div>
        </form>
      )}

      {/* Semantic Duplicate Detector */}
      <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-indigo-600" />
          <h2 className="text-sm font-bold text-slate-900">
            Semantic Duplicate Checker (pgvector Cosine Similarity)
          </h2>
        </div>
        <textarea
          rows={3}
          value={dedupText}
          onChange={(e) => setDedupText(e.target.value)}
          placeholder="Paste a new reading passage, listening script, or question stem to check if students have already seen a similar exercise..."
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
        />
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] text-slate-500">
            Detects both exact copies and paraphrased duplicates using 768-dim vector similarity.
          </p>
          <button
            type="button"
            disabled={checkingDedup || !dedupText.trim()}
            onClick={() => void handleDedupCheck()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {checkingDedup ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            Check Duplicates
          </button>
        </div>

        {dedupResult && (
          <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-800">
                {dedupResult.hasDuplicate
                  ? `⚠️ Found ${dedupResult.matches.length} similar item(s)`
                  : "✅ No semantic duplicates detected"}
              </span>
              <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] text-slate-600">
                engine: {dedupResult.engine}
              </span>
            </div>
            {dedupResult.matches.map((m) => (
              <div
                key={m.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2"
              >
                <span className="font-semibold text-slate-900 truncate">{m.title}</span>
                <span className="shrink-0 rounded-full bg-amber-200 px-2 py-0.5 text-[11px] font-bold text-amber-900">
                  {Math.round(m.similarity * 100)}% match
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Filters & Bank List */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search title, passage, or tag..."
            className="w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 py-2 text-xs"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
        >
          <option value="">All Categories</option>
          {SECTION_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {SECTION_CATEGORY_META[c].shortLabel}
            </option>
          ))}
        </select>
        <select
          value={cefrFilter}
          onChange={(e) => setCefrFilter(e.target.value)}
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
        >
          <option value="">All CEFR</option>
          {["B1", "B2", "C1", "C2"].map((lv) => (
            <option key={lv} value={lv}>
              {lv}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-12 text-xs text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin mr-2 text-[#1D4ED8]" />
          Loading Question Bank...
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border-2 border-dashed border-slate-200 bg-slate-50 p-10 text-center text-xs text-slate-500">
          No Question Bank items yet. Click &ldquo;Save Section&rdquo; to index your first reusable exercise.
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {items.map((item) => {
            const meta = SECTION_CATEGORY_META[item.category];
            return (
              <div
                key={item.id}
                className="rounded-xl border border-slate-200 bg-white p-4 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900">{item.title}</h3>
                  <span className="shrink-0 rounded bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                    {item.cefr_level}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {meta && (
                    <span className={`rounded border px-2 py-0.5 text-[10px] font-semibold ${meta.badgeClass}`}>
                      {meta.shortLabel}
                    </span>
                  )}
                  {item.tags.map((t) => (
                    <span
                      key={t}
                      className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600"
                    >
                      #{t}
                    </span>
                  ))}
                </div>
                {item.source_text && (
                  <p className="text-xs text-slate-500 line-clamp-2">{item.source_text}</p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
