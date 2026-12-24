import { ExamSection, SectionCategory } from "@/types/exam";

export interface ResolvedSplitView {
  isSplit: boolean;
  leftHtml: string;
  synthesizedFromPrompts: boolean;
}

const SPLIT_PASSAGE_CATEGORIES = new Set<SectionCategory>([
  "listening_p1",
  "reading",
  "error_correction",
  "guided_cloze",
  "open_cloze",
  "wordform",
]);

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function formatBlankMarkers(html: string): string {
  return html.replace(
    /(\(\d+\))\s*_{3,}/g,
    '<strong class="blank-marker">$1 ____________</strong>'
  );
}

/**
 * Ensures Listening Part 1 (and passage-based sections) always render in a
 * clean 2-column IELTS split-screen layout:
 *   - Left pane: passage/table/form OR synthesized question sheet from prompts
 *   - Right pane: crisp answer inputs
 */
export function resolveSectionSplitView(section: ExamSection): ResolvedSplitView {
  const hasPassage = Boolean(section.passage && section.passage.trim().length > 0);
  if (hasPassage && (section.layout === "split_screen" || SPLIT_PASSAGE_CATEGORIES.has(section.category))) {
    return {
      isSplit: true,
      leftHtml: section.passage!,
      synthesizedFromPrompts: false,
    };
  }

  if (section.category === "listening_p1" && !hasPassage && section.questions.length > 0) {
    const blocks: string[] = [];
    if (section.instructions?.trim()) {
      blocks.push(`<p><em>${escapeHtml(section.instructions.trim())}</em></p>`);
    }
    if (section.wordLimitHint?.trim()) {
      blocks.push(`<p><strong>${escapeHtml(section.wordLimitHint.trim())}</strong></p>`);
    }
    for (const q of section.questions) {
      const promptHtml = formatBlankMarkers(q.prompt || `Blank (${q.number}) ____________`);
      blocks.push(`<p><strong>${escapeHtml(q.number)}.</strong> ${promptHtml}</p>`);
    }
    return {
      isSplit: true,
      leftHtml: blocks.join("\n"),
      synthesizedFromPrompts: true,
    };
  }

  return {
    isSplit: false,
    leftHtml: section.passage ?? "",
    synthesizedFromPrompts: false,
  };
}
