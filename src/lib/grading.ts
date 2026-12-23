import {
  AnswerMap,
  AssignmentRecord,
  ErrorCorrectionExpected,
  ErrorCorrectionPair,
  ErrorCorrectionPairResult,
  ExamQuestion,
  ExamSection,
  GradingMap,
  QuestionGrade,
  SubmissionRecord,
} from "@/types/exam";

/**
 * Normalizes a student or key answer for fair objective comparison:
 * - normalizes smart quotes/apostrophes/dashes
 * - lowercases & trims
 * - collapses multiple spaces
 * - strips trailing sentence period(s)
 */
export function normalizeAnswer(raw: string | undefined | null): string {
  if (!raw) return "";
  return raw
    .replace(/[\u2018\u2019\u201A\u201B\u2032`]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F\u2033]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase()
    .replace(/\.+$/g, "")
    .trim();
}

/**
 * Expands optional parenthesized words inside a single alternative.
 * Example: "(passport) photos" -> ["passport photos", "photos"]
 * Example: "a (new) car" -> ["a new car", "a car"]
 * Example: "color / colour" (handled at outer split level)
 */
function expandParentheses(term: string): string[] {
  const results = new Set<string>();
  const queue = [term];

  while (queue.length > 0 && results.size < 16) {
    const current = queue.shift()!;
    const match = current.match(/\(([^()]+)\)/);
    if (!match) {
      const normalized = normalizeAnswer(current);
      if (normalized) results.add(normalized);
      continue;
    }
    const withContent = current.replace(match[0], ` ${match[1]} `);
    const withoutContent = current.replace(match[0], " ");
    queue.push(withContent, withoutContent);
  }

  return Array.from(results);
}

/**
 * Splits answer keys by "/" or "|" and expands optional parenthesized parts.
 */
export function expandAcceptedAnswers(key: string | undefined | null): string[] {
  if (!key) return [];
  const parts = key.split(/[\/|]/);
  const all = new Set<string>();
  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    for (const expanded of expandParentheses(trimmed)) {
      all.add(expanded);
    }
  }
  return Array.from(all);
}

export function gradeObjectiveText(
  studentAnswer: string | undefined | null,
  correctAnswer: string | undefined | null
): boolean {
  const normalizedStudent = normalizeAnswer(studentAnswer);
  if (!normalizedStudent) return false;
  const accepted = expandAcceptedAnswers(correctAnswer);
  if (accepted.length === 0) return false;
  return accepted.includes(normalizedStudent);
}

/**
 * Grades Error Correction pairs independently of row order.
 * Each expected pair can match AT MOST one student pair (1-to-1 greedy matching).
 */
export function gradeErrorCorrection(
  studentPairs: ErrorCorrectionPair[] | undefined,
  expectedErrors: ErrorCorrectionExpected[] | undefined,
  requireLineNumber = false
): { correctCount: number; totalCount: number; pairResults: ErrorCorrectionPairResult[] } {
  const expected = expectedErrors ?? [];
  const submitted = studentPairs ?? [];
  const usedExpected = new Set<number>();
  const pairResults: ErrorCorrectionPairResult[] = [];
  let correctCount = 0;

  for (let i = 0; i < submitted.length; i++) {
    const pair = submitted[i];
    const studentMistake = normalizeAnswer(pair?.mistake);
    const studentCorrection = normalizeAnswer(pair?.correction);
    const studentLine = normalizeAnswer(pair?.lineNumber);

    if (!studentMistake || !studentCorrection) {
      pairResults.push({ index: i, isCorrect: false });
      continue;
    }

    let matchedIdx: number | undefined;
    for (let j = 0; j < expected.length; j++) {
      if (usedExpected.has(j)) continue;
      const exp = expected[j];
      const mistakeOk = expandAcceptedAnswers(exp.mistake).includes(studentMistake);
      const correctionOk = expandAcceptedAnswers(exp.correction).includes(studentCorrection);
      const lineOk =
        !requireLineNumber ||
        !exp.lineNumber?.trim() ||
        expandAcceptedAnswers(exp.lineNumber).includes(studentLine);

      if (mistakeOk && correctionOk && lineOk) {
        matchedIdx = j;
        break;
      }
    }

    if (matchedIdx !== undefined) {
      usedExpected.add(matchedIdx);
      correctCount += 1;
      pairResults.push({ index: i, isCorrect: true, matchedExpectedIndex: matchedIdx });
    } else {
      pairResults.push({ index: i, isCorrect: false });
    }
  }

  return {
    correctCount,
    totalCount: expected.length,
    pairResults,
  };
}

export function getQuestionObjectiveWeight(question: ExamQuestion): number {
  if (question.type === "paragraph_writing") return 0;
  if (question.type === "error_correction") {
    return question.expectedErrors?.length || question.errorCount || 0;
  }
  return 1;
}

export interface EvaluationResult {
  grading: GradingMap;
  objectiveCorrect: number;
  objectiveTotal: number;
  objectivePercent: number;
  writingScore: number | null;
  writingMaxScore: number;
}

/**
 * Computes auto-grading and separate totals for Objective (count + %) and Writing (score/maxScore).
 * Preserves existing manual tutor overrides, comments, writing scores, and inline annotations.
 */
export function evaluateSubmission(
  sections: ExamSection[],
  answers: AnswerMap,
  existingGrading: GradingMap = {}
): EvaluationResult {
  const grading: GradingMap = {};
  let objectiveCorrect = 0;
  let objectiveTotal = 0;
  let writingMaxScore = 0;
  let writingScoreSum = 0;
  let hasAnyGradedWriting = false;

  for (const section of sections) {
    for (const question of section.questions) {
      const existing: QuestionGrade = existingGrading[question.id] ?? {};
      const studentVal = answers[question.id];

      if (question.type === "paragraph_writing") {
        const maxScore = typeof question.maxScore === "number" ? question.maxScore : 10;
        writingMaxScore += maxScore;
        const wScore =
          typeof existing.writingScore === "number" ? existing.writingScore : null;
        if (wScore !== null) {
          hasAnyGradedWriting = true;
          writingScoreSum += wScore;
        }
        grading[question.id] = {
          writingScore: wScore,
          writingMaxScore: maxScore,
          tutorComment: existing.tutorComment,
          audioTimestampSec: existing.audioTimestampSec ?? null,
          reviewed: Boolean(existing.reviewed),
          inlineComments: existing.inlineComments ?? [],
        };
        continue;
      }

      if (question.type === "error_correction") {
        const pairs = Array.isArray(studentVal) ? studentVal : [];
        const auto = gradeErrorCorrection(
          pairs,
          question.expectedErrors,
          question.requireLineNumber
        );
        const totalCount =
          question.expectedErrors?.length || question.errorCount || auto.totalCount;
        const pairDecisions = existing.errorPairDecisions;

        const mergedPairResults: ErrorCorrectionPairResult[] = [];
        const decisionKeys = pairDecisions ? Object.keys(pairDecisions) : [];
        let maxPairIdx = Math.max(auto.pairResults.length, pairs.length);
        for (const k of decisionKeys) {
          const n = Number(k);
          if (Number.isInteger(n) && n >= 0) {
            maxPairIdx = Math.max(maxPairIdx, n + 1);
          }
        }
        let hasAnyPairDecision = false;
        let decisionCorrectCount = 0;

        for (let i = 0; i < maxPairIdx; i++) {
          const autoRes = auto.pairResults.find((r) => r.index === i);
          const dec = pairDecisions?.[i];
          if (dec?.decision === "correct" || dec?.decision === "wrong") {
            hasAnyPairDecision = true;
            const isCorrect = dec.decision === "correct";
            if (isCorrect) decisionCorrectCount += 1;
            mergedPairResults.push({
              index: i,
              isCorrect,
              matchedExpectedIndex: autoRes?.matchedExpectedIndex,
            });
          } else if (autoRes) {
            mergedPairResults.push(autoRes);
          }
        }

        const effectiveCorrect =
          typeof existing.manualErrorCorrectCount === "number"
            ? Math.max(0, Math.min(totalCount, existing.manualErrorCorrectCount))
            : hasAnyPairDecision
            ? Math.max(0, Math.min(totalCount, decisionCorrectCount))
            : auto.correctCount;

        objectiveCorrect += effectiveCorrect;
        objectiveTotal += totalCount;
        grading[question.id] = {
          correctCount: effectiveCorrect,
          totalCount,
          pairResults: mergedPairResults,
          manualErrorCorrectCount: existing.manualErrorCorrectCount ?? null,
          tutorCorrection: existing.tutorCorrection,
          errorPairDecisions: existing.errorPairDecisions,
          audioTimestampSec: existing.audioTimestampSec ?? null,
          tutorComment: existing.tutorComment,
          reviewed: Boolean(existing.reviewed),
        };
        continue;
      }

      // Binary objective question: mcq, tfng, fill_blank, matching, sentence_transformation, short_answer
      const textVal = typeof studentVal === "string" ? studentVal : "";
      const autoIsCorrect = gradeObjectiveText(textVal, question.correctAnswer);
      const effectiveIsCorrect =
        typeof existing.manualOverride === "boolean"
          ? existing.manualOverride
          : autoIsCorrect;

      objectiveTotal += 1;
      if (effectiveIsCorrect) objectiveCorrect += 1;

      grading[question.id] = {
        isCorrect: effectiveIsCorrect,
        correctCount: effectiveIsCorrect ? 1 : 0,
        totalCount: 1,
        manualOverride: existing.manualOverride ?? null,
        tutorCorrection: existing.tutorCorrection,
        audioTimestampSec: existing.audioTimestampSec ?? null,
        tutorComment: existing.tutorComment,
        reviewed: Boolean(existing.reviewed),
      };
    }
  }

  const objectivePercent =
    objectiveTotal > 0 ? Math.round((objectiveCorrect / objectiveTotal) * 100) : 0;

  return {
    grading,
    objectiveCorrect,
    objectiveTotal,
    objectivePercent,
    writingScore: hasAnyGradedWriting ? Math.round(writingScoreSum * 100) / 100 : null,
    writingMaxScore,
  };
}

export function countReviewedProgress(
  sections: ExamSection[],
  grading: GradingMap | undefined
): { reviewedCount: number; totalCount: number; percent: number } {
  let totalCount = 0;
  let reviewedCount = 0;
  for (const s of sections) {
    for (const q of s.questions) {
      totalCount += 1;
      if (grading?.[q.id]?.reviewed) reviewedCount += 1;
    }
  }
  const percent = totalCount > 0 ? Math.round((reviewedCount / totalCount) * 100) : 0;
  return { reviewedCount, totalCount, percent };
}

export function countAnsweredProgress(
  sections: ExamSection[],
  answers: AnswerMap | undefined
): { answeredCount: number; totalCount: number; percent: number } {
  let totalCount = 0;
  let answeredCount = 0;
  const safeAnswers = answers ?? {};

  for (const s of sections) {
    for (const q of s.questions) {
      const val = safeAnswers[q.id];
      if (q.type === "paragraph_writing") {
        totalCount += 1;
        const text =
          val && typeof val === "object" && !Array.isArray(val)
            ? val.text ?? ""
            : typeof val === "string"
            ? val
            : "";
        if (text.trim().length > 0) answeredCount += 1;
      } else if (q.type === "error_correction") {
        const slots = q.errorCount || q.expectedErrors?.length || 1;
        totalCount += slots;
        if (Array.isArray(val)) {
          let filled = 0;
          for (const p of val) {
            if (p?.mistake?.trim() || p?.correction?.trim()) filled += 1;
          }
          answeredCount += Math.min(slots, filled);
        }
      } else {
        totalCount += 1;
        if (typeof val === "string" && val.trim().length > 0) {
          answeredCount += 1;
        }
      }
    }
  }

  const percent = totalCount > 0 ? Math.round((answeredCount / totalCount) * 100) : 0;
  return { answeredCount, totalCount, percent };
}

export function hasAnyReviewedGrade(grading: GradingMap | undefined): boolean {
  if (!grading) return false;
  return Object.values(grading).some((g) => g?.reviewed === true);
}

/**
 * Computes assignment metadata counts (for tutor list / student cards without exposing keys).
 */
export function countAssignmentItems(sections: ExamSection[]) {
  let objectiveCount = 0;
  let writingCount = 0;
  let writingMaxScore = 0;
  for (const s of sections) {
    for (const q of s.questions) {
      if (q.type === "paragraph_writing") {
        writingCount += 1;
        writingMaxScore += typeof q.maxScore === "number" ? q.maxScore : 10;
      } else {
        objectiveCount += getQuestionObjectiveWeight(q);
      }
    }
  }
  return { objectiveCount, writingCount, writingMaxScore };
}

/**
 * SECURITY: Strips all answer keys, expected errors, sample answers, and explanations
 * before sending assignment data to a student when results are NOT visible.
 */
export function sanitizeAssignmentForStudent(
  assignment: AssignmentRecord,
  showAnswers: boolean
): AssignmentRecord {
  if (showAnswers) return assignment;

  return {
    ...assignment,
    sections: assignment.sections.map((section) => ({
      ...section,
      questions: section.questions.map((q) => {
        // Keep metadata (errorCount, exampleError, requireLineNumber, maxScore, etc.)
        // Strip answer-revealing fields completely
        const sanitized: ExamQuestion = { ...q };
        delete sanitized.correctAnswer;
        delete sanitized.expectedErrors;
        delete sanitized.sampleAnswer;
        delete sanitized.explanation;
        return sanitized;
      }),
    })),
  };
}

/**
 * SECURITY: Strips grading details and numeric scores from a student's submission
 * whenever the tutor has set `show_results = false` on the assignment.
 */
export function sanitizeSubmissionForStudent(
  submission: SubmissionRecord,
  showResults: boolean
): SubmissionRecord {
  if (showResults) return submission;

  const copy: SubmissionRecord = { ...submission };
  delete copy.grading;
  delete copy.objective_correct;
  delete copy.objective_total;
  delete copy.writing_score;
  delete copy.writing_max_score;
  return copy;
}

/**
 * Filters a previous attempt's answers so "Retry Wrong Questions Only" keeps
 * correct answers locked/filled and clears incorrect ones.
 */
export function buildWrongOnlyAnswers(
  sections: ExamSection[],
  prevAnswers: AnswerMap,
  prevGrading: GradingMap
): AnswerMap {
  const next: AnswerMap = {};
  for (const section of sections) {
    for (const q of section.questions) {
      const g = prevGrading[q.id];
      const prevVal = prevAnswers[q.id];
      if (q.type === "paragraph_writing") {
        next[q.id] = prevVal ?? { outline: "", text: "" };
      } else if (q.type === "error_correction") {
        const pairs = Array.isArray(prevVal) ? prevVal : [];
        const results = g?.pairResults ?? [];
        // Keep correctly matched rows; clear wrong ones
        next[q.id] = pairs.map((pair, idx) => {
          const r = results.find((res) => res.index === idx);
          return r?.isCorrect ? pair : { lineNumber: "", mistake: "", correction: "" };
        });
      } else if (g?.isCorrect) {
        next[q.id] = prevVal ?? "";
      } else {
        next[q.id] = "";
      }
    }
  }
  return next;
}
