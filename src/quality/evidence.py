
import re
from typing import Optional

import pymupdf

from src.schemas import ExtractedDocument


def normalize_text(value: Optional[str]) -> str:
    """Normalize text for conservative evidence comparison."""

    if value is None:
        return ""

    value = str(value).casefold()
    value = re.sub(r"\s+", " ", value)
    value = re.sub(r"[^\w\s]", "", value)

    return value.strip()


def get_pdf_pages(file_path: str) -> list[str]:
    """Extract text while preserving individual page boundaries."""

    pages = []

    with pymupdf.open(file_path) as pdf:
        for page in pdf:
            pages.append(page.get_text("text") or "")

    return pages


def verify_field_evidence(
    field_name: str,
    field_obj,
    pages: list[str],
) -> list[dict]:

    issues = []

    if field_obj is None:
        return issues

    value = field_obj.value

    if value is None or not str(value).strip():
        return issues

    evidence = field_obj.evidence

    if evidence is None:
        return [{
            "field_name": field_name,
            "rule_id": "MISSING_EVIDENCE",
            "message": (
                f"Extracted field '{field_name}' has no supporting evidence."
            )
        }]

    page_number = evidence.page_number
    snippet = evidence.text_snippet or ""

    if page_number < 1 or page_number > len(pages):
        return [{
            "field_name": field_name,
            "rule_id": "INVALID_EVIDENCE_PAGE",
            "message": (
                f"Evidence for '{field_name}' references an invalid page."
            )
        }]

    normalized_snippet = normalize_text(snippet)
    normalized_page = normalize_text(pages[page_number - 1])
    normalized_value = normalize_text(str(value))

    if not normalized_snippet:
        issues.append({
            "field_name": field_name,
            "rule_id": "EMPTY_EVIDENCE",
            "message": (
                f"Evidence snippet for '{field_name}' is empty."
            )
        })

        return issues

    if normalized_snippet not in normalized_page:
        issues.append({
            "field_name": field_name,
            "rule_id": "EVIDENCE_NOT_FOUND",
            "message": (
                f"Evidence snippet for '{field_name}' "
                "does not match the referenced PDF page."
            )
        })

        return issues

    if normalized_value not in normalized_snippet:
        issues.append({
            "field_name": field_name,
            "rule_id": "VALUE_NOT_SUPPORTED",
            "message": (
                f"Extracted value for '{field_name}' "
                "is not supported by its evidence snippet."
            )
        })

    return issues


def verify_extraction_evidence(
    doc: ExtractedDocument,
    file_path: str,
) -> list[dict]:

    pages = get_pdf_pages(file_path)

    issues = []

    fields = [
        "company_name",
        "registration_number",
        "issue_date",
        "expiry_date",
        "insurance_limit",
    ]

    for field_name in fields:

        field_obj = getattr(doc, field_name, None)

        issues.extend(
            verify_field_evidence(
                field_name=field_name,
                field_obj=field_obj,
                pages=pages,
            )
        )

    return issues
