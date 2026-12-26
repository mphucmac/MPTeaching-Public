"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeftRight,
  BookMarked,
  Brain,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Copy,
  Grid2x2,
  Layers,
  List,
  Loader2,
  Pencil,
  PenTool,
  Plus,
  RotateCw,
  Search,
  Shuffle,
  Trash2,
  Upload,
  Volume2,
  X,
} from "lucide-react";
import { extractFsrsCard, FsrsRating, isCardDue, previewFsrsIntervals } from "@/lib/fsrs";
import { buildFlashcardSessionIds, parseBulkVocabLines, speakEnglish } from "@/lib/quizlet";
import { VOCABULARY_MIGRATION_SQL } from "@/lib/vocabulary";
import { VocabularyItemRecord } from "@/types/exam";
import {
  QuizletLearnMode,
  QuizletMatchMode,
  QuizletTestMode,
  QuizletWriteMode,
} from "./QuizletStudyModes";

interface VocabularyNotebookProps {
  role: "tutor" | "student";
  studentId?: string;
  assignmentId?: string;
  assignmentOptions?: Array<{ id: string; title: string }>;
  compact?: boolean;
  onCountChange?: (total: number, mastered: number) => void;
}

type StudyViewMode = "list" | "flashcards" | "learn" | "write" | "match" | "test";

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

  const [viewMode, setViewMode] = useState<StudyViewMode>("list");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "learning" | "mastered">("all");
  const [unitFilter, setUnitFilter] = useState<string>("all");
  const [sessionFilter, setSessionFilter] = useState<string>("all");

  // Add/Edit form state
  const [showForm, setShowForm] = useState(false);
  const [showBulkImport, setShowBulkImport] = useState(false);
  const [bulkText, setBulkText] = useState("");
  const [bulkUnitName, setBulkUnitName] = useState("");
  const [bulkImporting, setBulkImporting] = useState(false);
  const [bulkMessage, setBulkMessage] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [formWord, setFormWord] = useState("");
  const [formPos, setFormPos] = useState("");
  const [formMeaning, setFormMeaning] = useState("");
  const [formExample, setFormExample] = useState("");
  const [formNotes, setFormNotes] = useState("");
  const [formUnitName, setFormUnitName] = useState("");
  const [formAssignmentId, setFormAssignmentId] = useState(assignmentId ?? "");
  const [saving, setSaving] = useState(false);

  // Flashcards state (snapshotted session deck so rating never skips cards mid-round)
  const [cardFilter, setCardFilter] = useState<"all" | "unmastered" | "due">("all");
  const [cardFront, setCardFront] = useState<"term" | "meaning">("term");
  const [cardIndex, setCardIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [deckFinished, setDeckFinished] = useState(false);
  const [flashcardDeckIds, setFlashcardDeckIds] = useState<string[]>([]);
  const [flashcardRatings, setFlashcardRatings] = useState<Record<string, FsrsRating>>({});
  const lastSnapshottedKeyRef = useRef<string | null>(null);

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
    setFormUnitName(
      unitFilter !== "all" && unitFilter !== "__uncategorized__" ? unitFilter : ""
    );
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
    setFormUnitName(item.unit_name ?? "");
    setFormAssignmentId(item.assignment_id ?? "");
    setShowBulkImport(false);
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
        unit_name: formUnitName.trim(),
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

  const handleBulkImport = async () => {
    const parsed = parseBulkVocabLines(bulkText);
    if (parsed.length === 0) {
      setError("No valid lines detected. Use 'word - meaning' or tab-separated format.");
      return;
    }
    setBulkImporting(true);
    setError(null);
    setBulkMessage(null);
    let added = 0;
    const created: VocabularyItemRecord[] = [];
    for (const entry of parsed) {
      try {
        const res = await fetch(baseEndpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            word: entry.word,
            part_of_speech: entry.part_of_speech,
            meaning: entry.meaning,
            example: "",
            notes: "",
            unit_name: bulkUnitName.trim(),
            assignmentId: assignmentId ?? null,
          }),
        });
        const data = await res.json();
        if (res.ok && data.item) {
          created.push(data.item as VocabularyItemRecord);
          added += 1;
        } else if (data.tableMissing) {
          setTableMissing(true);
          break;
        }
      } catch {
        // skip failing line
      }
    }
    if (created.length > 0) {
      setItems((prev) => {
        const next = [...created.reverse(), ...prev];
        emitCounts(next);
        return next;
      });
      setBulkText("");
      setBulkMessage(`Imported ${added} of ${parsed.length} words!`);
      setTimeout(() => setBulkMessage(null), 3000);
    }
    setBulkImporting(false);
  };

  const toggleMastered = useCallback(
    async (item: VocabularyItemRecord, target?: boolean) => {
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
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [baseEndpoint]
  );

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

  const unitStats = useMemo(() => {
    const map = new Map<string, { name: string; total: number; mastered: number }>();
    let uncategorizedTotal = 0;
    let uncategorizedMastered = 0;
    for (const item of items) {
      const u = (item.unit_name ?? "").trim();
      if (!u) {
        uncategorizedTotal += 1;
        if (item.mastered) uncategorizedMastered += 1;
      } else {
        const entry = map.get(u) ?? { name: u, total: 0, mastered: 0 };
        entry.total += 1;
        if (item.mastered) entry.mastered += 1;
        map.set(u, entry);
      }
    }
    const units = Array.from(map.values()).sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" })
    );
    return { units, uncategorizedTotal, uncategorizedMastered };
  }, [items]);

  const unitNames = useMemo(() => unitStats.units.map((u) => u.name), [unitStats]);

  const sessionFilteredItems = useMemo(() => {
    let base = items;
    if (!assignmentId && unitFilter !== "all") {
      if (unitFilter === "__uncategorized__") {
        base = base.filter((i) => !(i.unit_name ?? "").trim());
      } else {
        base = base.filter((i) => (i.unit_name ?? "").trim() === unitFilter);
      }
    }
    if (sessionFilter === "all" || assignmentId) return base;
    if (sessionFilter === "general") return base.filter((i) => !i.assignment_id);
    return base.filter((i) => i.assignment_id === sessionFilter);
  }, [items, unitFilter, sessionFilter, assignmentId]);

  const sessionFilteredItemsRef = useRef(sessionFilteredItems);
  sessionFilteredItemsRef.current = sessionFilteredItems;

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sessionFilteredItems.filter((item) => {
      if (statusFilter === "learning" && item.mastered) return false;
      if (statusFilter === "mastered" && !item.mastered) return false;
      if (!q) return true;
      return (
        item.word.toLowerCase().includes(q) ||
        item.meaning.toLowerCase().includes(q) ||
        item.example.toLowerCase().includes(q) ||
        item.notes.toLowerCase().includes(q) ||
        (item.unit_name ?? "").toLowerCase().includes(q) ||
        (item.assignmentTitle ?? "").toLowerCase().includes(q)
      );
    });
  }, [sessionFilteredItems, search, statusFilter]);

  const rateFsrsCard = useCallback(
    async (item: VocabularyItemRecord, rating: FsrsRating) => {
      const res = await fetch(`${baseEndpoint}/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fsrsRating: rating }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.item) {
          setItems((prev) => {
            const next = prev.map((x) => (x.id === item.id ? (data.item as VocabularyItemRecord) : x));
            emitCounts(next);
            return next;
          });
        }
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [baseEndpoint]
  );

  const flashcardScopeKey = `${assignmentId ?? ""}::${unitFilter}::${sessionFilter}::${cardFilter}`;

  const computeCardIds = useCallback(
    (source: VocabularyItemRecord[], filter: "all" | "unmastered" | "due", shuffle?: boolean) => {
      const base =
        filter === "due"
          ? source.filter((i) => isCardDue(i))
          : source;
      return buildFlashcardSessionIds(base, {
        onlyUnmastered: filter === "unmastered",
        shuffle,
      });
    },
    []
  );

  const startFlashcardRound = useCallback(
    (opts?: { filter?: "all" | "unmastered" | "due"; shuffle?: boolean }) => {
      const nextFilter = opts?.filter ?? cardFilter;
      const nextKey = `${assignmentId ?? ""}::${unitFilter}::${sessionFilter}::${nextFilter}`;
      if (opts?.filter !== undefined && opts.filter !== cardFilter) {
        setCardFilter(opts.filter);
      }
      lastSnapshottedKeyRef.current = nextKey;
      setFlashcardDeckIds(computeCardIds(sessionFilteredItemsRef.current, nextFilter, opts?.shuffle));
      setFlashcardRatings({});
      setCardIndex(0);
      setFlipped(false);
      setDeckFinished(false);
    },
    [assignmentId, unitFilter, sessionFilter, cardFilter, computeCardIds]
  );

  // Snapshot flashcard deck only on entry, load completion, or scope change — never on FSRS/mastered updates
  useEffect(() => {
    if (viewMode !== "flashcards") {
      lastSnapshottedKeyRef.current = null;
      return;
    }
    if (loading) return;
    if (lastSnapshottedKeyRef.current !== flashcardScopeKey) {
      lastSnapshottedKeyRef.current = flashcardScopeKey;
      setFlashcardDeckIds(computeCardIds(sessionFilteredItemsRef.current, cardFilter));
      setFlashcardRatings({});
      setCardIndex(0);
      setFlipped(false);
      setDeckFinished(false);
    }
  }, [viewMode, loading, flashcardScopeKey, cardFilter, computeCardIds]);

  // If a user adds their first word while on an empty flashcard deck, load it into the deck
  useEffect(() => {
    if (viewMode !== "flashcards" || loading || flashcardDeckIds.length > 0) return;
    const candidate = computeCardIds(sessionFilteredItems, cardFilter);
    if (candidate.length > 0) {
      setFlashcardDeckIds(candidate);
    }
  }, [viewMode, loading, flashcardDeckIds.length, sessionFilteredItems, cardFilter, computeCardIds]);

  const itemById = useMemo(
    () => new Map(sessionFilteredItems.map((i) => [i.id, i])),
    [sessionFilteredItems]
  );

  const deck = useMemo(
    () =>
      flashcardDeckIds
        .map((id) => itemById.get(id))
        .filter((x): x is VocabularyItemRecord => Boolean(x)),
    [flashcardDeckIds, itemById]
  );

  const safeCardIdx = deck.length > 0 ? Math.min(cardIndex, deck.length - 1) : 0;
  const activeCard = deck[safeCardIdx] ?? null;

  const advanceFlashcardFsrs = useCallback(
    (rating: FsrsRating) => {
      if (!activeCard) return;
      void rateFsrsCard(activeCard, rating);
      setFlashcardRatings((prev) => ({
        ...prev,
        [activeCard.id]: rating,
      }));
      setFlipped(false);
      if (safeCardIdx + 1 >= deck.length) {
        setDeckFinished(true);
      } else {
        setCardIndex(safeCardIdx + 1);
      }
    },
    [activeCard, safeCardIdx, deck.length, rateFsrsCard]
  );

  // Flashcard keyboard shortcuts (Space, ArrowLeft/Right, 1-4 FSRS ratings)
  useEffect(() => {
    if (viewMode !== "flashcards" || showForm || showBulkImport || deckFinished || !activeCard) {
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;

      if (e.code === "Space") {
        e.preventDefault();
        setFlipped((f) => !f);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        setCardIndex((i) => Math.max(0, i - 1));
        setFlipped(false);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        setCardIndex((i) => Math.min(deck.length - 1, i + 1));
        setFlipped(false);
      } else if (e.key === "1") {
        advanceFlashcardFsrs(1);
      } else if (e.key === "2") {
        advanceFlashcardFsrs(2);
      } else if (e.key === "3") {
        advanceFlashcardFsrs(3);
      } else if (e.key === "4") {
        advanceFlashcardFsrs(4);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [viewMode, showForm, showBulkImport, deckFinished, activeCard, deck.length, advanceFlashcardFsrs]);

  const handleShuffle = () => {
    startFlashcardRound({ filter: cardFilter, shuffle: true });
  };

  const masteredCount = items.filter((x) => x.mastered).length;
  const dueTodayCount = items.filter((x) => isCardDue(x)).length;
  const roundKnowCount = Object.values(flashcardRatings).filter((r) => r >= 3).length;
  const roundLearningCount = Object.values(flashcardRatings).filter((r) => r <= 2).length;
  const flashcardProgressPct =
    deck.length > 0 ? Math.round(((safeCardIdx + 1) / deck.length) * 100) : 0;

  const modeTabs: Array<{ id: StudyViewMode; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: "list", label: "Word List", icon: List },
    { id: "flashcards", label: "Flashcards", icon: Layers },
    { id: "learn", label: "Learn", icon: Brain },
    { id: "write", label: "Write", icon: PenTool },
    { id: "match", label: "Match", icon: Grid2x2 },
    { id: "test", label: "Test", icon: ClipboardCheck },
  ];

  return (
    <div
      className={`qz-card rounded-2xl overflow-hidden ${
        compact ? "" : ""
      }`}
    >
      {/* Header */}
      <div className="border-b border-[#EDEFF4] px-6 pt-5 pb-0 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <BookMarked className="h-5 w-5 text-[#4255FF]" />
            <h2 className="text-base font-extrabold text-[#282E3E]">
              {assignmentId ? "Session Vocabulary & Study Set" : "Vocabulary Notebook"}
            </h2>
            <span className="rounded-full bg-[#F6F7FB] px-2.5 py-0.5 text-xs font-bold text-[#282E3E]">
              {items.length} {items.length === 1 ? "word" : "words"}
            </span>
            {items.length > 0 && (
              <>
                <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                  {masteredCount} mastered
                </span>
                <span className="rounded-full bg-[#EEF0FF] px-2.5 py-0.5 text-xs font-semibold text-[#4255FF]">
                  Due today: {dueTodayCount}
                </span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                if (!showBulkImport) {
                  setBulkUnitName(
                    unitFilter !== "all" && unitFilter !== "__uncategorized__" ? unitFilter : ""
                  );
                }
                setShowBulkImport((v) => !v);
              }}
              className="inline-flex items-center gap-1 rounded-xl border border-[#EDEFF4] bg-white px-3 py-1.5 text-xs font-bold text-[#282E3E] hover:bg-[#F6F7FB]"
            >
              <Upload className="h-3.5 w-3.5" />
              Bulk Import
            </button>

            <button
              type="button"
              onClick={() => {
                setShowBulkImport(false);
                if (showForm && !editingId) resetForm();
                else {
                  setEditingId(null);
                  setFormUnitName(
                    unitFilter !== "all" && unitFilter !== "__uncategorized__" ? unitFilter : ""
                  );
                  setShowForm(true);
                }
              }}
              className="inline-flex items-center gap-1 rounded-xl bg-[#4255FF] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#3546E0]"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Word
            </button>
          </div>
        </div>

        {/* 6-Mode Quizlet Underline Study Bar */}
        <div className="flex items-center gap-5 overflow-x-auto">
          {modeTabs.map((tab) => {
            const Icon = tab.icon;
            const active = viewMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setViewMode(tab.id);
                  setFlipped(false);
                  setDeckFinished(false);
                }}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap border-b-[3px] pb-3 text-xs font-bold transition-colors ${
                  active
                    ? "border-[#4255FF] text-[#4255FF]"
                    : "border-transparent text-[#586380] hover:border-[#D9DDE8] hover:text-[#282E3E]"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      <datalist id="unit-suggestions">
        {unitNames.map((u) => (
          <option key={u} value={u} />
        ))}
      </datalist>

      <div className="p-5 space-y-4">
        {/* Unit / Study Set Selector Strip */}
        {!assignmentId && !loading && unitStats.units.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Units / Study Sets
              </p>
              <span className="text-[11px] text-slate-500">
                Studying:{" "}
                <strong className="text-slate-800">
                  {unitFilter === "all"
                    ? `All Words (${items.length})`
                    : unitFilter === "__uncategorized__"
                      ? `General (${unitStats.uncategorizedTotal})`
                      : `${unitFilter} (${sessionFilteredItems.length})`}
                </strong>
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
              <button
                type="button"
                onClick={() => {
                  setUnitFilter("all");
                  setCardIndex(0);
                  setFlipped(false);
                  setDeckFinished(false);
                }}
                className={`rounded-xl border px-3 py-2.5 text-left transition-all ${
                  unitFilter === "all"
                    ? "border-[#4255FF] bg-[#EEF0FF]/70 shadow-xs"
                    : "border-[#EDEFF4] bg-white hover:border-slate-300 hover:bg-[#F6F7FB]"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#282E3E] truncate">All Words</span>
                  <span className="text-[10px] font-semibold text-[#586380] shrink-0">
                    {masteredCount}/{items.length}
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80">
                  <div
                    className="h-full rounded-full bg-emerald-500 transition-all"
                    style={{
                      width: `${items.length > 0 ? Math.round((masteredCount / items.length) * 100) : 0}%`,
                    }}
                  />
                </div>
              </button>

              {unitStats.units.map((u) => {
                const active = unitFilter === u.name;
                const pct = u.total > 0 ? Math.round((u.mastered / u.total) * 100) : 0;
                return (
                  <button
                    key={u.name}
                    type="button"
                    onClick={() => {
                      setUnitFilter(u.name);
                      setCardIndex(0);
                      setFlipped(false);
                      setDeckFinished(false);
                    }}
                    className={`rounded-xl border px-3 py-2.5 text-left transition-all ${
                      active
                        ? "border-teal-600 bg-teal-50/70 shadow-xs"
                        : "border-[#EDEFF4] bg-white hover:border-teal-300 hover:bg-teal-50/20"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#282E3E] truncate" title={u.name}>
                        {u.name}
                      </span>
                      <span className="text-[10px] font-semibold text-[#586380] shrink-0">
                        {u.mastered}/{u.total}
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80">
                      <div
                        className="h-full rounded-full bg-emerald-500 transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </button>
                );
              })}

              {unitStats.uncategorizedTotal > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setUnitFilter("__uncategorized__");
                    setCardIndex(0);
                    setFlipped(false);
                    setDeckFinished(false);
                  }}
                  className={`rounded-xl border px-3 py-2.5 text-left transition-all ${
                    unitFilter === "__uncategorized__"
                      ? "border-slate-700 bg-slate-100 shadow-xs"
                      : "border-[#EDEFF4] bg-white hover:border-slate-300 hover:bg-[#F6F7FB]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#586380] truncate">
                      General / Other
                    </span>
                    <span className="text-[10px] font-semibold text-[#586380] shrink-0">
                      {unitStats.uncategorizedMastered}/{unitStats.uncategorizedTotal}
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80">
                    <div
                      className="h-full rounded-full bg-emerald-500 transition-all"
                      style={{
                        width: `${Math.round(
                          (unitStats.uncategorizedMastered / unitStats.uncategorizedTotal) * 100
                        )}%`,
                      }}
                    />
                  </div>
                </button>
              )}
            </div>
          </div>
        )}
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

        {bulkMessage && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
            {bulkMessage}
          </div>
        )}

        {/* Bulk Import Panel */}
        {showBulkImport && (
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wide text-indigo-700">
                Bulk Import Vocabulary (One per line)
              </h3>
              <button
                type="button"
                onClick={() => setShowBulkImport(false)}
                className="rounded p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-[11px] text-slate-600">
              Paste from Excel/Quizlet/Word using <code>word - meaning</code>,{" "}
              <code>word (pos) - meaning</code>, or tab-separated lines.
            </p>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Target Unit / Study Set (Optional)
              </label>
              <input
                type="text"
                list="unit-suggestions"
                value={bulkUnitName}
                onChange={(e) => setBulkUnitName(e.target.value)}
                placeholder="e.g. Unit 1: Local Community"
                className="w-full sm:w-80 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs focus:border-[#4255FF] focus:outline-none"
              />
            </div>
            <textarea
              rows={5}
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              placeholder={"take advantage of (collocation) - tận dụng\nsustainability (n.) - tính bền vững\ndurable - bền bỉ, lâu dài"}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono focus:border-[#1D4ED8] focus:outline-none"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowBulkImport(false)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={bulkImporting || !bulkText.trim()}
                onClick={() => void handleBulkImport()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
              >
                {bulkImporting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Import Words
              </button>
            </div>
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

            <div className="grid gap-2.5 sm:grid-cols-2">
              {!assignmentId && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Unit / Study Set (Optional)
                  </label>
                  <input
                    type="text"
                    list="unit-suggestions"
                    value={formUnitName}
                    onChange={(e) => setFormUnitName(e.target.value)}
                    placeholder="e.g. Unit 1: Local Community"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-[#4255FF] focus:outline-none"
                  />
                </div>
              )}
              {!assignmentId && assignmentOptions.length > 0 && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Linked Session (Optional)
                  </label>
                  <select
                    value={formAssignmentId}
                    onChange={(e) => setFormAssignmentId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-[#4255FF] focus:outline-none"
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
            </div>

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
        ) : viewMode === "learn" ? (
          <QuizletLearnMode
            items={sessionFilteredItems}
            onMarkMastered={toggleMastered}
          />
        ) : viewMode === "write" ? (
          <QuizletWriteMode
            items={sessionFilteredItems}
            onMarkMastered={toggleMastered}
          />
        ) : viewMode === "match" ? (
          <QuizletMatchMode items={sessionFilteredItems} />
        ) : viewMode === "test" ? (
          <QuizletTestMode items={sessionFilteredItems} />
        ) : viewMode === "flashcards" ? (
          /* --- ENHANCED QUIZLET FLASHCARDS MODE --- */
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                  {(
                    [
                      { id: "all", label: "All Cards" },
                      { id: "due", label: `Due Today (${dueTodayCount})` },
                      { id: "unmastered", label: "Unmastered" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        startFlashcardRound({ filter: opt.id, shuffle: false })
                      }
                      className={`rounded-md px-2.5 py-1 font-semibold transition-colors ${
                        cardFilter === opt.id
                          ? "bg-white text-[#1D4ED8] shadow-xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setCardFront((f) => (f === "term" ? "meaning" : "term"));
                    setFlipped(false);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-600 hover:bg-slate-50"
                >
                  <ArrowLeftRight className="h-3.5 w-3.5" />
                  {cardFront === "term" ? "Term → Meaning" : "Meaning → Term"}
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
              {deck.length > 0 && !deckFinished && (
                <span className="font-semibold text-slate-600">
                  Card {safeCardIdx + 1} of {deck.length}
                </span>
              )}
            </div>

            {deck.length > 0 && !deckFinished && (
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                <div
                  className="h-full rounded-full bg-[#1D4ED8] transition-all duration-200"
                  style={{ width: `${flashcardProgressPct}%` }}
                />
              </div>
            )}

            {!activeCard ? (
              <div className="rounded-xl border-2 border-dashed border-slate-200 bg-slate-50 p-10 text-center text-xs text-slate-500">
                {items.length === 0
                  ? "Add your first word to start practicing with flashcards."
                  : "All cards are mastered! Switch to 'All Cards' to review again."}
              </div>
            ) : deckFinished ? (
              <div className="mx-auto max-w-xl rounded-2xl border border-emerald-200 bg-emerald-50/50 p-10 text-center space-y-4">
                <h3 className="text-lg font-bold text-slate-900">Deck Completed!</h3>
                <p className="text-xs text-slate-600">
                  You reviewed all {deck.length} cards
                  {(roundKnowCount > 0 || roundLearningCount > 0) && (
                    <>
                      {" "}
                      — <strong className="text-emerald-700">Got It: {roundKnowCount}</strong> •{" "}
                      <strong className="text-amber-700">Still Learning: {roundLearningCount}</strong>
                    </>
                  )}
                  . Currently mastered:{" "}
                  <strong>
                    {sessionFilteredItems.filter((i) => i.mastered).length} /{" "}
                    {sessionFilteredItems.length}
                  </strong>
                  .
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {sessionFilteredItems.some((i) => !i.mastered) && (
                    <button
                      type="button"
                      onClick={() =>
                        startFlashcardRound({ filter: "unmastered", shuffle: false })
                      }
                      className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700"
                    >
                      Study Still Learning
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      startFlashcardRound({
                        filter: cardFilter,
                        shuffle: false,
                      })
                    }
                    className="rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
                  >
                    Restart Deck
                  </button>
                </div>
              </div>
            ) : (
              <div className="mx-auto max-w-xl space-y-4">
                <div className="qz-flip-perspective">
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => setFlipped((f) => !f)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") setFlipped((f) => !f);
                    }}
                    className={`qz-flip-card min-h-[300px] cursor-pointer ${
                      flipped ? "is-flipped" : ""
                    }`}
                  >
                    {/* Front Face */}
                    <div className="qz-flip-face qz-card absolute inset-0 rounded-2xl p-8 flex flex-col items-center justify-center text-center gap-3">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          speakEnglish(activeCard.word);
                        }}
                        className="absolute top-4 right-4 rounded-xl border border-[#EDEFF4] bg-white p-2 text-[#586380] hover:bg-[#EEF0FF] hover:text-[#4255FF] transition-colors"
                        title="Pronounce English word"
                      >
                        <Volume2 className="h-4 w-4" />
                      </button>

                      {cardFront === "term" ? (
                        <>
                          <div className="flex flex-wrap items-center justify-center gap-2">
                            {activeCard.part_of_speech && (
                              <span className="rounded-full bg-[#EEF0FF] px-2.5 py-0.5 text-[11px] font-bold text-[#4255FF]">
                                {activeCard.part_of_speech}
                              </span>
                            )}
                            {activeCard.unit_name && (
                              <span className="rounded-full border border-teal-200 bg-teal-50 px-2.5 py-0.5 text-[11px] font-semibold text-teal-700">
                                {activeCard.unit_name}
                              </span>
                            )}
                            {activeCard.mastered && (
                              <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                                Mastered ✓
                              </span>
                            )}
                          </div>
                          <p className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#282E3E]">
                            {activeCard.word}
                          </p>
                          {activeCard.assignmentTitle && (
                            <p className="text-xs font-medium text-[#586380]">
                              {activeCard.assignmentTitle}
                            </p>
                          )}
                        </>
                      ) : (
                        <p className="text-2xl sm:text-3xl font-bold text-[#282E3E] max-w-md">
                          {activeCard.meaning || "(No meaning added yet)"}
                        </p>
                      )}

                      <span className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-[#586380]">
                        <RotateCw className="h-3.5 w-3.5 text-[#4255FF]" />
                        Click or press Space to flip
                      </span>
                    </div>

                    {/* Back Face */}
                    <div className="qz-flip-face qz-flip-back qz-card absolute inset-0 rounded-2xl p-8 flex flex-col items-center justify-center text-center gap-3">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          speakEnglish(activeCard.word);
                        }}
                        className="absolute top-4 right-4 rounded-xl border border-[#EDEFF4] bg-white p-2 text-[#586380] hover:bg-[#EEF0FF] hover:text-[#4255FF] transition-colors"
                        title="Pronounce English word"
                      >
                        <Volume2 className="h-4 w-4" />
                      </button>

                      {cardFront === "term" ? (
                        <>
                          <p className="text-xs font-bold uppercase tracking-wider text-[#4255FF]">
                            {activeCard.word}
                            {activeCard.part_of_speech ? ` (${activeCard.part_of_speech})` : ""}
                          </p>
                          <p className="text-2xl sm:text-3xl font-bold text-[#282E3E] max-w-md">
                            {activeCard.meaning || "(No meaning added yet)"}
                          </p>
                          {activeCard.example && (
                            <p className="text-sm italic text-[#586380] max-w-md">
                              &ldquo;{activeCard.example}&rdquo;
                            </p>
                          )}
                          {activeCard.notes && (
                            <p className="rounded-xl bg-[#F6F7FB] px-3.5 py-2 text-xs text-[#586380] max-w-md">
                              {activeCard.notes}
                            </p>
                          )}
                        </>
                      ) : (
                        <>
                          <div className="flex flex-wrap items-center justify-center gap-2">
                            {activeCard.part_of_speech && (
                              <span className="rounded-full bg-[#EEF0FF] px-2.5 py-0.5 text-[11px] font-bold text-[#4255FF]">
                                {activeCard.part_of_speech}
                              </span>
                            )}
                            {activeCard.unit_name && (
                              <span className="rounded-full border border-teal-200 bg-teal-50 px-2.5 py-0.5 text-[11px] font-semibold text-teal-700">
                                {activeCard.unit_name}
                              </span>
                            )}
                          </div>
                          <p className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#282E3E]">
                            {activeCard.word}
                          </p>
                          {activeCard.example && (
                            <p className="text-sm italic text-[#586380] max-w-md">
                              &ldquo;{activeCard.example}&rdquo;
                            </p>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {(() => {
                  const previews = previewFsrsIntervals(extractFsrsCard(activeCard));
                  return (
                    <div className="space-y-2.5">
                      <div className="grid grid-cols-4 gap-2">
                        {(
                          [
                            { rating: 1 as FsrsRating, label: "Again", cls: "border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100" },
                            { rating: 2 as FsrsRating, label: "Hard", cls: "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100" },
                            { rating: 3 as FsrsRating, label: "Good", cls: "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100" },
                            { rating: 4 as FsrsRating, label: "Easy", cls: "border-sky-300 bg-sky-50 text-sky-800 hover:bg-sky-100" },
                          ] as const
                        ).map((btn) => (
                          <button
                            key={btn.rating}
                            type="button"
                            onClick={() => advanceFlashcardFsrs(btn.rating)}
                            className={`flex flex-col items-center justify-center rounded-xl border px-2 py-2 text-xs font-bold transition-colors ${btn.cls}`}
                          >
                            <span>
                              {btn.label} <span className="opacity-60 font-normal">({btn.rating})</span>
                            </span>
                            <span className="text-[10px] font-mono opacity-80 mt-0.5">
                              {previews[btn.rating]}
                            </span>
                          </button>
                        ))}
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          disabled={safeCardIdx === 0}
                          onClick={() => {
                            setCardIndex((i) => Math.max(0, i - 1));
                            setFlipped(false);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                        >
                          <ChevronLeft className="h-4 w-4" />
                          Prev
                        </button>
                        <p className="text-center text-[11px] text-slate-400">
                          Space = Flip · ←/→ = Navigate · 1-4 = FSRS Rating
                        </p>
                        <button
                          type="button"
                          disabled={safeCardIdx >= deck.length - 1}
                          onClick={() => {
                            setCardIndex((i) => Math.min(deck.length - 1, i + 1));
                            setFlipped(false);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                        >
                          Next
                          <ChevronRight className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })()}
              </div>
            )}
          </div>
        ) : (
          /* --- WORD LIST MODE --- */
          <div className="space-y-3">
            {items.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[200px]">
                  <div className="relative flex-1 min-w-[180px] max-w-sm">
                    <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search word, meaning, or session..."
                      className="w-full rounded-lg border border-slate-200 pl-8 pr-3 py-1.5 text-xs focus:border-[#1D4ED8] focus:outline-none"
                    />
                  </div>

                  {!assignmentId && assignmentOptions.length > 0 && (
                    <select
                      value={sessionFilter}
                      onChange={(e) => setSessionFilter(e.target.value)}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700"
                    >
                      <option value="all">All Sessions</option>
                      <option value="general">General Only</option>
                      {assignmentOptions.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.title}
                        </option>
                      ))}
                    </select>
                  )}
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
                  ? "No vocabulary items saved yet. Click '+ Add Word' or 'Bulk Import' to build this set."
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
                        <button
                          type="button"
                          onClick={() => speakEnglish(item.word)}
                          className="rounded p-0.5 text-slate-400 hover:bg-blue-50 hover:text-[#1D4ED8]"
                          title="Pronounce word"
                        >
                          <Volume2 className="h-3.5 w-3.5" />
                        </button>
                        {item.part_of_speech && (
                          <span className="rounded bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700">
                            {item.part_of_speech}
                          </span>
                        )}
                        {item.unit_name && !assignmentId && (
                          <span className="rounded bg-teal-50 border border-teal-200 px-1.5 py-0.5 text-[10px] font-semibold text-teal-700">
                            {item.unit_name}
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
