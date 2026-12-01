import Link from "next/link";
import UploadCase from "@/components/UploadCase";
import { API_BASE } from "@/lib/api";
import DeleteCaseButton from "@/components/DeleteCaseButton";
import { Suspense } from "react";

interface CaseSummary {
  case_id: string;
  supplier_name: string;
  status: string;
  created_at: string;
  findings_count?: number;
  max_severity?: string | null;
}

async function fetchCases(): Promise<CaseSummary[]> {
  try {
    const res = await fetch(`${API_BASE}/cases`, {
      cache: "no-store",
    });
    if (!res.ok) return [];
    return res.json();
  } catch {
    return [];
  }
}

async function CaseList() {
  const cases = await fetchCases();

  if (cases.length === 0) {
    return <p className="text-gray-500">No cases yet. Upload one to get started.</p>;
  }

  return (
    <ul className="space-y-2">
      {cases.map((c) => {
        const count = c.findings_count ?? 0;
        const sev = c.max_severity?.toLowerCase();

        return (
          <li
            key={c.case_id}
            className="border rounded p-3 hover:bg-gray-50 transition-colors flex items-center justify-between gap-4"
          >
            <Link href={`/cases/${c.case_id}`} className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-medium truncate">{c.supplier_name}</span>

                {sev && (
                  <span
                    className={`text-xs font-semibold px-2 py-0.5 rounded uppercase ${
                      sev === "critical"
                        ? "bg-red-100 text-red-700"
                        : sev === "high"
                        ? "bg-orange-100 text-orange-700"
                        : "bg-amber-100 text-amber-700"
                    }`}
                  >
                    {sev}
                  </span>
                )}

                {count > 0 && (
                  <span className="text-xs px-2 py-0.5 rounded bg-gray-100 text-gray-700">
                    {count} {count === 1 ? "finding" : "findings"}
                  </span>
                )}
              </div>

              <p className="text-xs text-gray-500 mt-1">
                {c.case_id} · {new Date(c.created_at).toLocaleString()}
              </p>
            </Link>

            <div className="flex items-center gap-2 shrink-0">
              <span
                className={`text-xs px-2 py-0.5 rounded ${
                  c.status === "approved"
                    ? "bg-green-100 text-green-700"
                    : c.status === "rejected"
                    ? "bg-red-100 text-red-700"
                    : "bg-yellow-100 text-yellow-700"
                }`}
              >
                {c.status}
              </span>
              <DeleteCaseButton caseId={c.case_id} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export default function Dashboard() {
  return (
    <main className="p-8 max-w-6xl mx-auto">
      <h1 className="text-2xl font-bold mb-6">VendorPilot Dashboard</h1>

      <div className="grid grid-cols-3 gap-8">
        <div className="col-span-1">
          <UploadCase />
        </div>

        <div className="col-span-2">
          <h2 className="text-lg font-semibold mb-3">Cases</h2>
          <Suspense fallback={<p className="text-gray-500">Loading cases...</p>}>
            <CaseList />
          </Suspense>
        </div>
      </div>
    </main>
  );
}