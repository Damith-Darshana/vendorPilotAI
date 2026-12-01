
from supabase import create_client
from src.config import settings

supabase = create_client(
    settings.SUPABASE_URL,
    settings.SUPABASE_SERVICE_ROLE_KEY
)


def upload_pdf(storage_path: str, content: bytes):
    return (
        supabase.storage
        .from_(settings.SUPABASE_BUCKET)
        .upload(
            storage_path,
            content,
            {
                "content-type": "application/pdf",
                "upsert": "false"
            }
        )
    )


def download_pdf(storage_path: str) -> bytes:
    return (
        supabase.storage
        .from_(settings.SUPABASE_BUCKET)
        .download(storage_path)
    )
