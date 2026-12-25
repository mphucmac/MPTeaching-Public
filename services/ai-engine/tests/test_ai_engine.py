from fastapi.testclient import TestClient
from app.main import app
from app.services.embeddings import DIMENSIONS, cosine_similarity, embed_text_offline_768
from evals.run_evals import run_all_evals
import asyncio

client = TestClient(app)


def test_health_endpoint():
    resp = client.get("/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "ok"
    assert body["service"] == "lexisforge-ai-engine"


def test_parse_document_endpoint_enforces_split_screen_and_clean_mcq():
    raw = (
        "Listening Part 1 - Note Completion\n"
        "1. The train leaves at (1) _____\n"
        "2. She chose the option A. redB. blueC. greenD. yellow"
    )
    resp = client.post("/v1/parse-document", json={"text": raw})
    assert resp.status_code == 200
    data = resp.json()
    assert len(data["sections"]) == 1
    sec = data["sections"][0]
    assert sec["category"] == "listening_p1"
    assert sec["layout"] == "split_screen"
    mcq = [q for q in sec["questions"] if q["type"] == "mcq"][0]
    assert [o["label"] for o in mcq["options"]] == ["A", "B", "C", "D"]


def test_grade_writing_endpoint_scores_and_locates_offsets():
    essay = (
        "Homework is very big problem for peoples. "
        "Because students make homework all night therefore they feel exhausted."
    )
    resp = client.post(
        "/v1/grade-writing",
        json={"prompt": "Discuss homework drawbacks.", "essay": essay, "max_score": 10},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert 0 <= data["overall_score"] <= 10
    assert 2 <= data["ielts_band"] <= 9
    assert len(data["inline_suggestions"]) >= 2
    for sug in data["inline_suggestions"]:
        assert sug["start_offset"] is not None
        assert sug["end_offset"] is not None
        assert essay[sug["start_offset"]:sug["end_offset"]].lower() == sug["quoted_text"].lower()


def test_embed_and_dedup_endpoints():
    e1 = client.post("/v1/embed", json={"text": "urban public transport reduces traffic"})
    assert e1.status_code == 200
    assert e1.json()["dimensions"] == DIMENSIONS

    v1 = embed_text_offline_768("grand union canal coal transport public finance")
    v2 = embed_text_offline_768("grand union canal transport coal scarce public finance")
    v3 = embed_text_offline_768("tropical coral reef marine ecosystem warming oceans")
    assert cosine_similarity(v1, v2) > cosine_similarity(v1, v3)

    dedup = client.post(
        "/v1/dedup-check",
        json={
            "text": "British canals transported coal despite scarce public finance.",
            "candidates": [
                {
                    "id": "c1",
                    "title": "Canal History",
                    "text": "British canals transported coal despite limited public finance.",
                },
                {
                    "id": "c2",
                    "title": "Coral Reefs",
                    "text": "Tropical coral reefs face bleaching from ocean warming.",
                },
            ],
            "threshold": 0.4,
        },
    )
    assert dedup.status_code == 200
    matches = dedup.json()["matches"]
    assert len(matches) >= 1
    assert matches[0]["id"] == "c1"


def test_sync_audio_endpoint():
    resp = client.post(
        "/v1/sync-audio",
        json={
            "transcript_text": "[00:10] Intro talk.\n[00:45] The shape resembles a cigar.\n[01:20] The top has a clubroom.",
            "questions": [
                {"id": "q32", "number": "32", "prompt": "Shape like a", "correct_answer": "cigar"},
                {"id": "q39", "number": "39", "prompt": "Room at top", "correct_answer": "clubroom"},
            ],
        },
    )
    assert resp.status_code == 200
    alignments = resp.json()["alignments"]
    assert alignments[0]["timestamp_sec"] == 45.0
    assert alignments[1]["timestamp_sec"] == 80.0


def test_golden_eval_benchmarks():
    report = asyncio.run(run_all_evals())
    assert report["mcq_split_accuracy"] == 1.0
    assert report["layout_compliance"] == 1.0
    assert report["writing_rubric_ordering_accuracy"] == 1.0
    assert report["semantic_dedup_separation_accuracy"] == 1.0
    assert report["audio_alignment_mae_sec"] == 0.0
