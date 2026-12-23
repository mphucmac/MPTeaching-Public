import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase";

export async function GET() {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({
      configured: false,
      needsTutorSetup: false,
      user: null,
    });
  }

  try {
    const supabase = getSupabaseAdmin();
    const [{ count, error }, user] = await Promise.all([
      supabase
        .from("users")
        .select("id", { count: "exact", head: true })
        .eq("role", "tutor"),
      getCurrentUser(),
    ]);

    if (error) {
      return NextResponse.json({
        configured: true,
        needsTutorSetup: false,
        user: null,
        error: "Could not reach Supabase tables. Did you run supabase/schema.sql?",
      });
    }

    return NextResponse.json({
      configured: true,
      needsTutorSetup: (count ?? 0) === 0,
      user,
    });
  } catch {
    return NextResponse.json({
      configured: true,
      needsTutorSetup: false,
      user: null,
      error: "Database connection failed. Please verify your Supabase credentials.",
    });
  }
}
