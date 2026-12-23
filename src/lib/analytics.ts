import {
  AnswerMap,
  ExamSection,
  GradingMap,
  MistakeItem,
  SECTION_CATEGORY_META,
  SectionCategory,
  SessionTrendPoint,
  SkillStat,
} from "@/types/exam";
import { countAnsweredProgress, getQuestionObjectiveWeight } from "./grading";
import { formatCurrency } from "./student-profile";

export interface SkillBreakdownRecord {
  sections: ExamSection[];
  grading?: GradingMap;
  status: "in_progress" | "submitted";
}

/**
 * Computes per-category accuracy across assignments/attempts.
 * - For submitted attempts: includes all graded objective items.
 * - For in_progress drafts: includes ONLY tutor-reviewed items (manualOverride boolean or error_correction reviewed).
 * Returns results sorted weakest → strongest.
 */
export function computeSkillBreakdown(records: SkillBreakdownRecord[]): SkillStat[] {
  const buckets = new Map<SectionCategory, { correct: number; total: number }>();

  for (const rec of records) {
    const grading = rec.grading;
    if (!grading) continue;

    for (const section of rec.sections ?? []) {
      for (const q of section.questions ?? []) {
        if (q.type === "paragraph_writing") continue;
        const g = grading[q.id];
        if (!g) continue;

        let qCorrect = 0;
        let qTotal = 0;

        if (rec.status === "submitted") {
          qTotal =
            typeof g.totalCount === "number"
              ? g.totalCount
              : getQuestionObjectiveWeight(q);
          qCorrect =
            typeof g.correctCount === "number"
              ? g.correctCount
              : g.isCorrect
              ? 1
              : 0;
        } else {
          // in_progress draft: count strictly tutor-confirmed items
          if (!g.reviewed) continue;
          if (q.type === "error_correction") {
            const decisions = g.errorPairDecisions ?? {};
            const decided = Object.values(decisions).filter(
              (d) => d?.decision === "correct" || d?.decision === "wrong"
            );
            if (decided.length > 0) {
              qTotal = decided.length;
              qCorrect = decided.filter((d) => d?.decision === "correct").length;
            } else if (typeof g.manualErrorCorrectCount === "number") {
              qTotal =
                typeof g.totalCount === "number"
                  ? g.totalCount
                  : getQuestionObjectiveWeight(q);
              qCorrect = g.manualErrorCorrectCount;
            } else {
              continue;
            }
          } else {
            if (typeof g.manualOverride !== "boolean") continue;
            qTotal = 1;
            qCorrect = g.manualOverride ? 1 : 0;
          }
        }

        if (qTotal <= 0) continue;
        const cur = buckets.get(section.category) ?? { correct: 0, total: 0 };
        cur.correct += Math.max(0, Math.min(qTotal, qCorrect));
        cur.total += qTotal;
        buckets.set(section.category, cur);
      }
    }
  }

  const stats: SkillStat[] = [];
  for (const [category, { correct, total }] of buckets.entries()) {
    if (total <= 0) continue;
    const meta = SECTION_CATEGORY_META[category];
    stats.push({
      category,
      label: meta?.label ?? category,
      shortLabel: meta?.shortLabel ?? category,
      correct,
      total,
      percent: Math.round((correct / total) * 100),
    });
  }

  return stats.sort((a, b) => a.percent - b.percent || b.total - a.total);
}

export interface MistakeExtractionRecord {
  assignmentId: string;
  assignmentTitle: string;
  sections: ExamSection[];
  answers: AnswerMap;
  grading?: GradingMap;
  status: "in_progress" | "submitted";
  updatedAt: string;
  showResults: boolean;
}

/**
 * Extracts wrong objective items across multiple assignments for the Mistake Bank.
 * SECURITY: Pass `onlyVisibleToStudent: true` on student endpoints so hidden assignments
 * (`showResults === false`) are strictly excluded.
 */
