from typing import TypedDict, Optional, List
from src.schemas import ExtractedDocument, Finding

class VendorPilotState(TypedDict,total=False):
  # inputs
  file_path: str
  case_id: str
  supplier_name:str

  # intermediate results
  extracted_doc : Optional[ExtractedDocument]
  usage_metadata: Optional[dict]

  # Qulaity Assurance
  evidence_issues:List[dict]

  # Validation
  findings: List[Finding]

  # Decision gate
  approval_eligible:bool
  requires_human_review:bool

  # human decision
  human_decision: Optional[str] # approved / rejected

  # Final status
  final_status: Optional[str]  # auto_approved / human_approved / human_rejected 

  # Errors
  error: Optional[str]


