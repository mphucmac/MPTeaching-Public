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
  computeSessionTrend,
  computeSkillBreakdown,
  extractMistakeItems,
  formatMonthlyParentReport,
} from "../analytics";
import {
  checkLoginRateLimit,
  clearLoginRateLimit,
  recordFailedLogin,
  resetAllRateLimits,
} from "../rate-limit";
import { sanitizeHtml } from "../sanitize";
import { PatchStudentProfileSchema } from "../student-profile";
import { PatchVocabularySchema } from "../vocabulary";
import {
  AssignmentPatchSchema,
  AssignmentRecord,
  ExamSection,
  SubmissionRecord,
} from "../../types/exam";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  PASS  ${name}`);
}

console.log("Running MPTeaching grading & security unit tests...");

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

console.log(`\nAll ${passed} tests passed!`);
