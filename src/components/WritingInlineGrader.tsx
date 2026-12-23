"use client";

import React, { useMemo, useRef, useState } from "react";
import { MessageSquarePlus, Trash2 } from "lucide-react";
import { InlineComment } from "@/types/exam";

interface WritingInlineGraderProps {
  text: string;
  comments: InlineComment[];
  onCommentsChange?: (next: InlineComment[]) => void;
  readOnly?: boolean;
}

interface TextSegment {
  text: string;
  commentIds: string[];
  startOffset: number;
  endOffset: number;
}

function buildSegments(text: string, comments: InlineComment[]): TextSegment[] {
  if (!text) return [];
  const boundaries = new Set<number>([0, text.length]);
  for (const c of comments) {
    boundaries.add(Math.max(0, Math.min(text.length, c.startOffset)));
    boundaries.add(Math.max(0, Math.min(text.length, c.endOffset)));
  }
  const points = Array.from(boundaries).sort((a, b) => a - b);
  const segs: TextSegment[] = [];

  for (let i = 0; i < points.length - 1; i++) {
    const start = points[i];
    const end = points[i + 1];
    if (end <= start) continue;
    const activeIds = comments
      .filter((c) => c.startOffset <= start && c.endOffset >= end)
      .map((c) => c.id);
    segs.push({
      text: text.slice(start, end),
      commentIds: activeIds,
      startOffset: start,
      endOffset: end,
    });
  }
  return segs;
}

