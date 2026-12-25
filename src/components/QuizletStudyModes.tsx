"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  ClipboardCheck,
  HelpCircle,
  Play,
  RotateCcw,
  Trophy,
  Volume2,
  XCircle,
} from "lucide-react";
import {
  buildMatchTiles,
  generateQuizletOptions,
  generateQuizletTest,
  isVocabAnswerMatch,
  maskWordHint,
  MatchTile,
  QuizletTestQuestion,
  speakEnglish,
} from "@/lib/quizlet";
import { VocabularyItemRecord } from "@/types/exam";

interface SharedModeProps {
  items: VocabularyItemRecord[];
  onMarkMastered?: (item: VocabularyItemRecord, mastered: boolean) => void;
}

function EmptyMeaningNotice({ minCount = 1 }: { minCount?: number }) {
  return (
    <div className="rounded-xl border-2 border-dashed border-slate-200 bg-slate-50 p-10 text-center space-y-1.5">
      <p className="text-sm font-semibold text-slate-700">
        Need at least {minCount} vocabulary {minCount === 1 ? "word" : "words"} with a meaning
      </p>
      <p className="text-xs text-slate-500">
        Add words with meanings in Word List (or use Bulk Import) to unlock this study mode.
      </p>
    </div>
  );
}

function blankWordInExample(example: string, word: string): string {
  if (!example.trim() || !word.trim()) return "";
  const escaped = word.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(escaped, "gi");
  return re.test(example) ? example.replace(re, "________") : example;
}

/* ============================================================================
   1. QUIZLET LEARN MODE (Adaptive: MCQ → Written → Mastered)
   ============================================================================ */
