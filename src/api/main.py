import uuid
import json
import sys
import asyncio
from pathlib import Path
from fastapi import FastAPI, HTTPException, UploadFile, File, Form
from fastapi.responses import StreamingResponse,Response
from fastapi.middleware.cors import CORSMiddleware
from sse_starlette.sse import EventSourceResponse

from src.api.schemas import CaseCreateResponse, JobStatusResponse
from src.api.jobs import create_job, get_job_queue, resume_job
from src.db.database import SessionLocal
from src.db.models import Case, Job, Finding, Document as DocumentModel,JobMetrics, AuditLog,CaseStatus

from contextlib import asynccontextmanager
from psycopg_pool import AsyncConnectionPool
from psycopg.rows import dict_row
from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver
from src.config import settings
from pydantic import BaseModel
from typing import Optional

from src.storage import upload_pdf, download_pdf


if sys.platform == "win32":
    asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Use a pool instead of a single connection
    async with AsyncConnectionPool(
        conninfo=settings.DATABASE_URL,
        min_size=1,
        max_size=5,
        kwargs={"autocommit": True, "row_factory": dict_row},
        check=AsyncConnectionPool.check_connection,  # Replaces stale connections
        open=False,
    ) as pool:
        await pool.open(wait=True, timeout=15)
        checkpointer = AsyncPostgresSaver(pool)
        await checkpointer.setup()
        app.state.checkpointer = checkpointer
        yield


