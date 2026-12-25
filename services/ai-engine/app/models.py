from typing import Any, Literal, Optional
from pydantic import BaseModel, Field


class OptionItem(BaseModel):
    label: str
    text: str


class ParsedQuestion(BaseModel):
    id: str
    number: str
    type: str
    prompt: str = ""
    options: Optional[list[OptionItem]] = None
    correctAnswer: Optional[str] = None
    explanation: Optional[str] = None


class ParsedSection(BaseModel):
    id: str
    category: str
    title: str
    instructions: str = ""
    layout: Literal["single_column", "split_screen"] = "single_column"
    passage: Optional[str] = None
    questions: list[dict[str, Any]] = Field(default_factory=list)


class ParseDocumentRequest(BaseModel):
    text: str = Field(..., min_length=1)
    filename: Optional[str] = None


class ParseDocumentResponse(BaseModel):
    engine: Literal["gemini", "offline_fallback"]
    sections: list[dict[str, Any]]


class InlineSuggestion(BaseModel):
    quoted_text: str
    suggestion: str
    reason: str
    category: Literal["grammar", "vocabulary", "coherence", "task"] = "grammar"
    start_offset: Optional[int] = None
    end_offset: Optional[int] = None


class GradeWritingRequest(BaseModel):
    prompt: str = ""
    essay: str = Field(..., min_length=1)
    max_score: float = Field(default=10.0, gt=0, le=100)


class RubricScores(BaseModel):
    task_response: float = Field(..., ge=0, le=9)
    coherence_cohesion: float = Field(..., ge=0, le=9)
    lexical_resource: float = Field(..., ge=0, le=9)
    grammatical_accuracy: float = Field(..., ge=0, le=9)


class WritingRubricResponse(BaseModel):
    engine: Literal["gemini", "offline_fallback"]
    overall_score: float
    max_score: float
    ielts_band: float
    cefr_band: str
    criteria: RubricScores
    summary: str
    inline_suggestions: list[InlineSuggestion] = Field(default_factory=list)
    improved_rewrite: str


class EmbedRequest(BaseModel):
    text: str = Field(..., min_length=1)


class EmbedResponse(BaseModel):
    engine: Literal["gemini", "offline_hash"]
    dimensions: int
    embedding: list[float]


class DedupCandidate(BaseModel):
    id: str
    title: str
    text: str
    category: Optional[str] = None


class DedupCheckRequest(BaseModel):
    text: str = Field(..., min_length=1)
    candidates: list[DedupCandidate] = Field(default_factory=list)
    threshold: float = Field(default=0.75, ge=0.0, le=1.0)
    top_k: int = Field(default=5, ge=1, le=20)


class DedupMatch(BaseModel):
    id: str
    title: str
    category: Optional[str] = None
    similarity: float


class DedupCheckResponse(BaseModel):
    engine: Literal["gemini", "offline_hash"]
    matches: list[DedupMatch]
    has_duplicate: bool


class TranscriptSegment(BaseModel):
    start_sec: float = Field(..., ge=0)
    end_sec: Optional[float] = None
    text: str


class AudioSyncQuestion(BaseModel):
    id: str
    number: str
    prompt: str = ""
    correct_answer: str = ""


class AudioSyncRequest(BaseModel):
    questions: list[AudioSyncQuestion]
    segments: list[TranscriptSegment] = Field(default_factory=list)
    transcript_text: Optional[str] = None


class AudioAlignment(BaseModel):
    question_id: str
    number: str
    timestamp_sec: float
    confidence: float
    matched_quote: str


class AudioSyncResponse(BaseModel):
    engine: Literal["transcript_aligner", "heuristic_empty"]
    alignments: list[AudioAlignment]
