import re
from app.models import AudioAlignment, AudioSyncQuestion, TranscriptSegment

STOPWORDS = {
    "the", "and", "for", "with", "that", "this", "from", "are", "was", "were",
    "have", "has", "had", "not", "but", "about", "what", "which", "when", "where",
    "into", "your", "their", "they", "will", "would", "can", "could", "blank",
}
WORD_RE = re.compile(r"[a-z0-9]+")


def _content_tokens(text: str) -> set[str]:
    return {t for t in WORD_RE.findall(text.lower()) if len(t) > 2 and t not in STOPWORDS}


def parse_timestamped_transcript(raw_text: str) -> list[TranscriptSegment]:
    """Parses lines like '[01:25] The train leaves at nine thirty.' into segments."""
    segments: list[TranscriptSegment] = []
    ts_re = re.compile(r"^\[?(\d{1,2}):(\d{2})(?::(\d{2}))?\]?\s*[-–:]?\s*(.+)$")
    for line in raw_text.splitlines():
        ln = line.strip()
        if not ln:
            continue
        m = ts_re.match(ln)
        if m:
            if m.group(3):
                sec = int(m.group(1)) * 3600 + int(m.group(2)) * 60 + int(m.group(3))
            else:
                sec = int(m.group(1)) * 60 + int(m.group(2))
            segments.append(TranscriptSegment(start_sec=float(sec), text=m.group(4).strip()))
    return segments


def align_questions_to_transcript(
    segments: list[TranscriptSegment],
    questions: list[AudioSyncQuestion],
) -> list[AudioAlignment]:
    if not segments:
        return [
            AudioAlignment(
                question_id=q.id,
                number=q.number,
                timestamp_sec=0.0,
                confidence=0.0,
                matched_quote="",
            )
            for q in questions
        ]

    alignments: list[AudioAlignment] = []
    seg_tokens = [_content_tokens(s.text) for s in segments]

    for q in questions:
        key_tokens = _content_tokens(q.correct_answer)
        prompt_tokens = _content_tokens(q.prompt)
        best_idx = 0
        best_score = -1.0

        for idx, st in enumerate(seg_tokens):
            if not st:
                continue
            key_hits = len(key_tokens & st)
            prompt_hits = len(prompt_tokens & st)
            # Answer-key overlap weighs 3x higher than general prompt overlap
            score = key_hits * 3.0 + prompt_hits * 1.0
            if score > best_score:
                best_score = score
                best_idx = idx

        denom = max(1.0, len(key_tokens) * 3.0 + min(4, len(prompt_tokens)))
        confidence = round(min(1.0, max(0.0, best_score / denom)), 3)
        seg = segments[best_idx]
        alignments.append(
            AudioAlignment(
                question_id=q.id,
                number=q.number,
                timestamp_sec=seg.start_sec,
                confidence=confidence,
                matched_quote=seg.text[:180],
            )
        )

    return alignments
