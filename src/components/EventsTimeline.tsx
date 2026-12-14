"use client";

import { useEffect, useState } from "react";

type EventItem = {
  event_code: string;
  release_minute: number | null;
  title_en: string;
  title_zh: string;
  body_en: string;
  body_zh: string;
  released_at: string | null;
};

function releaseTime(event: EventItem) {
  return event.release_minute === null
    ? "POST-GAME"
    : `T+${String(event.release_minute).padStart(2, "0")}:00`;
}

export function EventsTimeline() {
  const [events, setEvents] = useState<EventItem[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function refresh() {
      try {
        const response = await fetch("/api/events", { cache: "no-store" });
        if (!response.ok) throw new Error("Events could not be loaded.");
        const released = (await response.json()) as EventItem[];
        if (active) {
          setEvents(released);
          setError("");
        }
      } catch {
        if (active) setError("The public event feed is temporarily unavailable.");
      }
    }

    void refresh();
    const timerId = window.setInterval(() => void refresh(), 5000);
    return () => {
      active = false;
      window.clearInterval(timerId);
    };
  }, []);

  return (
    <div className="page-shell events-page">
      <header className="page-heading">
        <div>
          <span className="section-label">PUBLIC RELEASE LOG</span>
          <h1>Events</h1>
          <p>Only announcements already released by the Guardian appear here.</p>
        </div>
        <span className="status-badge released">AUTO-REFRESH</span>
      </header>

      {error && <p className="error-state" role="status">{error}</p>}
      {events.length === 0 ? (
        <div className="empty-state">No public announcements have been released yet.</div>
      ) : (
        <ol className="events-grid">
          {events.map((event, index) => (
            <li className="event-grid-item" key={`${event.event_code}-${index}`}>
              <article className={`event-card panel${index === events.length - 1 ? " is-latest" : ""}`}>
                <div className="event-card-topline">
                  <span className="event-card-number mono">{event.event_code}</span>
                  <span className="event-card-time mono">{releaseTime(event)}</span>
                </div>
                <h2 className="event-card-title">{event.title_en}</h2>
                <h3 className="event-card-title-zh" lang="zh">{event.title_zh}</h3>
                <div className="event-card-description">
                  <p>{event.body_en}</p>
                  <p lang="zh">{event.body_zh}</p>
                </div>
                {event.released_at && (
                  <time className="event-card-released-at mono" dateTime={event.released_at}>
                    RELEASED · {new Date(event.released_at).toLocaleTimeString()}
                  </time>
                )}
              </article>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
