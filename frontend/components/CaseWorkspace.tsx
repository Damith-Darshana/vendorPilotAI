"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import type { Finding } from "@/lib/api";
import ReviewPanel from "@/components/ReviewPanel";

const PdfViewer = dynamic(() => import("@/components/PdfViewer"), {
  ssr: false,
  loading: () => <div className="vp-pdf-canvas"><div className="vp-skeleton" style={{ width: "100%", height: 440 }} /></div>,
});

function severityClass(severity: string) {
  const value = severity.toLowerCase();
  if (value === "critical" || value === "high") return "vp-severity-high";
  if (value === "medium") return "vp-severity-medium";
  return "vp-severity-low";
}

export default function CaseWorkspace({ caseId, findings, jobStatus }: { caseId: string; findings: Finding[]; jobStatus: string | null }) {
  const [targetPage, setTargetPage] = useState<number | undefined>();
  const [highlightText, setHighlightText] = useState<string | undefined>();
  const [selectedFinding, setSelectedFinding] = useState<string | null>(null);

  function handleFindingClick(finding: Finding) {
    setSelectedFinding(finding.id);
    if (finding.page_number) setTargetPage(finding.page_number);
    setHighlightText(finding.text_snippet || finding.message || undefined);
  }

  return (
    <>
      <div className="vp-workspace-grid">
        <section className="vp-card vp-card-pad">
          <div className="vp-card-heading">
            <div><h2 className="vp-card-title">Validation findings</h2><p className="vp-card-description">Select a finding to inspect its referenced page in the source PDF.</p></div>
            <span className="vp-badge vp-status-neutral">{findings.length} total</span>
          </div>
          {findings.length === 0 ? (
            <div className="vp-empty" style={{ padding: "30px 12px" }}><div className="vp-empty-icon">✓</div><div className="vp-empty-title">No findings recorded</div><p className="vp-empty-copy">No validation findings are currently stored for this case. This alone does not establish document authenticity or supplier eligibility.</p></div>
          ) : (
            <div className="vp-finding-list">
              {findings.map((finding) => (
                <button type="button" key={finding.id} onClick={() => handleFindingClick(finding)} className={`vp-finding ${selectedFinding === finding.id ? "vp-finding-active" : ""}`} aria-pressed={selectedFinding === finding.id}>
                  <div className="vp-finding-top"><span className={`vp-badge ${severityClass(finding.severity)}`}>{finding.severity}</span><span className="vp-finding-rule">{finding.rule_id}</span></div>
                  <p className="vp-finding-message">{finding.message}</p>
                  <div className="vp-finding-foot"><span>{finding.field_name.replaceAll("_", " ")}</span><span>{finding.page_number ? `View page ${finding.page_number} →` : "No page reference"}</span></div>
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="vp-card vp-pdf-card">
          <div className="vp-pdf-toolbar"><div><h2 className="vp-card-title">Source document</h2><p className="vp-card-description">Original uploaded PDF</p></div><span className="vp-badge vp-status-neutral">PDF</span></div>
          <PdfViewer caseId={caseId} targetPage={targetPage} highlightText={highlightText} />
        </section>
      </div>

      {jobStatus === "paused" && <ReviewPanel caseId={caseId} />}
      {jobStatus && jobStatus !== "paused" && jobStatus !== "completed" && <div className="vp-alert vp-alert-info" style={{ marginTop: 20 }}>Workflow status: {jobStatus.replaceAll("_", " ")}. Refresh this page if the status has recently changed.</div>}
    </>
  );
}
