"use client";

import React, { useMemo, useRef, useState } from "react";
import { Eraser, Highlighter } from "lucide-react";
import { sanitizeHtml } from "@/lib/sanitize";
import { HighlightItem } from "@/types/exam";

interface PassageViewerProps {
  sectionId: string;
  title?: string;
  htmlContent: string;
  highlights: HighlightItem[];
  onHighlightsChange?: (next: HighlightItem[]) => void;
  readOnly?: boolean;
}

const FONT_SIZES = [
  { label: "S", className: "text-[14px]" },
  { label: "M", className: "text-[15.5px]" },
  { label: "L", className: "text-[17.5px]" },
];

const COLOR_MAP: Record<HighlightItem["color"], string> = {
  yellow: "bg-[#FEF08A]",
  green: "bg-[#BBF7D0]",
  pink: "bg-[#FBCFE8]",
};

/**
 * Applies text highlights non-destructively onto plain-text segments inside safe HTML.
 * Uses character offset tracking across rendered text nodes.
 */
function applyHighlightsToHtml(safeHtml: string, highlights: HighlightItem[]): string {
  if (!highlights.length) return safeHtml;
  const sorted = [...highlights].sort((a, b) => a.startOffset - b.startOffset);

  // Split HTML into tags and text tokens
  const tokens = safeHtml.split(/(<[^>]+>)/g);
  let cursor = 0;

  return tokens
    .map((token) => {
      if (token.startsWith("<")) return token;
      if (!token) return "";

      const tokenStart = cursor;
      const tokenEnd = cursor + token.length;
      cursor = tokenEnd;

      const overlapping = sorted.filter(
        (h) => h.startOffset < tokenEnd && h.endOffset > tokenStart
      );
      if (overlapping.length === 0) return token;

      let out = "";
      let localPos = 0;
      for (const h of overlapping) {
        const s = Math.max(0, h.startOffset - tokenStart);
        const e = Math.min(token.length, h.endOffset - tokenStart);
        if (s < localPos || e <= s) continue;
        out += token.slice(localPos, s);
        out += `<mark class="hl-${h.color}">${token.slice(s, e)}</mark>`;
        localPos = e;
      }
      out += token.slice(localPos);
      return out;
    })
    .join("");
}

function getSelectionOffsets(root: HTMLElement): { start: number; end: number; text: string } | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer)) return null;

  const text = sel.toString();
  if (!text.trim()) return null;

  const preStart = range.cloneRange();
  preStart.selectNodeContents(root);
  preStart.setEnd(range.startContainer, range.startOffset);
  const start = preStart.toString().length;
  const end = start + text.length;

  return { start, end, text };
}

export default function PassageViewer({
  sectionId,
  title,
  htmlContent,
  highlights,
  onHighlightsChange,
  readOnly = false,
}: PassageViewerProps) {
  const contentRef = useRef<HTMLDivElement>(null);
  const [fontIdx, setFontIdx] = useState(1);
  const [popover, setPopover] = useState<{
    top: number;
    left: number;
    start: number;
    end: number;
    text: string;
  } | null>(null);

  const safeHtml = useMemo(() => sanitizeHtml(htmlContent), [htmlContent]);
  const highlightedHtml = useMemo(
    () => applyHighlightsToHtml(safeHtml, highlights),
    [safeHtml, highlights]
  );

  const handleMouseUp = () => {
    if (readOnly || !onHighlightsChange || !contentRef.current) return;
    const offsets = getSelectionOffsets(contentRef.current);
    if (!offsets) {
      setPopover(null);
      return;
    }
    const sel = window.getSelection();
    const rect = sel?.getRangeAt(0).getBoundingClientRect();
    const rootRect = contentRef.current.getBoundingClientRect();
    if (!rect) return;
    setPopover({
      top: Math.max(8, rect.top - rootRect.top - 44),
      left: Math.max(8, Math.min(rootRect.width - 180, rect.left - rootRect.left)),
      ...offsets,
    });
  };

  const addHighlight = (color: HighlightItem["color"]) => {
    if (!popover || !onHighlightsChange) return;
    // Remove overlapping highlights cleanly before inserting the new one
    const filtered = highlights.filter(
      (h) => h.endOffset <= popover.start || h.startOffset >= popover.end
    );
    const next: HighlightItem[] = [
      ...filtered,
      {
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        sectionId,
        text: popover.text,
        color,
        startOffset: popover.start,
        endOffset: popover.end,
      },
    ];
    onHighlightsChange(next);
    window.getSelection()?.removeAllRanges();
    setPopover(null);
  };

  const clearSelectionHighlight = () => {
    if (!popover || !onHighlightsChange) return;
    const next = highlights.filter(
      (h) => h.endOffset <= popover.start || h.startOffset >= popover.end
    );
    onHighlightsChange(next);
    window.getSelection()?.removeAllRanges();
    setPopover(null);
  };

  return (
    <div className="flex flex-col h-full">
      <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/95 px-5 py-3 backdrop-blur">
        <div className="flex items-center gap-2 min-w-0">
          <Highlighter className="h-4 w-4 shrink-0 text-[#1D4ED8]" />
          <span className="truncate text-sm font-semibold text-slate-800">
            {title || "Reading Passage"}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!readOnly && highlights.length > 0 && onHighlightsChange && (
            <button
              type="button"
              onClick={() => onHighlightsChange([])}
              className="flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100"
              title="Clear all highlights"
            >
              <Eraser className="h-3.5 w-3.5" />
              Clear ({highlights.length})
            </button>
          )}
          <div className="flex items-center rounded-md border border-slate-200 bg-white p-0.5">
            {FONT_SIZES.map((fs, i) => (
              <button
                key={fs.label}
                type="button"
                onClick={() => setFontIdx(i)}
                className={`rounded px-2 py-0.5 text-xs font-semibold transition-colors ${
                  fontIdx === i
                    ? "bg-[#1D4ED8] text-white"
                    : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                {fs.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {!readOnly && onHighlightsChange && (
        <div className="bg-blue-50/60 border-b border-blue-100 px-5 py-1.5 text-xs text-blue-700">
          Tip: Select any text in the passage to highlight key evidence.
        </div>
      )}

      <div className="relative flex-1 px-6 py-5">
        {popover && (
          <div
            className="absolute z-20 flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2 py-1.5 shadow-lg"
            style={{ top: popover.top, left: popover.left }}
          >
            {(["yellow", "green", "pink"] as const).map((color) => (
              <button
                key={color}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  addHighlight(color);
                }}
                title={`Highlight ${color}`}
                className={`h-6 w-6 rounded-full border border-slate-300 ${COLOR_MAP[color]} hover:scale-110 transition-transform`}
              />
            ))}
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                clearSelectionHighlight();
              }}
              title="Remove highlight"
              className="ml-1 flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 text-slate-500 hover:bg-slate-100"
            >
              <Eraser className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <div
          ref={contentRef}
          onMouseUp={handleMouseUp}
          onMouseDown={() => {
            if (popover) setPopover(null);
          }}
          className={`passage-prose font-serif ${FONT_SIZES[fontIdx].className}`}
          dangerouslySetInnerHTML={{ __html: highlightedHtml }}
        />
      </div>
    </div>
  );
}
