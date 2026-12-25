from fastapi import FastAPI, Header, HTTPException
from app.config import get_settings
from app.models import (
    AudioSyncRequest,
    AudioSyncResponse,
    DedupCheckRequest,
    DedupCheckResponse,
    EmbedRequest,
    EmbedResponse,
    GradeWritingRequest,
    ParseDocumentRequest,
    ParseDocumentResponse,
    WritingRubricResponse,
)
from app.services.audio_sync import align_questions_to_transcript, parse_timestamped_transcript
from app.services.embeddings import embed_text_768, find_semantic_duplicates
from app.services.parser import parse_document_text
from app.services.writing_grader import grade_essay

app = FastAPI(
    title="LexisForge AI Engine",
    version="2.0.0",
    description="Async exam parser, IELTS writing rubric grader, 768-dim semantic deduplication & audio transcript sync service.",
)


def _verify_secret(x_ai_engine_secret: str | None) -> None:
    expected = get_settings().ai_engine_secret
    if expected and x_ai_engine_secret != expected:
        raise HTTPException(status_code=401, detail="Invalid X-AI-Engine-Secret header.")


@app.get("/health")
async def health() -> dict[str, str]:
    settings = get_settings()
    return {
        "status": "ok",
        "service": "lexisforge-ai-engine",
        "version": "2.0.0",
        "gemini": "configured" if settings.gemini_api_key else "offline_fallback",
    }


@app.post("/v1/parse-document", response_model=ParseDocumentResponse)
async def parse_document_endpoint(
    payload: ParseDocumentRequest,
    x_ai_engine_secret: str | None = Header(default=None),
) -> ParseDocumentResponse:
    _verify_secret(x_ai_engine_secret)
    engine, sections = await parse_document_text(payload.text)
    return ParseDocumentResponse(engine=engine, sections=sections)  # type: ignore[arg-type]


@app.post("/v1/grade-writing", response_model=WritingRubricResponse)
async def grade_writing_endpoint(
    payload: GradeWritingRequest,
    x_ai_engine_secret: str | None = Header(default=None),
) -> WritingRubricResponse:
    _verify_secret(x_ai_engine_secret)
    return await grade_essay(payload.prompt, payload.essay, payload.max_score)


@app.post("/v1/embed", response_model=EmbedResponse)
async def embed_endpoint(
    payload: EmbedRequest,
    x_ai_engine_secret: str | None = Header(default=None),
) -> EmbedResponse:
    _verify_secret(x_ai_engine_secret)
    engine, vec = await embed_text_768(payload.text)
    return EmbedResponse(engine=engine, dimensions=len(vec), embedding=vec)  # type: ignore[arg-type]


@app.post("/v1/dedup-check", response_model=DedupCheckResponse)
async def dedup_check_endpoint(
    payload: DedupCheckRequest,
    x_ai_engine_secret: str | None = Header(default=None),
) -> DedupCheckResponse:
    _verify_secret(x_ai_engine_secret)
    engine, matches = await find_semantic_duplicates(
        payload.text,
        payload.candidates,
        threshold=payload.threshold,
        top_k=payload.top_k,
    )
    return DedupCheckResponse(
        engine=engine,  # type: ignore[arg-type]
        matches=matches,
        has_duplicate=len(matches) > 0,
    )


@app.post("/v1/sync-audio", response_model=AudioSyncResponse)
async def sync_audio_endpoint(
    payload: AudioSyncRequest,
    x_ai_engine_secret: str | None = Header(default=None),
) -> AudioSyncResponse:
    _verify_secret(x_ai_engine_secret)
    segments = list(payload.segments)
    if not segments and payload.transcript_text:
        segments = parse_timestamped_transcript(payload.transcript_text)
    if not segments:
        return AudioSyncResponse(
            engine="heuristic_empty",
            alignments=align_questions_to_transcript([], payload.questions),
        )
    return AudioSyncResponse(
        engine="transcript_aligner",
        alignments=align_questions_to_transcript(segments, payload.questions),
    )
