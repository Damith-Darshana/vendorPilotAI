"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { API_BASE } from "@/lib/api";

interface DeleteCaseButtonProps {
  caseId: string;
}

export default function DeleteCaseButton({ caseId }: DeleteCaseButtonProps) {
  const [deleting, setDeleting] = useState(false);
  const router = useRouter();

  const handleDelete = async (e: React.MouseEvent) => {
    // Prevent clicking the button from also navigating to /cases/[caseId]
    e.preventDefault();
    e.stopPropagation();

    const confirmed = window.confirm(
      `Are you sure you want to delete case ${caseId}? This removes its records and PDF.`
    );
    if (!confirmed) return;

    setDeleting(true);
    try {
      const res = await fetch(`${API_BASE}/cases/${caseId}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || "Failed to delete case");
      }
      router.refresh();
    } catch (err: any) {
      alert(err.message || "Could not delete case.");
      setDeleting(false);
    }
  };

  return (
    <button
      type="button"
      onClick={handleDelete}
      disabled={deleting}
      className="text-xs px-2.5 py-1 rounded border border-red-200 text-red-600 hover:bg-red-50 disabled:opacity-50"
    >
      {deleting ? "Deleting..." : "Delete"}
    </button>
  );
}