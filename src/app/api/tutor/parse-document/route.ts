import { NextRequest, NextResponse } from "next/server";
import { aiQuotaExceededResponse, consumeAiQuota } from "@/lib/ai-quota";
import { parseExamDocumentsWithAI } from "@/lib/ai-parser";
import { requireRole } from "@/lib/auth";

export const maxDuration = 120;

const ALLOWED_EXTENSIONS = [".docx", ".pdf", ".txt"];

function isAllowedFile(file: File): boolean {
  const lower = file.name.toLowerCase();
  return ALLOWED_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export async function POST(req: NextRequest) {
  const auth = await requireRole("tutor");
  if (auth.errorResponse) return auth.errorResponse;

  const quota = await consumeAiQuota(auth.user.orgId ?? auth.user.id, "parse");
  if (!quota.allowed) {
    return aiQuotaExceededResponse(quota, "AI document parsing");
  }

  try {
    const formData = await req.formData();
    const examFile = formData.get("examFile");
    const answerKeyFile = formData.get("answerKeyFile");

    if (!(examFile instanceof File) || examFile.size === 0) {
      return NextResponse.json(
        { error: "Please upload an exam file (.docx or .pdf)." },
        { status: 400 }
      );
    }

    if (!isAllowedFile(examFile)) {
      return NextResponse.json(
        { error: "Unsupported file format. Please upload .docx, .pdf, or .txt." },
        { status: 400 }
      );
    }

    if (examFile.size > 15 * 1024 * 1024) {
      return NextResponse.json(
        { error: "Exam file must be 15 MB or smaller." },
        { status: 400 }
      );
    }

    const examInput = {
      filename: examFile.name,
      mimeType: examFile.type || "",
      buffer: Buffer.from(await examFile.arrayBuffer()),
    };

    let keyInput = null;
    if (answerKeyFile instanceof File && answerKeyFile.size > 0) {
      if (!isAllowedFile(answerKeyFile)) {
        return NextResponse.json(
          { error: "Answer key file must be .docx, .pdf, or .txt." },
          { status: 400 }
        );
      }
      keyInput = {
        filename: answerKeyFile.name,
        mimeType: answerKeyFile.type || "",
        buffer: Buffer.from(await answerKeyFile.arrayBuffer()),
      };
    }

    const parsed = await parseExamDocumentsWithAI(examInput, keyInput);
    return NextResponse.json(parsed);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to parse exam document with AI.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
