import { VocabularyItemRecord } from "@/types/exam";

export type FsrsRating = 1 | 2 | 3 | 4; // 1=Again, 2=Hard, 3=Good, 4=Easy
export type FsrsState = "new" | "learning" | "review" | "relearning";

export interface FsrsCardState {
  stability: number;
  difficulty: number;
  elapsed_days: number;
  scheduled_days: number;
  reps: number;
  lapses: number;
  state: FsrsState;
  due_at: string; // ISO timestamp
  last_review_at: string | null;
}

// FSRS-4.5 default parameter weights (abridged clean implementation)
const W_INIT_S: Record<FsrsRating, number> = {
  1: 0.4,
  2: 0.9,
  3: 2.3,
  4: 6.2,
};

const W_INIT_D = 5.0;
const D_DECAY = 0.85;
const REQUEST_RETENTION = 0.9;
const FACTOR = 19 / 81; // ~0.2346 -> solves R(S, S) = 0.9
const DECAY = -0.5;
const MS_PER_DAY = 86_400_000;
const MS_PER_MINUTE = 60_000;

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

/**
 * FSRS-4.5 power-law forgetting curve:
 *   R(t, S) = (1 + (19/81) * (t / S))^(-0.5)
 * Returns estimated probability of recall in [0, 1].
 */
export function computeRetrievability(elapsedDays: number, stability: number): number {
  if (stability <= 0) return 0;
  if (elapsedDays <= 0) return 1;
  return Math.pow(1 + FACTOR * (elapsedDays / stability), DECAY);
}

function nextIntervalDays(stability: number): number {
  if (stability <= 0) return 0;
  const raw = (stability / FACTOR) * (Math.pow(REQUEST_RETENTION, 1 / DECAY) - 1);
  return Math.max(1, Math.round(raw));
}

function initialDifficulty(rating: FsrsRating): number {
  return clamp(round2(W_INIT_D - (rating - 3) * 1.15), 1, 10);
}

function nextDifficulty(currentD: number, rating: FsrsRating): number {
  const delta = -0.65 * (rating - 3);
  const meanReverted = W_INIT_D * 0.15 + (currentD + delta) * 0.85;
  return clamp(round2(meanReverted), 1, 10);
}

/**
 * Schedules the next FSRS-4.5 review state from a card snapshot and rating.
 * Guarantees monotonically non-decreasing intervals: Again <= Hard <= Good <= Easy.
 */
