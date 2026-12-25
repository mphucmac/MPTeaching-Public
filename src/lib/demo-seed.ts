import crypto from "node:crypto";
import { hashPassword } from "@/lib/auth";
import { evaluateSubmission } from "@/lib/grading";
import { getSupabaseAdmin } from "@/lib/supabase";
import { getTodayVietnamDate } from "@/lib/teaching-sessions";
import { createOrganizationForOwner, isSchemaUpgradePending, resolveUserActiveOrg } from "@/lib/tenant";
import { AnswerMap, ExamSection, GradingMap, SessionUser } from "@/types/exam";

export function isDemoModeEnabled(): boolean {
  return process.env.DEMO_MODE === "true";
}

const DEMO_TUTOR_USERNAME = "demo_tutor";
const DEMO_STUDENT_USERNAME = "demo_student";

function shiftDate(isoDate: string, daysDelta: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + daysDelta));
  return dt.toISOString().slice(0, 10);
}

/**
 * Idempotently seeds clean sample data for public Interactive Demo Mode
 * (`DEMO_MODE=true`). Never touches real tutor/student records.
 */
export async function ensureDemoDataSeeded(): Promise<{
  tutor: SessionUser;
  student: SessionUser;
}> {
  const supabase = getSupabaseAdmin();

  // 1. Ensure Demo Tutor exists
  let { data: tutorRow } = await supabase
    .from("users")
    .select("id, username, full_name, role")
    .eq("username", DEMO_TUTOR_USERNAME)
    .maybeSingle();

  if (!tutorRow) {
    const pwHash = await hashPassword(crypto.randomBytes(16).toString("hex"));
    const { data: created, error } = await supabase
      .from("users")
      .insert({
        username: DEMO_TUTOR_USERNAME,
        full_name: "Ms. Sarah Chen (Demo)",
        password_hash: pwHash,
        role: "tutor",
        is_active: true,
      })
      .select("id, username, full_name, role")
      .single();
    if (error || !created) {
      throw new Error(error?.message || "Failed to initialize demo tutor.");
    }
    tutorRow = created;
  }

  // 2. Ensure Demo Student exists
  let { data: studentRow } = await supabase
    .from("users")
    .select("id, username, full_name, role")
    .eq("username", DEMO_STUDENT_USERNAME)
    .maybeSingle();

  if (!studentRow) {
    const pwHash = await hashPassword(crypto.randomBytes(16).toString("hex"));
    const { data: created, error } = await supabase
      .from("users")
      .insert({
        username: DEMO_STUDENT_USERNAME,
        full_name: "Alex Nguyen (Demo)",
        password_hash: pwHash,
        role: "student",
        is_active: true,
      })
      .select("id, username, full_name, role")
      .single();
    if (error || !created) {
      throw new Error(error?.message || "Failed to initialize demo student.");
    }
    studentRow = created;
  }

  // 3. Seed sample class, assignments, submissions, logs & vocab once
  const { count: existingTargets } = await supabase
    .from("assignment_targets")
    .select("id", { count: "exact", head: true })
    .eq("student_id", studentRow.id);

  if ((existingTargets ?? 0) === 0) {
    const demoOrg = await createOrganizationForOwner(
      tutorRow.id,
      "LexisForge Demo Academy"
    ).catch(() => null);

    await supabase
      .from("org_members")
      .upsert(
        demoOrg
          ? { org_id: demoOrg.id, user_id: studentRow.id, org_role: "student" }
          : { org_id: "00000000-0000-0000-0000-000000000000", user_id: studentRow.id, org_role: "student" },
        { onConflict: "org_id,user_id" }
      )
      .then(() => {}, () => {});

    const classInsertPayload: Record<string, unknown> = {
      name: "IELTS Intensive (Demo)",
      description: "Sample 1-on-1 IELTS & Academic English track",
    };
    if (demoOrg) {
      classInsertPayload.org_id = demoOrg.id;
      classInsertPayload.invite_code = "DEMO-2026";
    }
    const { data: demoClass, error: demoClassErr } = await supabase
      .from("classes")
      .insert(classInsertPayload)
      .select("id")
      .single();

    if (demoClassErr && isSchemaUpgradePending(demoClassErr)) {
      await supabase
        .from("classes")
        .insert({
          name: "IELTS Intensive (Demo)",
          description: "Sample 1-on-1 IELTS & Academic English track",
        });
    }

    if (demoClass) {
      await supabase
        .from("class_members")
        .upsert(
          { class_id: demoClass.id, student_id: studentRow.id },
          { onConflict: "class_id,student_id" }
        );
    }

    const q1 = "demo-lex-1";
    const q2 = "demo-lex-2";
    const q3 = "demo-wf-1";
    const q4 = "demo-ec-1";
    const q5 = "demo-rd-1";
    const q6 = "demo-wr-1";

    const session1Sections: ExamSection[] = [
      {
        id: "demo-sec-lex",
        category: "lexico",
        title: "Lexico-Grammar Focus",
        instructions: "Choose the best answer (A, B, C, or D).",
        layout: "single_column",
        questions: [
          {
            id: q1,
            number: "1",
            type: "mcq",
            prompt: "She ________ advantage of the quiet morning to revise her essay.",
            options: [
              { label: "A", text: "got" },
              { label: "B", text: "made" },
              { label: "C", text: "had" },
              { label: "D", text: "took" },
            ],
            correctAnswer: "D",
          },
          {
            id: q2,
            number: "2",
            type: "mcq",
            prompt: "________ the steady rise in living costs, consumers continue to invest in education.",
            options: [
              { label: "A", text: "Because of" },
              { label: "B", text: "Despite" },
              { label: "C", text: "Although" },
              { label: "D", text: "Whereas" },
            ],
            correctAnswer: "B",
          },
        ],
      },
      {
        id: "demo-sec-wf",
        category: "wordform",
        title: "Word Formation — Urban Mobility",
        instructions: "Write the correct form of the word in brackets.",
        layout: "split_screen",
        passage:
          "<p>Modern cities are redesigning public transit to achieve greater (3) ____________ (SUSTAIN) over the next decade. Planners hope electric buses will encourage residents to abandon private cars during peak commuting hours.</p>",
        questions: [
          {
            id: q3,
            number: "3",
            type: "fill_blank",
            prompt: "Blank (3) — Word form",
            rootWord: "SUSTAIN",
            correctAnswer: "sustainability",
          },
        ],
      },
      {
        id: "demo-sec-ec",
        category: "error_correction",
        title: "Error Correction — Digital Habits",
        instructions: "Identify and correct the 2 mistakes in the passage.",
        layout: "split_screen",
        passage:
          "<p>Although many teenagers spend hours scrolling online, research suggest that structured offline reading significantly improves long-term memory and reducing mental fatigue.</p>",
        questions: [
          {
            id: q4,
            number: "4",
            type: "error_correction",
            prompt: "Find the 2 mistakes and write the corrections.",
            errorCount: 2,
            expectedErrors: [
              { mistake: "suggest", correction: "suggests" },
              { mistake: "reducing", correction: "reduces" },
            ],
          },
        ],
      },
      {
        id: "demo-sec-rd",
        category: "reading",
        title: "Reading Comprehension — Micro-Habit Research",
        instructions: "Read the passage and answer the question.",
        layout: "split_screen",
        passage:
          "<p>Behavioral psychologists argue that dramatic New Year resolutions frequently fail because they rely on fleeting bursts of motivation. In contrast, micro-habits anchor a tiny, effortless action—such as reading two pages after breakfast—onto an existing daily routine. Over months, consistency compounds into durable academic and personal growth.</p>",
        questions: [
          {
            id: q5,
            number: "5",
            type: "mcq",
            prompt: "Why do micro-habits succeed more reliably than ambitious resolutions?",
            options: [
              { label: "A", text: "They require intense initial motivation." },
              { label: "B", text: "They attach small actions to established routines." },
              { label: "C", text: "They replace morning meals with study sessions." },
              { label: "D", text: "They eliminate the need for consistency." },
            ],
            correctAnswer: "B",
          },
        ],
      },
      {
        id: "demo-sec-wr",
        category: "paragraph_writing",
        title: "Paragraph Writing — Study Strategies",
        instructions: "Write a focused paragraph (100–150 words) explaining one habit that improves exam performance.",
        layout: "single_column",
        questions: [
          {
            id: q6,
            number: "6",
            type: "paragraph_writing",
            prompt: "Explain one daily study habit that helps students prepare effectively for English exams.",
            minWords: 100,
            maxWords: 150,
            maxScore: 10,
          },
        ],
      },
    ];

    const session1Answers: AnswerMap = {
      [q1]: "B", // wrong — tutor corrected to D
      [q2]: "B",
      [q3]: "sustainable", // wrong — tutor corrected to sustainability
      [q4]: [
        { mistake: "suggest", correction: "suggests" },
        { mistake: "reducing", correction: "reduce" },
      ],
      [q5]: "B",
      [q6]: {
        text: "Reviewing mistakes in a dedicated notebook is one of the most effective habits for English exams. Instead of repeating new mock tests blindly, students should analyze why they missed each grammar or vocabulary item and write a short example sentence.",
      },
    };

    const session1Grading: GradingMap = {
      [q1]: {
        reviewed: true,
        manualOverride: false,
        tutorCorrection: "D",
        tutorComment: "Fixed collocation: take advantage of something.",
      },
      [q2]: { reviewed: true, manualOverride: true },
      [q3]: {
        reviewed: true,
        manualOverride: false,
        tutorCorrection: "sustainability",
        tutorComment: "We need an abstract noun after 'greater'.",
      },
      [q4]: {
        reviewed: true,
        errorPairDecisions: {
          0: { decision: "correct" },
          1: { decision: "wrong", tutorCorrection: "reducing → reduces" },
        },
        manualErrorCorrectCount: 1,
        tutorComment: "Check parallel verb agreement with 'improves'.",
      },
      [q5]: { reviewed: true, manualOverride: true },
      [q6]: {
        reviewed: true,
        writingScore: 8.5,
        writingMaxScore: 10,
        tutorComment: "Clear topic sentence and strong academic vocabulary!",
        inlineComments: [],
      },
    };

    const eval1 = evaluateSubmission(session1Sections, session1Answers, session1Grading);

    const { data: assign1 } = await supabase
      .from("assignments")
      .insert({
        title: "Session 01 — Academic Reading, Grammar & Writing",
        description: "Sample reviewed IELTS-style practice session with feedback and vocabulary.",
        mode: "homework",
        status: "published",
        show_results: true,
        allow_resubmit: true,
        strict_exam_mode: false,
        max_violations: 3,
        sections: session1Sections,
        created_by: tutorRow.id,
      })
      .select("id")
      .single();

    if (assign1) {
      await supabase.from("assignment_targets").insert({
        assignment_id: assign1.id,
        student_id: studentRow.id,
        class_id: null,
      });
      await supabase.from("submissions").insert({
        assignment_id: assign1.id,
        student_id: studentRow.id,
        attempt_number: 1,
        status: "submitted",
        answers: session1Answers,
        highlights: {},
        grading: eval1.grading,
        objective_correct: eval1.objectiveCorrect,
        objective_total: eval1.objectiveTotal,
        writing_score: eval1.writingScore,
        writing_max_score: eval1.writingMaxScore,
        violations: [],
        violation_count: 0,
        submitted_at: new Date(Date.now() - 2 * 86400 * 1000).toISOString(),
      });
    }

    // Second assignment (upcoming / in_progress)
    const sq1 = "demo-s2-q1";
    const sq2 = "demo-s2-q2";
    const session2Sections: ExamSection[] = [
      {
        id: "demo-sec-s2-gc",
        category: "guided_cloze",
        title: "Guided Cloze — Lifelong Learning",
        instructions: "Read the text and select the best word for each gap.",
        layout: "split_screen",
        passage:
          "<p>Experts note that curiosity plays a vital role in (1) ____________ our thinking throughout adulthood. Enrolling in short evening workshops also helps learners (2) ____________ confidence when speaking in public.</p>",
        questions: [
          {
            id: sq1,
            number: "1",
            type: "mcq",
            prompt: "Gap (1)",
            options: [
              { label: "A", text: "forming" },
              { label: "B", text: "shaping" },
              { label: "C", text: "moulding" },
              { label: "D", text: "leading" },
            ],
            correctAnswer: "B",
          },
          {
            id: sq2,
            number: "2",
            type: "mcq",
            prompt: "Gap (2)",
            options: [
              { label: "A", text: "boost" },
              { label: "B", text: "push" },
              { label: "C", text: "grow" },
              { label: "D", text: "lift" },
            ],
            correctAnswer: "A",
          },
        ],
      },
    ];

    const dueSoon = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
    const { data: assign2 } = await supabase
      .from("assignments")
      .insert({
        title: "Session 02 — Guided Cloze Practice",
        description: "Short split-screen homework ready to continue.",
        mode: "homework",
        status: "published",
        show_results: false,
        allow_resubmit: true,
        due_at: dueSoon,
        strict_exam_mode: false,
        max_violations: 3,
        sections: session2Sections,
        created_by: tutorRow.id,
      })
      .select("id")
      .single();

    if (assign2) {
      await supabase.from("assignment_targets").insert({
        assignment_id: assign2.id,
        student_id: studentRow.id,
        class_id: null,
      });
      await supabase.from("submissions").insert({
        assignment_id: assign2.id,
        student_id: studentRow.id,
        attempt_number: 1,
        status: "in_progress",
        answers: { [sq1]: "B" },
        highlights: {},
        grading: {},
        objective_correct: 0,
        objective_total: 2,
        writing_score: null,
        writing_max_score: 0,
        violations: [],
        violation_count: 0,
      });
    }

    // Seed optional tables gracefully (ignore if user hasn't run optional migrations)
    const today = getTodayVietnamDate();
    await supabase.from("teaching_sessions").insert([
      { student_id: studentRow.id, session_date: shiftDate(today, -12), assignment_id: assign1?.id ?? null, notes: "Baseline reading & writing assessment" },
      { student_id: studentRow.id, session_date: shiftDate(today, -8), assignment_id: assign1?.id ?? null, notes: "Collocations & word formation review" },
      { student_id: studentRow.id, session_date: shiftDate(today, -4), assignment_id: assign1?.id ?? null, notes: "Error correction & essay feedback" },
      { student_id: studentRow.id, session_date: today, assignment_id: assign2?.id ?? null, notes: "Guided cloze strategies" },
    ]).then(() => {}, () => {});

    await supabase.from("student_profiles").upsert({
      student_id: studentRow.id,
      schedule_note: "Mon & Thu · 19:30–21:00",
      tuition_rate: 300000,
      currency: "VND",
      private_notes: "Target: IELTS 7.5 overall. Strong reading comprehension; continue drilling collocations and parallel verb structures.",
    }, { onConflict: "student_id" }).then(() => {}, () => {});

    await supabase.from("vocabulary_items").insert([
      {
        student_id: studentRow.id,
        assignment_id: assign1?.id ?? null,
        word: "take advantage of",
        part_of_speech: "collocation",
        meaning: "tận dụng cơ hội / lợi thế",
        example: "She took advantage of the quiet morning to revise her essay.",
        notes: "Common exam trap: not 'make advantage of'.",
        mastered: false,
        created_by_role: "tutor",
      },
      {
        student_id: studentRow.id,
        assignment_id: assign1?.id ?? null,
        word: "sustainability",
        part_of_speech: "n.",
        meaning: "tính bền vững",
        example: "Cities are redesigning transit to achieve greater sustainability.",
        notes: "Word family: sustain (v) → sustainable (adj) → sustainability (n).",
        mastered: true,
        created_by_role: "tutor",
      },
      {
        student_id: studentRow.id,
        assignment_id: assign1?.id ?? null,
        word: "durable",
        part_of_speech: "adj.",
        meaning: "bền bỉ, lâu dài",
        example: "Consistency compounds into durable academic growth.",
        notes: "Synonym: lasting, long-term.",
        mastered: true,
        created_by_role: "student",
      },
      {
        student_id: studentRow.id,
        assignment_id: assign2?.id ?? null,
        word: "boost confidence",
        part_of_speech: "collocation",
        meaning: "tăng sự tự tin",
        example: "Evening workshops help learners boost confidence in public speaking.",
        notes: "",
        mastered: false,
        created_by_role: "tutor",
      },
    ]).then(() => {}, () => {});
  }

  const demoOrg =
    (await resolveUserActiveOrg(tutorRow.id, undefined, {
      role: "tutor",
      fullName: "LexisForge Demo Academy",
    }).catch(() => null)) ??
    (await createOrganizationForOwner(tutorRow.id, "LexisForge Demo Academy").catch(() => null));

  if (demoOrg) {
    await supabase
      .from("org_members")
      .upsert(
        { org_id: demoOrg.id, user_id: studentRow.id, org_role: "student" },
        { onConflict: "org_id,user_id" }
      )
      .then(() => {}, () => {});
  }

  return {
    tutor: {
      id: tutorRow.id,
      username: tutorRow.username,
      full_name: tutorRow.full_name,
      role: "tutor",
      ...(demoOrg
        ? { orgId: demoOrg.id, orgName: demoOrg.name, orgRole: "owner" as const }
        : {}),
    },
    student: {
      id: studentRow.id,
      username: studentRow.username,
      full_name: studentRow.full_name,
      role: "student",
      ...(demoOrg
        ? { orgId: demoOrg.id, orgName: demoOrg.name, orgRole: "student" as const }
        : {}),
    },
  };
}
