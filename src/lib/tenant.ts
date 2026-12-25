import crypto from "node:crypto";
import { OrgRole, SessionUser } from "@/types/exam";
import { getSupabaseAdmin } from "./supabase";

const INVITE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // Excludes 0/O/1/I

export interface OrganizationSummary {
  id: string;
  name: string;
  slug: string;
  plan: "free" | "pro" | "enterprise";
  orgRole: OrgRole;
}

export function isSchemaUpgradePending(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = err.code ?? "";
  const msg = (err.message ?? "").toLowerCase();
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    code === "42703" ||
    msg.includes("does not exist") ||
    msg.includes("could not find the table") ||
    msg.includes("schema cache")
  );
}

/**
 * Generates an unambiguous class invite code, e.g. `LEXIS-7K2P`.
 */
export function generateInviteCode(prefix = "LEXIS"): string {
  const cleanPrefix = prefix
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 6) || "LEXIS";
  const bytes = crypto.randomBytes(4);
  let suffix = "";
  for (let i = 0; i < 4; i++) {
    suffix += INVITE_ALPHABET[bytes[i] % INVITE_ALPHABET.length];
  }
  return `${cleanPrefix}-${suffix}`;
}

/**
 * Converts a workspace display name into a URL-safe slug.
 */
export function slugifyOrgName(name: string, addSuffix = false): string {
  const base = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "workspace";

  if (!addSuffix) return base;
  const suffix = crypto.randomBytes(2).toString("hex");
  return `${base}-${suffix}`;
}

/**
 * Pure tenant-isolation guard.
 * Allows access when the user and resource belong to the same org, OR when
 * running against legacy records that have no org_id assigned yet.
 */
export function assertOrgAccess(
  user: Pick<SessionUser, "orgId">,
  resourceOrgId: string | null | undefined
): boolean {
  if (!user.orgId || !resourceOrgId) return true;
  return user.orgId === resourceOrgId;
}

/**
 * Lists all organizations a user belongs to. Gracefully returns [] if the v2
 * multi-tenant migration has not been applied yet.
 */
export async function listUserOrganizations(userId: string): Promise<OrganizationSummary[]> {
  const supabase = getSupabaseAdmin();
  const { data: memberships, error } = await supabase
    .from("org_members")
    .select("org_id, org_role")
    .eq("user_id", userId)
    .order("joined_at", { ascending: true });

  if (error) {
    if (isSchemaUpgradePending(error)) return [];
    throw new Error(error.message);
  }
  if (!memberships || memberships.length === 0) return [];

  const orgIds = memberships.map((m) => m.org_id);
  const { data: orgs, error: oErr } = await supabase
    .from("organizations")
    .select("id, name, slug, plan")
    .in("id", orgIds);

  if (oErr) {
    if (isSchemaUpgradePending(oErr)) return [];
    throw new Error(oErr.message);
  }

  const orgMap = new Map((orgs ?? []).map((o) => [o.id, o]));
  const results: OrganizationSummary[] = [];
  for (const m of memberships) {
    const org = orgMap.get(m.org_id);
    if (!org) continue;
    results.push({
      id: org.id,
      name: org.name,
      slug: org.slug,
      plan: (org.plan ?? "free") as "free" | "pro" | "enterprise",
      orgRole: m.org_role as OrgRole,
    });
  }
  return results;
}

/**
 * Creates a brand-new isolated organization and enrolls `ownerUserId` as owner.
 */
