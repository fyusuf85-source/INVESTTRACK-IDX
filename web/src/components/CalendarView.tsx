"use client";

import { useEffect, useState } from "react";
import { useSearchParams, usePathname } from "next/navigation";
import Link from "next/link";

type CalendarEvent = {
  id: string;
  title: string;
  date: string;
  description: string;
  type: "transaction" | "dividend" | "job" | "deadline";
};

export function CalendarView() {
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const pathname = usePathname();
  const searchParams = useSearchParams();

  useEffect(() => {
    async function load() {
      try {
        const resp = await fetch("/api/calendar?limit=30", {
          cache: "no-store",
        });
        if (!resp.ok) throw new Error("Kalender tidak dapat dimuat");
        const data = await resp.json();
        setEvents(data.events || []);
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
      <div className="calendar-view">
        <span>Memuat kalender&hellip;</span>
      </div>
    );
  }

  return (
    <div className="calendar-view">
      <h2>Kalender Investasi</h2>
      <p className="muted">
        {events.length} acara ditemukan
      </p>

      {events.length === 0 && (
        <p className="muted">
          Tidak ada acara dalam 30 hari terakhir.
        </p>
      )}

      <ul className="event-list">
        {events.map((ev) => (
          <li
            key={ev.id}
            className={`event-item event-${ev.type}`}
            style={{
              borderLeftColor:
                ev.type === "transaction"
                  ? "#39a86e"
                  : ev.type === "dividend"
                  ? "#5b8fbf"
                  : ev.type === "job"
                  ? "#8b5cf6"
                  : "#d29a45",
            }}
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