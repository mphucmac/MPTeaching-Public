"""Reproducible LLM & AI Engine Evaluation Suite for LexisForge v2.0."""

import asyncio
import json
from pathlib import Path
from app.models import AudioSyncQuestion, DedupCandidate
from app.services.audio_sync import align_questions_to_transcript, parse_timestamped_transcript
from app.services.embeddings import cosine_similarity, embed_text_768
from app.services.parser import normalize_parsed_sections, split_glued_mcq_options
from app.services.writing_grader import grade_essay_offline

EVAL_DIR = Path(__file__).resolve().parent


async def run_all_evals() -> dict:
    cases = json.loads((EVAL_DIR / "golden_cases.json").read_text(encoding="utf-8"))

    # 1. Glued MCQ recovery accuracy
    mcq_ok = 0
    for c in cases["mcq_split_cases"]:
        res = split_glued_mcq_options(c["input"])
        if len(res) == c["expected_count"] and [r["label"] for r in res] == c["expected_labels"]:
            mcq_ok += 1
    mcq_acc = mcq_ok / max(1, len(cases["mcq_split_cases"]))

    # 2. Listening P1 split_screen layout compliance
    layout_res = normalize_parsed_sections(
        [{"category": "listening_p1", "title": "P1 Test", "layout": "single_column", "questions": []}]
    )
    layout_ok = 1.0 if layout_res[0]["layout"] == "split_screen" else 0.0

    # 3. Writing rubric ordering accuracy (strong > weak + detects errors in weak)
    wr_ok = 0
    for c in cases["writing_pair_cases"]:
        weak = grade_essay_offline(c["prompt"], c["weak_essay"], max_score=10.0)
        strong = grade_essay_offline(c["prompt"], c["strong_essay"], max_score=10.0)
        if strong.ielts_band > weak.ielts_band and len(weak.inline_suggestions) >= 2:
            wr_ok += 1
    wr_acc = wr_ok / max(1, len(cases["writing_pair_cases"]))

    # 4. Semantic dedup separation (dup sim > unrelated sim by clear margin)
    dedup_ok = 0
    dup_sims = []
    unrel_sims = []
    for c in cases["dedup_cases"]:
        _, qv = await embed_text_768(c["query"])
        _, dv = await embed_text_768(c["duplicate"]["text"])
        _, uv = await embed_text_768(c["unrelated"]["text"])
        ds = cosine_similarity(qv, dv)
        us = cosine_similarity(qv, uv)
        dup_sims.append(round(ds, 4))
        unrel_sims.append(round(us, 4))
        if ds > us + 0.25:
            dedup_ok += 1
    dedup_acc = dedup_ok / max(1, len(cases["dedup_cases"]))

    # 5. Audio transcript timestamp alignment MAE (seconds)
    errors_sec = []
    for c in cases["audio_sync_cases"]:
        segs = parse_timestamped_transcript(c["transcript"])
        qs = [AudioSyncQuestion(id=q["id"], number=q["number"], prompt=q["prompt"], correct_answer=q["correct_answer"]) for q in c["questions"]]
        aligned = align_questions_to_transcript(segs, qs)
        for q, al in zip(c["questions"], aligned):
            errors_sec.append(abs(al.timestamp_sec - q["expected_sec"]))
    mae_sec = sum(errors_sec) / max(1, len(errors_sec))

    report = {
        "mcq_split_accuracy": round(mcq_acc, 4),
        "layout_compliance": round(layout_ok, 4),
        "writing_rubric_ordering_accuracy": round(wr_acc, 4),
        "semantic_dedup_separation_accuracy": round(dedup_acc, 4),
        "semantic_dedup_avg_dup_sim": round(sum(dup_sims) / max(1, len(dup_sims)), 4),
        "semantic_dedup_avg_unrelated_sim": round(sum(unrel_sims) / max(1, len(unrel_sims)), 4),
        "audio_alignment_mae_sec": round(mae_sec, 4),
    }
    return report


def main() -> None:
    report = asyncio.run(run_all_evals())
    print("=== LexisForge AI Engine Golden Eval Report ===")
    print(json.dumps(report, indent=2))
    assert report["mcq_split_accuracy"] == 1.0, "MCQ split eval below 100%"
    assert report["layout_compliance"] == 1.0, "Layout compliance below 100%"
    assert report["writing_rubric_ordering_accuracy"] == 1.0, "Writing ordering eval failed"
    assert report["semantic_dedup_separation_accuracy"] == 1.0, "Dedup separation eval failed"
    assert report["audio_alignment_mae_sec"] <= 5.0, "Audio alignment MAE > 5s"
    print("ALL GOLDEN EVAL BENCHMARKS PASSED!")


if __name__ == "__main__":
    main()