export function QuizletLearnMode({ items, onMarkMastered }: SharedModeProps) {
  const usable = useMemo(
    () => items.filter((i) => i.word.trim() && i.meaning.trim()),
    [items]
  );
  const usableIdsKey = useMemo(() => usable.map((i) => i.id).join(","), [usable]);
  const usableRef = useRef(usable);
  usableRef.current = usable;

  const [queue, setQueue] = useState<string[]>([]);
  const [stages, setStages] = useState<Record<string, 0 | 1 | 2>>({});
  const [mcqOptions, setMcqOptions] = useState<string[]>([]);
  const [writtenInput, setWrittenInput] = useState("");
  const [showHint, setShowHint] = useState(false);
  const [feedback, setFeedback] = useState<{
    status: "correct" | "wrong";
    expected: string;
    chosen: string;
  } | null>(null);
  const [roundSeed, setRoundSeed] = useState(0);

  const itemMap = useMemo(() => new Map(usable.map((i) => [i.id, i])), [usable]);

  useEffect(() => {
    const ids = usableRef.current.map((i) => i.id);
    const initStages: Record<string, 0 | 1 | 2> = {};
    for (const id of ids) initStages[id] = 0;
    setQueue(ids);
    setStages(initStages);
    setFeedback(null);
    setWrittenInput("");
    setShowHint(false);
  }, [roundSeed, usableIdsKey]);

  const activeId = queue[0] ?? null;
  const activeItem = activeId ? itemMap.get(activeId) ?? null : null;
  const activeStage = activeId ? stages[activeId] ?? 0 : 0;

  useEffect(() => {
    const currentPool = usableRef.current;
    const current = activeId ? currentPool.find((i) => i.id === activeId) ?? null : null;
    if (current && activeStage === 0) {
      setMcqOptions(generateQuizletOptions(current, currentPool, "meaning", 4));
    } else {
      setMcqOptions([]);
    }
    setWrittenInput("");
    setShowHint(false);
  }, [activeId, activeStage, usableIdsKey]);

  if (usable.length < 2) {
    return <EmptyMeaningNotice minCount={2} />;
  }

  const masteredInRound = Object.values(stages).filter((s) => s === 2).length;
  const progressPct = usable.length > 0 ? Math.round((masteredInRound / usable.length) * 100) : 0;

  const advanceQueue = (passed: boolean) => {
    if (!activeItem) return;
    const currentId = activeItem.id;
    const rest = queue.slice(1);

    if (passed) {
      if (activeStage === 0) {
        setStages((prev) => ({ ...prev, [currentId]: 1 }));
        // Re-insert for written recall a couple cards later
        const insertAt = Math.min(2, rest.length);
        const nextQ = [...rest];
        nextQ.splice(insertAt, 0, currentId);
        setQueue(nextQ);
      } else {
        setStages((prev) => ({ ...prev, [currentId]: 2 }));
        setQueue(rest);
        onMarkMastered?.(activeItem, true);
      }
    } else {
      // Missed: keep in queue shortly after
      const insertAt = Math.min(2, rest.length);
      const nextQ = [...rest];
      nextQ.splice(insertAt, 0, currentId);
      setQueue(nextQ);
      onMarkMastered?.(activeItem, false);
    }
    setFeedback(null);
    setWrittenInput("");
    setShowHint(false);
  };

  const handleMcqPick = (opt: string) => {
    if (!activeItem || feedback) return;
    const ok = isVocabAnswerMatch(opt, activeItem.meaning);
    setFeedback({
      status: ok ? "correct" : "wrong",
      expected: activeItem.meaning,
      chosen: opt,
    });
  };

  const handleWrittenCheck = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!activeItem || feedback || !writtenInput.trim()) return;
    const ok = isVocabAnswerMatch(writtenInput, activeItem.word);
    setFeedback({
      status: ok ? "correct" : "wrong",
      expected: activeItem.word,
      chosen: writtenInput.trim(),
    });
  };

  if (!activeItem) {
    return (
      <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-10 text-center space-y-4">
        <Trophy className="mx-auto h-10 w-10 text-emerald-600" />
        <div>
          <h3 className="text-lg font-bold text-slate-900">Learn Round Complete!</h3>
          <p className="text-xs text-slate-600 mt-1">
            You mastered all {usable.length} words through recognition and written recall.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setRoundSeed((s) => s + 1)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Start Another Round
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
          <span>
            Adaptive Learn • {activeStage === 0 ? "Step 1: Multiple Choice" : "Step 2: Written Recall"}
          </span>
          <span className="text-emerald-700">
            {masteredInRound} / {usable.length} mastered ({progressPct}%)
          </span>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
          <div
            className="h-full rounded-full bg-emerald-500 transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-5 shadow-xs">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1.5">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-indigo-700">
              {activeStage === 0 ? "Term" : "Meaning"}
              {activeItem.part_of_speech && (
                <span className="rounded bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 normal-case">
                  {activeItem.part_of_speech}
                </span>
              )}
            </span>
            <p className="text-2xl font-bold text-slate-900">
              {activeStage === 0 ? activeItem.word : activeItem.meaning}
            </p>
            {activeStage === 1 && activeItem.example && (
              <p className="text-xs italic text-slate-500">
                &ldquo;{blankWordInExample(activeItem.example, activeItem.word)}&rdquo;
              </p>
            )}
          </div>
          {activeStage === 0 && (
            <button
              type="button"
              onClick={() => speakEnglish(activeItem.word)}
              className="rounded-lg border border-slate-200 bg-slate-50 p-2 text-slate-600 hover:bg-blue-50 hover:text-[#1D4ED8]"
              title="Pronounce word"
            >
              <Volume2 className="h-4 w-4" />
            </button>
          )}
        </div>

        {activeStage === 0 ? (
          <div className="grid gap-2.5 sm:grid-cols-2">
            {mcqOptions.map((opt) => {
              const isSelectedWrong =
                feedback?.status === "wrong" && feedback.chosen === opt;
              const isExpected =
                feedback !== null && isVocabAnswerMatch(opt, activeItem.meaning);

              let cls = "border-slate-200 bg-white text-slate-800 hover:border-blue-400 hover:bg-blue-50/50";
              if (isExpected) {
                cls = "border-emerald-500 bg-emerald-50 text-emerald-900 ring-1 ring-emerald-500";
              } else if (isSelectedWrong) {
                cls = "border-rose-400 bg-rose-50 text-rose-900 ring-1 ring-rose-400";
              }

              return (
                <button
                  key={opt}
                  type="button"
                  disabled={feedback !== null}
                  onClick={() => handleMcqPick(opt)}
                  className={`rounded-xl border px-4 py-3 text-left text-sm font-medium transition-colors ${cls}`}
                >
                  {opt}
                </button>
              );
            })}
          </div>
        ) : (
          <form onSubmit={handleWrittenCheck} className="space-y-3">
            <input
              type="text"
              autoFocus
              disabled={feedback !== null}
              value={writtenInput}
              onChange={(e) => setWrittenInput(e.target.value)}
              placeholder="Type the English word or phrase..."
              className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm font-semibold focus:border-[#1D4ED8] focus:outline-none"
            />
            {showHint && (
              <p className="font-mono text-xs font-bold tracking-widest text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5">
                Hint: {maskWordHint(activeItem.word)}
              </p>
            )}
            {feedback === null && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setShowHint(true)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  <HelpCircle className="h-3.5 w-3.5" />
                  Hint
                </button>
                <button
                  type="submit"
                  disabled={!writtenInput.trim()}
                  className="rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
                >
                  Check Answer
                </button>
              </div>
            )}
          </form>
        )}

        {feedback && (
          <div
            className={`rounded-xl border p-4 space-y-3 text-xs ${
              feedback.status === "correct"
                ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                : "border-rose-200 bg-rose-50 text-rose-900"
            }`}
          >
            <div className="flex items-center gap-2 font-bold text-sm">
              {feedback.status === "correct" ? (
                <>
                  <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                  Correct!
                </>
              ) : (
                <>
                  <XCircle className="h-5 w-5 text-rose-600" />
                  Not quite — keep practicing this one
                </>
              )}
            </div>
            {feedback.status === "wrong" && (
              <div className="space-y-1">
                <p>
                  <strong>Your answer:</strong> {feedback.chosen}
                </p>
                <p>
                  <strong>Correct answer:</strong>{" "}
                  <span className="font-bold text-emerald-800">{feedback.expected}</span>
                </p>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-end gap-2">
              {feedback.status === "wrong" && (
                <button
                  type="button"
                  onClick={() => advanceQueue(true)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Override: I was right
                </button>
              )}
              <button
                type="button"
                onClick={() => advanceQueue(feedback.status === "correct")}
                className="rounded-lg bg-[#1D4ED8] px-4 py-1.5 font-semibold text-white hover:bg-blue-800"
              >
                Continue →
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/* ============================================================================
   2. QUIZLET WRITE / SPELL MODE
   ============================================================================ */
export function QuizletWriteMode({ items, onMarkMastered }: SharedModeProps) {
  const usable = useMemo(
    () => items.filter((i) => i.word.trim() && i.meaning.trim()),
    [items]
  );
  const usableIdsKey = useMemo(() => usable.map((i) => i.id).join(","), [usable]);
  const usableRef = useRef(usable);
  usableRef.current = usable;
  const advanceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [roundIds, setRoundIds] = useState<string[]>([]);
  const [cursor, setCursor] = useState(0);
  const [correctIds, setCorrectIds] = useState<string[]>([]);
  const [wrongIds, setWrongIds] = useState<string[]>([]);
  const [input, setInput] = useState("");
  const [showHint, setShowHint] = useState(false);
  const [copyToContinue, setCopyToContinue] = useState(false);
  const [lastResult, setLastResult] = useState<"correct" | "wrong" | null>(null);

  const itemMap = useMemo(() => new Map(usable.map((i) => [i.id, i])), [usable]);

  const clearAdvanceTimer = () => {
    if (advanceTimerRef.current !== null) {
      clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
  };

  const startRound = (ids: string[]) => {
    clearAdvanceTimer();
    setRoundIds(ids);
    setCursor(0);
    setCorrectIds([]);
    setWrongIds([]);
    setInput("");
    setShowHint(false);
    setCopyToContinue(false);
    setLastResult(null);
  };

  useEffect(() => {
    startRound(usableRef.current.map((i) => i.id));
    return clearAdvanceTimer;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usableIdsKey]);

  if (usable.length === 0) {
    return <EmptyMeaningNotice minCount={1} />;
  }

  const activeId = roundIds[cursor] ?? null;
  const activeItem = activeId ? itemMap.get(activeId) ?? null : null;

  const moveNext = () => {
    clearAdvanceTimer();
    setCursor((c) => c + 1);
    setInput("");
    setShowHint(false);
    setCopyToContinue(false);
    setLastResult(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeItem || !input.trim()) return;

    const ok = isVocabAnswerMatch(input, activeItem.word);

    if (copyToContinue) {
      if (ok) {
        moveNext();
      }
      return;
    }

    if (lastResult === "correct") return;

    if (ok) {
      setCorrectIds((prev) => [...prev, activeItem.id]);
      setLastResult("correct");
      onMarkMastered?.(activeItem, true);
      clearAdvanceTimer();
      advanceTimerRef.current = setTimeout(moveNext, 650);
    } else {
      setWrongIds((prev) =>
        prev.includes(activeItem.id) ? prev : [...prev, activeItem.id]
      );
      setLastResult("wrong");
      setCopyToContinue(true);
      setInput("");
      onMarkMastered?.(activeItem, false);
    }
  };

  const handleDontKnow = () => {
    if (!activeItem) return;
    setWrongIds((prev) =>
      prev.includes(activeItem.id) ? prev : [...prev, activeItem.id]
    );
    setLastResult("wrong");
    setCopyToContinue(true);
    setInput("");
  };

  if (!activeItem) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center space-y-4">
        <Trophy className="mx-auto h-10 w-10 text-[#1D4ED8]" />
        <div>
          <h3 className="text-lg font-bold text-slate-900">Write Round Complete!</h3>
          <p className="text-sm text-slate-600 mt-1">
            Correct: <strong className="text-emerald-700">{correctIds.length}</strong> • Missed:{" "}
            <strong className="text-rose-700">{wrongIds.length}</strong>
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          {wrongIds.length > 0 && (
            <button
              type="button"
              onClick={() => startRound(wrongIds)}
              className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700"
            >
              Retry Missed Words ({wrongIds.length})
            </button>
          )}
          <button
            type="button"
            onClick={() => startRound(usable.map((i) => i.id))}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Start New Round
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="grid grid-cols-3 gap-2 text-center text-xs">
        <div className="rounded-lg border border-slate-200 bg-slate-50 py-2 font-semibold text-slate-700">
          Remaining: {Math.max(0, roundIds.length - cursor)}
        </div>
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 py-2 font-semibold text-emerald-700">
          Correct: {correctIds.length}
        </div>
        <div className="rounded-lg border border-rose-200 bg-rose-50 py-2 font-semibold text-rose-700">
          Missed: {wrongIds.length}
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4 shadow-xs"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-[11px] font-bold uppercase text-slate-500">
              <span>Write / Spell the English Term</span>
              {activeItem.part_of_speech && (
                <span className="rounded bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 normal-case text-indigo-700">
                  {activeItem.part_of_speech}
                </span>
              )}
            </div>
            <p className="text-xl font-bold text-slate-900">{activeItem.meaning}</p>
            {activeItem.example && (
              <p className="text-xs italic text-slate-600">
                &ldquo;{blankWordInExample(activeItem.example, activeItem.word)}&rdquo;
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => speakEnglish(activeItem.word)}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-xs font-semibold text-sky-800 hover:bg-sky-100"
            title="Hear pronunciation (Spell mode)"
          >
            <Volume2 className="h-3.5 w-3.5" />
            Listen
          </button>
        </div>

        {copyToContinue && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900 space-y-1">
            <p className="font-bold">Copy the correct answer to continue:</p>
            <p className="text-base font-bold text-emerald-800">{activeItem.word}</p>
          </div>
        )}

        {lastResult === "correct" && (
          <div className="flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            Correct! Moving to next word...
          </div>
        )}

        <input
          type="text"
          autoFocus
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={
            copyToContinue
              ? `Type "${activeItem.word}" to continue...`
              : "Type the answer and press Enter..."
          }
          className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm font-semibold focus:border-[#1D4ED8] focus:outline-none"
        />

        {showHint && !copyToContinue && (
          <p className="font-mono text-xs font-bold tracking-widest text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5">
            Hint: {maskWordHint(activeItem.word)}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {!copyToContinue && (
              <>
                <button
                  type="button"
                  onClick={() => setShowHint(true)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  <HelpCircle className="h-3.5 w-3.5" />
                  Hint
                </button>
                <button
                  type="button"
                  onClick={handleDontKnow}
                  className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                >
                  Don&apos;t know
                </button>
              </>
            )}
          </div>
          <button
            type="submit"
            disabled={!input.trim()}
            className="rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
          >
            {copyToContinue ? "Verify & Next" : "Check Answer"}
          </button>
        </div>
      </form>
    </div>
  );
}

/* ============================================================================
   3. QUIZLET MATCH GAME (Timed Pairs + Personal Best)
   ============================================================================ */
const MATCH_BEST_KEY = "lexisforge_match_best_ms";

export function QuizletMatchMode({ items }: SharedModeProps) {
  const usable = useMemo(
    () => items.filter((i) => i.word.trim() && i.meaning.trim()),
    [items]
  );
  const usableIdsKey = useMemo(() => usable.map((i) => i.id).join(","), [usable]);
  const usableRef = useRef(usable);
  usableRef.current = usable;

  const [tiles, setTiles] = useState<MatchTile[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [matchedVocabIds, setMatchedVocabIds] = useState<Set<string>>(new Set());
  const [wrongPair, setWrongPair] = useState<string[]>([]);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [penaltyMs, setPenaltyMs] = useState(0);
  const [finishedMs, setFinishedMs] = useState<number | null>(null);
  const [bestMs, setBestMs] = useState<number | null>(null);

  const initBoard = () => {
    setTiles(buildMatchTiles(usableRef.current, 6));
    setSelectedId(null);
    setMatchedVocabIds(new Set());
    setWrongPair([]);
    setStartedAt(null);
    setElapsedMs(0);
    setPenaltyMs(0);
    setFinishedMs(null);
  };

  useEffect(() => {
    initBoard();
    try {
      const saved = Number(localStorage.getItem(MATCH_BEST_KEY));
      if (Number.isFinite(saved) && saved > 0) setBestMs(saved);
    } catch {
      // ignore
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usableIdsKey]);

  useEffect(() => {
    if (!startedAt || finishedMs !== null) return;
    const t = setInterval(() => {
      setElapsedMs(Date.now() - startedAt + penaltyMs);
    }, 100);
    return () => clearInterval(t);
  }, [startedAt, penaltyMs, finishedMs]);

  if (usable.length < 2) {
    return <EmptyMeaningNotice minCount={2} />;
  }

  const totalPairs = Math.floor(tiles.length / 2);

  const handleTileClick = (tile: MatchTile) => {
    if (finishedMs !== null || matchedVocabIds.has(tile.vocabId) || wrongPair.length > 0) return;

    const now = Date.now();
    const effectiveStart = startedAt ?? now;
    if (!startedAt) setStartedAt(now);

    if (!selectedId) {
      setSelectedId(tile.id);
      return;
    }
    if (selectedId === tile.id) {
      setSelectedId(null);
      return;
    }

    const first = tiles.find((t) => t.id === selectedId);
    if (!first) {
      setSelectedId(tile.id);
      return;
    }

    if (first.vocabId === tile.vocabId && first.side !== tile.side) {
      const nextMatched = new Set(matchedVocabIds);
      nextMatched.add(tile.vocabId);
      setMatchedVocabIds(nextMatched);
      setSelectedId(null);

      if (nextMatched.size === totalPairs) {
        const totalTime = now - effectiveStart + penaltyMs;
        setElapsedMs(totalTime);
        setFinishedMs(totalTime);
        if (bestMs === null || totalTime < bestMs) {
          setBestMs(totalTime);
          try {
            localStorage.setItem(MATCH_BEST_KEY, String(totalTime));
          } catch {
            // ignore
          }
        }
      }
    } else {
      setWrongPair([first.id, tile.id]);
      setPenaltyMs((p) => p + 1000);
      setSelectedId(null);
      setTimeout(() => setWrongPair([]), 450);
    }
  };

  const formatSec = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

  if (finishedMs !== null) {
    return (
      <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-10 text-center space-y-4">
        <Trophy className="mx-auto h-10 w-10 text-emerald-600" />
        <div>
          <h3 className="text-xl font-bold text-slate-900">All Matched!</h3>
          <p className="text-3xl font-extrabold text-[#1D4ED8] mt-1 font-mono tabular-nums">
            {formatSec(finishedMs)}
          </p>
          {bestMs !== null && (
            <p className="text-xs font-semibold text-emerald-700 mt-1">
              Personal Best: {formatSec(bestMs)}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={initBoard}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
        >
          <Play className="h-3.5 w-3.5" />
          Play Again
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-3">
          <span className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-1 font-mono font-bold text-[#1D4ED8] tabular-nums">
            Time: {formatSec(elapsedMs)}
          </span>
          {bestMs !== null && (
            <span className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-700">
              Best: {formatSec(bestMs)}
            </span>
          )}
          <span className="text-slate-500">
            Matched: {matchedVocabIds.size} / {totalPairs} (+1s penalty on mismatch)
          </span>
        </div>
        <button
          type="button"
          onClick={initBoard}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-600 hover:bg-slate-50"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Restart
        </button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
        {tiles.map((tile) => {
          const isMatched = matchedVocabIds.has(tile.vocabId);
          const isSelected = selectedId === tile.id;
          const isWrong = wrongPair.includes(tile.id);

          let cls =
            "border-slate-200 bg-white text-slate-900 hover:border-blue-400 hover:bg-blue-50/40";
          if (isMatched) {
            cls = "border-emerald-200 bg-emerald-50/60 text-emerald-700 opacity-35 pointer-events-none scale-95";
          } else if (isWrong) {
            cls = "border-rose-500 bg-rose-50 text-rose-800 ring-2 ring-rose-400";
          } else if (isSelected) {
            cls = "border-[#1D4ED8] bg-blue-50 text-[#1D4ED8] ring-2 ring-[#1D4ED8]";
          }

          return (
            <button
              key={tile.id}
              type="button"
              onClick={() => handleTileClick(tile)}
              className={`min-h-[92px] rounded-xl border-2 p-3 text-center text-xs sm:text-sm font-semibold leading-snug transition-all flex items-center justify-center ${cls}`}
            >
              {tile.text}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ============================================================================
   4. QUIZLET TEST MODE (Configurable MCQ + True/False + Written Exam)
   ============================================================================ */
export function QuizletTestMode({ items }: SharedModeProps) {
  const usable = useMemo(
    () => items.filter((i) => i.word.trim() && i.meaning.trim()),
    [items]
  );
  const usableIdsKey = useMemo(() => usable.map((i) => i.id).join(","), [usable]);
  const usableRef = useRef(usable);
  usableRef.current = usable;

  const [count, setCount] = useState<number>(10);
  const [includeMcq, setIncludeMcq] = useState(true);
  const [includeTf, setIncludeTf] = useState(true);
  const [includeWritten, setIncludeWritten] = useState(true);

  const [questions, setQuestions] = useState<QuizletTestQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [submitted, setSubmitted] = useState(false);

  const buildNewTest = () => {
    setQuestions(
      generateQuizletTest(usableRef.current, {
        count,
        includeMcq,
        includeTf,
        includeWritten,
      })
    );
    setAnswers({});
    setSubmitted(false);
  };

  useEffect(() => {
    if (usableRef.current.length > 0) buildNewTest();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usableIdsKey]);

  if (usable.length === 0) {
    return <EmptyMeaningNotice minCount={1} />;
  }

  const isCorrect = (q: QuizletTestQuestion): boolean => {
    const val = (answers[q.id] ?? "").trim();
    if (!val) return false;
    if (q.kind === "tf") return val === q.correctAnswer;
    return isVocabAnswerMatch(val, q.correctAnswer);
  };

  const correctTotal = submitted ? questions.filter(isCorrect).length : 0;
  const scorePct =
    submitted && questions.length > 0
      ? Math.round((correctTotal / questions.length) * 100)
      : 0;

  return (
    <div className="space-y-4">
      {/* Config Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
            Questions:
            <select
              value={count}
              onChange={(e) => setCount(Number(e.target.value))}
              className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs"
            >
              <option value={5}>5</option>
              <option value={10}>10</option>
              <option value={usable.length}>All ({usable.length})</option>
            </select>
          </label>
          <label className="inline-flex items-center gap-1 cursor-pointer">
            <input
              type="checkbox"
              checked={includeMcq}
              onChange={(e) => setIncludeMcq(e.target.checked)}
            />
            MCQ
          </label>
          <label className="inline-flex items-center gap-1 cursor-pointer">
            <input
              type="checkbox"
              checked={includeTf}
              onChange={(e) => setIncludeTf(e.target.checked)}
            />
            True / False
          </label>
          <label className="inline-flex items-center gap-1 cursor-pointer">
            <input
              type="checkbox"
              checked={includeWritten}
              onChange={(e) => setIncludeWritten(e.target.checked)}
            />
            Written
          </label>
        </div>

        <button
          type="button"
          onClick={buildNewTest}
          className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 font-semibold text-white hover:bg-slate-800"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Generate New Test
        </button>
      </div>

      {/* Score Banner */}
      {submitted && (
        <div
          className={`rounded-xl border p-4 flex flex-wrap items-center justify-between gap-3 ${
            scorePct >= 80
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : scorePct >= 50
              ? "border-amber-200 bg-amber-50 text-amber-900"
              : "border-rose-200 bg-rose-50 text-rose-900"
          }`}
        >
          <div>
            <p className="text-xs font-bold uppercase tracking-wide">Test Result</p>
            <p className="text-2xl font-extrabold">
              {correctTotal} / {questions.length} ({scorePct}%)
            </p>
          </div>
          <button
            type="button"
            onClick={buildNewTest}
            className="rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
          >
            Take Another Test
          </button>
        </div>
      )}

      {/* Question List */}
      <div className="space-y-3">
        {questions.map((q, idx) => {
          const ok = submitted && isCorrect(q);
          const wrong = submitted && !ok;
          const val = answers[q.id] ?? "";

          return (
            <div
              key={q.id}
              className={`rounded-xl border p-4 space-y-3 ${
                ok
                  ? "border-emerald-300 bg-emerald-50/30"
                  : wrong
                  ? "border-rose-300 bg-rose-50/30"
                  : "border-slate-200 bg-white"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-600">
                  <span className="rounded bg-slate-100 px-2 py-0.5">Q{idx + 1}</span>
                  <span className="uppercase text-[10px] tracking-wide text-indigo-700">
                    {q.kind === "mcq"
                      ? "Multiple Choice"
                      : q.kind === "tf"
                      ? "True / False"
                      : "Written"}
                  </span>
                </div>
                {ok && <CheckCircle2 className="h-4 w-4 text-emerald-600" />}
                {wrong && <XCircle className="h-4 w-4 text-rose-600" />}
              </div>

              {q.kind === "tf" ? (
                <div className="space-y-2">
                  <p className="text-sm font-medium text-slate-900">
                    <strong className="text-base">{q.prompt}</strong>{" "}
                    <span className="text-slate-400 mx-1">→</span>{" "}
                    <span className="font-semibold text-slate-800">{q.shownPair}</span>
                  </p>
                  <div className="flex gap-2">
                    {["True", "False"].map((choice) => {
                      const picked = val === choice;
                      return (
                        <button
                          key={choice}
                          type="button"
                          disabled={submitted}
                          onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: choice }))}
                          className={`rounded-lg border px-4 py-1.5 text-xs font-semibold ${
                            picked
                              ? "border-[#1D4ED8] bg-[#1D4ED8] text-white"
                              : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          {choice}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : q.kind === "mcq" ? (
                <div className="space-y-2.5">
                  <p className="text-base font-bold text-slate-900">{q.prompt}</p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {(q.options ?? []).map((opt) => {
                      const picked = val === opt;
                      return (
                        <button
                          key={opt}
                          type="button"
                          disabled={submitted}
                          onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: opt }))}
                          className={`rounded-lg border px-3 py-2 text-left text-xs font-medium ${
                            picked
                              ? "border-[#1D4ED8] bg-blue-50 text-[#1D4ED8] ring-1 ring-[#1D4ED8]"
                              : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <p className="text-sm font-semibold text-slate-900">
                    Meaning: <strong>{q.prompt}</strong>
                  </p>
                  <input
                    type="text"
                    disabled={submitted}
                    value={val}
                    onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                    placeholder="Type the English word or phrase..."
                    className="w-full max-w-md rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>
              )}

              {wrong && (
                <p className="text-xs font-semibold text-emerald-800">
                  Correct answer: {q.correctAnswer}
                  {q.kind === "tf" && !q.isTrue ? ` (Actual meaning: ${q.meaning})` : ""}
                </p>
              )}
            </div>
          );
        })}
      </div>

      {!submitted && questions.length > 0 && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => setSubmitted(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-800"
          >
            <ClipboardCheck className="h-4 w-4" />
            Submit Test
          </button>
        </div>
      )}
    </div>
  );
}
