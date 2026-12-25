import crypto from "node:crypto";
import { ExamSection } from "@/types/exam";

export const EMBEDDING_DIMENSIONS = 768;

function l2Normalize(vec: number[]): number[] {
  let sumSq = 0;
  for (const v of vec) sumSq += v * v;
  const norm = Math.sqrt(sumSq);
  if (norm <= 1e-12) return vec;
  return vec.map((v) => Math.round((v / norm) * 1e6) / 1e6);
}

/**
 * Deterministic 768-dim L2-normalized hashed embedding fallback
 * (used when AI_ENGINE_URL / GEMINI_API_KEY are unavailable).
 */
export function embedTextOffline768(text: string): number[] {
  const vec = new Array<number>(EMBEDDING_DIMENSIONS).fill(0);
  const tokens = text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  if (tokens.length === 0) return vec;

  const features: Array<[string, number]> = [];
  for (const tok of tokens) {
    if (tok.length <= 2) continue;
    features.push([tok, 1.0]);
    if (tok.length >= 5) features.push([tok.slice(0, 4), 0.45]);
  }
  for (let i = 0; i < tokens.length - 1; i++) {
    features.push([`${tokens[i]}_${tokens[i + 1]}`, 0.7]);
  }

  for (const [feat, weight] of features) {
    const hash = crypto.createHash("sha256").update(feat).digest();
    const idx = hash.readUInt32BE(0) % EMBEDDING_DIMENSIONS;
    const sign = (hash[4] & 1) === 0 ? 1 : -1;
    vec[idx] += sign * weight;
  }

  return l2Normalize(vec);
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || !b.length || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  if (denom <= 1e-12) return 0;
  return Math.max(-1, Math.min(1, dot / denom));
}

export function buildSectionFingerprintText(section: Partial<ExamSection>): string {
  const parts: string[] = [];
  if (section.title) parts.push(section.title);
  if (section.passage) {
    parts.push(section.passage.replace(/<[^>]+>/g, " "));
  }
  for (const q of section.questions ?? []) {
    if (q.prompt) parts.push(q.prompt.replace(/<[^>]+>/g, " "));
    if (q.originalSentence) parts.push(q.originalSentence);
    for (const opt of q.options ?? []) {
      if (opt.text) parts.push(opt.text);
    }
  }
  return parts.join(" ").replace(/\s+/g, " ").trim().slice(0, 6000);
}
