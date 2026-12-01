
import os
from dotenv import load_dotenv

load_dotenv()


def get_required_env(name: str) -> str:
    value = os.getenv(name)

    if not value:
        raise ValueError(
            f"Missing required environment variable: {name}"
        )

    return value


class Settings:

    GOOGLE_API_KEY = get_required_env("GOOGLE_API_KEY")

    GROQ_API_KEY = get_required_env("GROQ_API_KEY")

    DATABASE_URL = get_required_env("DATABASE_URL")

    SUPABASE_URL = get_required_env("SUPABASE_URL")

    SUPABASE_SERVICE_ROLE_KEY = get_required_env(
        "SUPABASE_SERVICE_ROLE_KEY"
    )

    SUPABASE_BUCKET = os.getenv(
        "SUPABASE_BUCKET",
        "vendorpilot-documents"
    )

    CORS_ORIGINS = os.getenv(
        "CORS_ORIGINS",
        "http://localhost:3000"
    )


settings = Settings()
