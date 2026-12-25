import { EMBEDDING_DIMENSIONS, embedTextOffline768 } from "./embeddings";
import { gradeEssayOffline, WritingRubricResult } from "./writing-grader";

export function buildAiEngineUrl(baseUrl: string, relativePath: string): URL {
  const trimmed = baseUrl.trim();
  const normalizedBase = trimmed.endsWith("/") ? trimmed : `${trimmed}/`;
  return new URL(relativePath.replace(/^\/+/, ""), normalizedBase);
}

function getAiEngineBase(): { url: string; secret: string } | null {
  const url = process.env.AI_ENGINE_URL?.trim();
  if (!url) return null;
  return {
    url,
    secret: process.env.AI_ENGINE_SECRET?.trim() || "",
  };
}

async function callAiEngine<T>(path: string, body: unknown, timeoutMs = 15_000): Promise<T | null> {
  const cfg = getAiEngineBase();
  if (!cfg) return null;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(buildAiEngineUrl(cfg.url, path), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(cfg.secret ? { "X-AI-Engine-Secret": cfg.secret } : {}),
      },
      body: JSON.stringify(body),
      signal: ctrl.signal,
      cache: "no-store",
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function aiGradeWriting(
  prompt: string,
  essay: string,
  maxScore = 10
): Promise<WritingRubricResult> {
  const remote = await callAiEngine<WritingRubricResult>("/v1/grade-writing", {
    prompt,
    essay,
    max_score: maxScore,
  });
  if (remote && remote.criteria) {
    return { ...remote, engine: "python_fastapi" };
  }

  // Fallback: direct Gemini structured rubric if GEMINI_API_KEY exists, otherwise deterministic offline evaluator
  if (process.env.GEMINI_API_KEY?.trim()) {
    try {
      const { GoogleGenAI } = await import("@google/genai");
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY.trim() });
      const resp = await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents:
          `You are an IELTS & C1/C2 writing examiner. Return JSON ONLY with keys: ` +
          `{"criteria":{"task_response":0-9,"coherence_cohesion":0-9,"lexical_resource":0-9,"grammatical_accuracy":0-9},` +
          `"ielts_band":0-9,"cefr_band":"B1|B2|C1|C2","summary":"...",` +
          `"inline_suggestions":[{"quoted_text":"exact substring","suggestion":"...","reason":"...","category":"grammar|vocabulary|coherence|task"}],` +
          `"improved_rewrite":"..."}\n\nPrompt:\n${prompt}\n\nStudent Essay:\n${essay}`,
        config: { responseMimeType: "application/json" },
      });
      const parsed = JSON.parse(resp.text || "{}") as Partial<WritingRubricResult>;
      if (parsed.criteria) {
        const band =
          Number(parsed.ielts_band) ||
          (parsed.criteria.task_response +
            parsed.criteria.coherence_cohesion +
            parsed.criteria.lexical_resource +
            parsed.criteria.grammatical_accuracy) /
            4;
        return {
          engine: "gemini",
          overall_score: Math.round(((band / 9) * maxScore) * 2) / 2,
          max_score: maxScore,
          ielts_band: Math.round(band * 2) / 2,
          cefr_band: parsed.cefr_band || (band >= 7 ? "C1" : "B2"),
          criteria: parsed.criteria,
          summary: parsed.summary || "",
          inline_suggestions: parsed.inline_suggestions || [],
          improved_rewrite: parsed.improved_rewrite || "",
        };
      }
    } catch {
      // fall through to deterministic offline rubric
    }
  }

  return gradeEssayOffline(prompt, essay, maxScore);
}

export async function aiEmbedText768(
  text: string
): Promise<{ engine: "python_fastapi" | "gemini" | "offline_hash"; embedding: number[] }> {
  const remote = await callAiEngine<{ dimensions: number; embedding: number[] }>("/v1/embed", {
    text,
  });
  if (remote && Array.isArray(remote.embedding) && remote.embedding.length === EMBEDDING_DIMENSIONS) {
    return { engine: "python_fastapi", embedding: remote.embedding };
  }

  return { engine: "offline_hash", embedding: embedTextOffline768(text) };
}

export interface AudioAlignmentItem {
  question_id: string;
  number: string;
  timestamp_sec: number;
  confidence: number;
  matched_quote: string;
}

export async function aiSyncAudioTranscript(params: {
  transcriptText: string;
  questions: Array<{ id: string; number: string; prompt: string; correct_answer: string }>;
}): Promise<{ engine: string; alignments: AudioAlignmentItem[] }> {
  const remote = await callAiEngine<{ engine: string; alignments: AudioAlignmentItem[] }>(
    "/v1/sync-audio",
    {
      transcript_text: params.transcriptText,
      questions: params.questions,
    }
  );
  if (remote && Array.isArray(remote.alignments)) {
    return remote;
  }

  // TypeScript keyword-overlap fallback
  const lines = params.transcriptText.split(/\r?\n/);
  const segs: Array<{ sec: number; text: string }> = [];
  for (const ln of lines) {
    const m = ln.trim().match(/^\[?(\d{1,2}):(\d{2})(?::(\d{2}))?\]?\s*[-–:]?\s*(.+)$/);
    if (!m) continue;
    const sec = m[3]
      ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])
      : Number(m[1]) * 60 + Number(m[2]);
    segs.push({ sec, text: m[4].trim() });
  }

  const alignments: AudioAlignmentItem[] = params.questions.map((q) => {
    if (segs.length === 0) {
      return { question_id: q.id, number: q.number, timestamp_sec: 0, confidence: 0, matched_quote: "" };
    }
    const keyTokens = new Set((q.correct_answer.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []));
    const promptTokens = new Set((q.prompt.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []));
    let best = segs[0];
    let bestScore = -1;
    for (const s of segs) {
      const st = new Set(s.text.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []);
      let score = 0;
      for (const t of keyTokens) if (st.has(t)) score += 3;
      for (const t of promptTokens) if (st.has(t)) score += 1;
      if (score > bestScore) {
        bestScore = score;
        best = s;
      }
    }
    return {
      question_id: q.id,
      number: q.number,
      timestamp_sec: best.sec,
      confidence: Math.min(1, Math.max(0, bestScore / Math.max(1, keyTokens.size * 3 + 3))),
      matched_quote: best.text.slice(0, 180),
    };
  });

  return { engine: "ts_fallback", alignments };
}
