"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Building2,
  BookMarked,
  BookOpen,
  ChevronDown,
  ClipboardList,
  Database,
  GraduationCap,
  KeyRound,
  LayoutDashboard,
  LogOut,
  RotateCcw,
  Users,
  X,
} from "lucide-react";
import { SessionUser } from "@/types/exam";
import ThemeToggle from "./ThemeToggle";

interface AppShellProps {
  user: SessionUser;
  children: React.ReactNode;
}

export default function AppShell({ user, children }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [showPwModal, setShowPwModal] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [pwMsg, setPwMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [pwSaving, setPwSaving] = useState(false);
  const [workspaces, setWorkspaces] = useState<Array<{ id: string; name: string; orgRole: string }>>([]);
  const [wsOpen, setWsOpen] = useState(false);
  const [switchingWs, setSwitchingWs] = useState(false);

  React.useEffect(() => {
    if (!user.orgId) return;
    fetch("/api/auth/workspaces")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && Array.isArray(d.workspaces)) setWorkspaces(d.workspaces);
      })
      .catch(() => {});
  }, [user.orgId]);

  const handleSwitchWorkspace = async (orgId: string) => {
    if (orgId === user.orgId || switchingWs) {
      setWsOpen(false);
      return;
    }
    setSwitchingWs(true);
    try {
      const res = await fetch("/api/auth/workspaces", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orgId }),
      });
      if (res.ok) {
        setWsOpen(false);
        window.location.reload();
      }
    } finally {
      setSwitchingWs(false);
    }
  };

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwSaving(true);
    setPwMsg(null);
    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPwMsg({ type: "err", text: data.error || "Failed to update password." });
      } else {
        setPwMsg({ type: "ok", text: "Password updated successfully." });
        setCurrentPassword("");
        setNewPassword("");
        setTimeout(() => setShowPwModal(false), 900);
      }
    } catch {
      setPwMsg({ type: "err", text: "Network error. Please try again." });
    } finally {
      setPwSaving(false);
    }
  };

  const navItems =
    user.role === "tutor"
      ? [
          { href: "/tutor", label: "Dashboard", icon: LayoutDashboard, exact: true },
          { href: "/tutor/assignments", label: "Assignments", icon: ClipboardList, exact: false },
          { href: "/tutor/bank", label: "Question Bank", icon: Database, exact: false },
          { href: "/tutor/students", label: "Students & Classes", icon: Users, exact: false },
        ]
      : [
          { href: "/student", label: "My Assignments", icon: BookOpen, exact: true },
          { href: "/student/mistakes", label: "Mistake Bank", icon: RotateCcw, exact: false },
          { href: "/student/vocabulary", label: "Vocabulary", icon: BookMarked, exact: false },
        ];

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC]">
      <header className="sticky top-0 z-30 h-16 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-full max-w-7xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-6">
            <Link
              href={user.role === "tutor" ? "/tutor" : "/student"}
              className="flex items-center gap-2.5 text-slate-900"
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#1D4ED8] text-white shadow-sm">
                <GraduationCap className="h-5 w-5" />
              </span>
              <span className="flex flex-col leading-tight">
                <span className="text-base font-bold tracking-tight">LexisForge</span>
                <span className="text-[11px] font-medium text-slate-500">
                  {user.role === "tutor" ? "Tutor Studio" : "Student Portal"}
                </span>
              </span>
            </Link>

            <nav className="hidden md:flex items-center gap-1">
              {navItems.map((item) => {
                const active = item.exact
                  ? pathname === item.href
                  : pathname.startsWith(item.href);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                      active
                        ? "bg-blue-50 text-[#1D4ED8]"
                        : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {user.orgName && (
              <div className="relative hidden lg:block">
                <button
                  type="button"
                  onClick={() => workspaces.length > 1 && setWsOpen((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 ${
                    workspaces.length > 1 ? "hover:bg-slate-100 cursor-pointer" : "cursor-default"
                  }`}
                  title={workspaces.length > 1 ? "Switch workspace" : "Active workspace"}
                >
                  <Building2 className="h-3.5 w-3.5 text-[#1D4ED8]" />
                  <span className="max-w-[140px] truncate">{user.orgName}</span>
                  {workspaces.length > 1 && <ChevronDown className="h-3.5 w-3.5 text-slate-400" />}
                </button>
                {wsOpen && workspaces.length > 1 && (
                  <div className="absolute right-0 mt-1.5 w-56 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg z-50">
                    <p className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Workspaces
                    </p>
                    {workspaces.map((w) => (
                      <button
                        key={w.id}
                        type="button"
                        disabled={switchingWs}
                        onClick={() => void handleSwitchWorkspace(w.id)}
                        className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-medium ${
                          w.id === user.orgId
                            ? "bg-blue-50 text-[#1D4ED8]"
                            : "text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        <span className="truncate">{w.name}</span>
                        <span className="ml-2 text-[10px] uppercase text-slate-400">{w.orgRole}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="hidden sm:flex flex-col items-end leading-tight">
              <span className="text-sm font-semibold text-slate-800">{user.full_name}</span>
              <span className="text-xs text-slate-500">@{user.username}</span>
            </div>

            <ThemeToggle />

            {user.role === "tutor" && (
              <button
                type="button"
                onClick={() => {
                  setPwMsg(null);
                  setShowPwModal(true);
                }}
                title="Change Password"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors"
              >
                <KeyRound className="h-4 w-4" />
              </button>
            )}

            <button
              type="button"
              onClick={handleLogout}
              className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile nav */}
      <nav className="flex md:hidden items-center gap-1 overflow-x-auto border-b border-slate-200 bg-white px-3 py-2">
        {navItems.map((item) => {
          const active = item.exact ? pathname === item.href : pathname.startsWith(item.href);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ${
                active ? "bg-blue-50 text-[#1D4ED8]" : "text-slate-600"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
            </Link>
          );
        })}
      </nav>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">{children}</main>

      {showPwModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-slate-900">Change Password</h2>
              <button
                type="button"
                onClick={() => setShowPwModal(false)}
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleChangePassword} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Current Password
                </label>
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-blue-100"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  New Password
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-blue-100"
                />
              </div>
              {pwMsg && (
                <div
                  className={`rounded-lg px-3 py-2 text-sm ${
                    pwMsg.type === "ok"
                      ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                      : "bg-rose-50 text-rose-700 border border-rose-200"
                  }`}
                >
                  {pwMsg.text}
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowPwModal(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={pwSaving}
                  className="rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
                >
                  {pwSaving ? "Saving..." : "Update Password"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
