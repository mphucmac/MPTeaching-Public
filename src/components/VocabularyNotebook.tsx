"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BookMarked,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Layers,
  List,
  Loader2,
  Pencil,
  Plus,
  RotateCw,
  Search,
  Shuffle,
  Trash2,
  X,
} from "lucide-react";
import { VOCABULARY_MIGRATION_SQL } from "@/lib/vocabulary";
import { VocabularyItemRecord } from "@/types/exam";

interface VocabularyNotebookProps {
  role: "tutor" | "student";
  studentId?: string;
  assignmentId?: string;
  assignmentOptions?: Array<{ id: string; title: string }>;
  compact?: boolean;
  onCountChange?: (total: number, mastered: number) => void;
}

const POS_SUGGESTIONS = ["n.", "v.", "adj.", "adv.", "phr.v.", "idiom", "collocation"];

export default function VocabularyNotebook({
  role,
  studentId,
  assignmentId,
  assignmentOptions = [],
  compact = false,
  onCountChange,
}: VocabularyNotebookProps) {
  const baseEndpoint = useMemo(() => {
    if (role === "tutor" && studentId) {
      return `/api/tutor/students/${studentId}/vocabulary`;
    }
    return `/api/student/vocabulary`;
  }, [role, studentId]);

  const [items, setItems] = useState<VocabularyItemRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [tableMissing, setTableMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedSql, setCopiedSql] = useState(false);

  const [viewMode, setViewMode] = useState<"list" | "flashcards">("list");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "learning" | "mastered">("all");

  // Add/Edit form state
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formWord, setFormWord] = useState("");
  const [formPos, setFormPos] = useState("");
  const [formMeaning, setFormMeaning] = useState("");
  const [formExample, setFormExample] = useState("");
  const [formNotes, setFormNotes] = useState("");
  const [formAssignmentId, setFormAssignmentId] = useState(assignmentId ?? "");
  const [saving, setSaving] = useState(false);

  // Flashcards state
  const [cardOnlyUnmastered, setCardOnlyUnmastered] = useState(false);
  const [cardIndex, setCardIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [shuffleOrder, setShuffleOrder] = useState<string[] | null>(null);

  const load = useCallback(() => {
    if (role === "tutor" && !studentId) return;
    setLoading(true);
    setError(null);
    const qs = assignmentId ? `?assignmentId=${encodeURIComponent(assignmentId)}` : "";
    fetch(`${baseEndpoint}${qs}`)
      .then((r) => r.json())
      .then((d) => {
        if (d.error) {
          setError(d.error);
        } else {
          const loaded = (d.items ?? []) as VocabularyItemRecord[];
          setItems(loaded);
          setTableMissing(Boolean(d.tableMissing));
          onCountChange?.(loaded.length, loaded.filter((x) => x.mastered).length);
        }
      })
      .catch(() => setError("Failed to load vocabulary notebook."))
      .finally(() => setLoading(false));
  }, [baseEndpoint, assignmentId, role, studentId, onCountChange]);

  useEffect(() => {
    load();
  }, [load]);

  const emitCounts = (nextItems: VocabularyItemRecord[]) => {
    onCountChange?.(nextItems.length, nextItems.filter((x) => x.mastered).length);
  };

  const resetForm = () => {
    setEditingId(null);
    setFormWord("");
    setFormPos("");
    setFormMeaning("");
    setFormExample("");
    setFormNotes("");
    setFormAssignmentId(assignmentId ?? "");
    setShowForm(false);
  };

  const openEdit = (item: VocabularyItemRecord) => {
    setEditingId(item.id);
    setFormWord(item.word);
    setFormPos(item.part_of_speech);
    setFormMeaning(item.meaning);
    setFormExample(item.example);
    setFormNotes(item.notes);
    setFormAssignmentId(item.assignment_id ?? "");
    setShowForm(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formWord.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const payload = {
        word: formWord.trim(),
        part_of_speech: formPos.trim(),
        meaning: formMeaning.trim(),
        example: formExample.trim(),
        notes: formNotes.trim(),
        assignmentId: assignmentId ?? (formAssignmentId || null),
      };

      const res = editingId
        ? await fetch(`${baseEndpoint}/${editingId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          })
        : await fetch(baseEndpoint, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });
      const data = await res.json();
      if (!res.ok) {
        if (data.tableMissing) setTableMissing(true);
        setError(data.error || "Could not save vocabulary item.");
        return;
      }

      const savedItem = data.item as VocabularyItemRecord;
      setItems((prev) => {
        const next = editingId
          ? prev.map((x) => (x.id === editingId ? savedItem : x))
          : [savedItem, ...prev];
        emitCounts(next);
        return next;
      });
      resetForm();
    } catch {
      setError("Network error while saving word.");
    } finally {
      setSaving(false);
    }
  };

  const toggleMastered = async (item: VocabularyItemRecord, target?: boolean) => {
    const nextVal = target !== undefined ? target : !item.mastered;
    setItems((prev) => {
      const next = prev.map((x) => (x.id === item.id ? { ...x, mastered: nextVal } : x));
      emitCounts(next);
      return next;
    });
    const res = await fetch(`${baseEndpoint}/${item.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mastered: nextVal }),
    });
    if (!res.ok) {
      setItems((prev) => {
        const reverted = prev.map((x) =>
          x.id === item.id ? { ...x, mastered: !nextVal } : x
        );
        emitCounts(reverted);
        return reverted;
      });
    }
  };

  const handleDelete = async (item: VocabularyItemRecord) => {
    const res = await fetch(`${baseEndpoint}/${item.id}`, { method: "DELETE" });
    if (res.ok) {
      setItems((prev) => {
        const next = prev.filter((x) => x.id !== item.id);
        emitCounts(next);
        return next;
      });
    }
  };

  const handleCopySql = async () => {
    await navigator.clipboard.writeText(VOCABULARY_MIGRATION_SQL);
    setCopiedSql(true);
    setTimeout(() => setCopiedSql(false), 2000);
  };

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (statusFilter === "learning" && item.mastered) return false;
      if (statusFilter === "mastered" && !item.mastered) return false;
      if (!q) return true;
      return (
        item.word.toLowerCase().includes(q) ||
        item.meaning.toLowerCase().includes(q) ||
        item.example.toLowerCase().includes(q) ||
        item.notes.toLowerCase().includes(q) ||
        (item.assignmentTitle ?? "").toLowerCase().includes(q)
      );
    });
  }, [items, search, statusFilter]);

  const deck = useMemo(() => {
    const base = cardOnlyUnmastered ? items.filter((i) => !i.mastered) : items;
    if (!shuffleOrder) return base;
    const orderMap = new Map(shuffleOrder.map((id, idx) => [id, idx]));
    return [...base].sort(
      (a, b) => (orderMap.get(a.id) ?? 9999) - (orderMap.get(b.id) ?? 9999)
    );
  }, [items, cardOnlyUnmastered, shuffleOrder]);

  const safeCardIdx = deck.length > 0 ? Math.min(cardIndex, deck.length - 1) : 0;
  const activeCard = deck[safeCardIdx] ?? null;

  const handleShuffle = () => {
    const ids = items.map((i) => i.id);
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    setShuffleOrder(ids);
    setCardIndex(0);
    setFlipped(false);
  };

  const masteredCount = items.filter((x) => x.mastered).length;

  return (
    <div
      className={`rounded-xl border border-slate-200 bg-white overflow-hidden ${
        compact ? "" : "shadow-xs"
      }`}
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <BookMarked className="h-5 w-5 text-[#1D4ED8]" />
          <h2 className="text-base font-semibold text-slate-900">
            {assignmentId ? "Session Vocabulary & Notes" : "Vocabulary Notebook"}
          </h2>
          <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-bold text-slate-700">
            {items.length} {items.length === 1 ? "word" : "words"}
          </span>
          {items.length > 0 && (
            <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
              {masteredCount} mastered
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
            <button
              type="button"
              onClick={() => setViewMode("list")}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold ${
                viewMode === "list"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <List className="h-3.5 w-3.5" />
              Word List
            </button>
            <button
              type="button"
              onClick={() => {
                setViewMode("flashcards");
                setFlipped(false);
              }}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold ${
                viewMode === "flashcards"
                  ? "bg-[#1D4ED8] text-white shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              Flashcards
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              if (showForm && !editingId) resetForm();
              else {
                setEditingId(null);
                setShowForm(true);
              }
            }}
            className="inline-flex items-center gap-1 rounded-lg bg-[#1D4ED8] px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Word
          </button>
        </div>
      </div>

      <div className="p-5 space-y-4">
        {tableMissing && role === "tutor" && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 space-y-2.5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex items-start gap-2 text-xs text-amber-900">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                <div>
                  <p className="font-bold">One-time Supabase Setup Required</p>
                  <p className="mt-0.5">
                    Run this SQL snippet once in Supabase Dashboard → SQL Editor to enable the
                    Vocabulary Notebook.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleCopySql}
                className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100"
              >
                {copiedSql ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedSql ? "Copied!" : "Copy SQL"}
              </button>
            </div>
            <pre className="overflow-x-auto rounded-lg border border-amber-200 bg-white p-3 text-[11px] font-mono text-slate-800">
              {VOCABULARY_MIGRATION_SQL}
            </pre>
          </div>
        )}

        {error && !tableMissing && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {error}
          </div>
        )}

        {/* Add / Edit Form */}
        {showForm && (
          <form
            onSubmit={handleSubmit}
            className="rounded-xl border border-blue-200 bg-blue-50/40 p-4 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wide text-[#1D4ED8]">
                {editingId ? "Edit Vocabulary Item" : "New Vocabulary Item"}
              </h3>
              <button
                type="button"
                onClick={resetForm}
                className="rounded p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-12">
              <div className="sm:col-span-5">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Word / Phrase *
                </label>
                <input
                  type="text"
                  required
                  value={formWord}
                  onChange={(e) => setFormWord(e.target.value)}
                  placeholder="e.g. take advantage of"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>

              <div className="sm:col-span-3">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Type / Tag
                </label>
                <input
                  type="text"
                  list="pos-suggestions"
                  value={formPos}
                  onChange={(e) => setFormPos(e.target.value)}
                  placeholder="collocation / n. / v."
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-[#1D4ED8] focus:outline-none"
                />
                <datalist id="pos-suggestions">
                  {POS_SUGGESTIONS.map((p) => (
                    <option key={p} value={p} />
                  ))}
                </datalist>
              </div>

              <div className="sm:col-span-4">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Meaning
                </label>
                <input
                  type="text"
                  value={formMeaning}
                  onChange={(e) => setFormMeaning(e.target.value)}
                  placeholder="Meaning / Vietnamese translation"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Example Sentence (Optional)
                </label>
                <input
                  type="text"
                  value={formExample}
                  onChange={(e) => setFormExample(e.target.value)}
                  placeholder="She took advantage of the quiet afternoon."
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Notes (Optional)
                </label>
                <input
                  type="text"
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="Grammar tip, synonym, or common trap..."
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>
            </div>

            {!assignmentId && assignmentOptions.length > 0 && (
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Linked Session (Optional)
                </label>
                <select
                  value={formAssignmentId}
                  onChange={(e) => setFormAssignmentId(e.target.value)}
                  className="w-full sm:w-80 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-[#1D4ED8] focus:outline-none"
                >
                  <option value="">General Vocabulary</option>
                  {assignmentOptions.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.title}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={resetForm}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
              >
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {editingId ? "Save Changes" : "Save Word"}
              </button>
            </div>
          </form>
        )}

        {loading ? (
          <div className="flex items-center justify-center py-8 text-xs text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin mr-2 text-[#1D4ED8]" />
            Loading vocabulary...
          </div>
        ) : viewMode === "flashcards" ? (
          /* --- FLASHCARDS MODE --- */
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setCardOnlyUnmastered((v) => !v);
                    setCardIndex(0);
                    setFlipped(false);
                  }}
                  className={`rounded-lg border px-2.5 py-1 font-semibold ${
                    cardOnlyUnmastered
                      ? "border-amber-300 bg-amber-50 text-amber-800"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  {cardOnlyUnmastered ? "Unmastered Only" : "All Cards"}
                </button>
                <button
                  type="button"
                  onClick={handleShuffle}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-600 hover:bg-slate-50"
                >
                  <Shuffle className="h-3.5 w-3.5" />
                  Shuffle
                </button>
              </div>
              {deck.length > 0 && (
                <span className="font-semibold text-slate-600">
                  Card {safeCardIdx + 1} of {deck.length}
                </span>
              )}
            </div>

            {!activeCard ? (
              <div className="rounded-xl border-2 border-dashed border-slate-200 bg-slate-50 p-10 text-center text-xs text-slate-500">
                {items.length === 0
                  ? "Add your first word to start practicing with flashcards."
                  : "All cards are mastered! Switch to 'All Cards' to review again."}
              </div>
            ) : (
              <div className="mx-auto max-w-xl space-y-4">
                <button
                  type="button"
                  onClick={() => setFlipped((f) => !f)}
                  className={`w-full min-h-[220px] rounded-2xl border-2 p-8 text-center transition-all flex flex-col items-center justify-center gap-3 shadow-xs ${
                    flipped
                      ? "border-emerald-300 bg-emerald-50/40"
                      : "border-blue-200 bg-gradient-to-br from-white to-blue-50/40 hover:border-blue-400"
                  }`}
                >
                  {!flipped ? (
                    <>
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        {activeCard.part_of_speech && (
                          <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-bold text-indigo-700">
                            {activeCard.part_of_speech}
                          </span>
                        )}
                        {activeCard.mastered && (
                          <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                            Mastered ✓
                          </span>
                        )}
                      </div>
                      <p className="text-2xl sm:text-3xl font-bold text-slate-900">
                        {activeCard.word}
                      </p>
                      {activeCard.assignmentTitle && (
                        <p className="text-[11px] font-medium text-slate-500">
                          {activeCard.assignmentTitle}
                        </p>
                      )}
                      <span className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[#1D4ED8]">
                        <RotateCw className="h-3.5 w-3.5" />
                        Click to reveal meaning
                      </span>
                    </>
                  ) : (
                    <>
                      <p className="text-xs font-bold uppercase tracking-wide text-emerald-700">
                        {activeCard.word}
                        {activeCard.part_of_speech ? ` (${activeCard.part_of_speech})` : ""}
                      </p>
                      <p className="text-xl font-bold text-slate-900">
                        {activeCard.meaning || "(No meaning added yet)"}
                      </p>
                      {activeCard.example && (
                        <p className="text-sm italic text-slate-700 max-w-md">
                          &ldquo;{activeCard.example}&rdquo;
                        </p>
                      )}
                      {activeCard.notes && (
                        <p className="rounded-lg bg-white/80 border border-slate-200 px-3 py-1.5 text-xs text-slate-600">
                          {activeCard.notes}
                        </p>
                      )}
                    </>
                  )}
                </button>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={safeCardIdx === 0}
                    onClick={() => {
                      setCardIndex((i) => Math.max(0, i - 1));
                      setFlipped(false);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                  >
                    <ChevronLeft className="h-4 w-4" />
                    Prev
                  </button>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        void toggleMastered(activeCard, false);
                        setFlipped(false);
                        setCardIndex((i) => (i + 1 < deck.length ? i + 1 : 0));
                      }}
                      className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                    >
                      Still Learning
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void toggleMastered(activeCard, true);
                        setFlipped(false);
                        setCardIndex((i) => (i + 1 < deck.length ? i + 1 : 0));
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Got It
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={safeCardIdx >= deck.length - 1}
                    onClick={() => {
                      setCardIndex((i) => Math.min(deck.length - 1, i + 1));
                      setFlipped(false);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                  >
                    Next
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          /* --- WORD LIST MODE --- */
          <div className="space-y-3">
            {items.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="relative flex-1 min-w-[200px] max-w-sm">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search word, meaning, or session..."
                    className="w-full rounded-lg border border-slate-200 pl-8 pr-3 py-1.5 text-xs focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>
                <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
                  {(["all", "learning", "mastered"] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStatusFilter(st)}
                      className={`rounded-md px-2.5 py-1 font-semibold capitalize ${
                        statusFilter === st
                          ? "bg-white text-slate-900 shadow-xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {filteredItems.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-200 bg-slate-50/70 px-4 py-8 text-center text-xs text-slate-500">
                {items.length === 0
                  ? "No vocabulary items saved yet. Click '+ Add Word' to build this notebook."
                  : "No words match your current filter."}
              </p>
            ) : (
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                {filteredItems.map((item) => (
                  <div
                    key={item.id}
                    className={`flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-start sm:justify-between ${
                      item.mastered ? "bg-emerald-50/20" : "bg-white"
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-slate-900">{item.word}</span>
                        {item.part_of_speech && (
                          <span className="rounded bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700">
                            {item.part_of_speech}
                          </span>
                        )}
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 capitalize">
                          {item.created_by_role}
                        </span>
                        {item.assignmentTitle && !assignmentId && (
                          <span className="rounded bg-blue-50 border border-blue-200 px-1.5 py-0.5 text-[10px] font-medium text-[#1D4ED8] truncate max-w-[200px]">
                            {item.assignmentTitle}
                          </span>
                        )}
                      </div>
                      {item.meaning && (
                        <p className="text-xs font-medium text-slate-800">{item.meaning}</p>
                      )}
                      {item.example && (
                        <p className="text-xs italic text-slate-600">
                          &ldquo;{item.example}&rdquo;
                        </p>
                      )}
                      {item.notes && (
                        <p className="text-[11px] text-slate-500">Note: {item.notes}</p>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void toggleMastered(item)}
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                          item.mastered
                            ? "border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                            : "border-slate-200 bg-white text-slate-500 hover:border-emerald-300 hover:text-emerald-700"
                        }`}
                      >
                        <Check className="h-3 w-3" />
                        {item.mastered ? "Mastered" : "Learning"}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEdit(item)}
                        className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                        title="Edit word"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(item)}
                        className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        title="Delete word"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