export function extractMistakeItems(
  records: MistakeExtractionRecord[],
  options?: { onlyVisibleToStudent?: boolean }
): MistakeItem[] {
  const onlyVisible = Boolean(options?.onlyVisibleToStudent);
  const mistakes: MistakeItem[] = [];

  for (const rec of records) {
    if (onlyVisible && !rec.showResults) continue;
    const grading = rec.grading;
    if (!grading) continue;

    for (const section of rec.sections ?? []) {
      for (const q of section.questions ?? []) {
        if (q.type === "paragraph_writing") continue;
        const g = grading[q.id];
        if (!g) continue;

        let isWrong = false;
        if (rec.status === "submitted") {
          if (q.type === "error_correction") {
            const total = g.totalCount ?? getQuestionObjectiveWeight(q);
            isWrong = total > 0 && (g.correctCount ?? 0) < total;
          } else {
            isWrong = g.isCorrect === false;
          }
        } else {
          if (!g.reviewed) continue;
          if (q.type === "error_correction") {
            isWrong = Object.values(g.errorPairDecisions ?? {}).some(
              (d) => d?.decision === "wrong"
            );
          } else {
            isWrong = g.manualOverride === false;
          }
        }

        if (!isWrong) continue;

        mistakes.push({
          id: `${rec.assignmentId}:${q.id}`,
          assignmentId: rec.assignmentId,
          assignmentTitle: rec.assignmentTitle,
          sectionTitle: section.title,
          category: section.category,
          ...(section.matchingOptions && section.matchingOptions.length > 0
            ? { matchingOptions: section.matchingOptions }
            : {}),
          question: q,
          studentAnswer: rec.answers?.[q.id] ?? (q.type === "error_correction" ? [] : ""),
          grade: g,
          updatedAt: rec.updatedAt,
        });
      }
    }
  }

  return mistakes;
}

export interface SessionTrendRecord {
  assignmentId: string;
  title: string;
  createdAt: string;
  sections: ExamSection[];
  answers: AnswerMap;
  grading?: GradingMap;
  status: "in_progress" | "submitted";
}

function shortenTitle(title: string): string {
  const clean = title.split(/[—\-·]/)[0]?.trim() || title.trim();
  return clean.length > 18 ? `${clean.slice(0, 16)}…` : clean;
}

/**
 * Computes chronological accuracy & completion trend points (oldest → newest)
 * for the Progress Trend Chart on the Tutor Student Hub.
 */
export function computeSessionTrend(records: SessionTrendRecord[]): SessionTrendPoint[] {
  const sorted = [...records].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );

  return sorted.map((rec) => {
    const completion = countAnsweredProgress(rec.sections, rec.answers);
    let correct = 0;
    let total = 0;

    if (rec.grading) {
      for (const sec of rec.sections ?? []) {
        for (const q of sec.questions ?? []) {
          if (q.type === "paragraph_writing") continue;
          const g = rec.grading[q.id];
          if (!g) continue;

          if (rec.status === "submitted") {
            total +=
              typeof g.totalCount === "number"
                ? g.totalCount
                : getQuestionObjectiveWeight(q);
            correct +=
              typeof g.correctCount === "number"
                ? g.correctCount
                : g.isCorrect
                ? 1
                : 0;
          } else if (g.reviewed) {
            if (q.type === "error_correction") {
              const decided = Object.values(g.errorPairDecisions ?? {}).filter(
                (d) => d?.decision === "correct" || d?.decision === "wrong"
              );
              if (decided.length > 0) {
                total += decided.length;
                correct += decided.filter((d) => d?.decision === "correct").length;
              } else if (typeof g.manualErrorCorrectCount === "number") {
                total +=
                  typeof g.totalCount === "number"
                    ? g.totalCount
                    : getQuestionObjectiveWeight(q);
                correct += g.manualErrorCorrectCount;
              }
            } else if (typeof g.manualOverride === "boolean") {
              total += 1;
              if (g.manualOverride) correct += 1;
            }
          }
        }
      }
    }

    const accuracyPercent =
      total > 0 ? Math.round((Math.min(correct, total) / total) * 100) : null;

    return {
      assignmentId: rec.assignmentId,
      title: rec.title,
      shortTitle: shortenTitle(rec.title),
      date: rec.createdAt.slice(0, 10),
      accuracyPercent,
      completionPercent: completion.percent,
    };
  });
}

export interface MonthlyParentReportParams {
  lang: "vi" | "en";
  studentName: string;
  month: string; // YYYY-MM
  lessonDates: string[]; // YYYY-MM-DD
  assignments: Array<{
    title: string;
    completionPercent: number;
    status: string;
  }>;
  skillBreakdown: SkillStat[];
  vocabTotal: number;
  vocabMastered: number;
  tutorRemarks: string;
  includeTuition?: boolean;
  tuitionRate?: number;
  currency?: string;
}

function formatDayMonth(dateStr: string): string {
  const parts = dateStr.split("-");
  if (parts.length !== 3) return dateStr;
  return `${parts[2]}/${parts[1]}`;
}

