import { z } from "zod";

export const SECTION_CATEGORIES = [
  "listening_p1",
  "listening_p2",
  "listening_p3",
  "phonetics",
  "lexico",
  "wordform",
  "error_correction",
  "guided_cloze",
  "open_cloze",
  "reading",
  "sentence_transformation",
  "paragraph_writing",
] as const;

export type SectionCategory = (typeof SECTION_CATEGORIES)[number];

export const QUESTION_TYPES = [
  "mcq",
  "tfng",
  "fill_blank",
  "matching",
  "error_correction",
  "sentence_transformation",
  "short_answer",
  "paragraph_writing",
] as const;

export type QuestionType = (typeof QUESTION_TYPES)[number];

export const SECTION_CATEGORY_META: Record<
  SectionCategory,
  { label: string; shortLabel: string; group: string; badgeClass: string; defaultLayout: "single_column" | "split_screen" }
> = {
  listening_p1: {
    label: "Listening — Part 1",
    shortLabel: "Listening P1",
    group: "Listening",
    badgeClass: "bg-sky-50 text-sky-700 border-sky-200",
    defaultLayout: "split_screen",
  },
  listening_p2: {
    label: "Listening — Part 2",
    shortLabel: "Listening P2",
    group: "Listening",
    badgeClass: "bg-sky-50 text-sky-700 border-sky-200",
    defaultLayout: "single_column",
  },
  listening_p3: {
    label: "Listening — Part 3",
    shortLabel: "Listening P3",
    group: "Listening",
    badgeClass: "bg-sky-50 text-sky-700 border-sky-200",
    defaultLayout: "single_column",
  },
  phonetics: {
    label: "Phonetics (Pronunciation & Stress)",
    shortLabel: "Phonetics",
    group: "Language",
    badgeClass: "bg-indigo-50 text-indigo-700 border-indigo-200",
    defaultLayout: "single_column",
  },
  lexico: {
    label: "Lexico-Grammar",
    shortLabel: "Lexico",
    group: "Language",
    badgeClass: "bg-blue-50 text-blue-700 border-blue-200",
    defaultLayout: "single_column",
  },
  wordform: {
    label: "Word Formation",
    shortLabel: "Wordform",
    group: "Language",
    badgeClass: "bg-violet-50 text-violet-700 border-violet-200",
    defaultLayout: "single_column",
  },
  error_correction: {
    label: "Error Correction",
    shortLabel: "Error Correction",
    group: "Language",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
    defaultLayout: "split_screen",
  },
  guided_cloze: {
    label: "Guided Cloze",
    shortLabel: "Guided Cloze",
    group: "Reading",
    badgeClass: "bg-teal-50 text-teal-700 border-teal-200",
    defaultLayout: "split_screen",
  },
  open_cloze: {
    label: "Open Cloze",
    shortLabel: "Open Cloze",
    group: "Reading",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
    defaultLayout: "split_screen",
  },
  reading: {
    label: "Reading Comprehension",
    shortLabel: "Reading",
    group: "Reading",
    badgeClass: "bg-cyan-50 text-cyan-800 border-cyan-200",
    defaultLayout: "split_screen",
  },
  sentence_transformation: {
    label: "Sentence Transformation",
    shortLabel: "Transformation",
    group: "Writing",
    badgeClass: "bg-rose-50 text-rose-700 border-rose-200",
    defaultLayout: "single_column",
  },
  paragraph_writing: {
    label: "Paragraph / Essay Writing",
    shortLabel: "Writing",
    group: "Writing",
    badgeClass: "bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200",
    defaultLayout: "single_column",
  },
};

export interface ExamOption {
  label: string; // e.g. "A", "B", "C", "D" or "True", "False", "Not Given"
  text: string;  // May contain safe inline HTML like <u>...</u> for Phonetics
}

export interface ErrorCorrectionExpected {
  lineNumber?: string;
  mistake: string;    // Supports slash alternatives: "suit / suits"
  correction: string; // Supports slash alternatives: "bring down / reduce"
}

export interface ErrorCorrectionPair {
  lineNumber?: string;
  mistake: string;
  correction: string;
}

export interface ExamQuestion {
  id: string;
  number: string; // Display number, e.g. "1", "41", "81"
  type: QuestionType;
  prompt: string; // May contain safe inline HTML (<u>, <b>, <i>)
  hint?: string;  // e.g. "NO MORE THAN THREE WORDS" or root word
  options?: ExamOption[]; // For mcq, matching (optional per-item)
  tfngMode?: "tf" | "tfng" | "ynng"; // For tfng
  rootWord?: string; // For wordform, e.g. "MEMORY"
  // For sentence_transformation
  originalSentence?: string;
  keyword?: string;
  starterText?: string;
  endingText?: string;
  // For error_correction (1 question holding all pairs for a passage)
  errorCount?: number;
  requireLineNumber?: boolean;
  exampleError?: ErrorCorrectionPair;
  expectedErrors?: ErrorCorrectionExpected[];
  // For paragraph_writing
  minWords?: number;
  maxWords?: number;
  maxScore?: number; // Default 10
  // Answer key & explanation (STRIPPED when sending to students if results are hidden!)
  correctAnswer?: string;
  sampleAnswer?: string;
  explanation?: string;
}