export default function WritingInlineGrader({
  text,
  comments,
  onCommentsChange,
  readOnly = false,
}: WritingInlineGraderProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [draftSelection, setDraftSelection] = useState<{
    startOffset: number;
    endOffset: number;
    quotedText: string;
  } | null>(null);
  const [draftComment, setDraftComment] = useState("");

  const sortedComments = useMemo(
    () => [...comments].sort((a, b) => a.startOffset - b.startOffset),
    [comments]
  );

  const segments = useMemo(
    () => buildSegments(text, sortedComments),
    [text, sortedComments]
  );

  const handleMouseUp = () => {
    if (readOnly || !onCommentsChange || !containerRef.current) return;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return;
    const range = sel.getRangeAt(0);
    if (!containerRef.current.contains(range.commonAncestorContainer)) return;

    const selectedText = sel.toString();
    if (!selectedText.trim()) return;

    const pre = range.cloneRange();
    pre.selectNodeContents(containerRef.current);
    pre.setEnd(range.startContainer, range.startOffset);
    const startOffset = pre.toString().length;
    const endOffset = startOffset + selectedText.length;

    setDraftSelection({
      startOffset,
      endOffset,
      quotedText: selectedText,
    });
    setDraftComment("");
  };

  const handleAddComment = () => {
    if (!draftSelection || !draftComment.trim() || !onCommentsChange) return;
    const newComment: InlineComment = {
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      startOffset: draftSelection.startOffset,
      endOffset: draftSelection.endOffset,
      quotedText: draftSelection.quotedText,
      comment: draftComment.trim(),
      createdAt: new Date().toISOString(),
    };
    onCommentsChange([...comments, newComment]);
    setActiveId(newComment.id);
    setDraftSelection(null);
    setDraftComment("");
    window.getSelection()?.removeAllRanges();
  };

  const handleDeleteComment = (id: string) => {
    if (!onCommentsChange) return;
    onCommentsChange(comments.filter((c) => c.id !== id));
    if (activeId === id) setActiveId(null);
  };

  const handleEditComment = (id: string, nextText: string) => {
    if (!onCommentsChange) return;
    onCommentsChange(
      comments.map((c) => (c.id === id ? { ...c, comment: nextText } : c))
    );
  };

  return (
    <div className="grid gap-4 lg:grid-cols-5">
      {/* Essay text column */}
      <div className="lg:col-span-3 rounded-xl border border-slate-200 bg-white p-5">
        {!readOnly && (
          <p className="mb-3 rounded-md bg-amber-50 border border-amber-200 px-3 py-1.5 text-xs text-amber-800">
            Select any phrase in the student&apos;s paragraph to attach an inline comment (Google Docs style).
          </p>
        )}

        <div
          ref={containerRef}
          onMouseUp={handleMouseUp}
          className="font-serif text-[15.5px] leading-[1.85] text-slate-900 whitespace-pre-wrap"
        >
          {text ? (
            segments.map((seg, idx) => {
              if (seg.commentIds.length === 0) {
                return <React.Fragment key={idx}>{seg.text}</React.Fragment>;
              }
              const isSelected = seg.commentIds.includes(activeId ?? "");
              const primaryId = seg.commentIds[0];
              const badgeIdx = sortedComments.findIndex((c) => c.id === primaryId) + 1;
              return (
                <mark
                  key={idx}
                  onClick={() => setActiveId(primaryId)}
                  className={`comment-span ${isSelected ? "active" : ""}`}
                >
                  {seg.text}
                  <sup className="ml-0.5 text-[10px] font-sans font-bold text-amber-800 select-none">
                    [{badgeIdx}]
                  </sup>
                </mark>
              );
            })
          ) : (
            <span className="italic text-slate-400">No writing response submitted.</span>
          )}
        </div>

        {/* New comment composer */}
        {!readOnly && draftSelection && (
          <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50/70 p-3.5 space-y-2.5">
            <div className="flex items-start justify-between gap-2 text-xs">
              <span className="font-semibold text-amber-900 flex items-center gap-1.5">
                <MessageSquarePlus className="h-4 w-4" />
                Comment on selected text:
              </span>
              <button
                type="button"
                onClick={() => setDraftSelection(null)}
                className="text-slate-500 hover:text-slate-800"
              >
                Cancel
              </button>
            </div>
            <blockquote className="border-l-2 border-amber-400 pl-2.5 text-xs italic text-slate-700 line-clamp-2">
              &ldquo;{draftSelection.quotedText}&rdquo;
            </blockquote>
            <textarea
              rows={2}
              autoFocus
              value={draftComment}
              onChange={(e) => setDraftComment(e.target.value)}
              placeholder="Write correction or suggestion..."
              className="w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm focus:border-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-blue-100"
            />
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleAddComment}
                disabled={!draftComment.trim()}
                className="rounded-lg bg-[#1D4ED8] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
              >
                Save Inline Comment
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Margin comments sidebar */}
      <div className="lg:col-span-2 space-y-2.5">
        <div className="flex items-center justify-between px-1">
          <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">
            Inline Feedback ({sortedComments.length})
          </h4>
        </div>

        {sortedComments.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-center text-xs text-slate-500">
            No inline comments yet.
          </div>
        ) : (
          sortedComments.map((c, idx) => {
            const isSelected = activeId === c.id;
            return (
              <div
                key={c.id}
                onClick={() => setActiveId(c.id)}
                className={`rounded-xl border p-3 transition-all cursor-pointer ${
                  isSelected
                    ? "border-amber-400 bg-amber-50/70 shadow-sm"
                    : "border-slate-200 bg-white hover:border-slate-300"
                }`}
              >
                <div className="flex items-start justify-between gap-2 mb-1.5">
                  <span className="inline-flex items-center rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-bold text-amber-900">
                    #{idx + 1}
                  </span>
                  {!readOnly && onCommentsChange && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteComment(c.id);
                      }}
                      className="text-slate-400 hover:text-rose-600"
                      title="Delete comment"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <p className="text-xs italic text-slate-500 mb-1.5 border-l-2 border-slate-200 pl-2">
                  &ldquo;{c.quotedText}&rdquo;
                </p>
                {readOnly ? (
                  <p className="text-sm text-slate-800 whitespace-pre-wrap">{c.comment}</p>
                ) : (
                  <textarea
                    rows={2}
                    value={c.comment}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => handleEditComment(c.id, e.target.value)}
                    className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-slate-800 focus:border-[#1D4ED8] focus:outline-none"
                  />
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
