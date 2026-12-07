"use client";

import Link from "next/link";

export function DashboardNavLinks() {
  return (
    <nav className="dashboard-nav" style={{ marginTop: "2rem", padding: "1rem", borderTop: "1px solid #ddd" }}>
      <ul style={{ display: "flex", gap: "1rem", listStyle: "none" }}>
        <li>
          <Link href="/">Beranda</Link>
        </li>
        <li>
          <Link href="/portfolio">Portofolio</Link>
        </li>
        <li>
          <Link href="/reports">Laporan</Link>
        </li>
        <li>
          <Link href="/calendar">Kalender</Link>
        </li>
        <li>
          <Link href="/supervisor">Supervisor</Link>
        </li>
      </ul>
    </nav>
  );
}