export interface ExamSection {
  id: string;
  category: SectionCategory;
  title: string;
  instructions: string;
  layout: "single_column" | "split_screen";
  passage?: string; // Safe HTML passage for reading/cloze/error_correction/wordform
  audioUrl?: string; // Supabase Storage public URL
  matchingOptions?: ExamOption[]; // Shared list (A-F) for Listening/Reading matching
  wordLimitHint?: string; // e.g. "Write NO MORE THAN THREE WORDS AND/OR A NUMBER"
  questions: ExamQuestion[];
}

export interface WritingAnswer {
  outline?: string;
  text: string;
}

export type AnswerValue = string | ErrorCorrectionPair[] | WritingAnswer;
export type AnswerMap = Record<string, AnswerValue>;

export interface HighlightItem {
  id: string;
  sectionId: string;
  text: string;
  color: "yellow" | "green" | "pink";
  startOffset: number;
  endOffset: number;
}
export type HighlightMap = Record<string, HighlightItem[]>; // keyed by sectionId

export interface InlineComment {
  id: string;
  startOffset: number;
  endOffset: number;
  quotedText: string;
  comment: string;
  createdAt: string;
}

export interface ErrorCorrectionPairResult {
  index: number;
  isCorrect: boolean;
  matchedExpectedIndex?: number;
}

export interface ErrorPairDecision {
  decision: "correct" | "wrong" | null;
  tutorCorrection?: string;
}

export interface QuestionGrade {
  isCorrect?: boolean; // For binary objective questions
  correctCount?: number; // For multi-part (error_correction)
  totalCount?: number; // Total objective points represented by this question
  pairResults?: ErrorCorrectionPairResult[]; // Per-row feedback for error_correction
  manualOverride?: boolean | null; // Tutor override for binary objective questions
  manualErrorCorrectCount?: number | null; // Tutor override for error_correction count
  tutorCorrection?: string; // Tutor live correction shown below wrong answers
  errorPairDecisions?: Record<number, ErrorPairDecision>; // Per-row live decisions for error_correction
  audioTimestampSec?: number | null; // Optional pinned listening timestamp in seconds
  tutorComment?: string;
  reviewed?: boolean; // Tutor live-review progress flag
  writingScore?: number | null;
  writingMaxScore?: number;
  inlineComments?: InlineComment[];
}
export type GradingMap = Record<string, QuestionGrade>;

export interface TeachingSessionRecord {
  id: string;
  student_id: string;
  session_date: string; // YYYY-MM-DD
  assignment_id: string | null;
  assignmentTitle?: string | null;
  notes: string;
  created_at: string;
}

export interface VocabularyItemRecord {
  id: string;
  student_id: string;
  assignment_id: string | null;
  assignmentTitle?: string | null;
  question_id: string | null;
  word: string;
  part_of_speech: string;
  meaning: string;
  example: string;
  notes: string;
  unit_name?: string;
  mastered: boolean;
  fsrs_stability?: number;
  fsrs_difficulty?: number;
  fsrs_elapsed_days?: number;
  fsrs_scheduled_days?: number;
  fsrs_reps?: number;
  fsrs_lapses?: number;
  fsrs_state?: "new" | "learning" | "review" | "relearning";
  fsrs_due_at?: string;
  fsrs_last_review_at?: string | null;
  created_by_role: "tutor" | "student";
  created_at: string;
  updated_at: string;
}

export interface SkillStat {
  category: SectionCategory;
  label: string;
  shortLabel: string;
  correct: number;
  total: number;
  percent: number;
}

export interface MistakeItem {
  id: string;
  assignmentId: string;
  assignmentTitle: string;
  sectionTitle: string;
  category: SectionCategory;
  matchingOptions?: ExamOption[];
  question: ExamQuestion;
  studentAnswer: AnswerValue;
  grade: QuestionGrade;
  updatedAt: string;
}

export interface StudentProfileRecord {
  student_id: string;
  private_notes: string;
  schedule_note: string;
  tuition_rate: number;
  currency: string;
  updated_at?: string;
}

export interface CategoryAccuracySnapshot {
  correct: number;
  total: number;
  percent: number;
}

export interface CategoryTrendSeries {
  category: SectionCategory;
  label: string;
  shortLabel: string;
  sessionsCount: number;
  latestPercent: number;
  averagePercent: number;
  deltaPercent: number | null;
  points: Array<{
    assignmentId: string;
    title: string;
    shortTitle: string;
    date: string;
    correct: number;
    total: number;
    percent: number;
  }>;
}

export interface SessionTrendPoint {
  assignmentId: string;
  title: string;
  shortTitle: string;
  date: string;
  accuracyPercent: number | null;
  completionPercent: number;
  byCategory: Partial<Record<SectionCategory, CategoryAccuracySnapshot>>;
}

