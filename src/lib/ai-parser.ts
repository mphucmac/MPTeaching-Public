import crypto from "node:crypto";
import { GoogleGenAI } from "@google/genai";
import mammoth from "mammoth";
import {
  ExamOption,
  ExamQuestion,
  ExamSection,
  ParsedDocumentSchema,
  SECTION_CATEGORY_META,
} from "@/types/exam";

const MAX_DOCUMENT_CHARS = 120_000;

export interface UploadedDocumentInput {
  filename: string;
  mimeType: string;
  buffer: Buffer;
}

const SYSTEM_INSTRUCTION = `You are an expert English assessment parser specializing in Vietnamese HSG (gifted student), Grade 9/10 Entrance, Chuyên Anh, and IELTS exams.

Convert the provided exam document (and optional separate Answer Key document) into a single STRICT JSON object (no markdown fences, no commentary outside JSON).

Schema:
{
  "title": string,
  "description": string,
  "sections": [
    {
      "id": string,
      "category": "listening_p1" | "listening_p2" | "listening_p3" | "phonetics" | "lexico" | "wordform" | "error_correction" | "guided_cloze" | "open_cloze" | "reading" | "sentence_transformation" | "paragraph_writing",
      "title": string,
      "instructions": string,
      "layout": "single_column" | "split_screen",
      "passage": string (optional safe HTML: <p>, <br />, <b>, <strong>, <i>, <em>, <u>, <table>, <ul>, <li>),
      "matchingOptions": [{ "label": "A", "text": "..." }] (optional, for matching sections like Speakers 1-5 vs A-F),
      "wordLimitHint": string (optional, e.g. "NO MORE THAN THREE WORDS AND/OR A NUMBER"),
      "questions": [
        {
          "id": string,
          "number": string,
          "type": "mcq" | "tfng" | "fill_blank" | "matching" | "error_correction" | "sentence_transformation" | "short_answer" | "paragraph_writing",
          "prompt": string (safe HTML; preserve <u>...</u> for Phonetics underlined letters and Closest/Opposite underlined words!),
          "hint": string (optional),
          "options": [{ "label": "A", "text": "..." }] (for mcq only; preserve <u>...</u> inside text for Phonetics!),
          "tfngMode": "tf" | "tfng" | "ynng" (for tfng only),
          "rootWord": string (for wordform, e.g. "MEMORY"),
          "originalSentence": string (for sentence_transformation),
          "keyword": string (for Key Word Transformation, e.g. "WIDELY"),
          "starterText": string (for sentence_transformation, e.g. "He is"),
          "endingText": string (for sentence_transformation, e.g. "for the job."),
          "errorCount": number (for error_correction),
          "requireLineNumber": boolean (for error_correction),
          "exampleError": { "lineNumber": "0", "mistake": "...", "correction": "..." } (for error_correction),
          "expectedErrors": [{ "lineNumber": "", "mistake": "...", "correction": "..." }] (for error_correction),
          "minWords": number (for paragraph_writing, e.g. 150),
          "maxWords": number (for paragraph_writing, e.g. 200),
          "maxScore": number (for paragraph_writing, default 10),
          "correctAnswer": string (for objective types; separate multiple valid answers with " / "; keep optional words in parentheses like "(passport) photos"),
          "sampleAnswer": string (optional model answer for writing),
          "explanation": string (optional grammar/vocabulary note extracted from the teacher's notes)
        }
      ]
    }
  ]
}

Critical parsing rules:
1. CLEAN BLANKS & EMBEDDED ANSWERS: Many teacher documents contain filled-in answers inside blanks (e.g. "(41. diet) ____dietary____", "into->of", "→ He is...widely regarded..."). ALWAYS remove the answer from the visible passage/prompt and replace with a numbered blank like "(41) ______". Put the extracted answer in "correctAnswer" (or "expectedErrors") and any Vietnamese/English grammar notes in "explanation".
2. PHONETICS (Pronunciation & Stress): Use category "phonetics", type "mcq". Preserve <u>...</u> tags around underlined letters/syllables in each option!
3. ERROR CORRECTION: Use category "error_correction", layout "split_screen". Put the full passage (WITHOUT inline corrections/arrows) in "passage". Create ONE question of type "error_correction" holding "errorCount", optional "exampleError", and "expectedErrors" array with each mistake/correction pair.
4. SPLIT-SCREEN LAYOUT: Set layout "split_screen" for "listening_p1", "reading", "error_correction", and any "guided_cloze", "open_cloze", or "wordform" section that contains a multi-sentence passage.
5. LISTENING:
   - Form/note/table/sentence completion -> category "listening_p1" (or matching part number in document), layout "split_screen", type "fill_blank", include the form/notes/table/sentences in "passage" (keeping blank numbers like "(1) ______") OR structured prompts, plus "wordLimitHint".
   - Speaker matching (e.g. Speaker 1-5 with A-F) -> type "matching", shared "matchingOptions" on the section, one question per Speaker.
   - True/False or Yes/No -> type "tfng" with appropriate "tfngMode".
   - Multiple choice -> type "mcq".
6. SENTENCE TRANSFORMATION: Use category "sentence_transformation", type "sentence_transformation". Separate rewrite-from-starter questions and key-word-transformation questions into clean sections or items. Always put the exact unchangeable capitalized keyword into "keyword".
7. PARAGRAPH / ESSAY WRITING: Use category "paragraph_writing", type "paragraph_writing". Extract minWords and maxWords (e.g. 150-200) and default maxScore to 10 (or the stated point value if clearly written).
8. SEPARATE ANSWER KEY: If a second document is provided as an Answer Key, match every answer carefully by section and question number.
9. Return ONLY valid JSON. Never wrap in backticks.
10. GLUED MCQ OPTIONS: If Word/HTML tabs were stripped and options stick together (e.g. "A. gotB. madeC. hadD. took" or "of whose wereB. of which have been"), ALWAYS split them into separate { "label": "A"|"B"|"C"|"D", "text": "..." } objects.`;

