import { NextRequest, NextResponse } from "next/server";
import { ensureDemoDataSeeded, isDemoModeEnabled } from "@/lib/demo-seed";
import { logError, logInfo } from "@/lib/logger";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const authHeader = req.headers.get("authorization") || "";

  if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized cron request." }, { status: 401 });
  }
  if (!isDemoModeEnabled() || !isSupabaseConfigured()) {
    return NextResponse.json({ skipped: true, reason: "DEMO_MODE is disabled." });
  }

  try {
    const supabase = getSupabaseAdmin();
    const { data: demoUsers } = await supabase
      .from("users")
      .select("id")
      .in("username", ["demo_tutor", "demo_student"]);

    const ids = (demoUsers ?? []).map((u) => u.id);
    if (ids.length > 0) {
      await supabase.from("submissions").delete().in("student_id", ids);
      await supabase.from("vocabulary_items").delete().in("student_id", ids);
      await supabase.from("teaching_sessions").delete().in("student_id", ids);
      await supabase.from("assignments").delete().in("created_by", ids);
    }

    await ensureDemoDataSeeded();
    logInfo("demo_sandbox_reset", { clearedUsers: ids.length });
    return NextResponse.json({ ok: true, resetAt: new Date().toISOString() });
  } catch (err) {
    logError("demo_sandbox_reset_failed", err);
    return NextResponse.json({ error: "Failed to reset demo sandbox." }, { status: 500 });
  }
}