export interface ViolationEvent {
  type: "fullscreen_exit" | "tab_hidden" | "window_blur" | "copy_blocked" | "paste_blocked";
  timestamp: string;
  detail?: string;
}

export interface AssignmentRecord {
  id: string;
  org_id?: string | null;
  title: string;
  description: string;
  mode: "homework" | "exam";
  status: "draft" | "published";
  show_results: boolean;
  allow_resubmit: boolean;
  due_at: string | null;
  time_limit_minutes: number | null;
  strict_exam_mode: boolean;
  max_violations: number;
  sections: ExamSection[];
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface SubmissionRecord {
  id: string;
  assignment_id: string;
  student_id: string;
  attempt_number: number;
  status: "in_progress" | "submitted";
  answers: AnswerMap;
  highlights: HighlightMap;
  grading?: GradingMap;
  objective_correct?: number;
  objective_total?: number;
  writing_score?: number | null;
  writing_max_score?: number;
  violations: ViolationEvent[];
  violation_count: number;
  auto_submitted_reason: string | null;
  started_at: string;
  submitted_at: string | null;
  updated_at: string;
}

export type OrgRole = "owner" | "tutor" | "teaching_assistant" | "student";

export interface SessionUser {
  id: string;
  username: string;
  full_name: string;
  role: "tutor" | "student";
  orgId?: string;
  orgName?: string;
  orgRole?: OrgRole;
}

// ---------- Zod Schemas ----------

export const ExamOptionSchema = z.object({
  label: z.string().min(1),
  text: z.string(),
});

export const ErrorCorrectionPairSchema = z.object({
  lineNumber: z.string().optional(),
  mistake: z.string().default(""),
  correction: z.string().default(""),
});

export const ExamQuestionSchema = z.object({
  id: z.string().min(1),
  number: z.string().default("1"),
  type: z.enum(QUESTION_TYPES),
  prompt: z.string().default(""),
  hint: z.string().optional(),
  options: z.array(ExamOptionSchema).optional(),
  tfngMode: z.enum(["tf", "tfng", "ynng"]).optional(),
  rootWord: z.string().optional(),
  originalSentence: z.string().optional(),
  keyword: z.string().optional(),
  starterText: z.string().optional(),
  endingText: z.string().optional(),
  errorCount: z.number().int().min(1).max(30).optional(),
  requireLineNumber: z.boolean().optional(),
  exampleError: ErrorCorrectionPairSchema.optional(),
  expectedErrors: z.array(ErrorCorrectionPairSchema).optional(),
  minWords: z.number().int().min(0).optional(),
  maxWords: z.number().int().min(0).optional(),
  maxScore: z.number().min(0).max(1000).optional(),
  correctAnswer: z.string().optional(),
  sampleAnswer: z.string().optional(),
  explanation: z.string().optional(),
});

export const ExamSectionSchema = z.object({
  id: z.string().min(1),
  category: z.enum(SECTION_CATEGORIES),
  title: z.string().min(1),
  instructions: z.string().default(""),
  layout: z.enum(["single_column", "split_screen"]).default("single_column"),
  passage: z.string().optional(),
  audioUrl: z.string().optional(),
  matchingOptions: z.array(ExamOptionSchema).optional(),
  wordLimitHint: z.string().optional(),
  questions: z.array(ExamQuestionSchema).default([]),
});

export const ParsedDocumentSchema = z.object({
  title: z.string().default("Untitled Assignment"),
  description: z.string().default(""),
  sections: z.array(ExamSectionSchema).default([]),
});

export const AssignmentPayloadSchema = z.object({
  title: z.string().min(1, "Title is required").max(200),
  description: z.string().default(""),
  mode: z.enum(["homework", "exam"]).default("homework"),
  status: z.enum(["draft", "published"]).default("draft"),
  show_results: z.boolean().default(false),
  allow_resubmit: z.boolean().default(true),
  due_at: z.string().nullable().optional(),
  time_limit_minutes: z.number().int().min(1).max(600).nullable().optional(),
  strict_exam_mode: z.boolean().default(false),
  max_violations: z.number().int().min(1).max(20).default(3),
  sections: z.array(ExamSectionSchema).default([]),
  targetClassIds: z.array(z.string().uuid()).default([]),
  targetStudentIds: z.array(z.string().uuid()).default([]),
});

export const AssignmentPatchSchema = z.object({
  title: z.string().min(1, "Title is required").max(200).optional(),
  description: z.string().optional(),
  mode: z.enum(["homework", "exam"]).optional(),
  status: z.enum(["draft", "published"]).optional(),
  show_results: z.boolean().optional(),
  allow_resubmit: z.boolean().optional(),
  due_at: z.string().nullable().optional(),
  time_limit_minutes: z.number().int().min(1).max(600).nullable().optional(),
  strict_exam_mode: z.boolean().optional(),
  max_violations: z.number().int().min(1).max(20).optional(),
  sections: z.array(ExamSectionSchema).optional(),
  targetClassIds: z.array(z.string().uuid()).optional(),
  targetStudentIds: z.array(z.string().uuid()).optional(),
});

export function countWords(text: string): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}
