"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  Bold,
  Eye,
  EyeOff,
  FileUp,
  Italic,
  Loader2,
  Plus,
  Save,
  ShieldAlert,
  Sparkles,
  Trash2,
  Underline,
  Upload,
  Volume2,
} from "lucide-react";
import {
  ErrorCorrectionExpected,
  ExamOption,
  ExamQuestion,
  ExamSection,
  QUESTION_TYPES,
  QuestionType,
  SECTION_CATEGORIES,
  SECTION_CATEGORY_META,
  SectionCategory,
} from "@/types/exam";

interface ClassOption {
  id: string;
  name: string;
}

interface StudentOption {
  id: string;
  full_name: string;
  username: string;
}

export interface AssignmentBuilderInitial {
  id?: string;
  title: string;
  description: string;
  mode: "homework" | "exam";
  status: "draft" | "published";
  show_results: boolean;
  allow_resubmit: boolean;
  due_at: string | null;
  time_limit_minutes: number | null;
  strict_exam_mode: boolean;
  max_violations: number;
  sections: ExamSection[];
  targetClassIds: string[];
  targetStudentIds: string[];
}

interface AssignmentBuilderProps {
  initial?: AssignmentBuilderInitial;
}

function uid() {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

function defaultQuestionForCategory(category: SectionCategory, num: number): ExamQuestion {
  const base = { id: uid(), number: String(num), prompt: "" };
  switch (category) {
    case "phonetics":
    case "lexico":
    case "guided_cloze":
    case "reading":
      return {
        ...base,
        type: "mcq",
        options: [
          { label: "A", text: "" },
          { label: "B", text: "" },
          { label: "C", text: "" },
          { label: "D", text: "" },
        ],
        correctAnswer: "A",
      };
    case "wordform":
      return { ...base, type: "fill_blank", rootWord: "", correctAnswer: "" };
    case "open_cloze":
    case "listening_p1":
    case "listening_p2":
    case "listening_p3":
      return { ...base, type: "fill_blank", correctAnswer: "" };
    case "error_correction":
      return {
        ...base,
        type: "error_correction",
        prompt: "Identify the mistakes in the passage and write the corrections in the table.",
        errorCount: 5,
        requireLineNumber: false,
        exampleError: { lineNumber: "0", mistake: "", correction: "" },
        expectedErrors: Array.from({ length: 5 }, () => ({ lineNumber: "", mistake: "", correction: "" })),
      };
    case "sentence_transformation":
      return {
        ...base,
        type: "sentence_transformation",
        originalSentence: "",
        keyword: "",
        starterText: "",
        endingText: "",
        correctAnswer: "",
      };
    case "paragraph_writing":
      return {
        ...base,
        type: "paragraph_writing",
        prompt: "Write a paragraph (150–200 words) about the following topic:",
        minWords: 150,
        maxWords: 200,
        maxScore: 10,
      };
  }
}

export default function AssignmentBuilder({ initial }: AssignmentBuilderProps) {
  const router = useRouter();
  const isEditing = Boolean(initial?.id);

  const [title, setTitle] = useState(initial?.title ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [status, setStatus] = useState<"draft" | "published">(initial?.status ?? "published");
  const [showResults, setShowResults] = useState(initial?.show_results ?? false);
  const [allowResubmit, setAllowResubmit] = useState(initial?.allow_resubmit ?? true);
  const [dueAt, setDueAt] = useState(
    initial?.due_at ? new Date(initial.due_at).toISOString().slice(0, 16) : ""
  );
  const [strictExamMode, setStrictExamMode] = useState(initial?.strict_exam_mode ?? false);
  const [timeLimitMinutes, setTimeLimitMinutes] = useState<string>(
    initial?.time_limit_minutes ? String(initial.time_limit_minutes) : ""
  );
  const [maxViolations, setMaxViolations] = useState<number>(initial?.max_violations ?? 3);
  const [sections, setSections] = useState<ExamSection[]>(initial?.sections ?? []);
  const [targetClassIds, setTargetClassIds] = useState<string[]>(initial?.targetClassIds ?? []);
  const [targetStudentIds, setTargetStudentIds] = useState<string[]>(initial?.targetStudentIds ?? []);

  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [students, setStudents] = useState<StudentOption[]>([]);

  // AI importer state
  const [examFile, setExamFile] = useState<File | null>(null);
  const [answerKeyFile, setAnswerKeyFile] = useState<File | null>(null);
  const [parsing, setParsing] = useState(false);
  const [parseMessage, setParseMessage] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Audio upload state keyed by sectionId
  const [uploadingAudioId, setUploadingAudioId] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isEditing && typeof window !== "undefined") {
      const sid = new URLSearchParams(window.location.search).get("studentId");
      if (
        sid &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sid)
      ) {
        setTargetStudentIds((prev) => (prev.includes(sid) ? prev : [...prev, sid]));
      }
    }
    Promise.all([
      fetch("/api/tutor/classes").then((r) => r.json()),
      fetch("/api/tutor/students").then((r) => r.json()),
    ])
      .then(([cData, sData]) => {
        if (Array.isArray(cData.classes)) setClasses(cData.classes);
        if (Array.isArray(sData.students)) setStudents(sData.students);
      })
      .catch(() => {});
  }, [isEditing]);

  const handleParseWithAI = async () => {
    if (!examFile) {
      setParseMessage({ type: "err", text: "Please select an exam file (.docx or .pdf) first." });
      return;
    }
    setParsing(true);
    setParseMessage(null);
    try {
      const form = new FormData();
      form.append("examFile", examFile);
      if (answerKeyFile) form.append("answerKeyFile", answerKeyFile);

      const res = await fetch("/api/tutor/parse-document", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) {
        setParseMessage({ type: "err", text: data.error || "AI parsing failed." });
      } else {
        if (!title.trim() && data.title) setTitle(data.title);
        if (!description.trim() && data.description) setDescription(data.description);
        setSections(data.sections ?? []);
        setParseMessage({
          type: "ok",
          text: `Parsed ${data.sections?.length ?? 0} section(s) successfully! Please review and adjust below before saving.`,
        });
      }
    } catch {
      setParseMessage({ type: "err", text: "Network error while parsing document." });
    } finally {
      setParsing(false);
    }
  };

  const handleAudioUpload = async (sectionId: string, file: File) => {
    setUploadingAudioId(sectionId);
    setError(null);
    try {
      const metaRes = await fetch("/api/tutor/audio-upload-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filename: file.name, contentType: file.type }),
      });
      const meta = await metaRes.json();
      if (!metaRes.ok) {
        setError(meta.error || "Could not prepare audio upload.");
        return;
      }

      const uploadRes = await fetch(meta.signedUrl, {
        method: "PUT",
        headers: { "Content-Type": file.type || "audio/mpeg" },
        body: file,
      });
      if (!uploadRes.ok) {
        setError("Direct upload to Supabase Storage failed. Check bucket policies/env.");
        return;
      }

      updateSection(sectionId, { audioUrl: meta.publicUrl });
    } catch {
      setError("Audio upload failed. Please try again.");
    } finally {
      setUploadingAudioId(null);
    }
  };

  const addSection = (category: SectionCategory) => {
    const meta = SECTION_CATEGORY_META[category];
    const newSection: ExamSection = {
      id: uid(),
      category,
      title: meta.label,
      instructions: "",
      layout: meta.defaultLayout,
      passage: "",
      questions: [defaultQuestionForCategory(category, 1)],
    };
    setSections((prev) => [...prev, newSection]);
  };

  const updateSection = (sectionId: string, patch: Partial<ExamSection>) => {
    setSections((prev) =>
      prev.map((s) => (s.id === sectionId ? { ...s, ...patch } : s))
    );
  };

  const moveSection = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= sections.length) return;
    setSections((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const removeSection = (sectionId: string) => {
    setSections((prev) => prev.filter((s) => s.id !== sectionId));
  };

  const addQuestion = (sectionId: string) => {
    setSections((prev) =>
      prev.map((s) => {
        if (s.id !== sectionId) return s;
        return {
          ...s,
          questions: [...s.questions, defaultQuestionForCategory(s.category, s.questions.length + 1)],
        };
      })
    );
  };

  const updateQuestion = (sectionId: string, qId: string, patch: Partial<ExamQuestion>) => {
    setSections((prev) =>
      prev.map((s) => {
        if (s.id !== sectionId) return s;
        return {
          ...s,
          questions: s.questions.map((q) => (q.id === qId ? { ...q, ...patch } : q)),
        };
      })
    );
  };

  const removeQuestion = (sectionId: string, qId: string) => {
    setSections((prev) =>
      prev.map((s) => {
        if (s.id !== sectionId) return s;
        return { ...s, questions: s.questions.filter((q) => q.id !== qId) };
      })
    );
  };

  const wrapPassageTag = (sectionId: string, tag: "u" | "strong" | "em") => {
    const el = document.getElementById(`passage-${sectionId}`) as HTMLTextAreaElement | null;
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    if (start === end) return;
    const val = el.value;
    const updated = `${val.slice(0, start)}<${tag}>${val.slice(start, end)}</${tag}>${val.slice(end)}`;
    updateSection(sectionId, { passage: updated });
  };

  const handleSave = async (overrideStatus?: "draft" | "published") => {
    if (!title.trim()) {
      setError("Please enter an assignment title.");
      return;
    }
    setSaving(true);
    setError(null);

    const payload = {
      title: title.trim(),
      description: description.trim(),
      mode: strictExamMode ? "exam" : "homework",
      status: overrideStatus ?? status,
      show_results: showResults,
      allow_resubmit: allowResubmit,
      due_at: dueAt ? new Date(dueAt).toISOString() : null,
      time_limit_minutes: timeLimitMinutes ? Number(timeLimitMinutes) : null,
      strict_exam_mode: strictExamMode,
      max_violations: maxViolations,
      sections,
      targetClassIds,
      targetStudentIds,
    };

    try {
      const url = isEditing ? `/api/tutor/assignments/${initial!.id}` : "/api/tutor/assignments";
      const method = isEditing ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to save assignment.");
        return;
      }
      router.push("/tutor/assignments");
      router.refresh();
    } catch {
      setError("Network error while saving assignment.");
    } finally {
      setSaving(false);
    }
  };

  const toggleId = (list: string[], id: string, setter: (next: string[]) => void) => {
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  return (
    <div className="space-y-6 pb-20">
      {/* Sticky header actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            {isEditing ? "Edit Assignment" : "Create New Assignment"}
          </h1>
          <p className="text-xs text-slate-500">
            Upload a Word/PDF file for AI parsing or build sections manually.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSave("draft")}
            className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            Save Draft
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSave("published")}
            className="inline-flex items-center gap-2 rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            {isEditing ? "Save & Publish" : "Publish Assignment"}
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      {/* AI Document Importer */}
      <section className="rounded-xl border border-blue-200 bg-gradient-to-br from-blue-50/80 to-indigo-50/50 p-5 space-y-4">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#1D4ED8] text-white">
            <Sparkles className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-base font-bold text-slate-900">AI Document Importer (Gemini)</h2>
            <p className="text-xs text-slate-600">
              Upload any single-skill worksheet or full multi-section HSG/IELTS exam (.docx or .pdf). Optionally attach a separate Answer Key file.
            </p>
          </div>
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          <label className="flex flex-col gap-1.5 rounded-lg border border-dashed border-blue-300 bg-white p-3.5 cursor-pointer hover:border-[#1D4ED8]">
            <span className="flex items-center gap-2 text-xs font-semibold text-slate-700">
              <FileUp className="h-4 w-4 text-[#1D4ED8]" />
              Exam File (.docx or .pdf) *
            </span>
            <span className="text-xs text-slate-500 truncate">
              {examFile ? examFile.name : "Click to choose exam file..."}
            </span>
            <input
              type="file"
              accept=".docx,.pdf,.txt"
              className="hidden"
              onChange={(e) => setExamFile(e.target.files?.[0] ?? null)}
            />
          </label>

          <label className="flex flex-col gap-1.5 rounded-lg border border-dashed border-slate-300 bg-white p-3.5 cursor-pointer hover:border-[#1D4ED8]">
            <span className="flex items-center gap-2 text-xs font-semibold text-slate-700">
              <FileUp className="h-4 w-4 text-slate-500" />
              Separate Answer Key (Optional)
            </span>
            <span className="text-xs text-slate-500 truncate">
              {answerKeyFile ? answerKeyFile.name : "Click to attach answer key file..."}
            </span>
            <input
              type="file"
              accept=".docx,.pdf,.txt"
              className="hidden"
              onChange={(e) => setAnswerKeyFile(e.target.files?.[0] ?? null)}
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={parsing || !examFile}
            onClick={handleParseWithAI}
            className="inline-flex items-center gap-2 rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
          >
            {parsing ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Parsing with Gemini AI...
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                Parse Document with AI
              </>
            )}
          </button>
          {parseMessage && (
            <span
              className={`text-xs font-medium ${
                parseMessage.type === "ok" ? "text-emerald-700" : "text-rose-700"
              }`}
            >
              {parseMessage.text}
            </span>
          )}
        </div>
      </section>

      {/* Assignment Metadata & Controls */}
      <section className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2 rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <h2 className="text-base font-semibold text-slate-900">Assignment Details</h2>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Title *</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. HSG 9 Practice Test 14 — Full Exam"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-blue-100"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Description / Instructions</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional instructions displayed to students..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-blue-100"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Due Date (Optional)</label>
              <input
                type="datetime-local"
                value={dueAt}
                onChange={(e) => setDueAt(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as "draft" | "published")}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#1D4ED8] focus:outline-none"
              >
                <option value="published">Published (visible to assigned students)</option>
                <option value="draft">Draft (hidden from students)</option>
              </select>
            </div>
          </div>

          {/* Toggles */}
          <div className="grid gap-3 sm:grid-cols-2 pt-2">
            <button
              type="button"
              onClick={() => setShowResults((v) => !v)}
              className={`flex items-center justify-between rounded-xl border p-3.5 text-left transition-colors ${
                showResults
                  ? "border-emerald-300 bg-emerald-50/70"
                  : "border-slate-200 bg-slate-50"
              }`}
            >
              <div>
                <p className="text-sm font-semibold text-slate-900">Show Results to Students</p>
                <p className="text-xs text-slate-500">
                  {showResults
                    ? "Visible: score, right/wrong, answer key & comments"
                    : "Hidden: students only see 'Submitted'"}
                </p>
              </div>
              {showResults ? (
                <Eye className="h-5 w-5 text-emerald-600 shrink-0" />
              ) : (
                <EyeOff className="h-5 w-5 text-slate-400 shrink-0" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setAllowResubmit((v) => !v)}
              className={`flex items-center justify-between rounded-xl border p-3.5 text-left transition-colors ${
                allowResubmit
                  ? "border-blue-300 bg-blue-50/60"
                  : "border-slate-200 bg-slate-50"
              }`}
            >
              <div>
                <p className="text-sm font-semibold text-slate-900">Allow Edit / Resubmit</p>
                <p className="text-xs text-slate-500">
                  {allowResubmit
                    ? "Students can revise or retake (saves attempt history)"
                    : "Locked after first submission"}
                </p>
              </div>
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                  allowResubmit ? "bg-[#1D4ED8] text-white" : "bg-slate-200 text-slate-600"
                }`}
              >
                {allowResubmit ? "ON" : "OFF"}
              </span>
            </button>
          </div>

          {/* Exam Mode Settings */}
          <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-5 w-5 text-amber-600" />
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    Strict Exam Mode (Fullscreen &amp; Anti-Tab-Switch)
                  </p>
                  <p className="text-xs text-slate-600">
                    Works for full exams OR standalone Paragraph Writing tests.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setStrictExamMode((v) => !v)}
                className={`rounded-full px-3 py-1 text-xs font-bold transition-colors ${
                  strictExamMode
                    ? "bg-amber-600 text-white"
                    : "bg-white border border-slate-300 text-slate-600"
                }`}
              >
                {strictExamMode ? "ENABLED" : "OFF"}
              </button>
            </div>

            {strictExamMode && (
              <div className="grid gap-3 sm:grid-cols-2 pt-1">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Countdown Timer (minutes)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={600}
                    value={timeLimitMinutes}
                    onChange={(e) => setTimeLimitMinutes(e.target.value)}
                    placeholder="e.g. 90 (or 30 for writing)"
                    className="w-full rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-sm focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Max Violations Before Auto-Submit
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={maxViolations}
                    onChange={(e) => setMaxViolations(Math.max(1, Number(e.target.value) || 3))}
                    className="w-full rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-sm focus:outline-none"
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Target Classes & Students */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <h2 className="text-base font-semibold text-slate-900">Assign To</h2>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
              Classes ({targetClassIds.length} selected)
            </p>
            {classes.length === 0 ? (
              <p className="text-xs text-slate-400">No classes yet. Create one in Students &amp; Classes.</p>
            ) : (
              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                {classes.map((c) => (
                  <label
                    key={c.id}
                    className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm cursor-pointer hover:bg-slate-50"
                  >
                    <input
                      type="checkbox"
                      checked={targetClassIds.includes(c.id)}
                      onChange={() => toggleId(targetClassIds, c.id, setTargetClassIds)}
                      className="rounded border-slate-300 text-[#1D4ED8]"
                    />
                    <span className="truncate font-medium text-slate-800">{c.name}</span>
                  </label>
                ))}
              </div>
            )}
          </div>

          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
              Individual Students ({targetStudentIds.length} selected)
            </p>
            {students.length === 0 ? (
              <p className="text-xs text-slate-400">No students yet.</p>
            ) : (
              <div className="space-y-1.5 max-h-60 overflow-y-auto">
                {students.map((s) => (
                  <label
                    key={s.id}
                    className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm cursor-pointer hover:bg-slate-50"
                  >
                    <input
                      type="checkbox"
                      checked={targetStudentIds.includes(s.id)}
                      onChange={() => toggleId(targetStudentIds, s.id, setTargetStudentIds)}
                      className="rounded border-slate-300 text-[#1D4ED8]"
                    />
                    <span className="truncate">
                      <span className="font-medium text-slate-800">{s.full_name}</span>
                      <span className="ml-1 text-xs text-slate-400">@{s.username}</span>
                    </span>
                  </label>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Sections Builder */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-slate-900">
            Sections ({sections.length})
          </h2>
          <div className="flex flex-wrap gap-1.5">
            {SECTION_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => addSection(cat)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:border-[#1D4ED8] hover:text-[#1D4ED8]"
              >
                <Plus className="h-3.5 w-3.5" />
                {SECTION_CATEGORY_META[cat].shortLabel}
              </button>
            ))}
          </div>
        </div>

        {sections.length === 0 ? (
          <div className="rounded-xl border-2 border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
            No sections yet. Upload a Word/PDF file above or click a skill button to add a section manually.
          </div>
        ) : (
          sections.map((section, sIdx) => {
            const meta = SECTION_CATEGORY_META[section.category];
            const isListening = section.category.startsWith("listening_");
            return (
              <div
                key={section.id}
                className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden"
              >
                {/* Section header */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3">
                  <div className="flex items-center gap-2.5 flex-1 min-w-[240px]">
                    <span className={`rounded-md border px-2 py-0.5 text-xs font-semibold ${meta.badgeClass}`}>
                      {meta.shortLabel}
                    </span>
                    <input
                      type="text"
                      value={section.title}
                      onChange={(e) => updateSection(section.id, { title: e.target.value })}
                      className="flex-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-sm font-semibold text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      value={section.category}
                      onChange={(e) =>
                        updateSection(section.id, {
                          category: e.target.value as SectionCategory,
                        })
                      }
                      className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs"
                    >
                      {SECTION_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {SECTION_CATEGORY_META[cat].label}
                        </option>
                      ))}
                    </select>
                    <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md px-2 py-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={section.layout === "split_screen"}
                        onChange={(e) =>
                          updateSection(section.id, {
                            layout: e.target.checked ? "split_screen" : "single_column",
                          })
                        }
                      />
                      Split-Screen
                    </label>
                    <button
                      type="button"
                      onClick={() => moveSection(sIdx, -1)}
                      disabled={sIdx === 0}
                      className="rounded border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                    >
                      <ArrowUp className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveSection(sIdx, 1)}
                      disabled={sIdx === sections.length - 1}
                      className="rounded border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                    >
                      <ArrowDown className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeSection(section.id)}
                      className="rounded border border-rose-200 bg-white p-1 text-rose-600 hover:bg-rose-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* Section body */}
                <div className="p-5 space-y-4">
                  <div className="grid gap-3 md:grid-cols-2">
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Instructions
                      </label>
                      <input
                        type="text"
                        value={section.instructions}
                        onChange={(e) => updateSection(section.id, { instructions: e.target.value })}
                        placeholder="e.g. Read the passage and choose the correct answer."
                        className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Word Limit Hint (Optional)
                      </label>
                      <input
                        type="text"
                        value={section.wordLimitHint ?? ""}
                        onChange={(e) => updateSection(section.id, { wordLimitHint: e.target.value })}
                        placeholder="e.g. NO MORE THAN THREE WORDS AND/OR A NUMBER"
                        className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                      />
                    </div>
                  </div>

                  {/* Listening Audio Upload */}
                  {isListening && (
                    <div className="rounded-lg border border-sky-200 bg-sky-50/70 p-3.5 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2 min-w-0">
                        <Volume2 className="h-5 w-5 text-sky-700 shrink-0" />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-sky-900">Listening Audio (MP3 / M4A / WAV)</p>
                          {section.audioUrl ? (
                            <audio src={section.audioUrl} controls className="mt-1 h-8 max-w-[300px]" />
                          ) : (
                            <p className="text-xs text-slate-500">No audio file uploaded yet.</p>
                          )}
                        </div>
                      </div>
                      <label className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3 py-1.5 text-xs font-semibold text-white cursor-pointer hover:bg-blue-800">
                        {uploadingAudioId === section.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Upload className="h-3.5 w-3.5" />
                        )}
                        {section.audioUrl ? "Replace Audio" : "Upload Audio"}
                        <input
                          type="file"
                          accept=".mp3,.m4a,.wav,.ogg,audio/*"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) handleAudioUpload(section.id, f);
                          }}
                        />
                      </label>
                    </div>
                  )}

                  {/* Passage Editor */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-semibold text-slate-600">
                        Passage / Form Notes / Error Correction Text (HTML supported)
                      </label>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => wrapPassageTag(section.id, "strong")}
                          className="rounded border border-slate-200 p-1 hover:bg-slate-100"
                          title="Bold selected text"
                        >
                          <Bold className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => wrapPassageTag(section.id, "u")}
                          className="rounded border border-slate-200 p-1 hover:bg-slate-100"
                          title="Underline selected text"
                        >
                          <Underline className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => wrapPassageTag(section.id, "em")}
                          className="rounded border border-slate-200 p-1 hover:bg-slate-100"
                          title="Italic selected text"
                        >
                          <Italic className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    <textarea
                      id={`passage-${section.id}`}
                      rows={section.passage ? 6 : 2}
                      value={section.passage ?? ""}
                      onChange={(e) => updateSection(section.id, { passage: e.target.value })}
                      placeholder="Optional passage, form notes, or error-correction paragraph..."
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-[#1D4ED8] focus:outline-none"
                    />
                  </div>

                  {/* Shared Matching Options Editor */}
                  {(section.matchingOptions?.length ||
                    section.questions.some((q) => q.type === "matching")) && (
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-700">
                          Matching Options List (e.g. A–F)
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            const curr = section.matchingOptions ?? [];
                            const nextLabel = String.fromCharCode(65 + curr.length);
                            updateSection(section.id, {
                              matchingOptions: [...curr, { label: nextLabel, text: "" }],
                            });
                          }}
                          className="text-xs font-semibold text-[#1D4ED8] hover:underline"
                        >
                          + Add Option
                        </button>
                      </div>
                      {(section.matchingOptions ?? []).map((opt, idx) => (
                        <div key={idx} className="flex items-center gap-2">
                          <input
                            type="text"
                            value={opt.label}
                            onChange={(e) => {
                              const next = [...(section.matchingOptions ?? [])];
                              next[idx] = { ...opt, label: e.target.value };
                              updateSection(section.id, { matchingOptions: next });
                            }}
                            className="w-12 rounded border border-slate-300 bg-white px-2 py-1 text-xs font-bold"
                          />
                          <input
                            type="text"
                            value={opt.text}
                            onChange={(e) => {
                              const next = [...(section.matchingOptions ?? [])];
                              next[idx] = { ...opt, text: e.target.value };
                              updateSection(section.id, { matchingOptions: next });
                            }}
                            placeholder="Option statement..."
                            className="flex-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const next = (section.matchingOptions ?? []).filter((_, i) => i !== idx);
                              updateSection(section.id, { matchingOptions: next });
                            }}
                            className="text-slate-400 hover:text-rose-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Questions List */}
                  <div className="space-y-3">
                    {section.questions.map((q) => (
                      <QuestionEditorCard
                        key={q.id}
                        question={q}
                        onUpdate={(patch) => updateQuestion(section.id, q.id, patch)}
                        onDelete={() => removeQuestion(section.id, q.id)}
                      />
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => addQuestion(section.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:border-[#1D4ED8] hover:text-[#1D4ED8]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Question to Section
                  </button>
                </div>
              </div>
            );
          })
        )}
      </section>
    </div>
  );
}

function QuestionEditorCard({
  question,
  onUpdate,
  onDelete,
}: {
  question: ExamQuestion;
  onUpdate: (patch: Partial<ExamQuestion>) => void;
  onDelete: () => void;
}) {
  const updateOption = (idx: number, patch: Partial<ExamOption>) => {
    const next = [...(question.options ?? [])];
    next[idx] = { ...next[idx], ...patch };
    onUpdate({ options: next });
  };

  const updateExpectedError = (idx: number, patch: Partial<ErrorCorrectionExpected>) => {
    const next = [...(question.expectedErrors ?? [])];
    next[idx] = { ...next[idx], ...patch };
    onUpdate({ expectedErrors: next, errorCount: next.length });
  };

  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3.5 space-y-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={question.number}
          onChange={(e) => onUpdate({ number: e.target.value })}
          className="w-14 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-bold text-center"
          title="Question number"
        />
        <select
          value={question.type}
          onChange={(e) => onUpdate({ type: e.target.value as QuestionType })}
          className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-medium"
        >
          {QUESTION_TYPES.map((t) => (
            <option key={t} value={t}>
              {t.replace(/_/g, " ")}
            </option>
          ))}
        </select>
        {question.type === "tfng" && (
          <select
            value={question.tfngMode ?? "tfng"}
            onChange={(e) => onUpdate({ tfngMode: e.target.value as "tf" | "tfng" | "ynng" })}
            className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs"
          >
            <option value="tfng">True / False / Not Given</option>
            <option value="tf">True / False</option>
            <option value="ynng">Yes / No / Not Given</option>
          </select>
        )}
        <button
          type="button"
          onClick={onDelete}
          className="ml-auto text-slate-400 hover:text-rose-600"
          title="Remove question"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>

      {/* Type-specific fields */}
      {question.type === "sentence_transformation" ? (
        <div className="grid gap-2 md:grid-cols-2">
          <input
            type="text"
            value={question.originalSentence ?? ""}
            onChange={(e) => onUpdate({ originalSentence: e.target.value })}
            placeholder="Original sentence..."
            className="md:col-span-2 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
          />
          <input
            type="text"
            value={question.keyword ?? ""}
            onChange={(e) => onUpdate({ keyword: e.target.value })}
            placeholder="Keyword (optional, e.g. WIDELY)"
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
          />
          <input
            type="text"
            value={question.starterText ?? ""}
            onChange={(e) => onUpdate({ starterText: e.target.value })}
            placeholder="Starter text (e.g. He is)"
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
          />
          <input
            type="text"
            value={question.endingText ?? ""}
            onChange={(e) => onUpdate({ endingText: e.target.value })}
            placeholder="Ending text (optional)"
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
          />
          <input
            type="text"
            value={question.correctAnswer ?? ""}
            onChange={(e) => onUpdate({ correctAnswer: e.target.value })}
            placeholder="Correct answer(s) separated by /"
            className="rounded-md border border-emerald-300 bg-emerald-50/40 px-2.5 py-1.5 text-xs font-medium"
          />
        </div>
      ) : question.type === "error_correction" ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label className="flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={Boolean(question.requireLineNumber)}
                onChange={(e) => onUpdate({ requireLineNumber: e.target.checked })}
              />
              Require Line Number column
            </label>
            <button
              type="button"
              onClick={() => {
                const next = [
                  ...(question.expectedErrors ?? []),
                  { lineNumber: "", mistake: "", correction: "" },
                ];
                onUpdate({ expectedErrors: next, errorCount: next.length });
              }}
              className="font-semibold text-[#1D4ED8] hover:underline"
            >
              + Add Expected Error
            </button>
          </div>
          {(question.expectedErrors ?? []).map((err, idx) => (
            <div key={idx} className="flex items-center gap-2">
              <span className="w-6 text-xs font-bold text-slate-500">{idx + 1}.</span>
              {question.requireLineNumber && (
                <input
                  type="text"
                  value={err.lineNumber ?? ""}
                  onChange={(e) => updateExpectedError(idx, { lineNumber: e.target.value })}
                  placeholder="Line"
                  className="w-16 rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                />
              )}
              <input
                type="text"
                value={err.mistake}
                onChange={(e) => updateExpectedError(idx, { mistake: e.target.value })}
                placeholder="Mistake (supports /)"
                className="flex-1 rounded border border-rose-200 bg-white px-2 py-1 text-xs"
              />
              <span className="text-slate-400">→</span>
              <input
                type="text"
                value={err.correction}
                onChange={(e) => updateExpectedError(idx, { correction: e.target.value })}
                placeholder="Correction (supports /)"
                className="flex-1 rounded border border-emerald-200 bg-white px-2 py-1 text-xs"
              />
              <button
                type="button"
                onClick={() => {
                  const next = (question.expectedErrors ?? []).filter((_, i) => i !== idx);
                  onUpdate({ expectedErrors: next, errorCount: next.length });
                }}
                className="text-slate-400 hover:text-rose-600"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      ) : question.type === "paragraph_writing" ? (
        <div className="space-y-2">
          <textarea
            rows={3}
            value={question.prompt}
            onChange={(e) => onUpdate({ prompt: e.target.value })}
            placeholder="Writing prompt..."
            className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
          />
          <div className="grid gap-2 grid-cols-3">
            <input
              type="number"
              value={question.minWords ?? 150}
              onChange={(e) => onUpdate({ minWords: Number(e.target.value) || 0 })}
              placeholder="Min words"
              className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
            />
            <input
              type="number"
              value={question.maxWords ?? 200}
              onChange={(e) => onUpdate({ maxWords: Number(e.target.value) || 0 })}
              placeholder="Max words"
              className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
            />
            <input
              type="number"
              value={question.maxScore ?? 10}
              onChange={(e) => onUpdate({ maxScore: Number(e.target.value) || 10 })}
              placeholder="Max score"
              className="rounded border border-blue-300 bg-blue-50/40 px-2 py-1 text-xs font-semibold"
            />
          </div>
          <textarea
            rows={2}
            value={question.sampleAnswer ?? ""}
            onChange={(e) => onUpdate({ sampleAnswer: e.target.value })}
            placeholder="Optional sample paragraph (shown only when Show Results is ON)..."
            className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
          />
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex gap-2">
            <input
              type="text"
              value={question.prompt}
              onChange={(e) => onUpdate({ prompt: e.target.value })}
              placeholder="Question prompt (supports <u>...</u> for underlined words)..."
              className="flex-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
            />
            {question.type === "fill_blank" && (
              <input
                type="text"
                value={question.rootWord ?? ""}
                onChange={(e) => onUpdate({ rootWord: e.target.value })}
                placeholder="ROOT WORD"
                className="w-32 rounded-md border border-violet-200 bg-white px-2.5 py-1.5 text-xs font-bold uppercase"
              />
            )}
          </div>

          {question.type === "mcq" && (
            <div className="grid gap-1.5 sm:grid-cols-2">
              {(question.options ?? []).map((opt, idx) => (
                <div key={idx} className="flex items-center gap-1.5">
                  <span className="w-5 text-xs font-bold text-slate-600">{opt.label}.</span>
                  <input
                    type="text"
                    value={opt.text}
                    onChange={(e) => updateOption(idx, { text: e.target.value })}
                    placeholder={`Option ${opt.label} (use <u>x</u> for Phonetics)`}
                    className="flex-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                  />
                </div>
              ))}
            </div>
          )}

          <div className="grid gap-2 sm:grid-cols-2">
            <input
              type="text"
              value={question.correctAnswer ?? ""}
              onChange={(e) => onUpdate({ correctAnswer: e.target.value })}
              placeholder="Correct answer (separate alternatives with /)"
              className="rounded-md border border-emerald-300 bg-emerald-50/40 px-2.5 py-1.5 text-xs font-medium"
            />
            <input
              type="text"
              value={question.explanation ?? ""}
              onChange={(e) => onUpdate({ explanation: e.target.value })}
              placeholder="Explanation / vocab note (optional)"
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            />
          </div>
        </div>
      )}
    </div>
  );
}
