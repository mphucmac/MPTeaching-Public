import Link from "next/link";
import { redirect } from "next/navigation";
import {
  BookOpen,
  FileText,
  GraduationCap,
  Layers,
  Radio,
} from "lucide-react";
import { getCurrentUser } from "@/lib/auth";
import { isDemoModeEnabled } from "@/lib/demo-seed";
import LandingHeroActions from "@/components/LandingHeroActions";
import ThemeToggle from "@/components/ThemeToggle";

export const dynamic = "force-dynamic";

const FEATURES = [
  {
    icon: BookOpen,
    title: "Split-Screen Exams",
    description:
      "IELTS-style reading and listening views keep passages and questions side by side with highlights.",
  },
  {
    icon: Layers,
    title: "Smart Flashcards",
    description:
      "Six study modes including 3D flip cards, Learn, Write, Match, Test, and FSRS spaced repetition.",
  },
  {
    icon: Radio,
    title: "Live Classroom",
    description:
      "Monitor active exams in real time and co-review answers together across tutor and student screens.",
  },
  {
    icon: FileText,
    title: "Writing Feedback",
    description:
      "Grade essays on four clear rubric criteria with inline comments students can review easily.",
  },
];

export default async function HomePage() {
  const user = await getCurrentUser();
  if (user) {
    redirect(user.role === "tutor" ? "/tutor" : "/student");
  }

  const demoMode = isDemoModeEnabled();

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F7FB] text-[#282E3E]">
      {/* Clean Quizlet-style Header */}
      <header className="sticky top-0 z-30 h-16 border-b border-[#EDEFF4] bg-white">
        <div className="mx-auto flex h-full max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5 text-[#282E3E]">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#4255FF] text-white shadow-[0_2px_8px_rgba(66,85,255,0.28)]">
              <GraduationCap className="h-5 w-5" />
            </span>
            <span className="text-lg font-extrabold tracking-tight">LexisForge</span>
          </Link>

          <div className="flex items-center gap-2.5">
            <ThemeToggle />
            <Link
              href="/login"
              className="rounded-xl px-3.5 py-2 text-sm font-bold text-[#282E3E] transition-colors hover:bg-[#F6F7FB]"
            >
              Sign In
            </Link>
            <Link
              href="/login?tab=create_workspace"
              className="hidden sm:inline-flex rounded-xl bg-[#4255FF] px-4 py-2 text-sm font-bold text-white shadow-[0_2px_8px_rgba(66,85,255,0.25)] transition-colors hover:bg-[#3546E0]"
            >
              Get Started
            </Link>
          </div>
        </div>
      </header>

      {/* Spacious Centered Hero */}
      <main className="flex-1">
        <section className="mx-auto max-w-4xl px-4 pt-16 pb-12 sm:px-6 sm:pt-24 sm:pb-16 text-center space-y-6">
          <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-[#282E3E] leading-[1.15]">
            A simpler way to teach, test, and master English.
          </h1>
          <p className="mx-auto max-w-2xl text-base sm:text-lg text-[#586380] leading-relaxed">
            Upload exams in minutes, guide students in split-screen practice, review essays clearly, and build lasting vocabulary with flashcards.
          </p>
          <div className="pt-2">
            <LandingHeroActions demoMode={demoMode} />
          </div>
        </section>

        {/* Clean 4-Card Study Feature Row */}
        <section className="mx-auto max-w-6xl px-4 pb-20 sm:px-6">
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURES.map((f) => {
              const Icon = f.icon;
              return (
                <div
                  key={f.title}
                  className="qz-card qz-card-hover rounded-2xl p-6 flex flex-col gap-3"
                >
                  <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#EEF0FF] text-[#4255FF]">
                    <Icon className="h-5 w-5" />
                  </span>
                  <h2 className="text-base font-bold text-[#282E3E]">{f.title}</h2>
                  <p className="text-sm text-[#586380] leading-relaxed">{f.description}</p>
                </div>
              );
            })}
          </div>
        </section>
      </main>

      {/* Minimal Footer */}
      <footer className="border-t border-[#EDEFF4] bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-5 sm:px-6 text-xs text-[#586380]">
          <div className="flex items-center gap-2 font-bold text-[#282E3E]">
            <GraduationCap className="h-4 w-4 text-[#4255FF]" />
            <span>LexisForge</span>
          </div>
          <div className="flex items-center gap-5 font-semibold">
            <Link href="/login" className="hover:text-[#4255FF]">
              Sign In
            </Link>
            <Link href="/login?tab=create_workspace" className="hover:text-[#4255FF]">
              Create Workspace
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
