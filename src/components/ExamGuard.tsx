"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Maximize2, ShieldAlert } from "lucide-react";
import { ViolationEvent } from "@/types/exam";

interface ExamGuardProps {
  active: boolean;
  submissionId: string;
  maxViolations: number;
  initialViolationCount: number;
  onAutoSubmit: (reason: string) => void;
  children: React.ReactNode;
}

export default function ExamGuard({
  active,
  submissionId,
  maxViolations,
  initialViolationCount,
  onAutoSubmit,
  children,
}: ExamGuardProps) {
  const [enteredFullscreen, setEnteredFullscreen] = useState(false);
  const [violationCount, setViolationCount] = useState(initialViolationCount);
  const [warningModal, setWarningModal] = useState<{
    message: string;
    count: number;
  } | null>(null);
  const lastViolationTsRef = useRef<number>(0);
  const autoSubmittedRef = useRef(false);

  const reportViolation = useCallback(
    async (type: ViolationEvent["type"], detail: string, isMajor: boolean) => {
      if (!active || autoSubmittedRef.current) return;

      // Throttle rapid blur + visibilitychange pairs within 1.5s
      const now = Date.now();
      if (isMajor && now - lastViolationTsRef.current < 1500) return;
      if (isMajor) lastViolationTsRef.current = now;

      try {
        const res = await fetch(`/api/student/submissions/${submissionId}/violation`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ type, detail }),
        });
        const data = await res.json();
        const nextCount = typeof data.violationCount === "number" ? data.violationCount : violationCount;
        setViolationCount(nextCount);

        if (data.shouldAutoSubmit && !autoSubmittedRef.current) {
          autoSubmittedRef.current = true;
          onAutoSubmit(`Exceeded maximum integrity violations (${nextCount}/${maxViolations})`);
          return;
        }

        if (isMajor) {
          setWarningModal({ message: detail, count: nextCount });
        }
      } catch {
        if (isMajor) {
          setWarningModal({ message: detail, count: violationCount + 1 });
        }
      }
    },
    [active, submissionId, maxViolations, onAutoSubmit, violationCount]
  );

  const enterFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      }
      setEnteredFullscreen(true);
      setWarningModal(null);
    } catch {
      // Some browsers restrict fullscreen; still allow entry after acknowledging
      setEnteredFullscreen(true);
      setWarningModal(null);
    }
  };

  useEffect(() => {
    if (!active || !enteredFullscreen) return;

    const handleFullscreenChange = () => {
      if (!document.fullscreenElement) {
        reportViolation(
          "fullscreen_exit",
          "You exited fullscreen mode during the exam.",
          true
        );
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === "hidden") {
        reportViolation(
          "tab_hidden",
          "You switched tabs or minimized the browser window.",
          true
        );
      }
    };

    const handleBlur = () => {
      if (document.visibilityState === "visible") {
        reportViolation(
          "window_blur",
          "The exam window lost focus (clicked another app or window).",
          true
        );
      }
    };

    const handleCopy = (e: ClipboardEvent) => {
      e.preventDefault();
      reportViolation("copy_blocked", "Copy/Cut attempt blocked.", false);
    };

    const handlePaste = (e: ClipboardEvent) => {
      e.preventDefault();
      reportViolation("paste_blocked", "Paste attempt blocked.", false);
    };

    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };

    document.addEventListener("fullscreenchange", handleFullscreenChange);
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("blur", handleBlur);
    document.addEventListener("copy", handleCopy);
    document.addEventListener("cut", handleCopy);
    document.addEventListener("paste", handlePaste);
    document.addEventListener("contextmenu", handleContextMenu);

    return () => {
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("blur", handleBlur);
      document.removeEventListener("copy", handleCopy);
      document.removeEventListener("cut", handleCopy);
      document.removeEventListener("paste", handlePaste);
      document.removeEventListener("contextmenu", handleContextMenu);
    };
  }, [active, enteredFullscreen, reportViolation]);

  if (!active) {
    return <>{children}</>;
  }

  if (!enteredFullscreen) {
    return (
      <div className="mx-auto max-w-xl py-12">
        <div className="rounded-2xl border border-amber-200 bg-white p-8 shadow-sm text-center space-y-5">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-amber-100 text-amber-700">
            <ShieldAlert className="h-7 w-7" />
          </div>
          <div>
            <h2 className="text-2xl font-bold text-slate-900">Strict Exam Mode Enabled</h2>
            <p className="mt-2 text-sm text-slate-600">
              This assessment locks your browser view to maintain exam integrity.
            </p>
          </div>
          <ul className="mx-auto max-w-md space-y-2 rounded-xl bg-slate-50 p-4 text-left text-sm text-slate-700">
            <li>• Fullscreen mode is required throughout the test.</li>
            <li>• Copy, cut, paste, and right-click are disabled.</li>
            <li>• Switching tabs, exiting fullscreen, or changing windows is logged and sent to your tutor.</li>
            <li>
              • Reaching <strong>{maxViolations} violations</strong> will automatically submit your exam.
            </li>
          </ul>
          <button
            type="button"
            onClick={enterFullscreen}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#1D4ED8] px-6 py-3 text-sm font-semibold text-white shadow-sm hover:bg-blue-800 transition-colors"
          >
            <Maximize2 className="h-4 w-4" />
            Enter Fullscreen &amp; Start Exam
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="select-none">
      {violationCount > 0 && (
        <div className="mb-3 flex items-center justify-between rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-xs font-medium text-amber-900">
          <span className="flex items-center gap-1.5">
            <AlertTriangle className="h-4 w-4 text-amber-600" />
            Integrity Warnings Recorded: <strong>{violationCount} / {maxViolations}</strong>
          </span>
          <span>Leaving this window again may auto-submit your exam.</span>
        </div>
      )}

      {children}

      {warningModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-rose-200 bg-white p-6 text-center shadow-2xl space-y-4">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-rose-100 text-rose-600">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <h3 className="text-xl font-bold text-slate-900">
              Integrity Warning ({warningModal.count} / {maxViolations})
            </h3>
            <p className="text-sm text-slate-600">{warningModal.message}</p>
            <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
              This event has been logged with a timestamp for your tutor.
            </p>
            <button
              type="button"
              onClick={enterFullscreen}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#1D4ED8] px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800"
            >
              <Maximize2 className="h-4 w-4" />
              Return to Fullscreen Exam
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
