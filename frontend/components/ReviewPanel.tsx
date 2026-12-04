"use client";

import { useState } from "react";
import { submitDecision } from "@/lib/api";
import { useRouter } from "next/navigation";

export default function ReviewPanel({ caseId }: { caseId: string }) {
  const [submitting, setSubmitting] = useState<"approved" | "rejected" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const router = useRouter();

  async function handleDecision(decision: "approved" | "rejected") {
    const action = decision === "approved" ? "approve" : "reject";
    const confirmed = window.confirm(`Are you sure you want to ${action} this supplier case? This will resume the paused review workflow.`);
    if (!confirmed) return;

    setSubmitting(decision);
    setError(null);
    setMessage(null);
    try {
      await submitDecision(caseId, decision);
      setMessage(`Your ${decision === "approved" ? "approval" : "rejection"} was submitted. The workflow is resuming…`);
      window.setTimeout(() => router.refresh(), 1800);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The decision could not be submitted.");
      setSubmitting(null);
    }
  }

  return (
    <section className="vp-review-card" aria-labelledby="review-heading">
      <div style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
        <span className="vp-upload-symbol" style={{ background: "#fff0d8", color: "#a65d09", flex: "0 0 38px", margin: 0 }} aria-hidden="true">!</span>
        <div><h2 className="vp-review-title" id="review-heading">Human review required</h2><p className="vp-review-copy">Automated checks could not establish that this case is eligible for automatic approval. Review the findings and source document before recording a decision.</p></div>
      </div>
      {error && <div className="vp-alert vp-alert-error" role="alert" style={{ marginBottom: 12 }}>{error}</div>}
      {message && <div className="vp-alert vp-alert-info" role="status" style={{ marginBottom: 12 }}>{message}</div>}
      <div className="vp-review-actions">
        <button type="button" className="vp-button vp-button-success" disabled={submitting !== null} onClick={() => handleDecision("approved")}>{submitting === "approved" ? "Submitting…" : "Approve case"}</button>
        <button type="button" className="vp-button vp-button-danger" disabled={submitting !== null} onClick={() => handleDecision("rejected")}>{submitting === "rejected" ? "Submitting…" : "Reject case"}</button>
      </div>
      <p className="vp-helper" style={{ margin: "12px 0 0" }}>Your decision is sent to the paused workflow and recorded in its review audit trail.</p>
    </section>
  );
}
