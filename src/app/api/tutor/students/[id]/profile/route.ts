import { NextRequest, NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import {
  isMissingStudentProfilesTable,
  PatchStudentProfileSchema,
} from "@/lib/student-profile";
import { getSupabaseAdmin } from "@/lib/supabase";
import { canTutorManageStudent } from "@/lib/tenant";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole("tutor");
  if (auth.errorResponse) return auth.errorResponse;
  const { id } = await context.params;
  if (!(await canTutorManageStudent(auth.user.orgId, id))) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("student_profiles")
    .select("student_id, private_notes, schedule_note, tuition_rate, currency, updated_at")
    .eq("student_id", id)
    .maybeSingle();

  if (error) {
    if (isMissingStudentProfilesTable(error)) {
      return NextResponse.json({
        profile: {
          student_id: id,
          private_notes: "",
          schedule_note: "",
          tuition_rate: 0,
          currency: "VND",
        },
        tableMissing: true,
      });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({
    profile: data ?? {
      student_id: id,
      private_notes: "",
      schedule_note: "",
      tuition_rate: 0,
      currency: "VND",
    },
    tableMissing: false,
  });
}

export async function PATCH(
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
  const parsed = PatchStudentProfileSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid profile data." },
      { status: 400 }
    );
  }

  const supabase = getSupabaseAdmin();
  const { data: existing, error: fetchErr } = await supabase
    .from("student_profiles")
    .select("private_notes, schedule_note, tuition_rate, currency")
    .eq("student_id", id)
    .maybeSingle();

  if (fetchErr && isMissingStudentProfilesTable(fetchErr)) {
    return NextResponse.json(
      {
        error:
          "Database table student_profiles is not created yet. Run the SQL snippet in Supabase SQL Editor.",
        tableMissing: true,
      },
      { status: 503 }
    );
  }

  const payload = {
    student_id: id,
    private_notes: parsed.data.private_notes ?? existing?.private_notes ?? "",
    schedule_note: parsed.data.schedule_note ?? existing?.schedule_note ?? "",
    tuition_rate: parsed.data.tuition_rate ?? existing?.tuition_rate ?? 0,
    currency: parsed.data.currency ?? existing?.currency ?? "VND",
  };

  const { data: saved, error } = await supabase
    .from("student_profiles")
    .upsert(payload, { onConflict: "student_id" })
    .select("student_id, private_notes, schedule_note, tuition_rate, currency, updated_at")
    .single();

  if (error) {
    if (isMissingStudentProfilesTable(error)) {
      return NextResponse.json(
        {
          error:
            "Database table student_profiles is not created yet. Run the SQL snippet in Supabase SQL Editor.",
          tableMissing: true,
        },
        { status: 503 }
      );
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ profile: saved });
}
