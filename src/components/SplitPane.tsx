"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { GripVertical } from "lucide-react";

interface SplitPaneProps {
  left: React.ReactNode;
  right: React.ReactNode;
  initialLeftPercent?: number;
  minPercent?: number;
  heightClassName?: string;
}

export default function SplitPane({
  left,
  right,
  initialLeftPercent = 50,
  minPercent = 28,
  heightClassName = "lg:h-[calc(100vh-11rem)]",
}: SplitPaneProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [leftPercent, setLeftPercent] = useState(initialLeftPercent);
  const [isDragging, setIsDragging] = useState(false);

  const onMouseMove = useCallback(
    (e: MouseEvent) => {
      if (!isDragging || !containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const raw = ((e.clientX - rect.left) / rect.width) * 100;
      const clamped = Math.max(minPercent, Math.min(100 - minPercent, raw));
      setLeftPercent(clamped);
    },
    [isDragging, minPercent]
  );

  const onMouseUp = useCallback(() => {
    setIsDragging(false);
  }, []);

  useEffect(() => {
    if (!isDragging) return;
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    document.body.style.userSelect = "none";
    document.body.style.cursor = "col-resize";
    return () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
    };
  }, [isDragging, onMouseMove, onMouseUp]);

  return (
    <div
      ref={containerRef}
      className={`flex flex-col lg:flex-row gap-4 lg:gap-0 ${heightClassName}`}
    >
      <div
        className="pane-scroll w-full lg:h-full lg:overflow-y-auto rounded-xl border border-slate-200 bg-white lg:rounded-r-none"
        style={{ flexBasis: `${leftPercent}%` }}
      >
        {left}
      </div>

      {/* Draggable resize bar (desktop) */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize reading and questions panes"
        onMouseDown={() => setIsDragging(true)}
        className="hidden lg:flex w-3 shrink-0 cursor-col-resize items-center justify-center bg-slate-100 border-y border-slate-200 hover:bg-blue-100 transition-colors"
      >
        <GripVertical className="h-4 w-4 text-slate-400" />
      </div>

      <div
        className="pane-scroll w-full lg:h-full lg:overflow-y-auto rounded-xl border border-slate-200 bg-white lg:rounded-l-none"
        style={{ flexBasis: `${100 - leftPercent}%` }}
      >
        {right}
      </div>
    </div>
  );
}
