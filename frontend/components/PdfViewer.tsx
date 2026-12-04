"use client";

import { API_BASE } from "@/lib/api";
import { useCallback, useEffect, useRef, useState } from "react";
import { Document, Page, pdfjs } from "react-pdf";
import "react-pdf/dist/Page/AnnotationLayer.css";
import "react-pdf/dist/Page/TextLayer.css";

pdfjs.GlobalWorkerOptions.workerSrc = `//unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`;

interface PdfViewerProps { caseId: string; targetPage?: number; highlightText?: string; }

function escapeHtml(text: string) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function normalizeText(text: string) { return text.toLowerCase().replace(/\s+/g, " ").trim(); }

export default function PdfViewer({ caseId, targetPage, highlightText }: PdfViewerProps) {
  const [numPages, setNumPages] = useState(0);
  const [pageNumber, setPageNumber] = useState(targetPage || 1);
  const [pageWidth, setPageWidth] = useState(520);
  const [loadError, setLoadError] = useState(false);
  const canvasRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!canvasRef.current) return;
    const element = canvasRef.current;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width;
      if (width) setPageWidth(Math.max(240, Math.min(760, Math.floor(width - 36))));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (targetPage && targetPage >= 1) setPageNumber(targetPage);
  }, [targetPage]);

  useEffect(() => {
    if (numPages > 0 && pageNumber > numPages) setPageNumber(numPages);
  }, [numPages, pageNumber]);

  const customTextRenderer = useCallback(({ str }: { str: string }) => {
    const safeText = escapeHtml(str);
    const needle = normalizeText(highlightText || "");
    const chunk = normalizeText(str);
    if (!needle || !chunk || chunk.length < 2) return safeText;
    if (needle.includes(chunk) || chunk.includes(needle)) return `<mark style="background:#ffed9e;padding:0 2px;border-radius:3px">${safeText}</mark>`;
    return safeText;
  }, [highlightText]);

  const fileUrl = `${API_BASE}/cases/${caseId}/document`;

  return (
    <>
      <div className="vp-pdf-toolbar">
        <span className="vp-muted" style={{ fontSize: 11 }}>Page <strong style={{ color: "#344054" }}>{pageNumber}</strong> of {numPages || "—"}</span>
        <div style={{ display: "flex", gap: 7 }}>
          <button type="button" className="vp-button vp-button-secondary" style={{ minHeight: 32, padding: "0 11px" }} onClick={() => setPageNumber((page) => Math.max(1, page - 1))} disabled={pageNumber <= 1 || !numPages}>← Previous</button>
          <button type="button" className="vp-button vp-button-secondary" style={{ minHeight: 32, padding: "0 11px" }} onClick={() => setPageNumber((page) => Math.min(numPages, page + 1))} disabled={!numPages || pageNumber >= numPages}>Next →</button>
        </div>
      </div>
      <div className="vp-pdf-canvas" ref={canvasRef}>
        {loadError ? <div className="vp-alert vp-alert-error">The original PDF could not be loaded. Try refreshing the case.</div> : (
          <Document file={fileUrl} onLoadSuccess={({ numPages: count }) => { setNumPages(count); setLoadError(false); }} onLoadError={() => setLoadError(true)} loading={<div className="vp-skeleton" style={{ width: "100%", height: 420 }} />} error={<div className="vp-alert vp-alert-error">Failed to load the original PDF.</div>}>
            <div className="vp-pdf-page"><Page pageNumber={pageNumber} width={pageWidth} customTextRenderer={customTextRenderer} renderTextLayer renderAnnotationLayer /></div>
          </Document>
        )}
      </div>
    </>
  );
}
