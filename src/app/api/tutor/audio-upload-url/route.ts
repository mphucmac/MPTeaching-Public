import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase";

const AudioUploadSchema = z.object({
  filename: z.string().min(1).max(200),
  contentType: z.string().optional(),
});

const ALLOWED_EXTS = [".mp3", ".m4a", ".wav", ".ogg"];

export async function POST(req: NextRequest) {
  const auth = await requireRole("tutor");
  if (auth.errorResponse) return auth.errorResponse;

  const body = await req.json().catch(() => null);
  const parsed = AudioUploadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid filename." }, { status: 400 });
  }

  const lower = parsed.data.filename.toLowerCase();
  const matchedExt = ALLOWED_EXTS.find((ext) => lower.endsWith(ext));
  if (!matchedExt) {
    return NextResponse.json(
      { error: "Audio file must be .mp3, .m4a, .wav, or .ogg." },
      { status: 400 }
    );
  }

  const safeBase = parsed.data.filename
    .replace(/\.[^/.]+$/, "")
    .replace(/[^a-zA-Z0-9_-]/g, "_")
    .slice(0, 48);
  const path = `listening/${Date.now()}_${crypto.randomUUID().slice(0, 8)}_${safeBase}${matchedExt}`;

  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.storage
    .from("audio")
    .createSignedUploadUrl(path);

  if (error || !data) {
    return NextResponse.json(
      { error: error?.message || "Failed to generate audio upload URL. Check Supabase 'audio' bucket." },
      { status: 500 }
    );
  }

  const { data: pubData } = supabase.storage.from("audio").getPublicUrl(path);

  return NextResponse.json({
    signedUrl: data.signedUrl,
    token: data.token,
    path,
    publicUrl: pubData.publicUrl,
  });
}
