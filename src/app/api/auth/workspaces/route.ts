import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  attachSessionCookie,
  getCurrentUser,
  invalidateUserCache,
  signSessionToken,
} from "@/lib/auth";
import { listUserOrganizations } from "@/lib/tenant";
import { SessionUser } from "@/types/exam";

const SwitchWorkspaceSchema = z.object({
  orgId: z.string().uuid("Invalid workspace ID."),
});

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }
  const workspaces = await listUserOrganizations(user.id);
  return NextResponse.json({
    activeOrgId: user.orgId ?? workspaces[0]?.id ?? null,
    workspaces,
  });
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = SwitchWorkspaceSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid workspace ID." },
      { status: 400 }
    );
  }

  const workspaces = await listUserOrganizations(user.id);
  const target = workspaces.find((w) => w.id === parsed.data.orgId);
  if (!target) {
    return NextResponse.json(
      { error: "You do not have access to that workspace." },
      { status: 403 }
    );
  }

  const nextUser: SessionUser = {
    id: user.id,
    username: user.username,
    full_name: user.full_name,
    role: user.role,
    orgId: target.id,
    orgName: target.name,
    orgRole: target.orgRole,
  };
  invalidateUserCache(user.id);
  const token = await signSessionToken(nextUser);
  return attachSessionCookie(NextResponse.json({ user: nextUser, workspace: target }), token);
}
