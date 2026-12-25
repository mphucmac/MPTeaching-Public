"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Loader2 } from "lucide-react";

interface LandingHeroActionsProps {
  demoMode: boolean;
}

export default function LandingHeroActions({ demoMode }: LandingHeroActionsProps) {
  const router = useRouter();
  const [demoRole, setDemoRole] = useState<"tutor" | "student" | null>(null);
  const [demoError, setDemoError] = useState<string | null>(null);

  const launchDemo = async (role: "tutor" | "student") => {
    setDemoRole(role);
    setDemoError(null);
    try {
      const res = await fetch("/api/auth/demo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role }),
      });
      const rawText = await res.text();
      let data: Record<string, unknown> | null = null;
      try {
        data = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : null;
      } catch {
        data = null;
      }
      if (!res.ok) {
        setDemoError(
          (typeof data?.error === "string" && data.error) ||
            `Could not start demo (HTTP ${res.status}).`
        );
        return;
      }
      router.push(role === "tutor" ? "/tutor" : "/student");
      router.refresh();
    } catch {
      setDemoError("Network error while launching demo. Please try again.");
    } finally {
      setDemoRole(null);
    }
  };

  return (
    <div className="flex flex-col items-center gap-4">
      <div className="flex flex-wrap items-center justify-center gap-3">
        <Link
          href="/login?tab=create_workspace"
          className="inline-flex items-center gap-2 rounded-xl bg-[#4255FF] px-6 py-3 text-sm font-bold text-white shadow-[0_4px_14px_rgba(66,85,255,0.28)] transition-colors hover:bg-[#3546E0]"
        >
          Get Started Free
          <ArrowRight className="h-4 w-4" />
        </Link>
        <Link
          href="/login"
          className="inline-flex items-center justify-center rounded-xl border border-[#D9DDE8] bg-white px-6 py-3 text-sm font-bold text-[#282E3E] shadow-[0_2px_8px_rgba(40,46,62,0.04)] transition-colors hover:bg-[#F6F7FB]"
        >
          Sign In
        </Link>
        <Link
          href="/login?tab=join_class"
          className="inline-flex items-center justify-center rounded-xl px-4 py-3 text-sm font-semibold text-[#586380] transition-colors hover:text-[#4255FF]"
        >
          Join a Class
        </Link>
      </div>

      {demoMode && (
        <div className="flex flex-col items-center gap-1.5 pt-1">
          <p className="text-xs text-[#586380] flex flex-wrap items-center justify-center gap-1.5">
            <span>Want a quick tour? Try live demo as</span>
            <button
              type="button"
              disabled={demoRole !== null}
              onClick={() => void launchDemo("tutor")}
              className="inline-flex items-center gap-1 font-bold text-[#4255FF] hover:underline disabled:opacity-60"
            >
              {demoRole === "tutor" && <Loader2 className="h-3 w-3 animate-spin" />}
              Tutor
            </button>
            <span>or</span>
            <button
              type="button"
              disabled={demoRole !== null}
              onClick={() => void launchDemo("student")}
              className="inline-flex items-center gap-1 font-bold text-[#4255FF] hover:underline disabled:opacity-60"
            >
              {demoRole === "student" && <Loader2 className="h-3 w-3 animate-spin" />}
              Student
            </button>
          </p>
          {demoError && <p className="text-xs font-medium text-rose-600">{demoError}</p>}
        </div>
      )}
    </div>
  );
}
