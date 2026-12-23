import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { attachSessionCookie, signSessionToken } from "@/lib/auth";
import { ensureDemoDataSeeded, isDemoModeEnabled } from "@/lib/demo-seed";
import { isSupabaseConfigured } from "@/lib/supabase";

const DemoLoginSchema = z.object({
  role: z.enum(["tutor", "student"]),
});

export async function POST(req: NextRequest) {
  // Strictly disabled unless DEMO_MODE=true is explicitly set in environment
  if (!isDemoModeEnabled()) {
    return NextResponse.json(
      { error: "Demo mode is disabled." },
      { status: 403 }
    );
  }

  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { error: "Database is not configured." },
      { status: 503 }
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = DemoLoginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid role." }, { status: 400 });
  }

  try {
    const { tutor, student } = await ensureDemoDataSeeded();
    const user = parsed.data.role === "tutor" ? tutor : student;
    const token = await signSessionToken(user);
    const res = NextResponse.json({ user });
    return attachSessionCookie(res, token);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not start demo session.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
