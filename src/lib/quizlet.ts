import { VocabularyItemRecord } from "@/types/exam";
import { expandAcceptedAnswers, normalizeAnswer } from "./grading";

export function speakEnglish(text: string): void {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  const cleaned = text.trim();
  if (!cleaned) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(cleaned);
    utter.lang = "en-US";
    utter.rate = 0.95;
    window.speechSynthesis.speak(utter);
  } catch {
    // Ignore browser speech errors gracefully
  }
}

export function maskWordHint(word: string): string {
  return word
    .trim()
    .split(/\s+/)
    .map((tok) => {
      if (tok.length <= 1) return tok;
      return (
        tok[0] +
        tok
          .slice(1)
          .replace(/[a-zA-Z0-9\u00C0-\u024F\u1E00-\u1EFF]/g, "_")
      );
    })
    .join(" ");
}

export function isVocabAnswerMatch(input: string, expected: string): boolean {
  const normInput = normalizeAnswer(input);
  if (!normInput) return false;
  const rawParts = expected.split(/[\/|;]/);
  for (const part of rawParts) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    if (expandAcceptedAnswers(trimmed).includes(normInput)) return true;
    if (normalizeAnswer(trimmed) === normInput) return true;
  }
  return false;
}

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function generateQuizletOptions(
  target: VocabularyItemRecord,
  pool: VocabularyItemRecord[],
  field: "meaning" | "word",
  count = 4
): string[] {
  const targetVal = (field === "meaning" ? target.meaning : target.word).trim();
  if (!targetVal) return [];

  const normTarget = normalizeAnswer(targetVal);
  const distractors: string[] = [];
  const seen = new Set<string>([normTarget]);

  for (const item of shuffleArray(pool)) {
    if (item.id === target.id) continue;
    const cand = (field === "meaning" ? item.meaning : item.word).trim();
    if (!cand) continue;
    const normCand = normalizeAnswer(cand);
    if (seen.has(normCand)) continue;
    seen.add(normCand);
    distractors.push(cand);
    if (distractors.length >= count - 1) break;
  }

  return shuffleArray([targetVal, ...distractors]);
}

export interface QuizletTestQuestion {
  id: string;
  vocabId: string;
  kind: "mcq" | "tf" | "written";
  prompt: string;
  partOfSpeech: string;
  options?: string[];
  shownPair?: string;
  correctAnswer: string;
  isTrue?: boolean;
  word: string;
  meaning: string;
}

export function generateQuizletTest(
  items: VocabularyItemRecord[],
  opts: {
    count: number;
    includeMcq: boolean;
    includeTf: boolean;
    includeWritten: boolean;
  }
): QuizletTestQuestion[] {
  const usable = items.filter((i) => i.word.trim() && i.meaning.trim());
  if (usable.length === 0) return [];

  const enabledKinds: Array<"mcq" | "tf" | "written"> = [];
  if (opts.includeMcq && usable.length >= 2) enabledKinds.push("mcq");
  if (opts.includeTf && usable.length >= 2) enabledKinds.push("tf");
  if (opts.includeWritten) enabledKinds.push("written");
  if (enabledKinds.length === 0) enabledKinds.push("written");

  const selected = shuffleArray(usable).slice(0, Math.max(1, Math.min(opts.count, usable.length)));

  return selected.map((item, idx) => {
    const kind = enabledKinds[idx % enabledKinds.length];
    if (kind === "mcq") {
      return {
        id: `${item.id}-mcq-${idx}`,
        vocabId: item.id,
        kind: "mcq",
        prompt: item.word,
        partOfSpeech: item.part_of_speech,
        options: generateQuizletOptions(item, usable, "meaning", 4),
        correctAnswer: item.meaning.trim(),
        word: item.word,
        meaning: item.meaning,
      };
    }

    if (kind === "tf") {
      const makeTrue = Math.random() >= 0.5;
      let shownMeaning = item.meaning.trim();
      if (!makeTrue) {
        const other = usable.find(
          (o) => o.id !== item.id && normalizeAnswer(o.meaning) !== normalizeAnswer(item.meaning)
        );
        if (other) {
          shownMeaning = other.meaning.trim();
        }
      }
      const actuallyTrue = normalizeAnswer(shownMeaning) === normalizeAnswer(item.meaning);
      return {
        id: `${item.id}-tf-${idx}`,
        vocabId: item.id,
        kind: "tf",
        prompt: item.word,
        shownPair: shownMeaning,
        partOfSpeech: item.part_of_speech,
        correctAnswer: actuallyTrue ? "True" : "False",
        isTrue: actuallyTrue,
        word: item.word,
        meaning: item.meaning,
      };
    }

    return {
      id: `${item.id}-wr-${idx}`,
      vocabId: item.id,
      kind: "written",
      prompt: item.meaning.trim(),
      partOfSpeech: item.part_of_speech,
      correctAnswer: item.word.trim(),
      word: item.word,
      meaning: item.meaning,
    };
  });
}

export interface MatchTile {
  id: string;
  vocabId: string;
  side: "word" | "meaning";
  text: string;
}

export function buildFlashcardSessionIds(
  items: VocabularyItemRecord[],
  options: { onlyUnmastered?: boolean; shuffle?: boolean } = {}
): string[] {
  const filtered = options.onlyUnmastered
    ? items.filter((i) => !i.mastered)
    : items;
  const ids = filtered.map((i) => i.id);
  return options.shuffle ? shuffleArray(ids) : ids;
}

export function buildMatchTiles(
  items: VocabularyItemRecord[],
  maxPairs = 6
): MatchTile[] {
  const usable = shuffleArray(
    items.filter((i) => i.word.trim() && i.meaning.trim())
  ).slice(0, Math.max(1, maxPairs));

  const tiles: MatchTile[] = [];
  for (const item of usable) {
    tiles.push({
      id: `${item.id}-w`,
      vocabId: item.id,
      side: "word",
      text: item.word.trim(),
    });
    tiles.push({
      id: `${item.id}-m`,
      vocabId: item.id,
      side: "meaning",
      text: item.meaning.trim(),
    });
  }
  return shuffleArray(tiles);
}

export function parseBulkVocabLines(
  raw: string
): Array<{ word: string; part_of_speech: string; meaning: string }> {
  const results: Array<{ word: string; part_of_speech: string; meaning: string }> = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    let left = trimmed;
    let meaning = "";

    if (trimmed.includes("\t")) {
      const idx = trimmed.indexOf("\t");
      left = trimmed.slice(0, idx).trim();
      meaning = trimmed.slice(idx + 1).trim();
    } else if (/\s+[-–—]\s+/.test(trimmed)) {
      const m = trimmed.match(/^(.*?)\s+[-–—]\s+(.+)$/);
      if (m) {
        left = m[1].trim();
        meaning = m[2].trim();
      }
    } else if (trimmed.includes(":")) {
      const idx = trimmed.indexOf(":");
      left = trimmed.slice(0, idx).trim();
      meaning = trimmed.slice(idx + 1).trim();
    } else if (trimmed.includes(" - ")) {
      const idx = trimmed.indexOf(" - ");
      left = trimmed.slice(0, idx).trim();
      meaning = trimmed.slice(idx + 3).trim();
    }

    let word = left;
    let part_of_speech = "";
    const posMatch = left.match(/^(.+?)\s*\(([^()]{1,24})\)\s*$/);
    if (posMatch) {
      word = posMatch[1].trim();
      part_of_speech = posMatch[2].trim();
    }

    if (word) {
      results.push({ word, part_of_speech, meaning });
    }
  }
  return results;
}