function isPdf(file: UploadedDocumentInput): boolean {
  return (
    file.mimeType === "application/pdf" ||
    file.filename.toLowerCase().endsWith(".pdf")
  );
}

function isDocx(file: UploadedDocumentInput): boolean {
  const lower = file.filename.toLowerCase();
  return (
    file.mimeType ===
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    lower.endsWith(".docx")
  );
}

export async function extractDocxHtml(buffer: Buffer): Promise<string> {
  const result = await mammoth.convertToHtml(
    { buffer },
    {
      styleMap: [
        "u => u",
        "b => strong",
        "i => em",
        "strike => s",
      ],
    }
  );
  const html = result.value || "";
  if (html.length > MAX_DOCUMENT_CHARS) {
    return html.slice(0, MAX_DOCUMENT_CHARS) + "\n<!-- truncated -->";
  }
  return html;
}

function stripJsonFences(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("```")) {
    return trimmed
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/i, "")
      .trim();
  }
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

/**
 * Safety net that splits glued tab-collapsed MCQ options such as:
 *   [{ label: "A", text: "of whose wereB. of which have been" },
 *    { label: "C", text: "being far moreD. in which having been" }]
 * into 4 clean { label, text } options.
 */
export function splitGluedMcqOptions(
  options: ExamOption[] | undefined
): ExamOption[] | undefined {
  if (!options || options.length === 0) return options;
  const out: ExamOption[] = [];
  const seen = new Set<string>();

  const pushUnique = (label: string, text: string) => {
    const cleanLabel = label.trim().toUpperCase();
    if (!cleanLabel || seen.has(cleanLabel)) return;
    seen.add(cleanLabel);
    out.push({ label: cleanLabel, text: text.replace(/\s+/g, " ").trim() });
  };

  for (const opt of options) {
    const baseLabel = opt.label.trim().toUpperCase();
    const raw = opt.text ?? "";
    if (!/^[A-D]$/.test(baseLabel)) {
      pushUnique(baseLabel, raw);
      continue;
    }

    // Find glued subsequent markers strictly progressing A -> B -> C -> D
    const markers: { label: string; start: number; textStart: number }[] = [];
    const re = /([A-D])\.\s+/g;
    let m: RegExpExecArray | null;
    let expectedCode = baseLabel.charCodeAt(0) + 1;

    while ((m = re.exec(raw)) !== null) {
      if (m.index >= 2 && raw[m.index - 1] === "." && /[A-Z]/.test(raw[m.index - 2])) continue; // skip acronyms like U.S.A.
      const code = m[1].charCodeAt(0);
      if (code !== expectedCode) continue;
      markers.push({ label: m[1], start: m.index, textStart: re.lastIndex });
      expectedCode = code + 1;
    }

    if (markers.length === 0) {
      pushUnique(baseLabel, raw);
      continue;
    }

    pushUnique(baseLabel, raw.slice(0, markers[0].start));
    for (let i = 0; i < markers.length; i++) {
      const cur = markers[i];
      const end = i + 1 < markers.length ? markers[i + 1].start : raw.length;
      pushUnique(cur.label, raw.slice(cur.textStart, end));
    }
  }

  return out;
}

