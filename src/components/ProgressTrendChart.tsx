"use client";

import React from "react";
import { TrendingUp } from "lucide-react";
import { SessionTrendPoint } from "@/types/exam";

interface ProgressTrendChartProps {
  points: SessionTrendPoint[];
}

export default function ProgressTrendChart({ points }: ProgressTrendChartProps) {
  const width = 640;
  const height = 220;
  const padL = 42;
  const padR = 20;
  const padT = 18;
  const padB = 42;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const getX = (idx: number) => {
    if (points.length <= 1) return padL + plotW / 2;
    return padL + (idx / (points.length - 1)) * plotW;
  };
  const getY = (pct: number) => padT + plotH - (Math.max(0, Math.min(100, pct)) / 100) * plotH;

  const completionPath = points
    .map((p, i) => `${i === 0 ? "M" : "L"} ${getX(i).toFixed(1)} ${getY(p.completionPercent).toFixed(1)}`)
    .join(" ");

  const gradedPoints = points
    .map((p, i) => ({ ...p, idx: i }))
    .filter((p) => p.accuracyPercent !== null);

  const accuracyPath = gradedPoints
    .map(
      (p, i) =>
        `${i === 0 ? "M" : "L"} ${getX(p.idx).toFixed(1)} ${getY(
          p.accuracyPercent as number
        ).toFixed(1)}`
    )
    .join(" ");

  const accuracyArea =
    gradedPoints.length >= 2
      ? `${accuracyPath} L ${getX(gradedPoints[gradedPoints.length - 1].idx).toFixed(1)} ${getY(
          0
        ).toFixed(1)} L ${getX(gradedPoints[0].idx).toFixed(1)} ${getY(0).toFixed(1)} Z`
      : "";

  return (
    <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4">
        <div className="flex items-center gap-2">
          <TrendingUp className="h-5 w-5 text-emerald-600" />
          <h2 className="text-base font-semibold text-slate-900">Progress Trend</h2>
        </div>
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
      </div>

      <div className="p-4">
        {points.length === 0 ? (
          <p className="py-10 text-center text-xs text-slate-500">
            Assign sessions to visualize completion and accuracy progress over time.
          </p>
        ) : (
          <div className="w-full overflow-x-auto">
            <svg
              viewBox={`0 0 ${width} ${height}`}
              className="w-full min-w-[440px] h-auto"
              role="img"
              aria-label="Student accuracy and completion progress over time"
            >
              {/* Grid lines */}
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

              {/* Accuracy area fill */}
              {accuracyArea && (
                <path d={accuracyArea} fill="rgba(16, 185, 129, 0.10)" />
              )}

              {/* Completion dashed line */}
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

              {/* Accuracy solid line */}
              {gradedPoints.length >= 2 && (
                <path
                  d={accuracyPath}
                  fill="none"
                  stroke="#10b981"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              {/* Completion dots */}
              {points.map((p, i) => (
                <circle
                  key={`c-${p.assignmentId}`}
                  cx={getX(i)}
                  cy={getY(p.completionPercent)}
                  r="3.5"
                  fill="#1D4ED8"
                >
                  <title>{`${p.title}\nCompletion: ${p.completionPercent}%`}</title>
                </circle>
              ))}

              {/* Accuracy dots + labels */}
              {gradedPoints.map((p) => (
                <g key={`a-${p.assignmentId}`}>
                  <circle
                    cx={getX(p.idx)}
                    cy={getY(p.accuracyPercent as number)}
                    r="5"
                    fill="#10b981"
                    stroke="#ffffff"
                    strokeWidth="2"
                  >
                    <title>{`${p.title}\nAccuracy: ${p.accuracyPercent}%`}</title>
                  </circle>
                  <text
                    x={getX(p.idx)}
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

              {/* X-axis labels */}
              {points.map((p, i) => (
                <text
                  key={`lbl-${p.assignmentId}`}
                  x={getX(i)}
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
      </div>
    </section>
  );
}