export async function createOrganizationForOwner(
  ownerUserId: string,
  workspaceName: string
): Promise<OrganizationSummary | null> {
  const supabase = getSupabaseAdmin();
  const trimmedName = workspaceName.trim() || "My Academy";
  let slug = slugifyOrgName(trimmedName, false);

  const { data: existingSlug, error: checkErr } = await supabase
    .from("organizations")
    .select("id")
    .eq("slug", slug)
    .maybeSingle();

  if (checkErr && isSchemaUpgradePending(checkErr)) {
    return null;
  }
  if (existingSlug) {
    slug = slugifyOrgName(trimmedName, true);
  }

  const { data: org, error } = await supabase
    .from("organizations")
    .insert({
      name: trimmedName,
      slug,
      plan: "free",
      created_by: ownerUserId,
    })
    .select("id, name, slug, plan")
    .single();

  if (error || !org) {
    if (isSchemaUpgradePending(error)) return null;
    throw new Error(error?.message || "Failed to create workspace.");
  }

  const { error: memErr } = await supabase.from("org_members").upsert(
    {
      org_id: org.id,
      user_id: ownerUserId,
      org_role: "owner",
    },
    { onConflict: "org_id,user_id" }
  );

  if (memErr && !isSchemaUpgradePending(memErr)) {
    throw new Error(memErr.message);
  }

  return {
    id: org.id,
    name: org.name,
    slug: org.slug,
    plan: (org.plan ?? "free") as "free" | "pro" | "enterprise",
    orgRole: "owner",
  };
}

/**
 * Resolves a user's active organization membership.
 * Auto-creates a personal workspace for legacy tutors if the v2 migration is
 * applied and they have no membership yet. Returns `null` if v2 tables do not exist.
 */
export async function resolveUserActiveOrg(
  userId: string,
  preferredOrgId?: string,
  fallbackMeta?: { role: "tutor" | "student"; fullName: string }
): Promise<OrganizationSummary | null> {
  const orgs = await listUserOrganizations(userId);
  if (orgs.length > 0) {
    if (preferredOrgId) {
      const hit = orgs.find((o) => o.id === preferredOrgId);
      if (hit) return hit;
    }
    return orgs[0];
  }

  if (fallbackMeta?.role === "tutor") {
    return createOrganizationForOwner(
      userId,
      `${fallbackMeta.fullName}'s Workspace`
    );
  }

  return null;
}

/**
 * Returns user IDs belonging to an organization (optionally filtered by org_role).
 * Returns `null` if the v2 `org_members` table is not installed yet.
 */
export async function getOrgMemberUserIds(
  orgId: string,
  roleFilter?: OrgRole[]
): Promise<string[] | null> {
  const supabase = getSupabaseAdmin();
  let query = supabase.from("org_members").select("user_id").eq("org_id", orgId);
  if (roleFilter && roleFilter.length > 0) {
    query = query.in("org_role", roleFilter);
  }
  const { data, error } = await query;
  if (error) {
    if (isSchemaUpgradePending(error)) return null;
    throw new Error(error.message);
  }
  return (data ?? []).map((r) => r.user_id);
}

/**
 * Verifies whether a tutor in `orgId` can manage a given student.
 * Gracefully allows access on legacy deployments before `org_members` exists.
 */
export async function canTutorManageStudent(
  orgId: string | undefined,
  studentId: string
): Promise<boolean> {
  if (!orgId) return true;
  const memberIds = await getOrgMemberUserIds(orgId, ["student"]).catch(() => null);
  if (memberIds === null) return true;
  return memberIds.includes(studentId);
}

/**
 * Seeds a starter class (with invite code) and a short draft sample assignment
 * for a brand-new teacher workspace so onboarding never starts completely empty.
 */
