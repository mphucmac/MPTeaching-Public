import assert from "node:assert/strict";
import {
  buildWrongOnlyAnswers,
  countAnsweredProgress,
  countReviewedProgress,
  evaluateSubmission,
  expandAcceptedAnswers,
  gradeErrorCorrection,
  gradeObjectiveText,
  hasAnyReviewedGrade,
  normalizeAnswer,
  sanitizeAssignmentForStudent,
  sanitizeSubmissionForStudent,
} from "../grading";
import { splitGluedMcqOptions } from "../ai-parser";
import {
  computeCategoryTrendSeries,
  computeSessionTrend,
  computeSkillBreakdown,
  extractMistakeItems,
  formatMonthlyParentReport,
} from "../analytics";
import {
  buildFlashcardSessionIds,
  buildMatchTiles,
  generateQuizletOptions,
  generateQuizletTest,
  isVocabAnswerMatch,
  maskWordHint,
  parseBulkVocabLines,
} from "../quizlet";
import { consumeAiQuota, resetAiQuotas } from "../ai-quota";
import { buildAiEngineUrl } from "../ai-engine-client";
import { signParentShareToken, verifyParentShareToken } from "../parent-token";
import {
  buildSectionFingerprintText,
  cosineSimilarity,
  EMBEDDING_DIMENSIONS,
  embedTextOffline768,
} from "../embeddings";
import {
  gradeEssayOffline,
  locateInlineOffsets,
  suggestionsToInlineComments,
} from "../writing-grader";
import {
  computeRetrievability,
  formatFsrsIntervalLabel,
  isCardDue,
  previewFsrsIntervals,
  scheduleFsrsReview,
} from "../fsrs";
import { cacheDel, cacheGet, cacheSet, resetMemoryCache } from "../cache";
import {
  checkLoginRateLimit,
  checkRateLimitDistributed,
  clearLoginRateLimit,
  clearRateLimitDistributed,
  recordFailedLogin,
  recordRateLimitFailureDistributed,
  resetAllRateLimits,
} from "../rate-limit";
import { assertOrgAccess, generateInviteCode, slugifyOrgName } from "../tenant";
import { sanitizeHtml } from "../sanitize";
import { resolveSectionSplitView } from "../section-layout";
import { PatchStudentProfileSchema } from "../student-profile";
import { PatchVocabularySchema } from "../vocabulary";
import {
  AssignmentPatchSchema,
  AssignmentRecord,
  ExamSection,
  SubmissionRecord,
} from "../../types/exam";

