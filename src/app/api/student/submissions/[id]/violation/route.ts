import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase";
import { ViolationEvent } from "@/types/exam";

const ViolationSchema = z.object({
  type: z.enum([
    "fullscreen_exit",
    "tab_hidden",
    "window_blur",
    "copy_blocked",
    "paste_blocked",
  ]),
  detail: z.string().max(200).optional(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole("student");
  if (auth.errorResponse) return auth.errorResponse;
  const { id } = await context.params;

  const body = await req.json().catch(() => null);
  const parsed = ViolationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid violation event." }, { status: 400 });
  }

  const supabase = getSupabaseAdmin();
  const { data: sub } = await supabase
    .from("submissions")
    .select("id, student_id, assignment_id, status, violations, violation_count")
    .eq("id", id)
    .maybeSingle();

  if (!sub || sub.student_id !== auth.user.id) {
    return NextResponse.json({ error: "Submission not found." }, { status: 404 });
  }
  if (sub.status !== "in_progress") {
    return NextResponse.json({ violationCount: sub.violation_count, shouldAutoSubmit: false });
  }

  const { data: assignment } = await supabase
    .from("assignments")
    .select("strict_exam_mode, max_violations")
    .eq("id", sub.assignment_id)
    .single();

  const existingEvents = (sub.violations ?? []) as ViolationEvent[];
  const event: ViolationEvent = {
    type: parsed.data.type,
    timestamp: new Date().toISOString(),
    detail: parsed.data.detail,
  };

  // Only major departures (fullscreen_exit, tab_hidden, window_blur) increment the strike counter
  const isMajor =
    parsed.data.type === "fullscreen_exit" ||
    parsed.data.type === "tab_hidden" ||
    parsed.data.type === "window_blur";

  const nextEvents = [...existingEvents, event];
  const nextCount = isMajor ? (sub.violation_count ?? 0) + 1 : sub.violation_count ?? 0;
  const maxViolations = assignment?.max_violations ?? 3;
  const shouldAutoSubmit = Boolean(assignment?.strict_exam_mode) && nextCount >= maxViolations;

  await supabase
    .from("submissions")
    .update({
      violations: nextEvents,
      violation_count: nextCount,
    })
    .eq("id", id);

  return NextResponse.json({
    violationCount: nextCount,
    maxViolations,
    shouldAutoSubmit,
  });
}
