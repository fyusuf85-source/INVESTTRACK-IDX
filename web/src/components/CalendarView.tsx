"use client";

import { useEffect, useState } from "react";

type CalendarEvent = {
  id: string;
  title: string;
  date: string;
  description: string;
  type: "transaction" | "dividend" | "job" | "deadline";
};

const TYPE_COLOR: Record<CalendarEvent["type"], string> = {
  transaction: "#39a86e",
  dividend: "#5b8fbf",
  job: "#8b5cf6",
  deadline: "#d29a45",
};

export function CalendarView({ limit }: { limit?: number }) {
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    async function load() {
      try {
        const resp = await fetch("/api/calendar", { cache: "no-store" });
        if (!resp.ok) throw new Error("Kalender tidak dapat dimuat.");
        const data = (await resp.json()) as { events?: CalendarEvent[] };
        setEvents(data.events || []);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Kalender tidak dapat dimuat.");
      } finally {
        setLoading(false);
      }
    }
    void load();
  }, []);

  if (loading) return <div className="app-loading"><span className="app-loading-mark">…</span>Memuat kalender…</div>;
  if (error) return <p className="notice error-notice">{error}</p>;

  const shown = typeof limit === "number" ? events.slice(0, limit) : events;

  return (
    <div className="calendar-view">
      {typeof limit !== "number" && <h2>Kalender investasi</h2>}
      {events.length === 0 && <p className="muted">Tidak ada acara dalam 30 hari terakhir.</p>}
      <ul className="event-list">
        {shown.map((ev) => (
          <li
            key={ev.id}
            className={`event-item event-${ev.type}`}
            style={{ borderLeft: `3px solid ${TYPE_COLOR[ev.type]}`, paddingLeft: 12 }}
          >
            <div className="event-date">{ev.date}</div>
            <div className="event-content">
              <strong>{ev.title}</strong>
              <div className="event-desc">{ev.description}</div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}