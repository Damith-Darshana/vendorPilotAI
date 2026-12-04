import Link from "next/link";
import { Suspense } from "react";
import UploadCase from "@/components/UploadCase";
import DeleteCaseButton from "@/components/DeleteCaseButton";
import { API_BASE } from "@/lib/api";

interface CaseSummary {
  case_id: string;
  supplier_name: string;
  status: string;
  created_at: string;
  findings_count?: number;
  max_severity?: string | null;
}

async function fetchCases(): Promise<{ cases: CaseSummary[]; unavailable: boolean }> {
  try {
    const response = await fetch(`${API_BASE}/cases`, { cache: "no-store" });
    if (!response.ok) return { cases: [], unavailable: true };
    const data: unknown = await response.json();
    if (!Array.isArray(data)) return { cases: [], unavailable: true };
    return { cases: data as CaseSummary[], unavailable: false };
  } catch {
    return { cases: [], unavailable: true };
  }
}

function statusClass(status: string) {
  const normalized = (status || "").toLowerCase();
  if (normalized === "approved") return "vp-status-approved";
  if (normalized === "rejected") return "vp-status-rejected";
  if (["needs_review", "awaiting_documents", "paused"].includes(normalized)) return "vp-status-review";
  if (["processing", "queued"].includes(normalized)) return "vp-status-processing";
  return "vp-status-neutral";
}

function severityClass(severity?: string | null) {
  const value = (severity || "").toLowerCase();
  if (value === "critical" || value === "high") return "vp-severity-high";
  if (value === "medium") return "vp-severity-medium";
  return "vp-severity-low";
}

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date unavailable" : date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

async function CaseList() {
  const { cases, unavailable } = await fetchCases();
  if (unavailable) {
    return <div className="vp-alert vp-alert-error">The case list could not be loaded. Check the API connection and refresh this page.</div>;
  }
  if (cases.length === 0) {
    return <div className="vp-empty"><div className="vp-empty-icon">▤</div><div className="vp-empty-title">No supplier cases yet</div><p className="vp-empty-copy">Upload a supplier document to start its review. Your processed cases will appear here.</p></div>;
  }

  return (
    <div className="vp-case-list">
      {cases.map((item) => {
        const count = item.findings_count ?? 0;
        const severity = item.max_severity;
        return (
          <div className="vp-case-row" key={item.case_id}>
            <div className="vp-case-icon" aria-hidden="true">{(item.supplier_name || "S").trim().charAt(0).toUpperCase()}</div>
            <Link href={`/cases/${item.case_id}`} className="vp-case-main">
              <span className="vp-case-name">{item.supplier_name || "Unnamed supplier"}</span>
              <div className="vp-case-meta">{item.case_id} · {formatDate(item.created_at)} · {count} {count === 1 ? "finding" : "findings"}</div>
            </Link>
            <div className="vp-case-actions">
              {severity && <span className={`vp-badge ${severityClass(severity)}`}>{severity}</span>}
              <span className={`vp-badge ${statusClass(item.status)}`}>{(item.status || "unknown").replaceAll("_", " ")}</span>
              <DeleteCaseButton caseId={item.case_id} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function CaseListFallback() {
  return <div className="vp-case-list">{[1, 2, 3].map((n) => <div className="vp-case-row" key={n}><div className="vp-skeleton" style={{ width: 40, height: 40 }} /><div style={{ flex: 1 }}><div className="vp-skeleton" style={{ width: "42%", height: 12 }} /><div className="vp-skeleton" style={{ width: "65%", height: 9, marginTop: 9 }} /></div></div>)}</div>;
}

async function DashboardStats() {
  const { cases, unavailable } = await fetchCases();
  const review = cases.filter((item) => ["needs_review", "awaiting_documents"].includes((item.status || "").toLowerCase())).length;
  const approved = cases.filter((item) => (item.status || "").toLowerCase() === "approved").length;
  const rejected = cases.filter((item) => (item.status || "").toLowerCase() === "rejected").length;
  const active = cases.filter((item) => ["queued", "processing"].includes((item.status || "").toLowerCase())).length;
  const stats = [
    { label: "Total cases", value: unavailable ? "—" : cases.length, note: "All supplier submissions" },
    { label: "In progress", value: unavailable ? "—" : active, note: "Queued or processing" },
    { label: "Needs attention", value: unavailable ? "—" : review, note: "Requires reviewer action" },
    { label: "Approved", value: unavailable ? "—" : approved, note: `${rejected} rejected` },
  ];
  return <div className="vp-stats">{stats.map((stat) => <div className="vp-stat" key={stat.label}><span className="vp-stat-label">{stat.label}</span><strong className="vp-stat-value">{stat.value}</strong><span className="vp-stat-note">{stat.note}</span></div>)}</div>;
}

export default function Dashboard() {
  return (
    <main className="vp-container">
      <div className="vp-page-heading">
        <div><p className="vp-eyebrow">Overview</p><h1 className="vp-title">Supplier workspace</h1><p className="vp-subtitle">Review documents, track processing, and manage supplier decisions.</p></div>
        <span className="vp-badge vp-status-neutral">Workspace</span>
      </div>

      <Suspense fallback={<div className="vp-stats">{[1, 2, 3, 4].map((n) => <div className="vp-stat" key={n}><div className="vp-skeleton" style={{ height: 10, width: "60%" }} /><div className="vp-skeleton" style={{ height: 25, width: "35%", marginTop: 14 }} /></div>)}</div>}>
        <DashboardStats />
      </Suspense>

      <div className="vp-grid">
        <section><UploadCase /></section>
        <section className="vp-card vp-card-pad">
          <div className="vp-card-heading"><div><h2 className="vp-card-title">Supplier cases</h2><p className="vp-card-description">Latest submissions and their current review status.</p></div><span className="vp-badge vp-status-neutral">Live list</span></div>
          <Suspense fallback={<CaseListFallback />}><CaseList /></Suspense>
        </section>
      </div>
    </main>
  );
}