function normalizeParsedSections(sections: ExamSection[]): ExamSection[] {
  return sections.map((section) => {
    const meta = SECTION_CATEGORY_META[section.category];
    const hasLongPassage = Boolean(section.passage && section.passage.replace(/<[^>]+>/g, "").length > 180);
    const normalizedLayout =
      section.category === "listening_p1" ||
      section.category === "reading" ||
      section.category === "error_correction"
        ? "split_screen"
        : (section.category === "guided_cloze" ||
            section.category === "open_cloze" ||
            section.category === "wordform") &&
          hasLongPassage
        ? "split_screen"
        : section.layout || meta?.defaultLayout || "single_column";

    const questions: ExamQuestion[] = (section.questions ?? []).map((q, qIdx) => {
      const base: ExamQuestion = {
        ...q,
        id: crypto.randomUUID(),
        number: q.number?.toString().trim() || String(qIdx + 1),
      };
      if (q.type === "error_correction") {
        base.errorCount = q.expectedErrors?.length || q.errorCount || 5;
        base.expectedErrors = q.expectedErrors ?? [];
      }
      if (q.type === "paragraph_writing") {
        base.maxScore = typeof q.maxScore === "number" && q.maxScore > 0 ? q.maxScore : 10;
        base.minWords = q.minWords ?? 150;
        base.maxWords = q.maxWords ?? 200;
      }
      if (q.type === "tfng" && !q.tfngMode) {
        base.tfngMode = "tfng";
      }
      if (q.type === "mcq") {
        base.options = splitGluedMcqOptions(q.options);
      }
      return base;
    });

    return {
      ...section,
      id: crypto.randomUUID(),
      layout: normalizedLayout,
      questions,
    };
  });
}

async function fileToInputBlocks(
  file: UploadedDocumentInput,
  roleLabel: string
): Promise<Array<{ type: "text"; text: string } | { type: "document"; mime_type: "application/pdf"; data: string }>> {
  if (isPdf(file)) {
    return [
      { type: "text", text: `${roleLabel} (PDF file: ${file.filename}):` },
      {
        type: "document",
        mime_type: "application/pdf",
        data: file.buffer.toString("base64"),
      },
    ];
  }

  if (isDocx(file)) {
    const html = await extractDocxHtml(file.buffer);
    return [
      {
        type: "text",
        text: `${roleLabel} (Word .docx converted to HTML preserving underlines <u>, bold <strong>, italics <em>, and tables; filename: ${file.filename}):\n\n${html}`,
      },
    ];
  }

  // Plain text / markdown fallback
  const text = file.buffer.toString("utf-8").slice(0, MAX_DOCUMENT_CHARS);
  return [
    {
      type: "text",
      text: `${roleLabel} (Text file: ${file.filename}):\n\n${text}`,
    },
  ];
}

export async function parseExamDocumentsWithAI(
  examFile: UploadedDocumentInput,
  answerKeyFile?: UploadedDocumentInput | null
): Promise<{ title: string; description: string; sections: ExamSection[] }> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey.includes("your-gemini-api-key")) {
    throw new Error(
      "GEMINI_API_KEY is not configured. Please add your Gemini API key to .env.local (see SETUP_GUIDE.md)."
    );
  }

  const client = new GoogleGenAI({ apiKey });

  const inputBlocks: Array<
    | { type: "text"; text: string }
    | { type: "document"; mime_type: "application/pdf"; data: string }
  > = [
    ...(await fileToInputBlocks(examFile, "EXAM DOCUMENT")),
  ];

  if (answerKeyFile) {
    inputBlocks.push(
      ...(await fileToInputBlocks(answerKeyFile, "SEPARATE ANSWER KEY DOCUMENT"))
    );
  }

  inputBlocks.push({
    type: "text",
    text: "Parse the document(s) above into the exact JSON schema requested. Return ONLY raw valid JSON.",
  });

  const interaction = await client.interactions.create({
    model: "gemini-helium",
    system_instruction: SYSTEM_INSTRUCTION,
    input: inputBlocks,
    generation_config: {
      thinking_level: "medium",
      max_output_tokens: 65536,
    },
  });

  const rawText = interaction.output_text;
  if (!rawText) {
    throw new Error("Gemini AI returned an empty response. Please try again.");
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(stripJsonFences(rawText));
  } catch {
    throw new Error(
      "Could not parse AI output as valid JSON. Please retry or try a cleaner PDF/DOCX file."
    );
  }

  const validated = ParsedDocumentSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new Error(
      `AI output did not match the expected exam structure: ${validated.error.issues
        .slice(0, 3)
        .map((i) => `${i.path.join(".")}: ${i.message}`)
        .join("; ")}`
    );
  }

  return {
    title: validated.data.title || examFile.filename.replace(/\.(docx|pdf|txt)$/i, ""),
    description: validated.data.description || "",
    sections: normalizeParsedSections(validated.data.sections),
  };
}
