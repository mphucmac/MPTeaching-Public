"use client";

import React, { useMemo, useState } from "react";
import { TrendingDown, TrendingUp } from "lucide-react";
import { computeCategoryTrendSeries } from "@/lib/analytics";
import { SectionCategory, SessionTrendPoint } from "@/types/exam";

interface ProgressTrendChartProps {
  points: SessionTrendPoint[];
  selectedCategory?: SectionCategory | "overall";
  onSelectCategory?: (category: SectionCategory | "overall") => void;
}

export default function ProgressTrendChart({
  points,
  selectedCategory,
  onSelectCategory,
}: ProgressTrendChartProps) {
  const [internalCat, setInternalCat] = useState<SectionCategory | "overall">("overall");
  const activeCategory = selectedCategory ?? internalCat;
  const setCategory = (cat: SectionCategory | "overall") => {
    if (onSelectCategory) onSelectCategory(cat);
    else setInternalCat(cat);
  };

  const seriesList = useMemo(() => computeCategoryTrendSeries(points), [points]);
  const activeSeries =
    activeCategory === "overall"
      ? null
      : seriesList.find((s) => s.category === activeCategory) ?? null;

  const width = 640;
  const height = 220;
  const padL = 42;
  const padR = 20;
  const padT = 22;
  const padB = 42;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const chartPoints = activeSeries ? activeSeries.points : points;
  const getX = (idx: number, totalLen: number) => {
    if (totalLen <= 1) return padL + plotW / 2;
    return padL + (idx / (totalLen - 1)) * plotW;
  };
  const getY = (pct: number) => padT + plotH - (Math.max(0, Math.min(100, pct)) / 100) * plotH;

  // Overall paths
  const completionPath = points
    .map(
      (p, i) =>
        `${i === 0 ? "M" : "L"} ${getX(i, points.length).toFixed(1)} ${getY(
          p.completionPercent
        ).toFixed(1)}`
    )
    .join(" ");

  const gradedOverall = points
    .map((p, i) => ({ ...p, idx: i }))
    .filter((p) => p.accuracyPercent !== null);

  const overallAccuracyPath = gradedOverall
    .map(
      (p, i) =>
        `${i === 0 ? "M" : "L"} ${getX(p.idx, points.length).toFixed(1)} ${getY(
          p.accuracyPercent as number
        ).toFixed(1)}`
    )
    .join(" ");

  const overallAccuracyArea =
    gradedOverall.length >= 2
      ? `${overallAccuracyPath} L ${getX(
          gradedOverall[gradedOverall.length - 1].idx,
          points.length
        ).toFixed(1)} ${getY(0).toFixed(1)} L ${getX(
          gradedOverall[0].idx,
          points.length
        ).toFixed(1)} ${getY(0).toFixed(1)} Z`
      : "";

  // Category-specific paths
  const catPath = activeSeries
    ? activeSeries.points
        .map(
          (p, i) =>
            `${i === 0 ? "M" : "L"} ${getX(i, activeSeries.points.length).toFixed(1)} ${getY(
              p.percent
            ).toFixed(1)}`
        )
        .join(" ")
    : "";

  const catArea =
    activeSeries && activeSeries.points.length >= 2
      ? `${catPath} L ${getX(activeSeries.points.length - 1, activeSeries.points.length).toFixed(
          1
        )} ${getY(0).toFixed(1)} L ${getX(0, activeSeries.points.length).toFixed(1)} ${getY(
          0
        ).toFixed(1)} Z`
      : "";

  return (
    <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
      <div className="border-b border-slate-200 px-5 py-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-5 w-5 text-emerald-600" />
            <h2 className="text-base font-semibold text-slate-900">
              {activeSeries ? `${activeSeries.shortLabel} Progress` : "Progress Trend"}
            </h2>
          </div>
          {activeSeries ? (
            <span className="text-xs font-semibold text-slate-500">
              {activeSeries.sessionsCount}{" "}
              {activeSeries.sessionsCount === 1 ? "session" : "sessions"} tracked
            </span>
          ) : (
            <div className="flex items-center gap-4 text-[11px] font-semibold">
              <span className="inline-flex items-center gap-1.5 text-emerald-700">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                Accuracy %
              </span>
              <span className="inline-flex items-center gap-1.5 text-[#1D4ED8]">
                <span className="h-0.5 w-3 border-t-2 border-dashed border-[#1D4ED8]" />
                Completion %
              </span>
            </div>
          )}
        </div>

        {/* Per-Category Filter Strip */}
        {seriesList.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            <button
              type="button"
              onClick={() => setCategory("overall")}
              className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                activeCategory === "overall"
                  ? "border-slate-900 bg-slate-900 text-white"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              Overall
            </button>
            {seriesList.map((s) => {
              const isActive = activeCategory === s.category;
              return (
                <button
                  key={s.category}
                  type="button"
                  onClick={() => setCategory(s.category)}
                  className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    isActive
                      ? "border-[#1D4ED8] bg-[#1D4ED8] text-white"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  <span>{s.shortLabel}</span>
                  {s.deltaPercent !== null && (
                    <span
                      className={`text-[10px] font-bold ${
                        isActive
                          ? "text-white/90"
                          : s.deltaPercent > 0
                          ? "text-emerald-700"
                          : s.deltaPercent < 0
                          ? "text-rose-700"
                          : "text-slate-400"
                      }`}
                    >
                      {s.deltaPercent > 0
                        ? `+${s.deltaPercent}%↑`
                        : s.deltaPercent < 0
                        ? `${s.deltaPercent}%↓`
                        : "0%"}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="p-4 space-y-3">
        {/* Category Summary Strip */}
        {activeSeries && (
          <div className="grid grid-cols-3 gap-2 text-center text-xs">
            <div className="rounded-lg border border-slate-200 bg-slate-50 py-2">
              <p className="text-[10px] font-semibold uppercase text-slate-500">Latest</p>
              <p className="text-sm font-bold text-slate-900">{activeSeries.latestPercent}%</p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 py-2">
              <p className="text-[10px] font-semibold uppercase text-slate-500">Average</p>
              <p className="text-sm font-bold text-slate-900">{activeSeries.averagePercent}%</p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 py-2">
              <p className="text-[10px] font-semibold uppercase text-slate-500">Change</p>
              {activeSeries.deltaPercent !== null ? (
                <p
                  className={`inline-flex items-center justify-center gap-0.5 text-sm font-bold ${
                    activeSeries.deltaPercent > 0
                      ? "text-emerald-700"
                      : activeSeries.deltaPercent < 0
                      ? "text-rose-700"
                      : "text-slate-600"
                  }`}
                >
                  {activeSeries.deltaPercent > 0 && <TrendingUp className="h-3.5 w-3.5" />}
                  {activeSeries.deltaPercent < 0 && <TrendingDown className="h-3.5 w-3.5" />}
                  {activeSeries.deltaPercent > 0
                    ? `+${activeSeries.deltaPercent}%`
                    : `${activeSeries.deltaPercent}%`}
                </p>
              ) : (
                <p className="text-xs font-medium text-slate-500 mt-0.5">1 session</p>
              )}
            </div>
          </div>
        )}

        {chartPoints.length === 0 ? (
          <p className="py-10 text-center text-xs text-slate-500">
            Assign and review sessions to visualize progress over time.
          </p>
        ) : (
          <div className="w-full overflow-x-auto">
            <svg
              viewBox={`0 0 ${width} ${height}`}
              className="w-full min-w-[440px] h-auto"
              role="img"
              aria-label="Student accuracy and completion progress over time"
            >
              {[0, 50, 100].map((val) => {
                const y = getY(val);
                return (
                  <g key={val}>
                    <line
                      x1={padL}
                      y1={y}
                      x2={width - padR}
                      y2={y}
                      stroke="#e2e8f0"
                      strokeWidth="1"
                    />
                    <text
                      x={padL - 8}
                      y={y + 4}
                      textAnchor="end"
                      fontSize="10"
                      fill="#64748b"
                    >
                      {val}%
                    </text>
                  </g>
                );
              })}

              {activeSeries ? (
                <>
                  {catArea && <path d={catArea} fill="rgba(29, 78, 216, 0.12)" />}
                  {activeSeries.points.length >= 2 && (
                    <path
                      d={catPath}
                      fill="none"
                      stroke="#1D4ED8"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}
                  {activeSeries.points.map((p, i) => (
                    <g key={p.assignmentId}>
                      <circle
                        cx={getX(i, activeSeries.points.length)}
                        cy={getY(p.percent)}
                        r="5"
                        fill="#1D4ED8"
                        stroke="#ffffff"
                        strokeWidth="2"
                      >
                        <title>{`${p.title}\n${activeSeries.shortLabel}: ${p.correct}/${p.total} (${p.percent}%)`}</title>
                      </circle>
                      <text
                        x={getX(i, activeSeries.points.length)}
                        y={Math.max(12, getY(p.percent) - 10)}
                        textAnchor="middle"
                        fontSize="10"
                        fontWeight="700"
                        fill="#1D4ED8"
                      >
                        {p.percent}%
                      </text>
                    </g>
                  ))}
                </>
              ) : (
                <>
                  {overallAccuracyArea && (
                    <path d={overallAccuracyArea} fill="rgba(16, 185, 129, 0.10)" />
                  )}
                  {points.length >= 2 && (
                    <path
                      d={completionPath}
                      fill="none"
                      stroke="#1D4ED8"
                      strokeWidth="2"
                      strokeDasharray="5 4"
                      opacity="0.7"
                    />
                  )}
                  {gradedOverall.length >= 2 && (
                    <path
                      d={overallAccuracyPath}
                      fill="none"
                      stroke="#10b981"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}
                  {points.map((p, i) => (
                    <circle
                      key={`c-${p.assignmentId}`}
                      cx={getX(i, points.length)}
                      cy={getY(p.completionPercent)}
                      r="3.5"
                      fill="#1D4ED8"
                    >
                      <title>{`${p.title}\nCompletion: ${p.completionPercent}%`}</title>
                    </circle>
                  ))}
                  {gradedOverall.map((p) => (
                    <g key={`a-${p.assignmentId}`}>
                      <circle
                        cx={getX(p.idx, points.length)}
                        cy={getY(p.accuracyPercent as number)}
                        r="5"
                        fill="#10b981"
                        stroke="#ffffff"
                        strokeWidth="2"
                      >
                        <title>{`${p.title}\nAccuracy: ${p.accuracyPercent}%`}</title>
                      </circle>
                      <text
                        x={getX(p.idx, points.length)}
                        y={Math.max(12, getY(p.accuracyPercent as number) - 10)}
                        textAnchor="middle"
                        fontSize="10"
                        fontWeight="700"
                        fill="#047857"
                      >
                        {p.accuracyPercent}%
                      </text>
                    </g>
                  ))}
                </>
              )}

              {chartPoints.map((p, i) => (
                <text
                  key={`lbl-${p.assignmentId}`}
                  x={getX(i, chartPoints.length)}
                  y={height - 16}
                  textAnchor="middle"
                  fontSize="10"
                  fill="#475569"
                >
                  {p.shortTitle}
                </text>
              ))}
            </svg>
          </div>
        )}

        {/* Per-session pill breakdown when viewing a specific category */}
        {activeSeries && activeSeries.points.length > 0 && (
          <div className="flex flex-wrap gap-1.5 border-t border-slate-100 pt-2.5">
            {activeSeries.points.map((p) => (
              <span
                key={p.assignmentId}
                className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700"
              >
                <strong>{p.shortTitle}:</strong> {p.correct}/{p.total} ({p.percent}%)
              </span>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
