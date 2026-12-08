"use client";

import { useEffect, useState } from "react";
import { useSearchParams, usePathname } from "next/navigation";
import Link from "next/link";

type JobHealth = {
  name: string;
  label: string;
  state: "ok" | "running" | "partial" | "failed" | "never";
  lastRun: {
    startedAt: string;
    finishedAt: string;
    duration: string;
  } | null;
};

type SupervisorStats = {
  totalTransactions: number;
  totalDividends: number;
  totalCostBasis: string;
  totalMarketValue: string;
  portfolioValue: string;
  auditEvents: number;
};

export function SupervisorPanel() {
  const [jobHealth, setJobHealth] = useState<JobHealth[]>([]);
  const [stats, setStats] = useState<SupervisorStats>({
    totalTransactions: 0,
    totalDividends: 0,
    totalCostBasis: "Rp0",
    totalMarketValue: "Rp0",
    portfolioValue: "Rp0",
    auditEvents: 0,
  });
  const [loading, setLoading] = useState(true);
  const pathname = usePathname();
  const searchParams = useSearchParams();

  useEffect(() => {
    async function load() {
      try {
        const resp = await fetch("/api/supervisor?limit=30", {
          cache: "no-store",
        });
        if (!resp.ok) throw new Error("Supervisor tidak dapat dimuat");
        const data = await resp.json();
        setJobHealth(data.jobHealth || []);
        setStats(data.stats || {
          totalTransactions: 0,
          totalDividends: 0,
          totalCostBasis: "Rp0",
          totalMarketValue: "Rp0",
          portfolioValue: "Rp0",
          auditEvents: 0,
        });
        setLoading(false);
      } catch (e) {
        console.error(e);
        setLoading(false);
      }
    }
    load();
  }, [pathname]);

  if (loading) {
    return (
      <div className="supervisor-panel">
        <span>Memuat supervisor&hellip;</span>
      </div>
    );
  }

  const stateColor = (state: string) => {
    switch (state) {
      case "ok":
        return "ok";
      case "running":
        return "running";
      case "partial":
        return "partial";
      case "failed":
        return "failed";
      default:
        return "never";
    }
  };

  return (
    <div className="supervisor-panel">
      <h2>Supervisor Sistem</h2>

      {/* Job Health Summary */}
      <div className="job-health-summary">
        {jobHealth.map((job) => (
          <div
            key={job.name}
            className={`job-item job-${stateColor(job.state)}`}
            style={{ borderLeftColor: "#" + (job.state === "ok" ? "39a86e" : job.state === "running" ? "f6e05e" : job.state === "partial" ? "fbbf24" : "f87171") }}
          >
            <span className="job-label">{job.label}</span>
            <span className="job-state">{job.state === "ok" ? "OK" : job.state}</span>
            <span className="job-duration">
              {job.lastRun?.duration || "—"}
            </span>
          </div>
        ))}
      </div>

      {/* Stats Overview */}
      <div className="stats-overview">
        <div className="stat-card">
          <span className="stat-value">{stats.totalTransactions}</span>
          <span className="stat-label">Transaksi</span>
        </div>
        <div className="stat-card">
          <span className="stat-value">{stats.totalDividends}</span>
          <span className="stat-label">Dividen</span>
        </div>
        <div className="stat-card">
          <span className="stat-value">{stats.totalCostBasis}</span>
          <span className="stat-label">Cost Basis</span>
        </div>
        <div className="stat-card">
          <span className="stat-value">{stats.totalMarketValue}</span>
          <span className="stat-label">Market Value</span>
        </div>
        <div className="stat-card">
          <span className="stat-value">{stats.portfolioValue}</span>
          <span className="stat-label">Portofolio</span>
        </div>
        <div className="stat-card">
          <span className="stat-value">{stats.auditEvents}</span>
          <span className="stat-label">Audit</span>
        </div>
      </div>
    </div>
  );
}