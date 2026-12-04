"use client";

import { API_BASE } from "@/lib/api";
import { useCallback, useRef, useState } from "react";

type UploadState = "idle" | "uploading" | "processing" | "error";
const MAX_FILE_SIZE = 10 * 1024 * 1024;

export default function UploadCase() {
  const [state, setState] = useState<UploadState>("idle");
  const [supplierName, setSupplierName] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [message, setMessage] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const busy = state === "uploading" || state === "processing";

  const handleFile = useCallback((selected: File) => {
    const isPdf = selected.type === "application/pdf" || selected.name.toLowerCase().endsWith(".pdf");
    if (!isPdf) {
      setFile(null);
      setMessage("Choose a PDF document. Other file formats are not supported.");
      setState("error");
      return;
    }
    if (selected.size > MAX_FILE_SIZE) {
      setFile(null);
      setMessage("This file exceeds the 10 MB upload limit.");
      setState("error");
      return;
    }
    setFile(selected);
    setMessage("");
    setState("idle");
  }, []);

  const onDrop = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    const dropped = event.dataTransfer.files?.[0];
    if (dropped) handleFile(dropped);
  }, [handleFile]);

  async function onUpload() {
    if (!supplierName.trim() || !file) {
      setMessage("Enter the supplier name and select a PDF before continuing.");
      setState("error");
      return;
    }

    setState("uploading");
    setMessage("Uploading your document securely…");
    const formData = new FormData();
    formData.append("supplier_name", supplierName.trim());
    formData.append("file", file);

    let eventSource: EventSource | null = null;
    let timeoutId: ReturnType<typeof setTimeout> | undefined;

    const closeStream = () => {
      if (timeoutId) clearTimeout(timeoutId);
      eventSource?.close();
    };

    try {
      const response = await fetch(`${API_BASE}/cases`, { method: "POST", body: formData });
      if (!response.ok) {
        const detail = await response.text();
        throw new Error(detail || `Upload failed (${response.status}).`);
      }
      const result = await response.json();
      if (!result.case_id || !result.job_id) throw new Error("The server returned an incomplete job response.");

      setState("processing");
      setMessage("Document received. Preparing extraction and validation…");
      eventSource = new EventSource(`${API_BASE}/jobs/${result.job_id}/stream`);

      eventSource.addEventListener("job_started", () => setMessage("Processing started. Extracting document fields…"));
      eventSource.addEventListener("progress", (event: MessageEvent) => {
        try {
          const data = JSON.parse(event.data);
          if (data.stage === "extracting") setMessage("Extracting information from the PDF…");
          else if (data.stage === "validating") setMessage("Checking evidence and validation rules…");
          else setMessage("Processing the supplier document…");
        } catch {
          setMessage("Processing the supplier document…");
        }
      });
      eventSource.addEventListener("hitl_required", () => {
        closeStream();
        window.location.assign(`/cases/${result.case_id}`);
      });
      eventSource.addEventListener("job_completed", () => {
        setMessage("Processing complete. Opening the case…");
        closeStream();
        window.location.assign(`/cases/${result.case_id}`);
      });
      eventSource.addEventListener("error", (event: Event) => {
        const messageEvent = event as MessageEvent;
        if (messageEvent.data) {
          let serverMessage = "The processing job encountered an error.";
          try { serverMessage = JSON.parse(messageEvent.data).message || serverMessage; } catch { /* use fallback */ }
          closeStream();
          setMessage(serverMessage);
          setState("error");
        } else if (eventSource?.readyState === EventSource.CLOSED) {
          closeStream();
          setMessage("The live progress connection ended. Your case may still be processing; check the dashboard.");
          setState("error");
        }
      });

      timeoutId = setTimeout(() => {
        closeStream();
        setMessage("Processing is taking longer than expected. Open the dashboard to check the case status.");
        setState("error");
      }, 120000);
    } catch (error) {
      closeStream();
      setMessage(error instanceof Error ? error.message : "The upload could not be completed.");
      setState("error");
    }
  }

  return (
    <div className="vp-card vp-card-pad">
      <div className="vp-card-heading">
        <div><h2 className="vp-card-title">Start a supplier review</h2><p className="vp-card-description">Upload a registration, insurance, or supporting document.</p></div>
        <span className="vp-upload-symbol" aria-hidden="true">↑</span>
      </div>

      <div style={{ marginBottom: 16 }}>
        <label className="vp-field-label" htmlFor="supplier-name">Supplier / company name</label>
        <input id="supplier-name" className="vp-input" type="text" placeholder="e.g. Apex Logistics Ltd." value={supplierName} onChange={(event) => setSupplierName(event.target.value)} disabled={busy} maxLength={180} />
      </div>

      <div
        className={`vp-upload-zone ${isDragging ? "vp-upload-zone-active" : ""}`}
        role="button" tabIndex={busy ? -1 : 0}
        aria-label="Choose a supplier PDF"
        onKeyDown={(event) => { if (!busy && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); inputRef.current?.click(); } }}
        onDragOver={(event) => { event.preventDefault(); if (!busy) setIsDragging(true); }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={onDrop}
        onClick={() => { if (!busy) inputRef.current?.click(); }}
        aria-disabled={busy}
      >
        <input ref={inputRef} type="file" accept="application/pdf,.pdf" className="sr-only" disabled={busy} onChange={(event) => { const selected = event.target.files?.[0]; if (selected) handleFile(selected); event.currentTarget.value = ""; }} />
        <span className="vp-upload-symbol" aria-hidden="true">{file ? "✓" : "⇧"}</span>
        {file ? <><span className="vp-upload-title">{file.name}</span><span className="vp-upload-hint">{(file.size / (1024 * 1024)).toFixed(2)} MB · PDF selected</span></> : <><span className="vp-upload-title">Drop your PDF here or browse files</span><span className="vp-upload-hint">PDF format · Maximum file size 10 MB</span></>}
      </div>

      {message && <div className={`vp-alert ${state === "error" ? "vp-alert-error" : "vp-alert-info"}`} role="status" aria-live="polite" style={{ marginTop: 13 }}>{message}</div>}
      <button type="button" className="vp-button vp-button-primary" style={{ width: "100%", marginTop: 16 }} onClick={onUpload} disabled={busy || !file || !supplierName.trim()}>
        {state === "uploading" ? "Uploading…" : state === "processing" ? "Processing document…" : "Upload and analyse document →"}
      </button>
      <p className="vp-helper" style={{ margin: "12px 0 0", textAlign: "center" }}>Uploaded documents are processed by the VendorPilot AI review workflow.</p>
    </div>
  );
}
