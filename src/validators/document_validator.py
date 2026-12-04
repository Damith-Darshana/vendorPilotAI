import uuid
from datetime import datetime, date
from typing import List,Optional
from src.schemas import (
  ExtractedDocument, 
  Finding, 
  FindingSeverity,
)


# Business ruled: which fields are mandatory for which document types
REQUIRED_FIELDS = {
  "business_registration": ["company_name","registration_number"],
  "insurance_certificate":["company_name","expiry_date","insurance_limit"],
  "tax_form":["company_name","registration_number"],
}

SUPPORTED_DOCUMENT_TYPES = set(REQUIRED_FIELDS.keys()) | {
    "security_questionnaire",
}

def create_finding(field_name:str,severity:FindingSeverity,message:str,rule_id:str)->Finding:
  return Finding(
    finding_id = f"find_{uuid.uuid4().hex[:8]}",
    field_name=field_name,
    severity = severity,
    message = message,
    rule_id=rule_id,
  )

def parse_date(value: Optional[str]) -> Optional[date]:

  if not value:
      return None

  try:
      return datetime.strptime(
          value.strip(),
          "%Y-%m-%d"
      ).date()

  except (ValueError, TypeError):
      return None


def validate_document(doc:ExtractedDocument,supplier_name:Optional[str]=None,)->List[Finding]:
  """
    Deterministic validation. No LLM involved.
    Returns a list of findings (empty = clean).
  """
  findings: List[Finding] = []
  doc_type = doc.document_type

  # 1.Document classification Rule
  if doc_type == "unknown" or doc_type not in SUPPORTED_DOCUMENT_TYPES:
    findings.append(create_finding(
      field_name="document_type",
      severity=FindingSeverity.HIGH,
      message=(
          "Document type could not be reliably classified."
          "Manual verification is required."
      ),
      rule_id = "UNKNOWN_DOCUMENT_TYPE",
    ))
    return findings

  
  # ---Rule 2: Required Field Validation ----
  required_fields = REQUIRED_FIELDS.get(doc_type,[])
  
  for field_name in required_fields:

    field_obj = getattr(doc,field_name,None)
    
    if field_obj is None or field_obj.value is None or not str(field_obj.value).strip() :
      findings.append(create_finding(
        field_name=field_name,
        severity = FindingSeverity.HIGH,
        message = f"Required field '{field_name}' is missing for document type '{doc_type}'.",
        rule_id = "MISSING_REQUIRED_FIELD",
      ))

  #---Rule 3: Date Validation Rule----

  issue_date = (
     parse_date(doc.issue_date.value)
     if doc.issue_date else None
  )

  expiry_date = (
     parse_date(doc.expiry_date.value)
     if doc.expiry_date else None
  )

  for field_name in ["issue_date","expiry_date"]:
     field_obj = getattr(doc, field_name, None)

     if field_obj and field_obj.value:
        if parse_date(field_obj.value) is None:
           
           findings.append(create_finding(
              field_name = field_name,
              severity=FindingSeverity.HIGH,
              message = (
                 f"Invalid or unsuported date format:"
                 f"{field_obj.value}"
              ),
              rule_id = "INVALID_DATE_FORMAT",
           ))

  if issue_date and issue_date > date.today():
     findings.append(create_finding(
        field_name="issue_date",
        severity = FindingSeverity.HIGH,
        message = "Document issue date is in the future.",
        rule_id = "FUTURE_ISSUE_DATE",
     ))

  if expiry_date:
    if expiry_date < date.today():
       findings.append(create_finding(
               field_name="expiry_date",
               severity = FindingSeverity.CRITICAL,
               message = f"Document expired on {expiry_date.isoformat()}.",
               rule_id = "EXPIRED_DOCUMENT",
       ))

    if issue_date and expiry_date <= issue_date:

      findings.append(create_finding(
          field_name="expiry_date",
          severity=FindingSeverity.HIGH,
          message=(
              "Expiry date must be later than issue date."
          ),
          rule_id="INVALID_DATE_RANGE",
      ))
      
  #  Extraction confidence checks
  important_fields = [
     "company_name",
     "registration_number",
     "issue_date",
     "expiry_date",
     "insurance_limit",
  ]

  for field_name in important_fields:
     field_obj = getattr(doc,field_name,None)

     if field_obj is None or field_obj.value is None:
        continue
     evidence = field_obj.evidence
     if evidence is None:
        findings.append(create_finding(
           field_name=field_name,
           severity=FindingSeverity.HIGH,
           message=(
               f"Field '{field_name}' has no supporting evidence."
           ),
           rule_id="MISSING_EVIDENCE",
        ))
        continue
     confidence = evidence.confidence_score

     if not 0 <=confidence <=1:
        findings.append(create_finding(
           field_name=field_name,
           severity=FindingSeverity.HIGH,
           message="Invalid extraction confidence score.",
           rule_id="INVALID_CONFIDENCE",
        ))
     elif confidence <0.7:
        findings.append(create_finding(
           field_name=field_name,
           severity=FindingSeverity.MEDIUM,
           message=(
               f"Low extraction confidence ({confidence:.2f}) "
               f"for '{field_name}'."
           ),
           rule_id="LOW_CONFIDENCE",
        ))


  # --- Rule 5 : Supplier identity consistency ---
  
  if (
      supplier_name
      and doc.company_name
      and doc.company_name.value
  ):

    def normalize_name(value):

      import re

      value = value.casefold().strip()
      value = re.sub(r"[^\w\s]", " ", value)
      value = re.sub(r"\s+", " ", value)

      return value

    extracted_name = normalize_name(
      doc.company_name.value
    )

    expected_name = normalize_name(supplier_name)

    if extracted_name != expected_name:

      findings.append(create_finding(
          field_name="company_name",
          severity=FindingSeverity.HIGH,
          message=(
              "The company name in the document differs "
              "from the supplier name provided during onboarding. "
              "This requires manual verification."
          ),
          rule_id="SUPPLIER_NAME_MISMATCH",
      ))

  return findings
