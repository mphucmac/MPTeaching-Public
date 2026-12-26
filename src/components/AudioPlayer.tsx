"use client";

import React, { useEffect, useRef, useState } from "react";
import { Bookmark, Pause, Play, RotateCcw, RotateCw, Volume2 } from "lucide-react";

export interface AudioBookmark {
  id: string;
  label: string;
  time: number;
}

interface AudioPlayerProps {
  src: string;
  label?: string;
  seekRequest?: { time: number; seq: number } | null;
  onTimeChange?: (seconds: number) => void;
  bookmarks?: AudioBookmark[];
  sticky?: boolean;
}

export function formatAudioTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export default function AudioPlayer({
  src,
  label,
  seekRequest,
  onTimeChange,
  bookmarks = [],
  sticky = true,
}: AudioPlayerProps) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeed] = useState(1);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const onTime = () => {
      setCurrentTime(audio.currentTime);
      onTimeChange?.(audio.currentTime);
    };
    const onMeta = () => setDuration(audio.duration || 0);
    const onEnded = () => setPlaying(false);
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    audio.addEventListener("timeupdate", onTime);
    audio.addEventListener("loadedmetadata", onMeta);
    audio.addEventListener("ended", onEnded);
    audio.addEventListener("play", onPlay);
    audio.addEventListener("pause", onPause);
    return () => {
      audio.removeEventListener("timeupdate", onTime);
      audio.removeEventListener("loadedmetadata", onMeta);
      audio.removeEventListener("ended", onEnded);
      audio.removeEventListener("play", onPlay);
      audio.removeEventListener("pause", onPause);
    };
  }, [src, onTimeChange]);

  useEffect(() => {
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    if (audioRef.current) {
      audioRef.current.playbackRate = speed;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);

  useEffect(() => {
    if (!seekRequest || !audioRef.current) return;
    const audio = audioRef.current;
    audio.currentTime = Math.max(0, seekRequest.time);
    setCurrentTime(audio.currentTime);
    audio.play().catch(() => {});
  }, [seekRequest]);

  // Hands-free Listening shortcuts (Alt combos never conflict with typing answers)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      const audio = audioRef.current;
      if (!audio) return;

      const key = e.key.toLowerCase();
      if (key === "p" || e.code === "Space") {
        e.preventDefault();
        if (audio.paused) {
          audio.play().catch(() => {});
        } else {
          audio.pause();
        }
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        audio.currentTime = Math.max(0, audio.currentTime - 5);
        setCurrentTime(audio.currentTime);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        const max = audio.duration || Number.MAX_SAFE_INTEGER;
        audio.currentTime = Math.min(max, audio.currentTime + 5);
        setCurrentTime(audio.currentTime);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const jumpTo = (time: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = Math.max(0, time);
    setCurrentTime(audio.currentTime);
    audio.play().catch(() => {});
  };

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      audio.play().catch(() => {});
    } else {
      audio.pause();
    }
  };

  const seekBy = (delta: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = Math.max(0, Math.min(duration || audio.duration || 0, audio.currentTime + delta));
  };

  const handleScrub = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = Number(e.target.value);
    if (audioRef.current) {
      audioRef.current.currentTime = val;
      setCurrentTime(val);
    }
  };

  const changeSpeed = (next: number) => {
    setSpeed(next);
    if (audioRef.current) {
      audioRef.current.playbackRate = next;
    }
  };

  return (
    <div
      className={
        sticky
          ? "sticky top-[68px] z-20 rounded-xl border border-[#EDEFF4] bg-white/95 px-3.5 py-2.5 shadow-md backdrop-blur-md"
          : "rounded-xl border border-sky-200 bg-sky-50/70 p-4"
      }
    >
      <audio ref={audioRef} src={src} preload="metadata" />
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={togglePlay}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#4255FF] text-white shadow-sm hover:bg-[#3546E0] transition-colors"
          aria-label={playing ? "Pause audio" : "Play audio"}
        >
          {playing ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5 ml-0.5" />}
        </button>

        <button
          type="button"
          onClick={() => seekBy(-5)}
          className="flex h-8 items-center gap-1 rounded-md border border-sky-200 bg-white px-2 text-xs font-medium text-slate-700 hover:bg-sky-100"
          title="Rewind 5 seconds"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          5s
        </button>

        <button
          type="button"
          onClick={() => seekBy(5)}
          className="flex h-8 items-center gap-1 rounded-md border border-sky-200 bg-white px-2 text-xs font-medium text-slate-700 hover:bg-sky-100"
          title="Forward 5 seconds"
        >
          5s
          <RotateCw className="h-3.5 w-3.5" />
        </button>

        <div className="flex flex-1 min-w-[160px] flex-col gap-1">
          <div className="flex items-center justify-between text-xs text-slate-600">
            <span className="flex items-center gap-1 font-medium text-sky-900 truncate">
              <Volume2 className="h-3.5 w-3.5 shrink-0" />
              {label || "Listening Audio"}
            </span>
            <span className="flex items-center gap-2 shrink-0 font-mono tabular-nums text-slate-600">
              <span className="hidden lg:inline rounded bg-[#F6F7FB] px-1.5 py-0.5 text-[10px] font-sans font-medium text-[#586380]">
                Alt+P · Alt+←/→ ±5s
              </span>
              {formatAudioTime(currentTime)} / {formatAudioTime(duration)}
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={duration || 0}
            step={0.1}
            value={currentTime}
            onChange={handleScrub}
            className="h-2 w-full cursor-pointer accent-[#4255FF]"
          />
        </div>

        <div className="flex items-center gap-1 rounded-md border border-sky-200 bg-white p-0.5">
          {[0.75, 1, 1.25, 1.5].map((rate) => (
            <button
              key={rate}
              type="button"
              onClick={() => changeSpeed(rate)}
              className={`rounded px-2 py-1 text-xs font-semibold ${
                speed === rate
                  ? "bg-[#4255FF] text-white"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              {rate}x
            </button>
          ))}
        </div>
      </div>

      {bookmarks.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-sky-200/80 pt-2.5">
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-900 mr-1">
            <Bookmark className="h-3 w-3" />
            Timestamps:
          </span>
          {bookmarks.map((bm) => (
            <button
              key={bm.id}
              type="button"
              onClick={() => jumpTo(bm.time)}
              className="inline-flex items-center gap-1 rounded-full border border-sky-300 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-sky-800 hover:bg-[#4255FF] hover:text-white hover:border-[#4255FF] transition-colors"
            >
              {bm.label} · {formatAudioTime(bm.time)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
