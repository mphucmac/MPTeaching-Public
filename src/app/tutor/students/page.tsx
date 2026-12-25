"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, Copy, KeyRound, Loader2, Plus, RefreshCw, Trash2, UserPlus, Users } from "lucide-react";

interface StudentRow {
  id: string;
  username: string;
  full_name: string;
  is_active: boolean;
  classIds: string[];
  created_at: string;
}

interface ClassRow {
  id: string;
  name: string;
  description: string;
  invite_code?: string | null;
  studentIds: string[];
}

export default function TutorStudentsPage() {
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Create student form
  const [newUsername, setNewUsername] = useState("");
  const [newFullName, setNewFullName] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newStudentClassIds, setNewStudentClassIds] = useState<string[]>([]);
  const [creatingStudent, setCreatingStudent] = useState(false);

  // Create class form
  const [newClassName, setNewClassName] = useState("");
  const [newClassDesc, setNewClassDesc] = useState("");
  const [creatingClass, setCreatingClass] = useState(false);

  // Password reset state
  const [resetTargetId, setResetTargetId] = useState<string | null>(null);
  const [resetPasswordVal, setResetPasswordVal] = useState("");
  const [copiedClassId, setCopiedClassId] = useState<string | null>(null);

  const handleCopyInviteCode = async (c: ClassRow) => {
    if (!c.invite_code) return;
    await navigator.clipboard.writeText(c.invite_code);
    setCopiedClassId(c.id);
    setTimeout(() => setCopiedClassId(null), 1800);
  };

  const handleRegenerateInviteCode = async (c: ClassRow) => {
    const res = await fetch(`/api/tutor/classes/${c.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ regenerateInviteCode: true }),
    });
    const data = await res.json();
    if (res.ok && data.invite_code) {
      setClasses((prev) =>
        prev.map((x) => (x.id === c.id ? { ...x, invite_code: data.invite_code } : x))
      );
      flash("ok", `New invite code for "${c.name}": ${data.invite_code}`);
    } else {
      flash("err", data.error || "Could not regenerate invite code.");
    }
  };

  const load = () => {
    setLoading(true);
    Promise.all([
      fetch("/api/tutor/students").then((r) => r.json()),
      fetch("/api/tutor/classes").then((r) => r.json()),
    ])
      .then(([sData, cData]) => {
        setStudents(sData.students ?? []);
        setClasses(cData.classes ?? []);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const flash = (type: "ok" | "err", text: string) => {
    setMessage({ type, text });
    setTimeout(() => setMessage(null), 3500);
  };

  const handleCreateStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingStudent(true);
    try {
      const res = await fetch("/api/tutor/students", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: newUsername,
          fullName: newFullName,
          password: newPassword,
          classIds: newStudentClassIds,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        flash("err", data.error || "Could not create student.");
      } else {
        setNewUsername("");
        setNewFullName("");
        setNewPassword("");
        setNewStudentClassIds([]);
        flash("ok", `Created account @${data.student.username}`);
        load();
      }
    } finally {
      setCreatingStudent(false);
    }
  };

  const handleCreateClass = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingClass(true);
    try {
      const res = await fetch("/api/tutor/classes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newClassName, description: newClassDesc }),
      });
      const data = await res.json();
      if (!res.ok) {
        flash("err", data.error || "Could not create class.");
      } else {
        setNewClassName("");
        setNewClassDesc("");
        flash("ok", `Created class "${data.classItem.name}"`);
        load();
      }
    } finally {
      setCreatingClass(false);
    }
  };

  const toggleStudentActive = async (s: StudentRow) => {
    const res = await fetch(`/api/tutor/students/${s.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isActive: !s.is_active }),
    });
    if (res.ok) {
      setStudents((prev) =>
        prev.map((x) => (x.id === s.id ? { ...x, is_active: !s.is_active } : x))
      );
    }
  };

  const toggleStudentClass = async (s: StudentRow, classId: string) => {
    const next = s.classIds.includes(classId)
      ? s.classIds.filter((c) => c !== classId)
      : [...s.classIds, classId];
    const res = await fetch(`/api/tutor/students/${s.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ classIds: next }),
    });
    if (res.ok) {
      setStudents((prev) =>
        prev.map((x) => (x.id === s.id ? { ...x, classIds: next } : x))
      );
    }
  };

  const handleResetPassword = async (id: string) => {
    if (resetPasswordVal.length < 4) {
      flash("err", "Password must be at least 4 characters.");
      return;
    }
    const res = await fetch(`/api/tutor/students/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ newPassword: resetPasswordVal }),
    });
    if (res.ok) {
      setResetTargetId(null);
      setResetPasswordVal("");
      flash("ok", "Student password updated.");
    }
  };

  const handleDeleteClass = async (c: ClassRow) => {
    if (!confirm(`Delete class "${c.name}"? Students will remain active.`)) return;
    const res = await fetch(`/api/tutor/classes/${c.id}`, { method: "DELETE" });
    if (res.ok) load();
  };

  const handleDeleteStudent = async (s: StudentRow) => {
    if (!confirm(`Permanently delete student @${s.username}?`)) return;
    const res = await fetch(`/api/tutor/students/${s.id}`, { method: "DELETE" });
    if (res.ok) load();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-[#282E3E]">Students &amp; Classes</h1>
        <p className="text-sm text-[#586380] mt-0.5">
          Create student logins and share invite codes to organize your classes.
        </p>
      </div>

      {message && (
        <div
          className={`rounded-xl border px-4 py-3 text-sm font-medium ${
            message.type === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-rose-200 bg-rose-50 text-rose-700"
          }`}
        >
          {message.text}
        </div>
      )}

      {/* Creation Forms */}
      <div className="grid gap-6 lg:grid-cols-2">
        <form
          onSubmit={handleCreateStudent}
          className="qz-card rounded-2xl p-6 space-y-3"
        >
          <h2 className="flex items-center gap-2 text-base font-bold text-[#282E3E]">
            <UserPlus className="h-5 w-5 text-[#4255FF]" />
            Create Student Account
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <input
              type="text"
              required
              value={newFullName}
              onChange={(e) => setNewFullName(e.target.value)}
              placeholder="Full Name (e.g. Alex Nguyen)"
              className="rounded-xl border border-transparent bg-[#F6F7FB] px-3.5 py-2.5 text-sm focus:border-[#4255FF] focus:bg-white focus:outline-none"
            />
            <input
              type="text"
              required
              value={newUsername}
              onChange={(e) => setNewUsername(e.target.value)}
              placeholder="Username (e.g. alex_ielts)"
              className="rounded-xl border border-transparent bg-[#F6F7FB] px-3.5 py-2.5 text-sm focus:border-[#4255FF] focus:bg-white focus:outline-none"
            />
          </div>
          <input
            type="text"
            required
            minLength={4}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="Initial Password (min 4 characters)"
            className="w-full rounded-xl border border-transparent bg-[#F6F7FB] px-3.5 py-2.5 text-sm focus:border-[#4255FF] focus:bg-white focus:outline-none"
          />
          {classes.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {classes.map((c) => (
                <label
                  key={c.id}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={newStudentClassIds.includes(c.id)}
                    onChange={() =>
                      setNewStudentClassIds((prev) =>
                        prev.includes(c.id) ? prev.filter((x) => x !== c.id) : [...prev, c.id]
                      )
                    }
                  />
                  {c.name}
                </label>
              ))}
            </div>
          )}
          <button
            type="submit"
            disabled={creatingStudent}
            className="inline-flex items-center gap-2 rounded-xl bg-[#4255FF] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#3546E0] disabled:opacity-60"
          >
            {creatingStudent ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            Create Student
          </button>
        </form>

        <form
          onSubmit={handleCreateClass}
          className="qz-card rounded-2xl p-6 space-y-3"
        >
          <h2 className="flex items-center gap-2 text-base font-bold text-[#282E3E]">
            <Users className="h-5 w-5 text-[#4255FF]" />
            Create Class / Group
          </h2>
          <input
            type="text"
            required
            value={newClassName}
            onChange={(e) => setNewClassName(e.target.value)}
            placeholder="Class Name (e.g. IELTS Intensive)"
            className="w-full rounded-xl border border-transparent bg-[#F6F7FB] px-3.5 py-2.5 text-sm focus:border-[#4255FF] focus:bg-white focus:outline-none"
          />
          <input
            type="text"
            value={newClassDesc}
            onChange={(e) => setNewClassDesc(e.target.value)}
            placeholder="Description (optional)"
            className="w-full rounded-xl border border-transparent bg-[#F6F7FB] px-3.5 py-2.5 text-sm focus:border-[#4255FF] focus:bg-white focus:outline-none"
          />
          <button
            type="submit"
            disabled={creatingClass}
            className="inline-flex items-center gap-2 rounded-xl bg-[#282E3E] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#1E2330] disabled:opacity-60"
          >
            {creatingClass ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            Create Class
          </button>

          {classes.length > 0 && (
            <div className="pt-2 border-t border-slate-100 space-y-2">
              {classes.map((c) => (
                <div
                  key={c.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs"
                >
                  <span className="font-semibold text-slate-800">
                    {c.name} <span className="font-normal text-slate-500">({c.studentIds.length})</span>
                  </span>
                  <div className="flex items-center gap-1.5">
                    {c.invite_code && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleCopyInviteCode(c)}
                          title="Copy student join code"
                          className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-white px-2 py-0.5 font-mono text-[11px] font-bold text-[#1D4ED8] hover:bg-blue-50"
                        >
                          {copiedClassId === c.id ? (
                            <Check className="h-3 w-3 text-emerald-600" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          {c.invite_code}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleRegenerateInviteCode(c)}
                          title="Regenerate invite code"
                          className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                        >
                          <RefreshCw className="h-3 w-3" />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDeleteClass(c)}
                      title="Delete class"
                      className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </form>
      </div>

      {/* Students Table */}
      <div className="qz-card overflow-x-auto rounded-2xl">
        {loading ? (
          <div className="flex items-center justify-center py-12 text-[#586380]">
            <Loader2 className="h-5 w-5 animate-spin mr-2 text-[#4255FF]" />
            Loading students...
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-[#F6F7FB] border-b border-[#EDEFF4] text-xs uppercase tracking-wide text-[#586380]">
              <tr>
                <th className="px-4 py-3 text-left font-semibold">Student</th>
                <th className="px-4 py-3 text-left font-semibold">Classes</th>
                <th className="px-4 py-3 text-left font-semibold">Status</th>
                <th className="px-4 py-3 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {students.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-10 text-center text-slate-500">
                    No students yet. Create your first student account above.
                  </td>
                </tr>
              ) : (
                students.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <Link
                        href={`/tutor/students/${s.id}`}
                        className="font-semibold text-slate-900 hover:text-[#1D4ED8] hover:underline"
                      >
                        {s.full_name}
                      </Link>
                      <p className="text-xs text-slate-500">@{s.username}</p>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        {classes.map((c) => {
                          const assigned = s.classIds.includes(c.id);
                          return (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => toggleStudentClass(s, c.id)}
                              className={`rounded-md border px-2 py-0.5 text-xs font-medium transition-colors ${
                                assigned
                                  ? "border-blue-300 bg-blue-50 text-[#1D4ED8]"
                                  : "border-slate-200 bg-white text-slate-400 hover:text-slate-600"
                              }`}
                            >
                              {c.name}
                            </button>
                          );
                        })}
                        {classes.length === 0 && <span className="text-xs text-slate-400">—</span>}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => toggleStudentActive(s)}
                        className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                          s.is_active
                            ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                            : "border-slate-200 bg-slate-100 text-slate-500"
                        }`}
                      >
                        {s.is_active ? "Active" : "Disabled"}
                      </button>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {resetTargetId === s.id ? (
                        <div className="inline-flex items-center gap-1.5">
                          <input
                            type="text"
                            value={resetPasswordVal}
                            onChange={(e) => setResetPasswordVal(e.target.value)}
                            placeholder="New password"
                            className="w-28 rounded border border-slate-300 px-2 py-1 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => handleResetPassword(s.id)}
                            className="rounded bg-[#1D4ED8] px-2.5 py-1 text-xs font-semibold text-white"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setResetTargetId(null);
                              setResetPasswordVal("");
                            }}
                            className="text-xs text-slate-500"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-2">
                          <Link
                            href={`/tutor/students/${s.id}`}
                            className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-2.5 py-1 text-xs font-semibold text-[#1D4ED8] hover:bg-blue-100"
                          >
                            Sessions
                            <ArrowRight className="h-3.5 w-3.5" />
                          </Link>
                          <button
                            type="button"
                            onClick={() => {
                              setResetTargetId(s.id);
                              setResetPasswordVal("");
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <KeyRound className="h-3.5 w-3.5" />
                            Reset Password
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteStudent(s)}
                            className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
