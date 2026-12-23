import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase";

const AutosaveSchema = z.object({
  answers: z.record(z.string(), z.unknown()).optional(),
  highlights: z.record(z.string(), z.unknown()).optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole("student");
  if (auth.errorResponse) return auth.errorResponse;
  const { id } = await context.params;

  const body = await req.json().catch(() => null);
  const parsed = AutosaveSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid autosave payload." }, { status: 400 });
  }

  const supabase = getSupabaseAdmin();
  const { data: sub } = await supabase
    .from("submissions")
    .select("id, student_id, status")
    .eq("id", id)
    .maybeSingle();

  if (!sub || sub.student_id !== auth.user.id) {
    return NextResponse.json({ error: "Submission not found." }, { status: 404 });
  }
  if (sub.status !== "in_progress") {
    return NextResponse.json({ error: "Submission is already submitted." }, { status: 409 });
  }

  const updates: Record<string, unknown> = {};
  if (parsed.data.answers !== undefined) updates.answers = parsed.data.answers;
  if (parsed.data.highlights !== undefined) updates.highlights = parsed.data.highlights;

  const { error } = await supabase.from("submissions").update(updates).eq("id", id);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true, savedAt: new Date().toISOString() });
}
