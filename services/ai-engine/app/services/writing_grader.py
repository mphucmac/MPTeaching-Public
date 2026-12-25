import json
import re
from app.config import get_settings
from app.models import InlineSuggestion, RubricScores, WritingRubricResponse

CONNECTORS = {
    "however", "moreover", "furthermore", "consequently", "therefore",
    "nevertheless", "although", "whereas", "while", "additionally",
    "for instance", "for example", "in contrast", "on the other hand",
    "as a result", "ultimately", "specifically", "meanwhile",
}

COMMON_ERRORS = [
    (r"\bmore\s+better\b", "better", "Double comparative; use 'better' alone.", "grammar"),
    (r"\bpeoples\b", "people", "'People' is already plural.", "grammar"),
    (r"\binformations\b", "information", "'Information' is uncountable.", "grammar"),
    (r"\bmake\s+homework\b", "do / assign homework", "Unnatural collocation with 'homework'.", "vocabulary"),
    (r"\bbecause\b[^.]{0,40}\btherefore\b", "remove 'therefore'", "Redundant double cause-effect connector.", "coherence"),
    (r"\bvery\s+big\b", "substantial / significant", "Upgrade basic modifier to academic register.", "vocabulary"),
    (r"\bvery\s+good\b", "compelling / effective", "Use a more precise C1 adjective.", "vocabulary"),
    (r"\bvery\s+bad\b", "detrimental / severe", "Use a more academic adjective.", "vocabulary"),
    (r"\ba\s+lot\s+of\b", "numerous / considerable", "Prefer formal quantifiers in academic essays.", "vocabulary"),
]


def _band_to_cefr(band: float) -> str:
    if band >= 8.5:
        return "C2"
    if band >= 7.0:
        return "C1"
    if band >= 5.5:
        return "B2"
    if band >= 4.0:
        return "B1"
    return "A2"


def locate_inline_offsets(essay: str, suggestions: list[InlineSuggestion]) -> list[InlineSuggestion]:
    """Maps quoted_text substrings to exact character offsets for WritingInlineGrader."""
    lower_essay = essay.lower()
    out: list[InlineSuggestion] = []
    for sug in suggestions:
        q = (sug.quoted_text or "").strip()
        start = essay.find(q) if q else -1
        if start == -1 and q:
            start = lower_essay.find(q.lower())
        if start >= 0:
            out.append(
                sug.model_copy(
                    update={"start_offset": start, "end_offset": start + len(q)}
                )
            )
        else:
            out.append(sug)
    return out


