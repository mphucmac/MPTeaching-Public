"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Clock,
  Loader2,
  Lock,
  Radio,
  Send,
  ShieldAlert,
  Unlock,
  Users,
} from "lucide-react";
import { subscribeProctorChannel } from "@/lib/realtime";

interface ProctorRosterRow {
  student: { id: string; username: string; full_name: string };
  status: "submitted" | "in_progress" | "not_started";
  submissionId: string | null;
  isOnline: boolean;
  currentSectionIndex: number;
  answeredCount: number;
  totalCount: number;
  violationCount: number;
  isLocked: boolean;
  extraMinutes: number;
  forceSubmitRequested: boolean;
  tutorNotice: string;
  lastHeartbeatAt: string | null;
  submittedAt: string | null;
}

interface AssignmentMeta {
  id: string;
  title: string;
  strict_exam_mode: boolean;
  time_limit_minutes: number | null;
  max_violations: number;
  sectionCount: number;
  sectionTitles: string[];
}

export default function LiveProctorDashboardPage() {
  const params = useParams<{ id: string }>();
  const [assignment, setAssignment] = useState<AssignmentMeta | null>(null);
  const [roster, setRoster] = useState<ProctorRosterRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [noticeDraft, setNoticeDraft] = useState<Record<string, string>>({});
  const [toast, setToast] = useState<string | null>(null);
  const channelRef = React.useRef<ReturnType<typeof subscribeProctorChannel> | null>(null);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await fetch(`/api/tutor/assignments/${params.id}/proctor`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Could not load live proctor dashboard.");
      } else {
        setAssignment(data.assignment);
        setRoster(data.roster ?? []);
        setError(null);
      }
    } catch {
      if (!silent) setError("Network error while loading proctor dashboard.");
    } finally {
      if (!silent) setLoading(false);
    }
  }, [params.id]);

  useEffect(() => {
    void load(false);
    const interval = setInterval(() => void load(true), 4000);

    const ch = subscribeProctorChannel(params.id, {
      onPresenceSync: () => {
        void load(true);
      },
    });
    channelRef.current = ch;

    return () => {
      clearInterval(interval);
      ch.unsubscribe();
      channelRef.current = null;
    };
  }, [params.id, load]);

  const sendCommand = async (
    row: ProctorRosterRow,
    action: "lock" | "unlock" | "force_submit" | "extend_time" | "notice",
    extra?: { extraMinutes?: number; notice?: string }
  ) => {
    if (!row.submissionId) return;
    if (
      action === "force_submit" &&
      !confirm(`Force submit ${row.student.full_name}'s exam right now?`)
    ) {
      return;
    }

    const key = `${row.submissionId}:${action}`;
    setBusyKey(key);
    try {
      const res = await fetch(`/api/tutor/assignments/${params.id}/proctor`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          submissionId: row.submissionId,
          action,
          extraMinutes: extra?.extraMinutes,
          notice: extra?.notice,
        }),
      });
      if (res.ok) {
        await channelRef.current?.broadcastCommand({
          targetSubmissionId: row.submissionId,
          action,
          extraMinutes: extra?.extraMinutes,
          notice: extra?.notice,
          sentAt: new Date().toISOString(),
        });
        if (action === "notice") {
          setNoticeDraft((prev) => ({ ...prev, [row.submissionId!]: "" }));
        }
        setToast(`Sent "${action}" to ${row.student.full_name}`);
        setTimeout(() => setToast(null), 2500);
        await load(true);
      }
    } finally {
      setBusyKey(null);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 text-slate-500">
        <Loader2 className="h-6 w-6 animate-spin mr-2 text-[#1D4ED8]" />
        Connecting to Live Exam Proctor...
      </div>
    );
  }

  if (error || !assignment) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700">
        {error || "Assignment not found."}
      </div>
    );
  }

  const onlineCount = roster.filter((r) => r.isOnline).length;
  const inProgressCount = roster.filter((r) => r.status === "in_progress").length;
  const submittedCount = roster.filter((r) => r.status === "submitted").length;
  const alertCount = roster.filter((r) => r.violationCount > 0).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <Link
            href={`/tutor/assignments/${assignment.id}/submissions`}
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Submissions
          </Link>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold text-slate-900">Live Exam Proctor</h1>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-700">
              <Radio className="h-3.5 w-3.5 animate-pulse" />
              REALTIME
            </span>
          </div>
          <p className="text-sm text-slate-600">
            {assignment.title}
            {assignment.time_limit_minutes ? ` • ${assignment.time_limit_minutes} min` : ""}
            {assignment.strict_exam_mode ? ` • Max ${assignment.max_violations} tab exits` : ""}
          </p>
        </div>

        {toast && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-semibold text-emerald-800">
            {toast}
          </div>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
            Online Now
          </p>
          <p className="mt-1 text-2xl font-bold text-slate-900">{onlineCount}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
            <Users className="h-3.5 w-3.5 text-blue-600" />
            In Progress
          </p>
          <p className="mt-1 text-2xl font-bold text-slate-900">{inProgressCount}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
            <ShieldAlert className="h-3.5 w-3.5 text-emerald-600" />
            Submitted
          </p>
          <p className="mt-1 text-2xl font-bold text-slate-900">{submittedCount}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
            Integrity Alerts
          </p>
          <p className="mt-1 text-2xl font-bold text-slate-900">{alertCount}</p>
        </div>
      </div>

      {/* Live Roster Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500 border-b border-slate-200">
            <tr>
              <th className="px-4 py-3 text-left font-semibold">Student</th>
              <th className="px-4 py-3 text-left font-semibold">Presence / Status</th>
              <th className="px-4 py-3 text-left font-semibold">Progress</th>
              <th className="px-4 py-3 text-left font-semibold">Integrity</th>
              <th className="px-4 py-3 text-right font-semibold">Remote Controls</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {roster.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-xs text-slate-500">
                  No students assigned to this exam yet.
                </td>
              </tr>
            ) : (
              roster.map((row) => {
                const pct =
                  row.totalCount > 0
                    ? Math.round((row.answeredCount / row.totalCount) * 100)
                    : 0;
                const secLabel =
                  assignment.sectionTitles[row.currentSectionIndex] ??
                  `Section ${row.currentSectionIndex + 1}`;

                return (
                  <tr key={row.student.id} className="hover:bg-slate-50/70 align-middle">
                    <td className="px-4 py-3.5">
                      <p className="font-semibold text-slate-900">{row.student.full_name}</p>
                      <p className="text-xs text-slate-500">@{row.student.username}</p>
                    </td>

                    <td className="px-4 py-3.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {row.isOnline ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                            LIVE
                          </span>
                        ) : row.status === "submitted" ? (
                          <span className="rounded-full bg-blue-50 border border-blue-200 px-2 py-0.5 text-[11px] font-semibold text-[#1D4ED8]">
                            Submitted
                          </span>
                        ) : row.status === "in_progress" ? (
                          <span className="rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                            Idle / Offline
                          </span>
                        ) : (
                          <span className="rounded-full bg-slate-100 border border-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-500">
                            Not Started
                          </span>
                        )}
                        {row.isLocked && (
                          <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                            LOCKED
                          </span>
                        )}
                        {row.extraMinutes > 0 && (
                          <span className="rounded-full bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                            +{row.extraMinutes}m
                          </span>
                        )}
                      </div>
                      {row.status === "in_progress" && (
                        <p className="mt-1 text-[11px] text-slate-500 truncate max-w-[200px]">
                          Viewing: {secLabel}
                        </p>
                      )}
                    </td>

                    <td className="px-4 py-3.5 min-w-[160px]">
                      <div className="flex items-center justify-between text-xs font-semibold text-slate-700 mb-1">
                        <span>
                          {row.answeredCount}/{row.totalCount}
                        </span>
                        <span>{pct}%</span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-slate-200 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            row.status === "submitted" ? "bg-emerald-500" : "bg-[#1D4ED8]"
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </td>

                    <td className="px-4 py-3.5">
                      {row.violationCount > 0 ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 border border-rose-200 px-2.5 py-0.5 text-xs font-bold text-rose-700">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          {row.violationCount} exit(s)
                        </span>
                      ) : (
                        <span className="text-xs text-slate-400">Clean</span>
                      )}
                    </td>

                    <td className="px-4 py-3.5">
                      {row.submissionId && row.status === "in_progress" ? (
                        <div className="flex flex-col items-end gap-1.5">
                          <div className="flex flex-wrap items-center justify-end gap-1.5">
                            <button
                              type="button"
                              disabled={busyKey !== null}
                              onClick={() =>
                                void sendCommand(row, row.isLocked ? "unlock" : "lock")
                              }
                              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                                row.isLocked
                                  ? "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                                  : "border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100"
                              }`}
                            >
                              {row.isLocked ? (
                                <>
                                  <Unlock className="h-3 w-3" /> Unlock
                                </>
                              ) : (
                                <>
                                  <Lock className="h-3 w-3" /> Lock
                                </>
                              )}
                            </button>

                            <button
                              type="button"
                              disabled={busyKey !== null}
                              onClick={() =>
                                void sendCommand(row, "extend_time", { extraMinutes: 5 })
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                            >
                              <Clock className="h-3 w-3" />
                              +5m
                            </button>

                            <button
                              type="button"
                              disabled={busyKey !== null}
                              onClick={() => void sendCommand(row, "force_submit")}
                              className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white hover:bg-slate-800"
                            >
                              <Send className="h-3 w-3" />
                              Force Submit
                            </button>
                          </div>

                          <div className="flex items-center gap-1">
                            <input
                              type="text"
                              value={noticeDraft[row.submissionId] ?? ""}
                              onChange={(e) =>
                                setNoticeDraft((prev) => ({
                                  ...prev,
                                  [row.submissionId!]: e.target.value,
                                }))
                              }
                              placeholder="Send live message..."
                              className="w-40 rounded border border-slate-200 px-2 py-0.5 text-[11px] focus:border-[#1D4ED8] focus:outline-none"
                            />
                            <button
                              type="button"
                              disabled={!noticeDraft[row.submissionId]?.trim()}
                              onClick={() =>
                                void sendCommand(row, "notice", {
                                  notice: noticeDraft[row.submissionId!],
                                })
                              }
                              className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                            >
                              Send
                            </button>
                          </div>
                        </div>
                      ) : row.submissionId ? (
                        <div className="flex justify-end">
                          <Link
                            href={`/tutor/submissions/${row.submissionId}`}
                            className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold text-[#1D4ED8] hover:bg-blue-100"
                          >
                            Review
                          </Link>
                        </div>
                      ) : (
                        <span className="block text-right text-xs text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
