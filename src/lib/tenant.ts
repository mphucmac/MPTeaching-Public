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
