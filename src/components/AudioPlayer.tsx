"use client";

import React, { useEffect, useRef, useState } from "react";
import { Pause, Play, RotateCcw, RotateCw, Volume2 } from "lucide-react";

interface AudioPlayerProps {
  src: string;
  label?: string;
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export default function AudioPlayer({ src, label }: AudioPlayerProps) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeed] = useState(1);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const onTime = () => setCurrentTime(audio.currentTime);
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
  }, [src]);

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
    <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-4">
      <audio ref={audioRef} src={src} preload="metadata" />
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={togglePlay}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#1D4ED8] text-white shadow-sm hover:bg-blue-800 transition-colors"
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
            <span className="font-mono tabular-nums text-slate-600">
              {formatTime(currentTime)} / {formatTime(duration)}
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={duration || 0}
            step={0.1}
            value={currentTime}
            onChange={handleScrub}
            className="h-2 w-full cursor-pointer accent-[#1D4ED8]"
          />
        </div>

        <div className="flex items-center gap-1 rounded-md border border-sky-200 bg-white p-0.5">
          {[0.75, 1, 1.25].map((rate) => (
            <button
              key={rate}
              type="button"
              onClick={() => changeSpeed(rate)}
              className={`rounded px-2 py-1 text-xs font-semibold ${
                speed === rate
                  ? "bg-[#1D4ED8] text-white"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              {rate}x
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
