"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  BookOpenCheck,
  GraduationCap,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import ThemeToggle from "@/components/ThemeToggle";

export default function LoginPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [configured, setConfigured] = useState(true);
  const [needsTutorSetup, setNeedsTutorSetup] = useState(false);
  const [demoMode, setDemoMode] = useState(false);
  const [demoLoadingRole, setDemoLoadingRole] = useState<"tutor" | "student" | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  const [username, setUsername] = useState("");
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/auth/status")
      .then((r) => r.json())
      .then((data) => {
        setConfigured(Boolean(data.configured));
        setNeedsTutorSetup(Boolean(data.needsTutorSetup));
        setDemoMode(Boolean(data.demoMode));
        if (data.error) setStatusError(data.error);
        if (data.user) {
          router.replace(data.user.role === "tutor" ? "/tutor" : "/student");
        }
      })
      .catch(() => setStatusError("Could not reach server status endpoint."))
      .finally(() => setLoading(false));
  }, [router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFormError(null);

    try {
      const endpoint = needsTutorSetup ? "/api/auth/setup" : "/api/auth/login";
      const payload = needsTutorSetup
        ? { username, fullName, password }
        : { username, password };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error || "Authentication failed.");
        return;
      }

      router.push(data.user.role === "tutor" ? "/tutor" : "/student");
      router.refresh();
    } catch {
      setFormError("Network error. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemoLogin = async (role: "tutor" | "student") => {
    setDemoLoadingRole(role);
    setFormError(null);
    try {
      const res = await fetch("/api/auth/demo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error || "Could not launch demo mode.");
        return;
      }
      router.push(role === "tutor" ? "/tutor" : "/student");
      router.refresh();
    } catch {
      setFormError("Network error while starting demo.");
    } finally {
      setDemoLoadingRole(null);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-[#F8FAFC] via-blue-50/40 to-slate-100 p-4 relative">
      <div className="fixed top-4 right-4 z-40">
        <ThemeToggle />
      </div>
      <div className="w-full max-w-md space-y-6">
        <div className="text-center space-y-2">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#1D4ED8] text-white shadow-md">
            <GraduationCap className="h-8 w-8" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">MPTeaching</h1>
          <p className="text-sm text-slate-600">
            Computer-Based English Assessment &amp; Homework System
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-7 shadow-sm">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-8 gap-2 text-slate-500">
              <Loader2 className="h-6 w-6 animate-spin text-[#1D4ED8]" />
              <span className="text-sm">Checking portal status...</span>
            </div>
          ) : !configured ? (
            <div className="space-y-4">
              <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-900">
                <AlertCircle className="h-5 w-5 shrink-0 mt-0.5 text-amber-600" />
                <div className="space-y-1 text-sm">
                  <p className="font-semibold">Setup Required</p>
                  <p className="text-xs leading-relaxed">
                    Supabase environment variables are not configured yet. Create a free Supabase project, run{" "}
                    <code className="rounded bg-amber-100 px-1 py-0.5">supabase/schema.sql</code>, and copy your keys into{" "}
                    <code className="rounded bg-amber-100 px-1 py-0.5">.env.local</code>.
                  </p>
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 text-xs text-slate-600 space-y-1.5">
                <p className="font-semibold text-slate-800">Required keys in .env.local:</p>
                <p>1. <code>NEXT_PUBLIC_SUPABASE_URL</code></p>
                <p>2. <code>SUPABASE_SERVICE_ROLE_KEY</code></p>
                <p>3. <code>GEMINI_API_KEY</code></p>
                <p>4. <code>APP_JWT_SECRET</code></p>
                <p className="pt-1 text-slate-500">
                  Open <strong>SETUP_GUIDE.md</strong> for the 5-minute walkthrough.
                </p>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="pb-1">
                {needsTutorSetup ? (
                  <div className="rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs text-blue-800 flex items-start gap-2">
                    <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5 text-[#1D4ED8]" />
                    <span>
                      <strong>First-time Setup:</strong> Create your Tutor (Admin) account. You can create student accounts inside the portal afterwards.
                    </span>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 text-slate-800">
                    <BookOpenCheck className="h-5 w-5 text-[#1D4ED8]" />
                    <h2 className="text-lg font-semibold">Sign In</h2>
                  </div>
                )}
              </div>

              {statusError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {statusError}
                </div>
              )}

              {needsTutorSetup && (
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g. Mr. Minh Phuc"
                    className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-blue-100"
                  />
                </div>
              )}

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Username
                </label>
                <input
                  type="text"
                  required
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Enter your username"
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-blue-100"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Password
                </label>
                <input
                  type="password"
                  required
                  autoComplete={needsTutorSetup ? "new-password" : "current-password"}
                  minLength={needsTutorSetup ? 6 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-blue-100"
                />
              </div>

              {formError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
                  {formError}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#1D4ED8] px-4 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-blue-800 disabled:opacity-60 transition-colors"
              >
                {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                {needsTutorSetup ? "Create Tutor Account & Enter" : "Sign In"}
              </button>
            </form>
          )}
        </div>

        <p className="text-center text-xs text-slate-400">
          Student accounts are provided directly by your tutor.
        </p>

        {demoMode && configured && (
          <div className="rounded-2xl border border-blue-200 bg-blue-50/70 p-4 space-y-2.5 text-center">
            <p className="text-xs font-bold uppercase tracking-wider text-[#1D4ED8]">
              Interactive Portfolio Demo
            </p>
            <p className="text-xs text-slate-600">
              Explore MPTeaching with pre-loaded sample sessions — no sign-up required.
            </p>
            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                disabled={demoLoadingRole !== null}
                onClick={() => void handleDemoLogin("tutor")}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
              >
                {demoLoadingRole === "tutor" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Try as Tutor
              </button>
              <button
                type="button"
                disabled={demoLoadingRole !== null}
                onClick={() => void handleDemoLogin("student")}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-blue-300 bg-white px-3 py-2 text-xs font-semibold text-[#1D4ED8] hover:bg-blue-50 disabled:opacity-60"
              >
                {demoLoadingRole === "student" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Try as Student
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
