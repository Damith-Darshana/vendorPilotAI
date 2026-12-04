import asyncio
from langgraph.graph import StateGraph, START, END
from langgraph.checkpoint.postgres import PostgresSaver
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.types import interrupt,Command
from src.config import settings

from src.graph.state import VendorPilotState
from src.extractors.document_extractor import extract_document
from src.validators.document_validator import validate_document,create_finding
from src.schemas import FindingSeverity
from src.evaluation.async_extractor import extract_async
from src.quality.evidence import verify_extraction_evidence

# ---------------------------------------------------------
# Nodes
# ---------------------------------------------------------

async def extract_node(state: VendorPilotState) -> dict:
  """Node 1 : Extract structured data from PDF."""
 
  print(f"[EXTRACT] Starting extraction for {state.get("file_path")}")

  try:
    # Run Gemini's sync extraction in a thread pool to avoid async hang
    extracted,usage = await extract_async(state["file_path"],provider="gemini")
    print(f"[EXTRACT] Gemini succeeded")
    return {
       "extracted_doc":extracted,
       "usage_metadata":usage,
       "error":None,
    }
  except Exception as e:
    # Fallback to Groq if Gemini fails
    print(f"[EXTRACT] Gemini failed :  {e}")
    try:
      extracted, usage = await extract_async(state["file_path"], provider="groq")
      print(f"[EXTRACT] Groq fallback succeeded")
      return {
          "extracted_doc": extracted,
          "usage_metadata": usage,
          "error": None,
      }
    except Exception as e2:
        print(f"[EXTRACT] Groq also failed : {e2}")
        return {"error": str(e2)}

    
from src.db.database import SessionLocal
from src.db.models import Finding as FindingModel
from src.schemas import ExtractedDocument

async def validate_node(state: VendorPilotState) -> dict:
    """Node 2: Run deterministic validation and persist findings."""
    if state.get("error"):
        return {
           "approval_eligible":False,
           "requires_human_review":True,
        }

    doc_data = state["extracted_doc"]

    if isinstance(doc_data,dict):
       doc = ExtractedDocument(**doc_data)

    else:
       doc = doc_data

    findings = validate_document(doc)


    # 1. Verifying Evidence against original PDF
    evidence_issues = verify_extraction_evidence(
       doc=doc,
       file_path=state["file_path"],
    )

    # 2. Runing deterministic business validations
    findings = validate_document(
       doc = doc,
       supplier_name=state.get("supplier_name"),
    )

    # 3. converting evidence issues into findings
    for issue in evidence_issues:
       findings.append(create_finding(
          field_name = issue["field_name"],
          severity = FindingSeverity.HIGH,
          message = issue["message"],
          rule_id = issue["rule_id"],
       ))



    # 4. preparing findings for persistence
    findings_dicts =[]

    for finding in findings:
       #Try to get page number from the relevant field's evidence
       field_obj = getattr(doc,finding.field_name,None)
       page_number = None
       snippet = None

       if field_obj and hasattr(field_obj,"evidence") and field_obj.evidence:
          page_number = field_obj.evidence.page_number
          snippet = (getattr(field_obj.evidence,"text_snippet",None) or "").strip()
      
       #  Fall back if text_snippet is empty
       if not snippet and field_obj and getattr(field_obj,"value",None):
          snippet = str(field_obj.value).strip()


       findings_dicts.append(
       {
           "finding_id": finding.finding_id,
           "field_name": finding.field_name,
           "severity": finding.severity.value,
           "message": finding.message,
           "rule_id": finding.rule_id,
           "page_number":page_number,
           "text_snippet":snippet,
       })
       
       
       

    # 5. Persist findings to PostgreSQL
    db = SessionLocal()
    try:
        for item in findings_dicts:
            db_finding = FindingModel(
                id=item["finding_id"],
                case_id=state["case_id"],
                field_name=item["field_name"],
                severity=item["severity"],
                message=item["message"],
                rule_id=item["rule_id"],
                page_number = item["page_number"],
                text_snippet = item.get("text_snippet"),
            )
            db.add(db_finding)
        db.commit()
    except Exception as e:
        db.rollback()
        return {
           "error": f"Failed to persist findings: {str(e)}",
           "approval_eligible":False,
           "requires_human_review":True,
           }
    
    finally:
        db.close()

    # 6 .Fail-closed approval eligibility
    approval_eligible = (
       doc.document_type in {
          "business_registration",
          "insurance_certificate",
          "tax_form",
       }
       and len(findings_dicts) == 0
       and len(evidence_issues) == 0
    )

    return {
       "findings": findings_dicts,
       "evidence_issues": evidence_issues,
       "approval_eligible": approval_eligible,
       "requires_human_review": not approval_eligible,

    }



def route_decision(state:VendorPilotState)->str:
  
  if state.get("error"):
    return "human_review"
  if not state.get("approval_eligible",False):
    return "human_review"
  
  return "auto_approve"




async def auto_approve_node(state:VendorPilotState)->dict:
  """No critical issues; auto-complete"""

  return {"final_status":"auto_approved"}



from src.db.database import SessionLocal
from src.db.models import AuditLog,Case,CaseStatus

async def human_review_node(state: VendorPilotState) ->dict:
  """
    Pause and wait for human decision.
    Uses interrupt(); when resumed, the human input is injected.
  """
  decision = interrupt({
    "message":"Case requires human review",
    "findings": state.get("findings",[]),
    "case_id":state.get("case_id"),
  })
  db = SessionLocal()
  try:
    case_id = state.get("case_id")
    case = db.query(Case).filter(Case.id == case_id).first()
    if not case:
      case = Case(id=case_id,supplier_name="unknown",status=CaseStatus.QUEUED)
      db.add(case)
      db.flush()

    log = AuditLog(
      case_id = case_id,
      actor = "human_reviewer",
      action = f"human_{decision}",
      details = {"findings_count":len(state.get("findings",[]))},

    )
    db.add(log)

    #update case status
    case.status = CaseStatus.APPROVED if decision =="approved" else CaseStatus.REJECTED

    # for testing i add the print state here
    print(f"[human_review_node] case_id={state.get('case_id')}, decision={decision}")
    print(f"[human_review_node] findings={state.get('findings')}")

    db.commit()

  except Exception:
    db.rollback()
    raise

  finally:
    db.close()

  #when resumed, decision is the human input
  return {"human_decision":decision,"final_status":f"human_{decision}"}

# ---------------------------------------------------------
# Build Graph
# ---------------------------------------------------------

def build_graph(checkpointer):
  builder = StateGraph(VendorPilotState)

  #Add nodes
  builder.add_node("extract",extract_node,timeout=90)
  builder.add_node("validate",validate_node,timeout=90)
  builder.add_node("auto_approve",auto_approve_node)
  builder.add_node("human_review",human_review_node)

  #edges
  builder.add_edge(START,"extract")
  builder.add_edge("extract","validate")

  builder.add_conditional_edges(
    "validate",
    route_decision,
    {"auto_approve":"auto_approve", "human_review":"human_review"},
  )
  builder.add_edge("auto_approve",END)
  builder.add_edge("human_review",END)

 
  return builder.compile(checkpointer=checkpointer)


# def build_persistent_graph():
#     """Returns (app, checkpointer and context manager) using PostgresSaver. Caller must close checkpointer."""
#     checkpointer_context = PostgresSaver.from_conn_string(settings.DATABASE_URL)
#     checkpointer = checkpointer_context.__enter__()  # Manually enter context manager
#     checkpointer.setup()
#     app = build_graph(checkpointer=checkpointer)
#     return app, checkpointer, checkpointer_context  # Also return context for closing
   
