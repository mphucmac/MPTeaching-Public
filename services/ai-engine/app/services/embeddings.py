import hashlib
import math
import re
from app.config import get_settings
from app.models import DedupCandidate, DedupMatch

DIMENSIONS = 768
TOKEN_RE = re.compile(r"[a-z0-9]+")


def _l2_normalize(vec: list[float]) -> list[float]:
    norm = math.sqrt(sum(v * v for v in vec))
    if norm <= 1e-12:
        return vec
    return [round(v / norm, 6) for v in vec]


def embed_text_offline_768(text: str) -> list[float]:
    """Deterministic 768-dim L2-normalized hashed BoW + bigram embedding fallback."""
    vec = [0.0] * DIMENSIONS
    tokens = TOKEN_RE.findall(text.lower())
    if not tokens:
        return vec

    features: list[tuple[str, float]] = []
    for tok in tokens:
        if len(tok) <= 2:
            continue
        features.append((tok, 1.0))
        if len(tok) >= 5:
            features.append((tok[:4], 0.45))  # light prefix stemming for paraphrases
    for i in range(len(tokens) - 1):
        features.append((f"{tokens[i]}_{tokens[i+1]}", 0.7))

    for feat, weight in features:
        digest = hashlib.blake2b(feat.encode("utf-8"), digest_size=8).digest()
        idx = int.from_bytes(digest[:4], "big") % DIMENSIONS
        sign = 1.0 if (digest[4] & 1) == 0 else -1.0
        vec[idx] += sign * weight

    return _l2_normalize(vec)


async def embed_text_768(text: str) -> tuple[str, list[float]]:
    settings = get_settings()
    if settings.gemini_api_key:
        try:
            from google import genai

            client = genai.Client(api_key=settings.gemini_api_key)
            resp = client.models.embed_content(
                model=settings.embedding_model,
                contents=text[:8000],
                config={"output_dimensionality": DIMENSIONS},
            )
            values = list(resp.embeddings[0].values)
            if len(values) == DIMENSIONS:
                return "gemini", _l2_normalize(values)
        except Exception:
            pass

    return "offline_hash", embed_text_offline_768(text)


def cosine_similarity(a: list[float], b: list[float]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    if na <= 1e-12 or nb <= 1e-12:
        return 0.0
    return max(-1.0, min(1.0, dot / (na * nb)))


async def find_semantic_duplicates(
    query_text: str,
    candidates: list[DedupCandidate],
    threshold: float = 0.75,
    top_k: int = 5,
) -> tuple[str, list[DedupMatch]]:
    engine, q_vec = await embed_text_768(query_text)
    matches: list[DedupMatch] = []
    for cand in candidates:
        _, c_vec = await embed_text_768(f"{cand.title} {cand.text}")
        sim = cosine_similarity(q_vec, c_vec)
        if sim >= threshold:
            matches.append(
                DedupMatch(
                    id=cand.id,
                    title=cand.title,
                    category=cand.category,
                    similarity=round(sim, 4),
                )
            )
    matches.sort(key=lambda m: m.similarity, reverse=True)
    return engine, matches[:top_k]
