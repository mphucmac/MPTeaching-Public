import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase";
import { canTutorManageStudent } from "@/lib/tenant";
import {
  getMonthDateRange,
  isMissingTeachingSessionsTable,
} from "@/lib/teaching-sessions";

const CreateSessionSchema = z.object({
  sessionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD"),
  notes: z.string().max(500).optional().default(""),
  assignmentId: z.string().uuid().nullable().optional(),
});

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole("tutor");
  if (auth.errorResponse) return auth.errorResponse;
  const { id } = await context.params;
  if (!(await canTutorManageStudent(auth.user.orgId, id))) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const { month, start, nextStart } = getMonthDateRange(
    req.nextUrl.searchParams.get("month")
  );

  const supabase = getSupabaseAdmin();
  const { data: rows, error } = await supabase
    .from("teaching_sessions")
    .select("id, student_id, session_date, assignment_id, notes, created_at")
    .eq("student_id", id)
    .gte("session_date", start)
    .lt("session_date", nextStart)
    .order("session_date", { ascending: false })
    .order("created_at", { ascending: false });

  if (error) {
    if (isMissingTeachingSessionsTable(error)) {
      return NextResponse.json({
        month,
        sessions: [],
        totalInMonth: 0,
        tableMissing: true,
      });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const assignmentIds = Array.from(
    new Set(
      (rows ?? [])
        .map((r) => r.assignment_id)
        .filter((aid): aid is string => Boolean(aid))
    )
  );

  const titleMap = new Map<string, string>();
  if (assignmentIds.length > 0) {
    const { data: assigns } = await supabase
      .from("assignments")
      .select("id, title")
      .in("id", assignmentIds);
    for (const a of assigns ?? []) {
      titleMap.set(a.id, a.title);
    }
  }

  const sessions = (rows ?? []).map((r) => ({
    ...r,
    assignmentTitle: r.assignment_id ? titleMap.get(r.assignment_id) ?? null : null,
  }));

  return NextResponse.json({
    month,
    sessions,
    totalInMonth: sessions.length,
    tableMissing: false,
  });
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole("tutor");
  if (auth.errorResponse) return auth.errorResponse;
  const { id } = await context.params;
  if (!(await canTutorManageStudent(auth.user.orgId, id))) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const parsed = CreateSessionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid session data." },
      { status: 400 }
    );
  }

  const supabase = getSupabaseAdmin();
  const { data: session, error } = await supabase
    .from("teaching_sessions")
    .insert({
      student_id: id,
      session_date: parsed.data.sessionDate,
      assignment_id: parsed.data.assignmentId || null,
      notes: parsed.data.notes.trim(),
    })
    .select("id, student_id, session_date, assignment_id, notes, created_at")
    .single();

  if (error) {
    if (isMissingTeachingSessionsTable(error)) {
      return NextResponse.json(
        {
          error:
            "Database table teaching_sessions is not created yet. Run the SQL snippet in Supabase SQL Editor.",
          tableMissing: true,
        },
        { status: 503 }
      );
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  let assignmentTitle: string | null = null;
  if (session.assignment_id) {
    const { data: assign } = await supabase
      .from("assignments")
      .select("title")
      .eq("id", session.assignment_id)
      .maybeSingle();
    assignmentTitle = assign?.title ?? null;
  }

  return NextResponse.json(
    { session: { ...session, assignmentTitle } },
    { status: 201 }
  );
}