app = FastAPI(title="VendorPilot AI API", lifespan=lifespan)
# Add CORS middleware right after app initialization
allowed_origins = [
    origin.strip()
    for origin in settings.CORS_ORIGINS.split(",")
    if origin.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=[allowed_origins,],
    allow_origin_regex=r"https://.*\.vercel\.app",
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

class DecisionRequest(BaseModel):
    decision: str  # "approved" or "rejected"
    reviewer_notes: Optional[str] = None

class CaseDetailResponse(BaseModel):
    case_id: str
    supplier_name: str
    status: str
    findings: list
    created_at: str
    job_status: Optional[str]

SEVERITY_RANK = {
 "critical": 4,
 "high": 3,
 "medium": 2,
 "low": 1,  

}



UPLOAD_DIR = Path("data/uploads")
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

@app.post("/api/v1/cases", response_model=CaseCreateResponse)
async def create_case(supplier_name: str = Form(...), file: UploadFile = File(...)):
    """
    Create a case, save the uploaded PDF, start background processing.
    Returns immediately with job_id.
    """
    case_id = f"case_{uuid.uuid4().hex[:8]}"

    # Save uploaded file
    # file_path = UPLOAD_DIR / f"{case_id}_{file.filename}"
    # content = await file.read()
    # file_path.write_bytes(content)
    # Read and validate uploaded PDF
    content = await file.read(10 * 1024 * 1024 + 1)

    if len(content) > 10 * 1024 * 1024:
        raise HTTPException(
            status_code=413,
            detail="PDF must be smaller than 10 MB."
        )

    if not content.startswith(b"%PDF-"):
        raise HTTPException(
            status_code=400,
            detail="Invalid PDF file."
        )

    # Generate a safe storage path
    storage_path = f"{case_id}/{uuid.uuid4().hex}.pdf"

    # Upload to Supabase Storage
    upload_pdf(storage_path, content)

    # Create case record
    db = SessionLocal()
    try:
        case = Case(id=case_id, supplier_name=supplier_name, status=CaseStatus.QUEUED)
        db.add(case)
   
        #adding the original PDF file as well to the db
        doc_record = DocumentModel(
            id=f"doc_{uuid.uuid4().hex[:8]}",
            case_id = case_id,
            # filename = file_path.name,
            filename = storage_path,
        )
        db.add(doc_record)
        db.commit()
    except Exception:
        db.rollback()  
        raise
    finally:
        db.close()

    # Temporary local copy for LangGraph processing
    file_path = UPLOAD_DIR / f"{case_id}.pdf"

    file_path.write_bytes(content)

    # Start background job
    job_id = create_job(case_id, str(file_path),supplier_name,app.state.checkpointer)

    return CaseCreateResponse(case_id=case_id, job_id=job_id, status="queued")


@app.get("/api/v1/jobs/{job_id}", response_model=JobStatusResponse)
async def get_job_status(job_id: str):
    db = SessionLocal()
    try:
        job = db.query(Job).filter(Job.id == job_id).first()
        if not job:
            raise HTTPException(status_code=404, detail="Job not found")
        return JobStatusResponse(
            job_id=job.id,
            case_id=job.case_id,
            status=job.status,
            error_message=job.error_message,
        )
    finally:
        db.close()


@app.get("/api/v1/jobs/{job_id}/stream")
async def stream_job(job_id: str):
    """
    SSE endpoint: stream progress events for a job.
    Client connects once and receives frames until the queue sends None.
    """
    queue = get_job_queue(job_id)
    if not queue:
        raise HTTPException(status_code=404, detail="Job not found or already streamed")

    async def event_generator():
        while True:
            try:
                item = await asyncio.wait_for(queue.get(), timeout=30.0)
                if item is None:
                    break
                yield {
                    "event": item["event"],
                    "data": json.dumps(item["data"]),
                }
            except asyncio.TimeoutError:
                # Heartbeat to keep connection alive
                yield {"event": "heartbeat", "data": "{}"}

    return EventSourceResponse(event_generator())


@app.get("/health")
async def health():
    return {"status": "ok"}


@app.post("/api/v1/cases/{case_id}/decision")
async def submit_decision(case_id: str, body: DecisionRequest):
    """
    Submit a human decision for a paused case and resume the graph.
    """
    if body.decision not in ("approved", "rejected"):
        raise HTTPException(status_code=400, detail="Decision must be 'approved' or 'rejected'")

    db = SessionLocal()
    try:
        # Find the most recent job for this case
        job = db.query(Job).filter(Job.case_id == case_id).order_by(Job.created_at.desc()).first()
        if not job:
            raise HTTPException(status_code=404, detail="No job found for this case")

        if job.status != "paused":
            raise HTTPException(status_code=400, detail=f"Job is not paused (current: {job.status})")

        job_id = job.id
    finally:
        db.close()

    # Start resume as background task
    asyncio.create_task(resume_job(job_id, case_id, body.decision, app.state.checkpointer))

    return {"status": "resuming", "job_id": job_id, "case_id": case_id}


@app.get("/api/v1/cases")
async def list_cases():
    """Return all cases ordered by creation date,newest first."""
    db = SessionLocal()
    try:
        cases = db.query(Case).order_by(Case.created_at.desc()).all()
        all_findings = db.query(Finding).all()

        # Group findings by case_id
        findings_by_case: dict[str, list[Finding]] = {}
        for f in all_findings:
            findings_by_case.setdefault(f.case_id, []).append(f)

        result = []
        for c in cases:
            case_findings = findings_by_case.get(c.id, [])
            max_sev = None
            highest_rank = 0
            for f in case_findings:
                sev = (f.severity.value if hasattr(f.severity, "value") else str(f.severity)).lower()
                rank = SEVERITY_RANK.get(sev, 0)
                if rank > highest_rank:
                    highest_rank = rank
                    max_sev = sev

            result.append(
                {
                    "case_id": c.id,
                    "supplier_name": c.supplier_name,
                    "status": c.status.value if hasattr(c.status, "value") else c.status,
                    "created_at": c.created_at.isoformat(),
                    "findings_count": len(case_findings),
                    "max_severity": max_sev,
                }
            )
        return result
    finally:
        db.close()




@app.get("/api/v1/cases/{case_id}", response_model=CaseDetailResponse)
async def get_case(case_id: str):
    """Retrieve case details including findings."""
    db = SessionLocal()
    try:
        case = db.query(Case).filter(Case.id == case_id).first()
        if not case:
            raise HTTPException(status_code=404, detail="Case not found")

        findings = db.query(Finding).filter(Finding.case_id == case_id).all()
        findings_list = [
            {
                "id": f.id, 
                "field_name": f.field_name, 
                "severity": f.severity, 
                "message": f.message, 
                "rule_id": f.rule_id,
                "page_number":f.page_number,
                "text_snippet": getattr(f, "text_snippet", None),
            }
            for f in findings
        ]

        latest_job = db.query(Job).filter(Job.case_id == case_id).order_by(Job.created_at.desc()).first()
        job_status = latest_job.status if latest_job else None

        return CaseDetailResponse(
            case_id=case.id,
            supplier_name=case.supplier_name,
            status=case.status.value if hasattr(case.status, "value") else case.status,
            job_status = job_status,
            findings=findings_list,
            created_at=case.created_at.isoformat(),
        )
    finally:
        db.close()

@app.delete("/api/v1/cases/{case_id}")
async def delete_case(case_id: str):
    """Delete a case, its database records, its uploaded PDF file, and its LangGraph thread."""
    db = SessionLocal()
    try:
        case = db.query(Case).filter(Case.id == case_id).first()
        if not case:
            raise HTTPException(status_code=404, detail="Case not found")

        # 1. Find related document records so we can remove files from disk too
        docs = db.query(DocumentModel).filter(DocumentModel.case_id == case_id).all()
        for doc in docs:
            if doc.filename:
                file_path = UPLOAD_DIR / doc.filename
                if file_path.exists():
                    try:
                        file_path.unlink()
                    except OSError as file_err:
                        # Log or handle if a file is temporarily locked on Windows
                        print(f"[DELETE] Could not remove file {file_path}: {file_err}")

        # 2. Delete related database records
        job_ids = [
            row[0]
            for row in db.query(Job.id).filter(Job.case_id == case_id).all()
        ]
        if job_ids:
            db.query(JobMetrics).filter(JobMetrics.job_id.in_(job_ids)).delete(
                synchronize_session=False
            )

        db.query(JobMetrics).filter(JobMetrics.case_id == case_id).delete(
            synchronize_session=False
        )         
        db.query(DocumentModel).filter(DocumentModel.case_id == case_id).delete()
        db.query(Finding).filter(Finding.case_id == case_id).delete()
        db.query(AuditLog).filter(AuditLog.case_id == case_id).delete()
        db.query(Job).filter(Job.case_id == case_id).delete()
       

        # 3. Delete the case itself
        db.delete(case)
        db.commit()

        # 4. Optional: delete LangGraph checkpoint data for this thread_id
        checkpointer = getattr(app.state, "checkpointer", None)
        if checkpointer and hasattr(checkpointer, "adelete_thread"):
            try:
                await checkpointer.adelete_thread(case_id)
            except Exception as cp_err:
                print(f"[DELETE] Checkpoint cleanup skipped/failed for {case_id}: {cp_err}")

        return {"status": "deleted", "case_id": case_id}
    except HTTPException:
        raise
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


from fastapi.responses import FileResponse

@app.get("/api/v1/cases/{case_id}/document")
async def get_case_document(case_id:str):
    """Return the Original PDF file for a case"""
    db = SessionLocal()
    try:

        doc = db.query(DocumentModel).filter(DocumentModel.case_id == case_id).first()

        if not doc:
            raise HTTPException(status_code=404, detail = " No document found for this case")
        try:
            pdf_content = download_pdf(doc.filename)
        except Exception:
            raise HTTPException(status_code=404,detail= "Original PDF Could not be retrieved.")

        
        return Response(content = pdf_content, media_type = "application/pdf",headers = { "Content-Disposition": "inline"})
    finally:
        db.close()


@app.get("/api/v1/jobs/by-case/{case_id}")
async def get_job_by_case(case_id: str):
    """Return the most recent job for a case."""
    db = SessionLocal()
    try:
        job = (
            db.query(Job)
            .filter(Job.case_id == case_id)
            .order_by(Job.created_at.desc())
            .first()
        )
        if not job:
            raise HTTPException(status_code=404, detail="No job found for this case")
        return {"job_id": job.id, "status": job.status}
    finally:
        db.close()

@app.get("/api/v1/jobs/{job_id}/metrics")
async def get_job_metrics(job_id: str):
    """Return token usage and latency for a job, if captured."""
    db = SessionLocal()
    try:
        metrics = db.query(JobMetrics).filter(JobMetrics.job_id == job_id).first()
        if not metrics:
            raise HTTPException(status_code=404, detail="No metrics for this job")
        return {
            "job_id": metrics.job_id,
            "provider": metrics.provider,
            "model_name": metrics.model_name,
            "input_tokens": metrics.input_tokens,
            "output_tokens": metrics.output_tokens,
            "total_tokens": metrics.total_tokens,
            "latency_ms": metrics.latency_ms,
        }
    finally:
        db.close()

