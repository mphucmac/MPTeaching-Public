import json
import re
import uuid
from typing import Any
from app.config import get_settings

GLUED_MARKER_RE = re.compile(r"([A-D])\.\s+")


def split_glued_mcq_options(options: list[dict[str, str]]) -> list[dict[str, str]]:
    """Splits tab-collapsed MCQ options like 'of whose wereB. of which have been'."""
    if not options:
        return options

    out: list[dict[str, str]] = []
    for opt in options:
        raw = (opt.get("text") or "").strip()
        label = (opt.get("label") or "").strip()
        if not raw:
            out.append({"label": label, "text": ""})
            continue

        matches: list[tuple[str, int, int]] = []
        for m in GLUED_MARKER_RE.finditer(raw):
            idx = m.start()
            # Guard dotted acronyms like U.S.A.
            if idx >= 2 and raw[idx - 1] == "." and raw[idx - 2].isupper():
                continue
            cand = m.group(1)
            if matches:
                if ord(cand) != ord(matches[-1][0]) + 1:
                    continue
            else:
                if not label:
                    continue
                if ord(cand) != ord(label[0]) + 1:
                    continue
            matches.append((cand, idx, m.end()))

        if not matches:
            out.append({"label": label, "text": raw})
            continue

        first_text = raw[: matches[0][1]].strip()
        out.append({"label": label, "text": first_text})
        for i, (m_label, _m_start, m_end) in enumerate(matches):
            end = matches[i + 1][1] if i + 1 < len(matches) else len(raw)
            out.append({"label": m_label, "text": raw[m_end:end].strip()})

    return out


def normalize_parsed_sections(sections: list[dict[str, Any]]) -> list[dict[str, Any]]:
    normalized: list[dict[str, Any]] = []
    for s in sections:
        category = str(s.get("category") or "lexico")
        has_passage = bool(str(s.get("passage") or "").strip())
        layout = s.get("layout") or "single_column"
        if category == "listening_p1" or (
            has_passage
            and category
            in {"reading", "guided_cloze", "open_cloze", "error_correction", "wordform"}
        ):
            layout = "split_screen"

        questions: list[dict[str, Any]] = []
        for idx, q in enumerate(s.get("questions") or []):
            q_copy = dict(q)
            q_copy.setdefault("id", str(uuid.uuid4()))
            q_copy.setdefault("number", str(idx + 1))
            if q_copy.get("type") == "mcq" and isinstance(q_copy.get("options"), list):
                q_copy["options"] = split_glued_mcq_options(q_copy["options"])
            questions.append(q_copy)

        normalized.append(
            {
                "id": str(s.get("id") or uuid.uuid4()),
                "category": category,
                "title": str(s.get("title") or "Untitled Section"),
                "instructions": str(s.get("instructions") or ""),
                "layout": layout,
                **({"passage": s["passage"]} if has_passage else {}),
                "questions": questions,
            }
        )
    return normalized


def parse_document_offline(text: str) -> list[dict[str, Any]]:
    """Deterministic parser fallback for offline unit tests and CI environments."""
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    category = "listening_p1" if re.search(r"listening\s*part\s*1|note\s*completion", text, re.I) else "lexico"
    title = lines[0][:80] if lines else "Parsed Exercise"
    questions: list[dict[str, Any]] = []

    q_re = re.compile(r"^(\d+)[.)]\s*(.+)$")
    for line in lines:
        m = q_re.match(line)
        if not m:
            continue
        q_num, rest = m.group(1), m.group(2)
        if "A." in rest and "B." in rest:
            parts = re.split(r"(?=\bA\.\s+)", rest, maxsplit=1)
            prompt = parts[0].strip()
            opts = split_glued_mcq_options([{"label": "A", "text": parts[1].replace("A. ", "", 1).strip()}])
            questions.append(
                {
                    "id": str(uuid.uuid4()),
                    "number": q_num,
                    "type": "mcq",
                    "prompt": prompt,
                    "options": opts,
                }
            )
        else:
            questions.append(
                {
                    "id": str(uuid.uuid4()),
                    "number": q_num,
                    "type": "fill_blank",
                    "prompt": rest,
                }
            )

    if not questions and lines:
        questions.append(
            {
                "id": str(uuid.uuid4()),
                "number": "1",
                "type": "paragraph_writing",
                "prompt": lines[0],
            }
        )

    return normalize_parsed_sections(
        [
            {
                "id": str(uuid.uuid4()),
                "category": category,
                "title": title,
                "instructions": "Extracted section",
                "layout": "split_screen" if category == "listening_p1" else "single_column",
                "passage": f"<p>{text[:600]}</p>" if category == "listening_p1" else None,
                "questions": questions,
            }
        ]
    )


async def parse_document_text(text: str) -> tuple[str, list[dict[str, Any]]]:
    settings = get_settings()
    if not settings.gemini_api_key:
        return "offline_fallback", parse_document_offline(text)

    try:
        from google import genai

        client = genai.Client(api_key=settings.gemini_api_key)
        prompt = (
            "Parse this English exam text into JSON with shape "
            '{"sections":[{"category":"lexico|wordform|listening_p1|listening_p2|listening_p3|reading|guided_cloze|open_cloze|error_correction|sentence_transformation|paragraph_writing",'
            '"title":"...","instructions":"...","layout":"single_column|split_screen","passage":"optional html","questions":[{"number":"1","type":"mcq|fill_blank|tfng|error_correction|paragraph_writing","prompt":"...","options":[{"label":"A","text":"..."}],"correctAnswer":"..."}]}]}. '
            "Rules: Always use layout=split_screen for listening_p1 and passage-based sections. Separate every MCQ option cleanly. Return JSON only.\n\n"
            + text[:24000]
        )
        resp = client.models.generate_content(
            model=settings.gemini_model,
            contents=prompt,
            config={"response_mime_type": "application/json"},
        )
        raw = (resp.text or "{}").strip()
        data = json.loads(raw)
        sections = normalize_parsed_sections(data.get("sections") or [])
        if sections:
            return "gemini", sections
    except Exception:
        pass

    return "offline_fallback", parse_document_offline(text)
