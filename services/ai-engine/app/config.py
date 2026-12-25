import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Settings:
    gemini_api_key: str
    ai_engine_secret: str
    supabase_url: str
    supabase_service_role_key: str
    gemini_model: str
    embedding_model: str


def get_settings() -> Settings:
    return Settings(
        gemini_api_key=os.getenv("GEMINI_API_KEY", "").strip(),
        ai_engine_secret=os.getenv("AI_ENGINE_SECRET", "").strip(),
        supabase_url=os.getenv("NEXT_PUBLIC_SUPABASE_URL") or os.getenv("SUPABASE_URL", "").strip(),
        supabase_service_role_key=os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip(),
        gemini_model=os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip(),
        embedding_model=os.getenv("EMBEDDING_MODEL", "gemini-embedding-001").strip(),
    )
