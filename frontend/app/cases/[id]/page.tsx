import Link from "next/link";
import { Suspense } from "react";
import { getCase } from "@/lib/api";
import CaseWorkspace from "@/components/CaseWorkspace";


function statusClass(status:string){
  const value = (status || "").toLowerCase();
  if (value === "approved") return "vp-status-approved";
  if (value === "rejected") return "vp-status-rejected";
  if (["needs_review", "awaiting_documents"].includes(value)) return "vp-status-review";
  if (["queued", "processing"].includes(value)) return "vp-status-processing";
  return "vp-status-neutral";

}


async function CaseContent({ id }: { id: string }) {
  const caseData = await getCase(id);
  return (
    <>
      <Link href="/dashboard" className="vp-back-link">← Back to supplier workspace</Link>
      <div className="vp-case-header">
        <div><p className="vp-eyebrow">Supplier case</p><h1 className="vp-title">{caseData.supplier_name}</h1><p className="vp-case-id">CASE ID · {caseData.case_id}</p></div>
        <span className={`vp-badge ${statusClass(caseData.status)}`}>{caseData.status.replaceAll("_", " ")}</span>
      </div>
      <CaseWorkspace caseId={caseData.case_id} findings={caseData.findings} jobStatus={caseData.job_status} />
    </>
  );
}



function CaseSkeleton() {
  return <div><div className="vp-skeleton" style={{ width: 100, height: 12, marginBottom: 24 }} /><div className="vp-skeleton" style={{ width: "40%", height: 32, marginBottom: 12 }} /><div className="vp-skeleton" style={{ width: "22%", height: 10, marginBottom: 28 }} /><div className="vp-workspace-grid"><div className="vp-skeleton" style={{ height: 520 }} /><div className="vp-skeleton" style={{ height: 520 }} /></div></div>;
}

export default async function CasePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <main className="vp-container"><Suspense fallback={<CaseSkeleton />}><CaseContent id={id} /></Suspense></main>;
}
