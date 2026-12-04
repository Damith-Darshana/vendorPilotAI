"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { API_BASE } from "@/lib/api";

export default function DeleteCaseButton({ caseId }: { caseId: string }) {
  const [deleting, setDeleting] = useState(false);
  const router = useRouter();

  async function handleDelete() {
    const confirmed = window.confirm(`Delete case ${caseId}? This permanently removes its case records and uploaded document.`);
    if (!confirmed) return;
    setDeleting(true);
    try {
      const response = await fetch(`${API_BASE}/cases/${caseId}`, { method: "DELETE" });
      if (!response.ok) throw new Error((await response.text()) || "The case could not be deleted.");
      router.refresh();
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "The case could not be deleted.");
      setDeleting(false);
    }
  }

  return <button type="button" className="vp-icon-button" onClick={handleDelete} disabled={deleting} aria-label={`Delete case ${caseId}`} title="Delete case">{deleting ? "…" : "×"}</button>;
}