export function scheduleFsrsReview(
  card: Partial<FsrsCardState>,
  rating: FsrsRating,
  now = new Date()
): FsrsCardState {
  const prevState: FsrsState = card.state ?? "new";
  const prevStability = Number(card.stability ?? 0) || 0;
  const prevDifficulty = Number(card.difficulty ?? 0) || W_INIT_D;
  const prevReps = Number(card.reps ?? 0) || 0;
  const prevLapses = Number(card.lapses ?? 0) || 0;
  const elapsedDays = card.last_review_at
    ? Math.max(0, Math.floor((now.getTime() - new Date(card.last_review_at).getTime()) / MS_PER_DAY))
    : 0;

  let nextStability = prevStability;
  let nextDiff = prevDifficulty;
  let nextState: FsrsState = prevState;
  let scheduledDays = 0;
  let lapses = prevLapses;
  let dueMs = now.getTime();

  if (prevState === "new" || prevStability <= 0) {
    nextDiff = initialDifficulty(rating);
    nextStability = round2(W_INIT_S[rating]);

    if (rating === 1) {
      nextState = "learning";
      scheduledDays = 0;
      dueMs = now.getTime() + 10 * MS_PER_MINUTE;
    } else if (rating === 2) {
      nextState = "learning";
      scheduledDays = 1;
      dueMs = now.getTime() + MS_PER_DAY;
    } else if (rating === 3) {
      nextState = "review";
      scheduledDays = Math.max(2, nextIntervalDays(nextStability));
      dueMs = now.getTime() + scheduledDays * MS_PER_DAY;
    } else {
      nextState = "review";
      scheduledDays = Math.max(5, nextIntervalDays(nextStability));
      dueMs = now.getTime() + scheduledDays * MS_PER_DAY;
    }
  } else {
    const r = computeRetrievability(elapsedDays, prevStability);
    nextDiff = nextDifficulty(prevDifficulty, rating);

    if (rating === 1) {
      lapses = prevState === "review" ? prevLapses + 1 : prevLapses;
      nextState = "relearning";
      nextStability = round2(Math.max(0.4, prevStability * 0.35));
      scheduledDays = 0;
      dueMs = now.getTime() + 10 * MS_PER_MINUTE;
    } else {
      const hardFactor = rating === 2 ? 0.78 : rating === 4 ? 1.45 : 1.0;
      const growth =
        1 +
        D_DECAY *
          Math.exp((11 - nextDiff) * 0.14) *
          Math.pow(prevStability, -0.15) *
          (Math.exp((1 - r) * 1.1) - 1 + 0.65) *
          hardFactor;

      nextStability = round2(Math.max(prevStability + 0.3, prevStability * growth));
      nextState = "review";

      const baseGood = Math.max(
        Math.max(1, Number(card.scheduled_days ?? 1)) + 1,
        nextIntervalDays(prevStability * (1 + (growth - 1) / hardFactor))
      );

      if (rating === 2) {
        scheduledDays = Math.max(1, Math.min(baseGood, Math.round(nextIntervalDays(nextStability) * 0.8)));
      } else if (rating === 3) {
        scheduledDays = Math.max(baseGood, nextIntervalDays(nextStability));
      } else {
        scheduledDays = Math.max(baseGood + 2, Math.round(nextIntervalDays(nextStability) * 1.3));
      }

      dueMs = now.getTime() + scheduledDays * MS_PER_DAY;
    }
  }

  return {
    stability: nextStability,
    difficulty: nextDiff,
    elapsed_days: elapsedDays,
    scheduled_days: scheduledDays,
    reps: prevReps + 1,
    lapses,
    state: nextState,
    due_at: new Date(dueMs).toISOString(),
    last_review_at: now.toISOString(),
  };
}

export function formatFsrsIntervalLabel(scheduledDays: number, state: FsrsState): string {
  if (scheduledDays <= 0) {
    return state === "learning" || state === "relearning" ? "10m" : "Now";
  }
  if (scheduledDays === 1) return "1d";
  if (scheduledDays < 30) return `${scheduledDays}d`;
  if (scheduledDays < 365) {
    const months = scheduledDays / 30;
    return months < 2 ? `${months.toFixed(1)}mo` : `${Math.round(months)}mo`;
  }
  return `${(scheduledDays / 365).toFixed(1)}y`;
}

export function extractFsrsCard(item: Partial<VocabularyItemRecord>): Partial<FsrsCardState> {
  return {
    stability: item.fsrs_stability ?? 0,
    difficulty: item.fsrs_difficulty ?? 0,
    elapsed_days: item.fsrs_elapsed_days ?? 0,
    scheduled_days: item.fsrs_scheduled_days ?? 0,
    reps: item.fsrs_reps ?? 0,
    lapses: item.fsrs_lapses ?? 0,
    state: item.fsrs_state ?? "new",
    due_at: item.fsrs_due_at ?? undefined,
    last_review_at: item.fsrs_last_review_at ?? null,
  };
}

export function previewFsrsIntervals(
  card: Partial<FsrsCardState>,
  now = new Date()
): Record<FsrsRating, string> {
  const ratings: FsrsRating[] = [1, 2, 3, 4];
  const out = {} as Record<FsrsRating, string>;
  for (const r of ratings) {
    const next = scheduleFsrsReview(card, r, now);
    out[r] = formatFsrsIntervalLabel(next.scheduled_days, next.state);
  }
  return out;
}

export function isCardDue(item: Partial<VocabularyItemRecord>, now = new Date()): boolean {
  if (item.fsrs_due_at) {
    return new Date(item.fsrs_due_at).getTime() <= now.getTime();
  }
  return !item.mastered;
}