let passed = 0;
const asyncQueue: Array<{ name: string; fn: () => Promise<void> }> = [];
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  PASS  ${name}`);
}
function testAsync(name: string, fn: () => Promise<void>) {
  asyncQueue.push({ name, fn });
}

console.log("Running LexisForge grading, security & multi-tenant unit tests...");

test("normalizeAnswer trims, lowercases, normalizes smart quotes & trailing periods", () => {
  assert.equal(normalizeAnswer("  He’s   been  there. "), "he's been there");
  assert.equal(normalizeAnswer("“COLOUR”"), '"colour"');
});

test("expandAcceptedAnswers splits '/' alternatives and expands optional parentheses", () => {
  const alt = expandAcceptedAnswers("color / colour");
  assert.deepEqual(alt.sort(), ["color", "colour"]);

  const opt = expandAcceptedAnswers("(passport) photos");
  assert.deepEqual(opt.sort(), ["passport photos", "photos"]);

  const multi = expandAcceptedAnswers("(a) bank statement / driving licence");
  assert.ok(multi.includes("a bank statement"));
  assert.ok(multi.includes("bank statement"));
  assert.ok(multi.includes("driving licence"));
});

test("gradeObjectiveText matches case-insensitively with alternatives & optional words", () => {
  assert.equal(gradeObjectiveText("COLOUR", "color / colour"), true);
  assert.equal(gradeObjectiveText("Photos", "(passport) photos"), true);
  assert.equal(gradeObjectiveText("passport photos", "(passport) photos"), true);
  assert.equal(gradeObjectiveText("wrong", "(passport) photos"), false);
  assert.equal(gradeObjectiveText("   ", "photos"), false);
});

test("gradeErrorCorrection is order-independent and prevents duplicate credit", () => {
  const expected = [
    { mistake: "into", correction: "of" },
    { mistake: "more", correction: "less" },
    { mistake: "break", correction: "bring / cut" },
  ];

  // Reverse order + duplicate of one correct pair
  const student = [
    { mistake: "BREAK", correction: "cut" },
    { mistake: "break", correction: "bring" }, // duplicate! must NOT score twice
    { mistake: "into", correction: "of" },
  ];

  const res = gradeErrorCorrection(student, expected, false);
  assert.equal(res.correctCount, 2);
  assert.equal(res.totalCount, 3);
  assert.equal(res.pairResults[0].isCorrect, true);
  assert.equal(res.pairResults[1].isCorrect, false);
  assert.equal(res.pairResults[2].isCorrect, true);
});

test("evaluateSubmission separates Objective (count/%) and Writing (score/maxScore) and respects overrides", () => {
  const sections: ExamSection[] = [
    {
      id: "s1",
      category: "lexico",
      title: "Lexico",
      instructions: "",
      layout: "single_column",
      questions: [
        { id: "q1", number: "1", type: "mcq", prompt: "Q1", correctAnswer: "B" },
        { id: "q2", number: "2", type: "fill_blank", prompt: "Q2", correctAnswer: "widely regarded" },
      ],
    },
    {
      id: "s2",
      category: "error_correction",
      title: "Error Correction",
      instructions: "",
      layout: "split_screen",
      passage: "Text...",
      questions: [
        {
          id: "q3",
          number: "3",
          type: "error_correction",
          prompt: "",
          errorCount: 2,
          expectedErrors: [
            { mistake: "suit", correction: "suits" },
            { mistake: "an", correction: "the" },
          ],
        },
      ],
    },
    {
      id: "s3",
      category: "paragraph_writing",
      title: "Writing",
      instructions: "",
      layout: "single_column",
      questions: [{ id: "q4", number: "4", type: "paragraph_writing", prompt: "Write...", maxScore: 20 }],
    },
  ];

  const answers = {
    q1: "b",
    q2: "broadly regarded", // auto-wrong, tutor will override to true
    q3: [
      { mistake: "an", correction: "the" },
      { mistake: "suit", correction: "suits" },
    ],
    q4: { text: "Sample paragraph text." },
  };

  // Before override
  const r1 = evaluateSubmission(sections, answers, {});
  assert.equal(r1.objectiveCorrect, 3);
  assert.equal(r1.objectiveTotal, 4);
  assert.equal(r1.objectivePercent, 75);
  assert.equal(r1.writingScore, null);
  assert.equal(r1.writingMaxScore, 20);

  // With manual override + writing score
  const r2 = evaluateSubmission(sections, answers, {
    q2: { manualOverride: true, tutorComment: "Acceptable synonym!" },
    q4: { writingScore: 16.5, inlineComments: [] },
  });
  assert.equal(r2.objectiveCorrect, 4);
  assert.equal(r2.objectiveTotal, 4);
  assert.equal(r2.objectivePercent, 100);
  assert.equal(r2.writingScore, 16.5);
  assert.equal(r2.writingMaxScore, 20);
  assert.equal(r2.grading.q2.tutorComment, "Acceptable synonym!");
});

test("sanitizeAssignmentForStudent strips ALL answer keys when showAnswers=false", () => {
  const assignment: AssignmentRecord = {
    id: "a1",
    title: "Test",
    description: "",
    mode: "exam",
    status: "published",
    show_results: false,
    allow_resubmit: true,
    due_at: null,
    time_limit_minutes: 60,
    strict_exam_mode: true,
    max_violations: 3,
    created_by: null,
    created_at: "",
    updated_at: "",
    sections: [
      {
        id: "s1",
        category: "phonetics",
        title: "Phonetics",
        instructions: "",
        layout: "single_column",
        questions: [
          {
            id: "q1",
            number: "1",
            type: "mcq",
            prompt: "Choose",
            options: [{ label: "A", text: "advert<u>i</u>se" }],
            correctAnswer: "A",
            explanation: "Long /aɪ/",
            sampleAnswer: "secret",
            expectedErrors: [{ mistake: "x", correction: "y" }],
          },
        ],
      },
    ],
  };

  const sanitized = sanitizeAssignmentForStudent(assignment, false);
  const q = sanitized.sections[0].questions[0];
  assert.equal(q.correctAnswer, undefined);
  assert.equal(q.explanation, undefined);
  assert.equal(q.sampleAnswer, undefined);
  assert.equal(q.expectedErrors, undefined);
  assert.equal(q.options?.[0].text, "advert<u>i</u>se");
});

test("sanitizeSubmissionForStudent strips grading & numeric scores when showResults=false", () => {
  const sub: SubmissionRecord = {
    id: "sub1",
    assignment_id: "a1",
    student_id: "st1",
    attempt_number: 1,
    status: "submitted",
    answers: { q1: "A" },
    highlights: {},
    grading: { q1: { isCorrect: true } },
    objective_correct: 9,
    objective_total: 10,
    writing_score: 18,
    writing_max_score: 20,
    violations: [],
    violation_count: 0,
    auto_submitted_reason: null,
    started_at: "",
    submitted_at: "",
    updated_at: "",
  };

  const hidden = sanitizeSubmissionForStudent(sub, false);
  assert.equal(hidden.grading, undefined);
  assert.equal(hidden.objective_correct, undefined);
  assert.equal(hidden.objective_total, undefined);
  assert.equal(hidden.writing_score, undefined);
  assert.equal(hidden.writing_max_score, undefined);
  assert.deepEqual(hidden.answers, { q1: "A" });
});

test("buildWrongOnlyAnswers keeps correct items and clears wrong ones", () => {
  const sections: ExamSection[] = [
    {
      id: "s1",
      category: "lexico",
      title: "Lexico",
      instructions: "",
      layout: "single_column",
      questions: [
        { id: "q1", number: "1", type: "mcq", prompt: "" },
        { id: "q2", number: "2", type: "mcq", prompt: "" },
      ],
    },
  ];
  const next = buildWrongOnlyAnswers(
    sections,
    { q1: "A", q2: "C" },
    { q1: { isCorrect: true }, q2: { isCorrect: false } }
  );
  assert.equal(next.q1, "A");
  assert.equal(next.q2, "");
});

test("sanitizeHtml preserves academic formatting (<u>, <b>, <i>) and strips XSS vectors", () => {
  const dirty =
    '<p onclick="alert(1)">advert<u>i</u>se <strong>bold</strong> <em>italic</em><script>alert("xss")</script><img src=x onerror=alert(1) /></p>';
  const clean = sanitizeHtml(dirty);
  assert.ok(clean.includes("<u>i</u>"));
  assert.ok(clean.includes("<strong>bold</strong>"));
  assert.ok(clean.includes("<em>italic</em>"));
  assert.ok(!clean.includes("<script"));
  assert.ok(!clean.includes("onclick"));
  assert.ok(!clean.includes("<img"));
  assert.ok(!clean.includes("onerror"));
});

test("countReviewedProgress tracks reviewed flags and evaluateSubmission preserves them", () => {
  const sections: ExamSection[] = [
    {
      id: "s1",
      category: "lexico",
      title: "Lexico",
      instructions: "",
      layout: "single_column",
      questions: [
        { id: "q1", number: "1", type: "mcq", prompt: "Q1", correctAnswer: "A" },
        { id: "q2", number: "2", type: "mcq", prompt: "Q2", correctAnswer: "B" },
      ],
    },
    {
      id: "s2",
      category: "paragraph_writing",
      title: "Writing",
      instructions: "",
      layout: "single_column",
      questions: [{ id: "q3", number: "3", type: "paragraph_writing", prompt: "Write", maxScore: 10 }],
    },
  ];
  const res = evaluateSubmission(
    sections,
    { q1: "A", q2: "C", q3: { text: "Hello" } },
    { q1: { reviewed: true }, q3: { reviewed: true, writingScore: 8 } }
  );
  assert.equal(res.grading.q1.reviewed, true);
  assert.equal(res.grading.q2.reviewed, false);
  assert.equal(res.grading.q3.reviewed, true);

  const prog = countReviewedProgress(sections, res.grading);
  assert.equal(prog.reviewedCount, 2);
  assert.equal(prog.totalCount, 3);
  assert.equal(prog.percent, 67);
});

test("countAnsweredProgress counts binary items, error_correction rows, and paragraph_writing", () => {
  const sections: ExamSection[] = [
    {
      id: "s1",
      category: "lexico",
      title: "Lexico",
      instructions: "",
      layout: "single_column",
      questions: [
        { id: "q1", number: "1", type: "mcq", prompt: "Q1" },
        { id: "q2", number: "2", type: "fill_blank", prompt: "Q2" },
      ],
    },
    {
      id: "s2",
      category: "error_correction",
      title: "Error Correction",
      instructions: "",
      layout: "split_screen",
      questions: [
        { id: "q3", number: "3", type: "error_correction", prompt: "", errorCount: 3 },
      ],
    },
    {
      id: "s3",
      category: "paragraph_writing",
      title: "Writing",
      instructions: "",
      layout: "single_column",
      questions: [{ id: "q4", number: "4", type: "paragraph_writing", prompt: "Write" }],
    },
  ];

  const prog = countAnsweredProgress(sections, {
    q1: "A",
    q2: "   ",
    q3: [
      { mistake: "suit", correction: "suits" },
      { mistake: "", correction: "" },
      { mistake: "an", correction: "" },
    ],
    q4: { text: "My essay paragraph." },
  });

  // Total slots: 2 + 3 + 1 = 6. Answered: q1(1) + q3(2) + q4(1) = 4.
  assert.equal(prog.answeredCount, 4);
  assert.equal(prog.totalCount, 6);
  assert.equal(prog.percent, 67);
});

test("evaluateSubmission preserves tutorCorrection and errorPairDecisions and derives error_correction score", () => {
  const sections: ExamSection[] = [
    {
      id: "s1",
      category: "lexico",
      title: "Lexico",
      instructions: "",
      layout: "single_column",
      questions: [{ id: "q1", number: "1", type: "mcq", prompt: "Q1", correctAnswer: "" }],
    },
    {
      id: "s2",
      category: "error_correction",
      title: "Error Correction",
      instructions: "",
      layout: "split_screen",
      questions: [
        { id: "q2", number: "2", type: "error_correction", prompt: "", errorCount: 2 },
      ],
    },
  ];

  const res = evaluateSubmission(
    sections,
    {
      q1: "A",
      q2: [
        { mistake: "suit", correction: "suits" },
        { mistake: "more", correction: "less" },
      ],
    },
    {
      q1: { manualOverride: false, tutorCorrection: "C", reviewed: true },
      q2: {
        reviewed: true,
        errorPairDecisions: {
          0: { decision: "correct" },
          1: { decision: "wrong", tutorCorrection: "more -> fewer" },
        },
      },
    }
  );

  assert.equal(res.grading.q1.tutorCorrection, "C");
  assert.equal(res.grading.q1.isCorrect, false);
  assert.equal(res.grading.q2.correctCount, 1);
  assert.equal(res.grading.q2.totalCount, 2);
  assert.equal(res.grading.q2.pairResults?.[0].isCorrect, true);
  assert.equal(res.grading.q2.pairResults?.[1].isCorrect, false);
  assert.equal(
    res.grading.q2.errorPairDecisions?.[1].tutorCorrection,
    "more -> fewer"
  );
  assert.equal(res.objectiveCorrect, 1);
  assert.equal(res.objectiveTotal, 3);
});

test("hasAnyReviewedGrade detects when at least one question is reviewed", () => {
  assert.equal(hasAnyReviewedGrade(undefined), false);
  assert.equal(hasAnyReviewedGrade({}), false);
  assert.equal(hasAnyReviewedGrade({ q1: { reviewed: false } }), false);
  assert.equal(hasAnyReviewedGrade({ q1: { reviewed: false }, q2: { reviewed: true } }), true);
});

test("AssignmentPatchSchema does not apply defaults on partial updates", () => {
  const parsed = AssignmentPatchSchema.parse({ show_results: true });
  assert.equal(parsed.show_results, true);
  assert.equal(parsed.sections, undefined);
  assert.equal(parsed.status, undefined);
  assert.equal(parsed.targetStudentIds, undefined);
  assert.equal(parsed.targetClassIds, undefined);
});

test("splitGluedMcqOptions splits tab-collapsed MCQ options into 4 clean items", () => {
  const pairSplit = splitGluedMcqOptions([
    { label: "A", text: "of whose wereB. of which have been" },
    { label: "C", text: "being far moreD. in which having been" },
  ]);
  assert.deepEqual(pairSplit, [
    { label: "A", text: "of whose were" },
    { label: "B", text: "of which have been" },
    { label: "C", text: "being far more" },
    { label: "D", text: "in which having been" },
  ]);

  const singleSplit = splitGluedMcqOptions([
    { label: "A", text: "do IB. don't IC. are youD. aren't you" },
  ]);
  assert.deepEqual(singleSplit, [
    { label: "A", text: "do I" },
    { label: "B", text: "don't I" },
    { label: "C", text: "are you" },
    { label: "D", text: "aren't you" },
  ]);

  const timeSplit = splitGluedMcqOptions([
    { label: "A", text: "7.45 p.m.B. 8.00 p.m.C. 8.15 p.m.D. 8.30 p.m." },
  ]);
  assert.deepEqual(timeSplit, [
    { label: "A", text: "7.45 p.m." },
    { label: "B", text: "8.00 p.m." },
    { label: "C", text: "8.15 p.m." },
    { label: "D", text: "8.30 p.m." },
  ]);
});

test("computeSkillBreakdown ignores unreviewed draft items and sorts weakest first", () => {
  const sections: ExamSection[] = [
    {
      id: "s1",
      category: "lexico",
      title: "Lexico",
      instructions: "",
      layout: "single_column",
      questions: [
        { id: "q1", number: "1", type: "mcq", prompt: "Q1" },
        { id: "q2", number: "2", type: "mcq", prompt: "Q2" },
      ],
    },
    {
      id: "s2",
      category: "reading",
      title: "Reading",
      instructions: "",
      layout: "split_screen",
      questions: [{ id: "q3", number: "3", type: "mcq", prompt: "Q3" }],
    },
  ];

  const stats = computeSkillBreakdown([
    {
      sections,
      status: "in_progress",
      grading: {
        q1: { reviewed: true, manualOverride: false },
        q2: { reviewed: false, isCorrect: true }, // unreviewed draft — MUST be ignored
        q3: { reviewed: true, manualOverride: true },
      },
    },
  ]);

  assert.equal(stats.length, 2);
  assert.equal(stats[0].category, "lexico");
  assert.equal(stats[0].correct, 0);
  assert.equal(stats[0].total, 1);
  assert.equal(stats[0].percent, 0);
  assert.equal(stats[1].category, "reading");
  assert.equal(stats[1].percent, 100);
});

test("extractMistakeItems strictly hides showResults=false assignments for students", () => {
  const sections: ExamSection[] = [
    {
      id: "s1",
      category: "lexico",
      title: "Lexico",
      instructions: "",
      layout: "single_column",
      questions: [{ id: "q1", number: "1", type: "mcq", prompt: "Q1" }],
    },
  ];

  const hidden = extractMistakeItems(
    [
      {
        assignmentId: "a-hidden",
        assignmentTitle: "Hidden Exam",
        sections,
        answers: { q1: "A" },
        grading: { q1: { isCorrect: false, reviewed: true, manualOverride: false } },
        status: "submitted",
        updatedAt: "",
        showResults: false,
      },
      {
        assignmentId: "a-visible",
        assignmentTitle: "Visible Homework",
        sections,
        answers: { q1: "B" },
        grading: { q1: { isCorrect: false, reviewed: true, manualOverride: false, tutorCorrection: "C" } },
        status: "submitted",
        updatedAt: "",
        showResults: true,
      },
    ],
    { onlyVisibleToStudent: true }
  );

  assert.equal(hidden.length, 1);
  assert.equal(hidden[0].assignmentId, "a-visible");
  assert.equal(hidden[0].grade.tutorCorrection, "C");
});

test("formatMonthlyParentReport renders Vietnamese and English summaries cleanly", () => {
  const base = {
    studentName: "Minh Anh",
    month: "2026-12",
    lessonDates: ["2026-12-10", "2026-12-03"],
    assignments: [{ title: "BVN 21", completionPercent: 95, status: "in_progress" }],
    skillBreakdown: [
      { category: "wordform" as const, label: "Word Formation", shortLabel: "Wordform", correct: 3, total: 5, percent: 60 },
      { category: "reading" as const, label: "Reading Comprehension", shortLabel: "Reading", correct: 9, total: 10, percent: 90 },
    ],
    vocabTotal: 12,
    vocabMastered: 8,
    tutorRemarks: "Very diligent!",
  };

  const vi = formatMonthlyParentReport({ ...base, lang: "vi" });
  assert.ok(vi.includes("THÁNG 12/2026"));
  assert.ok(vi.includes("03/12, 10/12"));
  assert.ok(vi.includes("2 buổi"));
  assert.ok(vi.includes("BVN 21: hoàn thành 95%"));
  assert.ok(vi.includes("12 từ đã lưu (8 từ đã thuộc)"));
  assert.ok(vi.includes("Very diligent!"));

  const en = formatMonthlyParentReport({ ...base, lang: "en" });
  assert.ok(en.includes("MONTHLY LEARNING REPORT"));
  assert.ok(en.includes("Lessons Completed: 2 (03/12, 10/12)"));
  assert.ok(en.includes("Focus Area: Wordform (60%)"));
});

test("PatchVocabularySchema does not apply defaults on partial updates", () => {
  const parsed = PatchVocabularySchema.parse({ mastered: true });
  assert.equal(parsed.mastered, true);
  assert.equal(parsed.word, undefined);
  assert.equal(parsed.meaning, undefined);
  assert.equal(parsed.notes, undefined);
});

test("login rate limiter throttles repeated failures and resets on success", () => {
  resetAllRateLimits();
  const key = "user:127.0.0.1:tester";
  assert.equal(checkLoginRateLimit(key, 3).allowed, true);
  recordFailedLogin(key);
  recordFailedLogin(key);
  assert.equal(checkLoginRateLimit(key, 3).allowed, true);
  recordFailedLogin(key);
  const blocked = checkLoginRateLimit(key, 3);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds >= 1);
  clearLoginRateLimit(key);
  assert.equal(checkLoginRateLimit(key, 3).allowed, true);
  resetAllRateLimits();
});

test("computeSessionTrend sorts oldest to newest and respects draft reviewed flags", () => {
  const sections: ExamSection[] = [
    {
      id: "s1",
      category: "lexico",
      title: "Lexico",
      instructions: "",
      layout: "single_column",
      questions: [
        { id: "q1", number: "1", type: "mcq", prompt: "Q1" },
        { id: "q2", number: "2", type: "mcq", prompt: "Q2" },
      ],
    },
  ];
  const pts = computeSessionTrend([
    {
      assignmentId: "a2",
      title: "Session 02 — Cloze",
      createdAt: "2026-12-10T00:00:00Z",
      sections,
      answers: { q1: "A" },
      grading: { q1: { reviewed: false, isCorrect: true } },
      status: "in_progress",
    },
    {
      assignmentId: "a1",
      title: "Session 01 — Grammar",
      createdAt: "2026-12-01T00:00:00Z",
      sections,
      answers: { q1: "A", q2: "B" },
      grading: { q1: { isCorrect: true }, q2: { isCorrect: false } },
      status: "submitted",
    },
  ]);

  assert.equal(pts.length, 2);
  assert.equal(pts[0].assignmentId, "a1");
  assert.equal(pts[0].accuracyPercent, 50);
  assert.equal(pts[0].completionPercent, 100);
  assert.equal(pts[1].assignmentId, "a2");
  assert.equal(pts[1].accuracyPercent, null); // unreviewed draft has no confirmed score
  assert.equal(pts[1].completionPercent, 50);
});

test("formatMonthlyParentReport includes tuition when enabled", () => {
  const vi = formatMonthlyParentReport({
    lang: "vi",
    studentName: "Minh Anh",
    month: "2026-12",
    lessonDates: ["2026-12-01", "2026-12-05"],
    assignments: [],
    skillBreakdown: [],
    vocabTotal: 0,
    vocabMastered: 0,
    tutorRemarks: "",
    includeTuition: true,
    tuitionRate: 300000,
    currency: "VND",
  });
  assert.ok(vi.includes("2 buổi × 300,000 VND = 600,000 VND"));
});

test("evaluateSubmission preserves audioTimestampSec and PatchStudentProfileSchema omits defaults", () => {
  const sections: ExamSection[] = [
    {
      id: "s1",
      category: "listening_p2",
      title: "Listening",
      instructions: "",
      layout: "single_column",
      questions: [{ id: "q1", number: "1", type: "mcq", prompt: "Q1", correctAnswer: "A" }],
    },
  ];
  const res = evaluateSubmission(
    sections,
    { q1: "A" },
    { q1: { reviewed: true, manualOverride: true, audioTimestampSec: 95 } }
  );
  assert.equal(res.grading.q1.audioTimestampSec, 95);

  const patch = PatchStudentProfileSchema.parse({ tuition_rate: 350000 });
  assert.equal(patch.tuition_rate, 350000);
  assert.equal(patch.private_notes, undefined);
  assert.equal(patch.schedule_note, undefined);
});

test("quizlet helpers mask hints, match alternatives, build options/match/test, and parse bulk lines", () => {
  assert.equal(maskWordHint("take advantage of"), "t___ a________ o_");
  assert.equal(isVocabAnswerMatch("  TAKE advantage of. ", "take advantage of / make use of"), true);
  assert.equal(isVocabAnswerMatch("other", "take advantage of"), false);

  const sampleItems = [
    {
      id: "v1",
      student_id: "s1",
      assignment_id: null,
      question_id: null,
      word: "durable",
      part_of_speech: "adj.",
      meaning: "bền bỉ",
      example: "",
      notes: "",
      mastered: false,
      created_by_role: "tutor" as const,
      created_at: "",
      updated_at: "",
    },
    {
      id: "v2",
      student_id: "s1",
      assignment_id: null,
      question_id: null,
      word: "sustainability",
      part_of_speech: "n.",
      meaning: "tính bền vững",
      example: "",
      notes: "",
      mastered: false,
      created_by_role: "tutor" as const,
      created_at: "",
      updated_at: "",
    },
    {
      id: "v3",
      student_id: "s1",
      assignment_id: null,
      question_id: null,
      word: "mitigate",
      part_of_speech: "v.",
      meaning: "giảm nhẹ",
      example: "",
      notes: "",
      mastered: true,
      created_by_role: "student" as const,
      created_at: "",
      updated_at: "",
    },
  ];

  const opts = generateQuizletOptions(sampleItems[0], sampleItems, "meaning", 3);
  assert.equal(opts.length, 3);
  assert.ok(opts.includes("bền bỉ"));

  const tiles = buildMatchTiles(sampleItems, 2);
  assert.equal(tiles.length, 4);

  const testQs = generateQuizletTest(sampleItems, {
    count: 3,
    includeMcq: true,
    includeTf: true,
    includeWritten: true,
  });
  assert.equal(testQs.length, 3);

  const parsed = parseBulkVocabLines(
    "take advantage of (collocation) - tận dụng\ndurable\tbền bỉ\nmitigate: giảm nhẹ"
  );
  assert.deepEqual(parsed, [
    { word: "take advantage of", part_of_speech: "collocation", meaning: "tận dụng" },
    { word: "durable", part_of_speech: "", meaning: "bền bỉ" },
    { word: "mitigate", part_of_speech: "", meaning: "giảm nhẹ" },
  ]);
});

test("computeCategoryTrendSeries tracks per-category accuracy and delta across sessions", () => {
  const mkSec = (cat: "listening_p1" | "reading", ids: string[]): ExamSection => ({
    id: `sec-${cat}`,
    category: cat,
    title: cat,
    instructions: "",
    layout: "split_screen",
    questions: ids.map((id, i) => ({
      id,
      number: String(i + 1),
      type: cat === "listening_p1" ? "fill_blank" : "mcq",
      prompt: `Q${i + 1}`,
    })),
  });

  const pts = computeSessionTrend([
    {
      assignmentId: "a1",
      title: "Session 01",
      createdAt: "2026-12-01T00:00:00Z",
      sections: [mkSec("listening_p1", ["l1", "l2"]), mkSec("reading", ["r1"])],
      answers: { l1: "a", l2: "b", r1: "c" },
      grading: {
        l1: { isCorrect: true },
        l2: { isCorrect: false },
        r1: { isCorrect: true },
      },
      status: "submitted",
    },
    {
      assignmentId: "a2",
      title: "Session 02",
      createdAt: "2026-12-08T00:00:00Z",
      sections: [mkSec("listening_p1", ["l3", "l4"])],
      answers: { l3: "x", l4: "y" },
      grading: {
        l3: { isCorrect: true },
        l4: { isCorrect: true },
      },
      status: "submitted",
    },
  ]);

  const series = computeCategoryTrendSeries(pts);
  assert.equal(series.length, 2);
  assert.equal(series[0].category, "listening_p1");
  assert.equal(series[0].sessionsCount, 2);
  assert.equal(series[0].points[0].percent, 50);
  assert.equal(series[0].points[1].percent, 100);
  assert.equal(series[0].deltaPercent, 50);
  assert.equal(series[0].averagePercent, 75);
  assert.equal(series[1].category, "reading");
  assert.equal(series[1].deltaPercent, null);
});

test("resolveSectionSplitView always splits Listening Part 1 even without passage", () => {
  const noPassage: ExamSection = {
    id: "lp1",
    category: "listening_p1",
    title: "P1-04",
    instructions: "Complete the notes.",
    layout: "single_column",
    questions: [
      { id: "q1", number: "1", type: "fill_blank", prompt: "Train leaves at (1) ____________" },
    ],
  };
  const r1 = resolveSectionSplitView(noPassage);
  assert.equal(r1.isSplit, true);
  assert.equal(r1.synthesizedFromPrompts, true);
  assert.ok(r1.leftHtml.includes("Train leaves at"));

  const withPassage: ExamSection = {
    ...noPassage,
    passage: "<p>Passage text (1) ____________</p>",
  };
  const r2 = resolveSectionSplitView(withPassage);
  assert.equal(r2.isSplit, true);
  assert.equal(r2.synthesizedFromPrompts, false);
  assert.equal(r2.leftHtml, withPassage.passage);
});

test("buildFlashcardSessionIds snapshots deck cleanly without skipping words on mastery toggle", () => {
  const sample = [
    { id: "v1", student_id: "s1", assignment_id: null, question_id: null, word: "a", part_of_speech: "", meaning: "1", example: "", notes: "", mastered: false, created_by_role: "tutor" as const, created_at: "", updated_at: "" },
    { id: "v2", student_id: "s1", assignment_id: null, question_id: null, word: "b", part_of_speech: "", meaning: "2", example: "", notes: "", mastered: true, created_by_role: "tutor" as const, created_at: "", updated_at: "" },
    { id: "v3", student_id: "s1", assignment_id: null, question_id: null, word: "c", part_of_speech: "", meaning: "3", example: "", notes: "", mastered: false, created_by_role: "tutor" as const, created_at: "", updated_at: "" },
    { id: "v4", student_id: "s1", assignment_id: null, question_id: null, word: "d", part_of_speech: "", meaning: "4", example: "", notes: "", mastered: false, created_by_role: "tutor" as const, created_at: "", updated_at: "" },
  ];

  // Filter behavior
  assert.deepEqual(buildFlashcardSessionIds(sample, { onlyUnmastered: false }), ["v1", "v2", "v3", "v4"]);
  assert.deepEqual(buildFlashcardSessionIds(sample, { onlyUnmastered: true }), ["v1", "v3", "v4"]);

  // Shuffle preserves exact membership
  const shuffled = buildFlashcardSessionIds(sample, { onlyUnmastered: true, shuffle: true });
  assert.equal(shuffled.length, 3);
  assert.deepEqual([...shuffled].sort(), ["v1", "v3", "v4"]);

  // Simulate full unmastered round where every card is marked mastered as the student advances
  const liveItems = sample.map((x) => ({ ...x }));
  const snapshotIds = buildFlashcardSessionIds(liveItems, { onlyUnmastered: true });
  const visited: string[] = [];
  for (let idx = 0; idx < snapshotIds.length; idx++) {
    const byId = new Map(liveItems.map((x) => [x.id, x]));
    const active = byId.get(snapshotIds[idx]);
    assert.ok(active, `Expected card at index ${idx} to remain in snapshotted deck`);
    visited.push(active.id);
    active.mastered = true; // toggle mastered immediately
  }
  assert.deepEqual(visited, ["v1", "v3", "v4"]);

  // Navigating Prev back to index 0 still resolves v1 with mastered=true
  const byIdAfter = new Map(liveItems.map((x) => [x.id, x]));
  assert.equal(byIdAfter.get(snapshotIds[0])?.id, "v1");
  assert.equal(byIdAfter.get(snapshotIds[0])?.mastered, true);
});

test("tenant helpers generate valid invite codes, slugs, and enforce org isolation", () => {
  const c1 = generateInviteCode("LEXIS");
  const c2 = generateInviteCode("LEXIS");
  assert.match(c1, /^LEXIS-[A-HJ-NP-Z2-9]{4}$/);
  assert.match(c2, /^LEXIS-[A-HJ-NP-Z2-9]{4}$/);

  assert.equal(slugifyOrgName("Cambridge Prep — Hà Nội!"), "cambridge-prep-ha-noi");
  assert.match(slugifyOrgName("Academy", true), /^academy-[0-9a-f]{4}$/);

  assert.equal(assertOrgAccess({ orgId: "org-a" }, "org-a"), true);
  assert.equal(assertOrgAccess({ orgId: "org-a" }, "org-b"), false);
  assert.equal(assertOrgAccess({ orgId: "org-a" }, null), true);
  assert.equal(assertOrgAccess({ orgId: undefined }, "org-b"), true);
});

testAsync("distributed rate limiter and cache work cleanly in fallback memory mode", async () => {
  resetAllRateLimits();
  resetMemoryCache();
  await recordRateLimitFailureDistributed("rl-test-key", 60_000);
  await recordRateLimitFailureDistributed("rl-test-key", 60_000);
  const blocked = await checkRateLimitDistributed("rl-test-key", 2, 60_000);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.backend, "memory");
  await clearRateLimitDistributed("rl-test-key");
  const allowed = await checkRateLimitDistributed("rl-test-key", 2, 60_000);
  assert.equal(allowed.allowed, true);

  await cacheSet("sample-k", { score: 95 }, 60);
  assert.deepEqual(await cacheGet<{ score: number }>("sample-k"), { score: 95 });
  await cacheDel("sample-k");
  assert.equal(await cacheGet("sample-k"), null);
});

test("FSRS-4.5 engine computes decay, monotonic intervals, lapses, and difficulty clamping", () => {
  assert.equal(computeRetrievability(0, 5), 1);
  assert.ok(computeRetrievability(5, 5) < 1);
  assert.ok(computeRetrievability(5, 5) > 0.85);
  assert.ok(computeRetrievability(30, 5) < computeRetrievability(5, 5));

  const now = new Date("2026-12-25T00:00:00Z");
  const again = scheduleFsrsReview({}, 1, now);
  const hard = scheduleFsrsReview({}, 2, now);
  const good = scheduleFsrsReview({}, 3, now);
  const easy = scheduleFsrsReview({}, 4, now);

  assert.ok(again.scheduled_days <= hard.scheduled_days);
  assert.ok(hard.scheduled_days <= good.scheduled_days);
  assert.ok(good.scheduled_days < easy.scheduled_days);
  assert.equal(again.state, "learning");
  assert.equal(good.state, "review");

  // Repeated Good grows stability & interval
  const good2 = scheduleFsrsReview(good, 3, new Date(good.due_at));
  assert.ok(good2.stability > good.stability);
  assert.ok(good2.scheduled_days > good.scheduled_days);

  // Again from review increments lapses and resets to relearning
  const lapsed = scheduleFsrsReview(good2, 1, new Date(good2.due_at));
  assert.equal(lapsed.state, "relearning");
  assert.equal(lapsed.lapses, 1);
  assert.equal(lapsed.scheduled_days, 0);

  // Difficulty always clamped [1, 10]
  let hardCard = good2;
  for (let i = 0; i < 20; i++) hardCard = scheduleFsrsReview(hardCard, 1, now);
  assert.ok(hardCard.difficulty >= 1 && hardCard.difficulty <= 10);

  const previews = previewFsrsIntervals({}, now);
  assert.equal(previews[1], "10m");
  assert.ok(formatFsrsIntervalLabel(45, "review").includes("mo"));
  assert.equal(isCardDue({ fsrs_due_at: "2020-01-01T00:00:00Z" }, now), true);
  assert.equal(isCardDue({ fsrs_due_at: "2030-01-01T00:00:00Z" }, now), false);
});

test("AI Writing Grader & 768-dim embeddings work deterministically offline", () => {
  const weak = gradeEssayOffline(
    "Discuss homework drawbacks.",
    "Homework is very big problem for peoples. Because students make homework all night therefore they feel exhausted.",
    10
  );
  const strong = gradeEssayOffline(
    "Discuss homework drawbacks.",
    "Excessive homework has emerged as a pressing concern in secondary education, taking a substantial toll on adolescent well-being. When learners routinely sacrifice sleep to complete repetitive worksheets, their cognitive retention deteriorates markedly. Moreover, chronic fatigue undermines classroom engagement and fosters superficial memorisation. Consequently, schools should adopt structured workload caps and prioritise analytical tasks. For instance, coordinating assignment deadlines across departments enables students to balance revision with rest.",
    10
  );
  assert.ok(strong.ielts_band > weak.ielts_band);
  assert.ok(weak.inline_suggestions.length >= 2);

  const essay = "This is very big and peoples agree.";
  const pos = locateInlineOffsets(essay, [
    { quoted_text: "very big", suggestion: "substantial", reason: "register", category: "vocabulary" },
  ]);
  assert.equal(essay.slice(pos[0].start_offset!, pos[0].end_offset!), "very big");
  const comments = suggestionsToInlineComments(essay, pos);
  assert.equal(comments.length, 1);
  assert.equal(comments[0].quotedText, "very big");

  const v1 = embedTextOffline768(
    buildSectionFingerprintText({
      title: "Grand Union Canal",
      passage: "<p>British canals transported coal despite scarce public finance.</p>",
    })
  );
  const v2 = embedTextOffline768("British canals transported coal despite limited public finance");
  const v3 = embedTextOffline768("Tropical coral reef ecosystems face ocean warming bleaching");
  assert.equal(v1.length, EMBEDDING_DIMENSIONS);
  assert.ok(cosineSimilarity(v1, v2) > cosineSimilarity(v1, v3) + 0.25);
});

testAsync("signed Parent Portal token verifies cleanly and rejects tampering", async () => {
  const { token } = await signParentShareToken({
    studentId: "11111111-1111-1111-1111-111111111111",
    orgId: "22222222-2222-2222-2222-222222222222",
    includeTuition: true,
    expiresInDays: 30,
  });
  const verified = await verifyParentShareToken(token);
  assert.ok(verified);
  assert.equal(verified?.studentId, "11111111-1111-1111-1111-111111111111");
  assert.equal(verified?.includeTuition, true);

  const tampered = token.slice(0, -2) + (token.endsWith("aa") ? "bb" : "aa");
  assert.equal(await verifyParentShareToken(tampered), null);
});

test("buildAiEngineUrl preserves base path prefixes for Vercel Services bindings", () => {
  assert.equal(
    buildAiEngineUrl("http://localhost:8000", "/v1/grade-writing").toString(),
    "http://localhost:8000/v1/grade-writing"
  );
  assert.equal(
    buildAiEngineUrl("https://internal.vercel/_svc/ai-engine", "/v1/embed").toString(),
    "https://internal.vercel/_svc/ai-engine/v1/embed"
  );
  assert.equal(
    buildAiEngineUrl("https://internal.vercel/_svc/ai-engine/", "health").toString(),
    "https://internal.vercel/_svc/ai-engine/health"
  );
});

testAsync("consumeAiQuota enforces per-workspace daily limits and isolates orgs", async () => {
  resetAiQuotas();
  const q1 = await consumeAiQuota("org-alpha", "parse", 2);
  const q2 = await consumeAiQuota("org-alpha", "parse", 2);
  const q3 = await consumeAiQuota("org-alpha", "parse", 2);
  const qOther = await consumeAiQuota("org-beta", "parse", 2);

  assert.equal(q1.allowed, true);
  assert.equal(q1.remaining, 1);
  assert.equal(q2.allowed, true);
  assert.equal(q2.remaining, 0);
  assert.equal(q3.allowed, false);
  assert.equal(q3.remaining, 0);
  assert.equal(qOther.allowed, true);
  assert.equal(qOther.remaining, 1);
  resetAiQuotas();
});

(async () => {
  for (const item of asyncQueue) {
    await item.fn();
    passed += 1;
    console.log(`  PASS  ${item.name}`);
  }
  console.log(`\nAll ${passed} tests passed!`);
})();
