import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { signParentShareToken } from "@/lib/parent-token";
import { getSupabaseAdmin } from "@/lib/supabase";
import { getOrgMemberUserIds } from "@/lib/tenant";

const ParentLinkRequestSchema = z.object({
  includeTuition: z.boolean().optional().default(false),
  expiresInDays: z.number().int().min(1).max(90).optional().default(30),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole("tutor");
  if (auth.errorResponse) return auth.errorResponse;
  const { id: studentId } = await context.params;

  if (auth.user.orgId) {
    const memberIds = await getOrgMemberUserIds(auth.user.orgId, ["student"]).catch(() => null);
    if (memberIds !== null && !memberIds.includes(studentId)) {
      return NextResponse.json({ error: "Forbidden." }, { status: 403 });
    }
  }

  const supabase = getSupabaseAdmin();
  const { data: student } = await supabase
    .from("users")
    .select("id, role")
    .eq("id", studentId)
    .eq("role", "student")
    .maybeSingle();

  if (!student) {
    return NextResponse.json({ error: "Student not found." }, { status: 404 });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = ParentLinkRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid link options." }, { status: 400 });
  }

  const { token, expiresAt } = await signParentShareToken({
    studentId,
    orgId: auth.user.orgId,
    includeTuition: parsed.data.includeTuition,
    expiresInDays: parsed.data.expiresInDays,
  });

  const origin =
    req.headers.get("origin") ||
    (req.headers.get("host") ? `https://${req.headers.get("host")}` : "");
  const url = `${origin}/parent/${token}`;

  return NextResponse.json({ token, url, expiresAt });
}