export async function seedStarterWorkspaceContent(params: {
  orgId: string;
  ownerUserId: string;
}): Promise<{ inviteCode: string | null; assignmentId: string | null }> {
  const supabase = getSupabaseAdmin();
  let starterClassId: string | null = null;
  let inviteCode: string | null = null;
  let assignmentId: string | null = null;

  // 1. Starter class if workspace has none
  const { count: classCount, error: ccErr } = await supabase
    .from("classes")
    .select("id", { count: "exact", head: true })
    .eq("org_id", params.orgId);

  if (ccErr && isSchemaUpgradePending(ccErr)) {
    return { inviteCode: null, assignmentId: null };
  }

  if ((classCount ?? 0) === 0) {
    const code = generateInviteCode("LEXIS");
    const { data: cls, error: cErr } = await supabase
      .from("classes")
      .insert({
        name: "My First Class",
        description: "Starter class — share the invite code with your students.",
        org_id: params.orgId,
        invite_code: code,
      })
      .select("id, invite_code")
      .single();

    if (!cErr && cls) {
      starterClassId = cls.id as string;
      inviteCode = (cls.invite_code as string | null) ?? code;
    }
  }

  // 2. Starter draft sample assignment if workspace has none
  const { count: assignCount, error: acErr } = await supabase
    .from("assignments")
    .select("id", { count: "exact", head: true })
    .eq("org_id", params.orgId);

  if (!acErr && (assignCount ?? 0) === 0) {
    const starterSections = [
      {
        id: "starter-sec-reading",
        category: "reading",
        title: "Sample Reading — Split-Screen Practice",
        instructions: "Read the short passage on the left and answer the questions.",
        layout: "split_screen",
        passage:
          "<p>Public libraries have evolved far beyond quiet rooms filled with paper books. In many cities, they now serve as free digital hubs offering language workshops, exam preparation clubs, and high-speed internet access. Researchers note that learners who regularly attend peer study groups retain new vocabulary significantly longer than those who study solely in isolation.</p>",
        questions: [
          {
            id: "starter-rd-1",
            number: "1",
            type: "mcq",
            prompt: "According to the passage, how have public libraries changed?",
            options: [
              { label: "A", text: "They stopped lending printed books altogether." },
              { label: "B", text: "They expanded into community learning and digital hubs." },
              { label: "C", text: "They charge membership fees for study workshops." },
              { label: "D", text: "They only accept university researchers." },
            ],
            correctAnswer: "B",
          },
          {
            id: "starter-rd-2",
            number: "2",
            type: "mcq",
            prompt: "What do researchers say about learners in peer study groups?",
            options: [
              { label: "A", text: "They remember new vocabulary for longer." },
              { label: "B", text: "They prefer reading alone at home." },
              { label: "C", text: "They complete tests without preparation." },
              { label: "D", text: "They rely less on internet resources." },
            ],
            correctAnswer: "A",
          },
        ],
      },
      {
        id: "starter-sec-lexico",
        category: "lexico",
        title: "Sample Lexico-Grammar — Quick Warm-Up",
        instructions: "Type the best single word to complete each sentence.",
        layout: "single_column",
        questions: [
          {
            id: "starter-lex-1",
            number: "3",
            type: "fill_blank",
            prompt: "She ________ advantage of the quiet morning to revise her notes.",
            correctAnswer: "took",
          },
          {
            id: "starter-lex-2",
            number: "4",
            type: "fill_blank",
            prompt: "Regular spaced repetition leads to better long-term ________ (RETAIN).",
            rootWord: "RETAIN",
            correctAnswer: "retention",
          },
        ],
      },
    ];

    const { data: assign, error: aErr } = await supabase
      .from("assignments")
      .insert({
        title: "Starter — Reading & Vocabulary Sample",
        description:
          "Ready-to-edit draft showing IELTS split-screen reading and auto-graded vocabulary questions.",
        mode: "homework",
        status: "draft",
        show_results: true,
        allow_resubmit: true,
        strict_exam_mode: false,
        max_violations: 3,
        sections: starterSections,
        created_by: params.ownerUserId,
        org_id: params.orgId,
      })
      .select("id")
      .single();

    if (!aErr && assign) {
      assignmentId = assign.id as string;
      if (starterClassId) {
        await supabase.from("assignment_targets").insert({
          assignment_id: assignmentId,
          class_id: starterClassId,
        });
      }
    }
  }

  return { inviteCode, assignmentId };
}
