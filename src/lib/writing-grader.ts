import crypto from "node:crypto";
import { InlineComment } from "@/types/exam";

export interface InlineSuggestion {
  quoted_text: string;
  suggestion: string;
  reason: string;
  category: "grammar" | "vocabulary" | "coherence" | "task";
  start_offset?: number | null;
  end_offset?: number | null;
}

export interface WritingRubricResult {
  engine: "python_fastapi" | "gemini" | "offline_fallback";
  overall_score: number;
  max_score: number;
  ielts_band: number;
  cefr_band: string;
  criteria: {
    task_response: number;
    coherence_cohesion: number;
    lexical_resource: number;
    grammatical_accuracy: number;
  };
  summary: string;
  inline_suggestions: InlineSuggestion[];
  improved_rewrite: string;
}

const CONNECTORS = [
  "however",
  "moreover",
  "furthermore",
  "consequently",
  "therefore",
  "nevertheless",
  "although",
  "whereas",
  "while",
  "additionally",
  "for instance",
  "for example",
  "in contrast",
  "on the other hand",
  "as a result",
  "ultimately",
  "specifically",
  "meanwhile",
];

const COMMON_ERRORS: Array<{
  pattern: RegExp;
  suggestion: string;
  reason: string;
  category: "grammar" | "vocabulary" | "coherence" | "task";
}> = [
  { pattern: /\bmore\s+better\b/i, suggestion: "better", reason: "Double comparative; use 'better' alone.", category: "grammar" },
  { pattern: /\bpeoples\b/i, suggestion: "people", reason: "'People' is already plural.", category: "grammar" },
  { pattern: /\binformations\b/i, suggestion: "information", reason: "'Information' is uncountable.", category: "grammar" },
  { pattern: /\bmake\s+homework\b/i, suggestion: "do / assign homework", reason: "Unnatural collocation with 'homework'.", category: "vocabulary" },
  { pattern: /\bbecause\b[^.]{0,40}\btherefore\b/i, suggestion: "remove 'therefore'", reason: "Redundant double cause-effect connector.", category: "coherence" },
  { pattern: /\bvery\s+big\b/i, suggestion: "substantial / significant", reason: "Upgrade modifier to academic register.", category: "vocabulary" },
  { pattern: /\bvery\s+good\b/i, suggestion: "compelling / effective", reason: "Use a more precise C1 adjective.", category: "vocabulary" },
  { pattern: /\bvery\s+bad\b/i, suggestion: "detrimental / severe", reason: "Use a more academic adjective.", category: "vocabulary" },
  { pattern: /\ba\s+lot\s+of\b/i, suggestion: "numerous / considerable", reason: "Prefer formal quantifiers in essays.", category: "vocabulary" },
];

function bandToCefr(band: number): string {
  if (band >= 8.5) return "C2";
  if (band >= 7.0) return "C1";
  if (band >= 5.5) return "B2";
  if (band >= 4.0) return "B1";
  return "A2";
}

function clampBand(val: number): number {
  return Math.round(Math.max(2.0, Math.min(9.0, val)) * 2) / 2;
}

export function locateInlineOffsets(
  essay: string,
  suggestions: InlineSuggestion[]
): InlineSuggestion[] {
  const lower = essay.toLowerCase();
  return suggestions.map((sug) => {
    const q = (sug.quoted_text || "").trim();
    if (!q) return sug;
    let start = essay.indexOf(q);
    if (start === -1) start = lower.indexOf(q.toLowerCase());
    if (start >= 0) {
      return { ...sug, start_offset: start, end_offset: start + q.length };
    }
    return sug;
  });
}

export function suggestionsToInlineComments(
  essay: string,
  suggestions: InlineSuggestion[]
): InlineComment[] {
  const positioned = locateInlineOffsets(essay, suggestions);
  const now = new Date().toISOString();
  return positioned
    .filter((s) => typeof s.start_offset === "number" && typeof s.end_offset === "number")
    .map((s) => ({
      id: crypto.randomUUID(),
      startOffset: s.start_offset!,
      endOffset: s.end_offset!,
      quotedText: essay.slice(s.start_offset!, s.end_offset!),
      comment: `[${s.category.toUpperCase()}] ${s.reason} → Try: "${s.suggestion}"`,
      createdAt: now,
    }));
}

export function gradeEssayOffline(
  _prompt: string,
  essay: string,
  maxScore = 10
): WritingRubricResult {
  const words = essay.match(/[A-Za-z0-9'-]+/g) ?? [];
  const wordCount = words.length;
  const unique = new Set(words.map((w) => w.toLowerCase()));
  const ttr = unique.size / Math.max(1, wordCount);
  const avgLen = words.reduce((s, w) => s + w.length, 0) / Math.max(1, wordCount);
  const sentences = essay.split(/[.!?]+/).map((s) => s.trim()).filter(Boolean);
  const avgSentLen = wordCount / Math.max(1, sentences.length);
  const lower = essay.toLowerCase();
  const connectors = CONNECTORS.filter((c) => lower.includes(c)).length;

  const rawSuggestions: InlineSuggestion[] = [];
  for (const err of COMMON_ERRORS) {
    const m = essay.match(err.pattern);
    if (m) {
      rawSuggestions.push({
        quoted_text: m[0],
        suggestion: err.suggestion,
        reason: err.reason,
        category: err.category,
      });
    }
  }
  const suggestions = locateInlineOffsets(essay, rawSuggestions);
  const errHits = suggestions.length;

  const criteria = {
    task_response: clampBand(4.0 + Math.min(3.5, wordCount / 55) + (sentences.length >= 5 ? 1.0 : 0)),
    coherence_cohesion: clampBand(
      4.0 + Math.min(3.5, connectors * 0.85) + (avgSentLen >= 12 && avgSentLen <= 28 ? 1.0 : 0.3)
    ),
    lexical_resource: clampBand(
      3.5 + Math.min(3.0, (avgLen - 3.5) * 1.4) + Math.min(2.0, ttr * 2.3) - errHits * 0.25
    ),
    grammatical_accuracy: clampBand(
      5.5 + (avgSentLen >= 12 && avgSentLen <= 28 ? 1.5 : 0) + (wordCount >= 120 ? 1.0 : 0) - errHits * 0.65
    ),
  };

  const ieltsBand =
    Math.round(
      ((criteria.task_response +
        criteria.coherence_cohesion +
        criteria.lexical_resource +
        criteria.grammatical_accuracy) /
        4) *
        2
    ) / 2;
  const overallScore = Math.round(((ieltsBand / 9) * maxScore) * 2) / 2;
  const cefr = bandToCefr(ieltsBand);

  return {
    engine: "offline_fallback",
    overall_score: overallScore,
    max_score: maxScore,
    ielts_band: ieltsBand,
    cefr_band: cefr,
    criteria,
    summary: `Estimated ${cefr} (IELTS ~${ieltsBand.toFixed(1)}) across ${wordCount} words and ${sentences.length} sentence(s). Detected ${connectors} cohesive device(s) and ${errHits} common language issue(s).`,
    inline_suggestions: suggestions,
    improved_rewrite:
      "To elevate this response to a C1+ register, anchor each paragraph with a crisp topic sentence, integrate precise academic collocations, and vary complex clause structures while maintaining clear cohesion.",
  };
}
