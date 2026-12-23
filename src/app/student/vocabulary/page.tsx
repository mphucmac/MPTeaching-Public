"use client";

import React, { useEffect, useState } from "react";
import VocabularyNotebook from "@/components/VocabularyNotebook";

export default function StudentVocabularyPage() {
  const [assignmentOptions, setAssignmentOptions] = useState<
    Array<{ id: string; title: string }>
  >([]);

  useEffect(() => {
    fetch("/api/student/assignments")
      .then((r) => r.json())
      .then((d) => {
        const list = (d.assignments ?? []) as Array<{ id: string; title: string }>;
        setAssignmentOptions(list.map((a) => ({ id: a.id, title: a.title })));
      })
      .catch(() => {});
  }, []);

  return (
    <div className="space-y-6 pb-16">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Vocabulary Notebook</h1>
        <p className="text-sm text-slate-600">
          Review words saved by your tutor, add your own notes, and practice with flashcards.
        </p>
      </div>

      <VocabularyNotebook role="student" assignmentOptions={assignmentOptions} />
    </div>
  );
}