def grade_essay_offline(prompt: str, essay: str, max_score: float = 10.0) -> WritingRubricResponse:
    words = re.findall(r"[A-Za-z0-9'-]+", essay)
    word_count = len(words)
    unique_words = {w.lower() for w in words}
    ttr = len(unique_words) / max(1, word_count)
    avg_word_len = sum(len(w) for w in words) / max(1, word_count)

    sentences = [s.strip() for s in re.split(r"[.!?]+", essay) if s.strip()]
    avg_sent_len = word_count / max(1, len(sentences))

    lower = essay.lower()
    connector_hits = sum(1 for c in CONNECTORS if c in lower)

    suggestions: list[InlineSuggestion] = []
    error_hits = 0
    for pattern, repl, reason, cat in COMMON_ERRORS:
        m = re.search(pattern, essay, flags=re.IGNORECASE)
        if m:
            error_hits += 1
            suggestions.append(
                InlineSuggestion(
                    quoted_text=m.group(0),
                    suggestion=repl,
                    reason=reason,
                    category=cat,  # type: ignore[arg-type]
                )
            )

    suggestions = locate_inline_offsets(essay, suggestions)

    # Heuristic scoring (0..9 IELTS bands)
    task = 4.0 + min(3.5, word_count / 55.0) + (1.0 if len(sentences) >= 5 else 0.0)
    coherence = 4.0 + min(3.5, connector_hits * 0.85) + (1.0 if 12 <= avg_sent_len <= 28 else 0.3)
    lexical = 3.5 + min(3.0, (avg_word_len - 3.5) * 1.4) + min(2.0, ttr * 2.3) - error_hits * 0.25
    grammar = 5.5 + (1.5 if 12 <= avg_sent_len <= 28 else 0.0) + (1.0 if word_count >= 120 else 0.0) - error_hits * 0.65

    def _clamp_band(x: float) -> float:
        return round(max(2.0, min(9.0, x)) * 2) / 2

    criteria = RubricScores(
        task_response=_clamp_band(task),
        coherence_cohesion=_clamp_band(coherence),
        lexical_resource=_clamp_band(lexical),
        grammatical_accuracy=_clamp_band(grammar),
    )

    ielts_band = round(
        (
            criteria.task_response
            + criteria.coherence_cohesion
            + criteria.lexical_resource
            + criteria.grammatical_accuracy
        )
        / 4.0
        * 2
    ) / 2
    overall_score = round((ielts_band / 9.0) * max_score * 2) / 2
    cefr = _band_to_cefr(ielts_band)

    summary = (
        f"Estimated {cefr} (IELTS ~{ielts_band:.1f}) across {word_count} words and {len(sentences)} sentence(s). "
        f"Detected {connector_hits} cohesive device(s) and {error_hits} common language issue(s)."
    )
    improved = (
        "To elevate this response to a C1+ register, anchor each body argument with a clear topic sentence, "
        "integrate precise academic collocations, and vary complex clause structures while maintaining concise cohesion."
    )

    return WritingRubricResponse(
        engine="offline_fallback",
        overall_score=overall_score,
        max_score=max_score,
        ielts_band=ielts_band,
        cefr_band=cefr,
        criteria=criteria,
        summary=summary,
        inline_suggestions=suggestions,
        improved_rewrite=improved,
    )


async def grade_essay(prompt: str, essay: str, max_score: float = 10.0) -> WritingRubricResponse:
    settings = get_settings()
    if not settings.gemini_api_key:
        return grade_essay_offline(prompt, essay, max_score)

    try:
        from google import genai

        client = genai.Client(api_key=settings.gemini_api_key)
        instruction = (
            "You are an IELTS & C1/C2 academic writing examiner. Score the student essay strictly and return JSON ONLY with keys: "
            '{"criteria":{"task_response":0-9,"coherence_cohesion":0-9,"lexical_resource":0-9,"grammatical_accuracy":0-9},'
            '"ielts_band":0-9,"cefr_band":"B1|B2|C1|C2","summary":"...","inline_suggestions":[{"quoted_text":"exact substring from essay","suggestion":"...","reason":"...","category":"grammar|vocabulary|coherence|task"}],"improved_rewrite":"..."}\n\n'
            f"Prompt:\n{prompt}\n\nStudent Essay:\n{essay}"
        )
        resp = client.models.generate_content(
            model=settings.gemini_model,
            contents=instruction,
            config={"response_mime_type": "application/json"},
        )
        data = json.loads((resp.text or "{}").strip())
        crit = RubricScores(**data["criteria"])
        ielts_band = float(data.get("ielts_band") or (
            crit.task_response + crit.coherence_cohesion + crit.lexical_resource + crit.grammatical_accuracy
        ) / 4.0)
        suggestions = [InlineSuggestion(**s) for s in (data.get("inline_suggestions") or [])]
        suggestions = locate_inline_offsets(essay, suggestions)
        return WritingRubricResponse(
            engine="gemini",
            overall_score=round((ielts_band / 9.0) * max_score * 2) / 2,
            max_score=max_score,
            ielts_band=round(ielts_band * 2) / 2,
            cefr_band=str(data.get("cefr_band") or _band_to_cefr(ielts_band)),
            criteria=crit,
            summary=str(data.get("summary") or ""),
            inline_suggestions=suggestions,
            improved_rewrite=str(data.get("improved_rewrite") or ""),
        )
    except Exception:
        return grade_essay_offline(prompt, essay, max_score)
