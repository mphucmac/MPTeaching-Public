"use client";

import React, { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import AssignmentBuilder, { AssignmentBuilderInitial } from "@/components/AssignmentBuilder";

export default function EditAssignmentPage() {
  const params = useParams<{ id: string }>();
  const [initial, setInitial] = useState<AssignmentBuilderInitial | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/tutor/assignments/${params.id}`)
      .then((r) => r.json())
      .then((data) => {
        if (data.error || !data.assignment) {
          setError(data.error || "Assignment not found.");
        } else {
          setInitial(data.assignment);
        }
      })
      .catch(() => setError("Failed to load assignment."));
  }, [params.id]);

  if (error) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700">
        {error}
      </div>
    );
  }

  if (!initial) {
    return (
      <div className="flex items-center justify-center py-20 text-slate-500">
        <Loader2 className="h-6 w-6 animate-spin mr-2 text-[#1D4ED8]" />
        Loading assignment...
      </div>
    );
  }

  return <AssignmentBuilder initial={initial} />;
}
