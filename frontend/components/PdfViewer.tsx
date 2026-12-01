"use client";

import { API_BASE } from "@/lib/api";
import { useState, useEffect,useCallback } from "react";
import { Document, Page, pdfjs } from "react-pdf";
import "react-pdf/dist/Page/AnnotationLayer.css";
import "react-pdf/dist/Page/TextLayer.css";

pdfjs.GlobalWorkerOptions.workerSrc = `//unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`;

interface PdfViewerProps {
  caseId: string;
  targetPage?: number;
  highlightText?:string;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function normalizeText(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}

export default function PdfViewer({ caseId, targetPage,highlightText, }: PdfViewerProps) {
  const [numPages, setNumPages] = useState<number>(0);
  const [pageNumber, setPageNumber] = useState<number>(targetPage || 1);

  // Sync when parent changes targetPage (finding click)
  useEffect(() => {
    if (targetPage && targetPage !== pageNumber) {
      setPageNumber(targetPage);
    }
  }, [targetPage,pageNumber]);

  const fileUrl = `${API_BASE}/cases/${caseId}/document`;

  function onDocumentLoadSuccess({ numPages }: { numPages: number }) {
    setNumPages(numPages);
  }

  const customTextRenderer = useCallback(
    ({ str }: { str: string }) => {
      const safeStr = escapeHtml(str);
      const needle = normalizeText(highlightText || "");
      const chunk = normalizeText(str);

      // Avoid highlighting tiny punctuation/whitespace fragments unless meaningful
      if (!needle || !chunk || chunk.length < 2) {
        return safeStr;
      }

      if (needle.includes(chunk) || chunk.includes(needle)) {
        return `<mark style="background-color: #fef08a; padding: 0 2px; border-radius: 2px;">${safeStr}</mark>`;
      }

      return safeStr;
    },
    [highlightText]
  );

  return (
    <div className="border rounded p-4 bg-gray-50">
      <div className="flex items-center gap-2 mb-3">
        <button
          disabled={pageNumber <= 1}
          onClick={() => setPageNumber((p) => p - 1)}
          className="px-3 py-1 border rounded disabled:opacity-50"
        >
          Prev
        </button>
        <span className="text-sm">
          Page {pageNumber} / {numPages || "?"}
        </span>
        <button
          disabled={pageNumber >= numPages}
          onClick={() => setPageNumber((p) => p + 1)}
          className="px-3 py-1 border rounded disabled:opacity-50"
        >
          Next
        </button>
      </div>

      <Document
        file={fileUrl}
        onLoadSuccess={onDocumentLoadSuccess}
        loading={<p className="text-gray-500">Loading PDF...</p>}
        error={<p className="text-red-500">Failed to load PDF.</p>}
      >
        <Page pageNumber={pageNumber} width={500} customTextRenderer={customTextRenderer} />
      </Document>
    </div>
  );
}