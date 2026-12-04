import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "VendorPilot AI | Supplier Assurance",
  description: "Review supplier documents, identify compliance issues, and manage verification workflows.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <div className="vp-shell">
          <header className="vp-topbar">
            <a href="/dashboard" className="vp-brand" aria-label="VendorPilot AI dashboard">
              <span className="vp-brand-mark">V</span>
              <span>VendorPilot <span style={{ color: "#315efb" }}>AI</span></span>
              <span className="vp-brand-sub">Supplier assurance</span>
            </a>
            <div className="vp-topbar-right">
              <span className="vp-topbar-context">Document intelligence workspace</span>
              <span className="vp-avatar" aria-hidden="true">VP</span>
            </div>
          </header>
          {children}
          <footer className="vp-footer">VendorPilot AI · Supplier document review workspace</footer>
        </div>
      </body>
    </html>
  );
}
