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

  const initials = (user.full_name || user.username || "U")
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F7FB] text-[#282E3E]">
      <header className="sticky top-0 z-30 h-16 border-b border-[#EDEFF4] bg-white">
        <div className="mx-auto flex h-full max-w-7xl items-center justify-between px-4 sm:px-6">
          <div className="flex h-full items-center gap-7">
            <Link
              href={user.role === "tutor" ? "/tutor" : "/student"}
              className="flex items-center gap-2.5 text-[#282E3E]"
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#4255FF] text-white shadow-[0_2px_8px_rgba(66,85,255,0.28)]">
                <GraduationCap className="h-5 w-5" />
              </span>
              <span className="text-lg font-extrabold tracking-tight">LexisForge</span>
            </Link>

            <nav className="hidden md:flex h-full items-center gap-1">
              {navItems.map((item) => {
                const active = item.exact
                  ? pathname === item.href
                  : pathname.startsWith(item.href);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`flex h-full items-center gap-1.5 border-b-[3px] px-3 text-sm font-semibold transition-colors ${
                      active
                        ? "border-[#4255FF] text-[#282E3E]"
                        : "border-transparent text-[#586380] hover:border-[#D9DDE8] hover:text-[#282E3E]"
                    }`}
                  >
                    <Icon className={`h-4 w-4 ${active ? "text-[#4255FF]" : ""}`} />
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5">
            {user.orgName && (
              <div className="relative hidden lg:block">
                <button
                  type="button"
                  onClick={() => workspaces.length > 1 && setWsOpen((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border border-[#EDEFF4] bg-[#F6F7FB] px-3 py-1.5 text-xs font-semibold text-[#282E3E] ${
                    workspaces.length > 1 ? "hover:bg-[#EEF0FF] cursor-pointer" : "cursor-default"
                  }`}
                  title={workspaces.length > 1 ? "Switch workspace" : "Active workspace"}
                >
                  <Building2 className="h-3.5 w-3.5 text-[#4255FF]" />
                  <span className="max-w-[140px] truncate">{user.orgName}</span>
                  {workspaces.length > 1 && <ChevronDown className="h-3.5 w-3.5 text-[#586380]" />}
                </button>
                {wsOpen && workspaces.length > 1 && (
                  <div className="absolute right-0 mt-1.5 w-56 rounded-2xl border border-[#EDEFF4] bg-white p-1.5 shadow-lg z-50">
                    <p className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[#586380]">
                      Workspaces
                    </p>
                    {workspaces.map((w) => (
                      <button
                        key={w.id}
                        type="button"
                        disabled={switchingWs}
                        onClick={() => void handleSwitchWorkspace(w.id)}
                        className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs font-semibold ${
                          w.id === user.orgId
                            ? "bg-[#EEF0FF] text-[#4255FF]"
                            : "text-[#282E3E] hover:bg-[#F6F7FB]"
                        }`}
                      >
                        <span className="truncate">{w.name}</span>
                        <span className="ml-2 text-[10px] uppercase text-[#586380]">{w.orgRole}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="hidden sm:flex items-center gap-2 pl-1">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#EEF0FF] text-xs font-extrabold text-[#4255FF]">
                {initials}
              </span>
              <span className="text-sm font-semibold text-[#282E3E] max-w-[140px] truncate">
                {user.full_name}
              </span>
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
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#EDEFF4] text-[#586380] hover:bg-[#F6F7FB] hover:text-[#282E3E] transition-colors"
              >
                <KeyRound className="h-4 w-4" />
              </button>
            )}

            <button
              type="button"
              onClick={handleLogout}
              className="flex items-center gap-1.5 rounded-xl border border-[#EDEFF4] px-3 py-2 text-xs font-bold text-[#282E3E] hover:bg-[#F6F7FB] transition-colors"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile nav */}
      <nav className="flex md:hidden items-center gap-1 overflow-x-auto border-b border-[#EDEFF4] bg-white px-3">
        {navItems.map((item) => {
          const active = item.exact ? pathname === item.href : pathname.startsWith(item.href);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-xs font-semibold ${
                active ? "border-[#4255FF] text-[#4255FF]" : "border-transparent text-[#586380]"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
            </Link>
          );
        })}
      </nav>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-7 sm:px-6">{children}</main>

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