export function formatMonthlyParentReport(params: MonthlyParentReportParams): string {
  const [yearStr, monthStr] = params.month.split("-");
  const sortedDates = [...params.lessonDates].sort();
  const dateChips = sortedDates.map(formatDayMonth).join(", ");
  const recentAssignments = params.assignments.slice(0, 5);

  const strongest =
    params.skillBreakdown.length > 0
      ? params.skillBreakdown[params.skillBreakdown.length - 1]
      : null;
  const weakest =
    params.skillBreakdown.length > 1 ? params.skillBreakdown[0] : null;

  if (params.lang === "en") {
    const lines: string[] = [
      `📊 MONTHLY LEARNING REPORT — ${params.studentName}`,
      `Month: ${new Date(Date.UTC(Number(yearStr), Number(monthStr) - 1, 1)).toLocaleString("en-US", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      })}`,
      "",
      `📅 Lessons Completed: ${sortedDates.length}${
        sortedDates.length > 0 ? ` (${dateChips})` : ""
      }`,
    ];

    if (recentAssignments.length > 0) {
      lines.push("", "📝 Homework & Practice Progress:");
      for (const a of recentAssignments) {
        lines.push(`• ${a.title}: ${a.completionPercent}% completed`);
      }
    }

    if (params.skillBreakdown.length > 0) {
      lines.push("", "🎯 Skill Accuracy:");
      if (strongest) {
        lines.push(`• Strongest: ${strongest.shortLabel} (${strongest.percent}%)`);
      }
      if (weakest) {
        lines.push(`• Focus Area: ${weakest.shortLabel} (${weakest.percent}%)`);
      }
    }

    if (params.vocabTotal > 0) {
      lines.push(
        "",
        `📚 Vocabulary Notebook: ${params.vocabTotal} word(s) saved (${params.vocabMastered} mastered)`
      );
    }

    if (params.includeTuition && params.tuitionRate && params.tuitionRate > 0) {
      const currency = params.currency || "VND";
      const totalFee = sortedDates.length * params.tuitionRate;
      lines.push(
        "",
        `💰 Monthly Tuition: ${sortedDates.length} lesson(s) × ${formatCurrency(
          params.tuitionRate,
          currency
        )} = ${formatCurrency(totalFee, currency)}`
      );
    }

    if (params.tutorRemarks.trim()) {
      lines.push("", "💬 Tutor Remarks:", params.tutorRemarks.trim());
    }

    lines.push("", "— MPTeaching");
    return lines.join("\n");
  }

  // Vietnamese default (ready for Zalo / Messenger)
  const lines: string[] = [
    `📊 BÁO CÁO HỌC TẬP THÁNG ${monthStr}/${yearStr} — ${params.studentName}`,
    "",
    `📅 Số buổi đã học: ${sortedDates.length} buổi${
      sortedDates.length > 0 ? ` (các ngày: ${dateChips})` : ""
    }`,
  ];

  if (recentAssignments.length > 0) {
    lines.push("", "📝 Tiến độ bài tập về nhà:");
    for (const a of recentAssignments) {
      lines.push(`• ${a.title}: hoàn thành ${a.completionPercent}%`);
    }
  }

  if (params.skillBreakdown.length > 0) {
    lines.push("", "🎯 Đánh giá theo kỹ năng (các câu đã chữa):");
    if (strongest) {
      lines.push(`• Điểm mạnh: ${strongest.shortLabel} (${strongest.percent}%)`);
    }
    if (weakest) {
      lines.push(`• Cần cải thiện thêm: ${weakest.shortLabel} (${weakest.percent}%)`);
    }
  }

  if (params.vocabTotal > 0) {
    lines.push(
      "",
      `📚 Sổ từ vựng: ${params.vocabTotal} từ đã lưu (${params.vocabMastered} từ đã thuộc)`
    );
  }

  if (params.includeTuition && params.tuitionRate && params.tuitionRate > 0) {
    const currency = params.currency || "VND";
    const totalFee = sortedDates.length * params.tuitionRate;
    lines.push(
      "",
      `💰 Học phí tháng ${monthStr}/${yearStr}: ${sortedDates.length} buổi × ${formatCurrency(
        params.tuitionRate,
        currency
      )} = ${formatCurrency(totalFee, currency)}`
    );
  }

  if (params.tutorRemarks.trim()) {
    lines.push("", "💬 Nhận xét của giáo viên:", params.tutorRemarks.trim());
  }

  lines.push("", "Trân trọng, MPTeaching");
  return lines.join("\n");
}
