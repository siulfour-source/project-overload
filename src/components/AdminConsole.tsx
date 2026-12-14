"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { FinalTerminalAdminControls } from "@/components/FinalTerminalAdminControls";
import { STATUS_VARIABLES } from "@/utils/game/status-variables";

type Data = {
  board: {
    game_state: "READY" | "ACTIVE" | "PAUSED" | "STOPPED" | "COMPLETED";
    game_status: "READY" | "ACTIVE" | "PAUSED" | "STOPPED" | "ENDED_SUCCESS" | "ENDED_HTW" | "ENDED_NO_WIN";
    elapsed_seconds: number;
    p12_status: "OPEN" | "HOLD" | "FINAL_LOCK" | "SUCCESS";
    statuses: Record<(typeof STATUS_VARIABLES)[number]["key"], string | null>;
    operation_status_en: string;
    operation_status_zh: string;
  };
};

function time(seconds: number) {
  const safe = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(safe / 60)).padStart(2, "0")}:${String(safe % 60).padStart(2, "0")}`;
}

export function AdminConsole() {
  const [data, setData] = useState<Data | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [reason, setReason] = useState("");
  const [statusReason, setStatusReason] = useState("");
  const [statusDraft, setStatusDraft] = useState<Record<(typeof STATUS_VARIABLES)[number]["key"], string>>({
    city_stability: "",
    infection_index: "",
    power_grid: "",
    network_integrity: "",
    public_trust: "",
    radiation_index: "",
  });
  const statusDraftInitialized = useRef(false);

  async function refresh() {
    const main = await fetch("/api/admin", { cache: "no-store" });
    if (!main.ok) throw new Error("Staff controls could not be loaded.");
    const nextData = await main.json() as Data;
    setData(nextData);
    if (!statusDraftInitialized.current) {
      setStatusDraft({
        city_stability: nextData.board.statuses.city_stability ?? "",
        infection_index: nextData.board.statuses.infection_index ?? "",
        power_grid: nextData.board.statuses.power_grid ?? "",
        network_integrity: nextData.board.statuses.network_integrity ?? "",
        public_trust: nextData.board.statuses.public_trust ?? "",
        radiation_index: nextData.board.statuses.radiation_index ?? "",
      });
      statusDraftInitialized.current = true;
    }
  }

  useEffect(() => {
    const load = () => {
      void refresh().catch((e) => setError(e instanceof Error ? e.message : "Load failed."));
    };
    const initialId = window.setTimeout(load, 0);
    const intervalId = window.setInterval(load, 3000);
    return () => {
      window.clearTimeout(initialId);
      window.clearInterval(intervalId);
    };
  }, []);

  async function mainAction(action: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, reason }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Staff action failed.");
      await refresh();
      setNotice(action === "end_game" ? "Game force-stopped and action logged." : "Timer action completed.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Staff action failed.");
    } finally {
      setBusy(false);
    }
  }

  async function publishEvent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await mainActionPayload("release_event", {
      eventCode: String(form.get("eventCode")),
      reason: String(form.get("eventReason")),
    });
  }

  async function mainActionPayload(action: string, payload: Record<string, unknown>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...payload }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Staff action failed.");
      await refresh();
      setNotice("Event released.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Staff action failed.");
    } finally {
      setBusy(false);
    }
  }

  async function updateStatuses(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_status",
          statuses: statusDraft,
          reason: statusReason,
          operationStatusEn: data?.board.operation_status_en ?? "OPERATION ACTIVE",
          operationStatusZh: data?.board.operation_status_zh ?? "行動進行中",
        }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Status values could not be updated.");
      await refresh();
      setNotice("Six fictional status values updated.");
      setStatusReason("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Status values could not be updated.");
    } finally {
      setBusy(false);
    }
  }

  const state = data?.board.game_state;
  const elapsed = data?.board.elapsed_seconds ?? 0;

  return (
    <main className="admin-console page-shell">
      <header className="page-heading">
        <div>
          <span className="section-label">STAFF ONLY</span>
          <h1>ADMIN CONTROL</h1>
        </div>
      </header>
      {error && <p className="error-state" role="alert">{error}</p>}
      {notice && <p className="notice-state" role="status">{notice}</p>}
      <section className="panel admin-section">
        <h2>Timer</h2>
        <p className="mono">T+{time(elapsed)} · {state ?? "LOADING"}</p>
        <div className="admin-actions">
          <button className="primary-action" disabled={busy || state !== "READY"} onClick={() => void mainAction("start_game")}>START</button>
          <button className="secondary-action" disabled={busy || state !== "ACTIVE"} onClick={() => void mainAction("pause_game")}>PAUSE</button>
          <button className="secondary-action" disabled={busy || state !== "PAUSED"} onClick={() => void mainAction("resume_game")}>RESUME</button>
          <button
            className="danger-action"
            disabled={busy || state !== "COMPLETED" || data?.board.game_status === "ENDED_SUCCESS"}
            onClick={() => void mainAction("reset_game")}
          >
            RESET AFTER COMPLETION
          </button>
        </div>
        <label className="admin-force-stop" htmlFor="force-stop-reason">Force-stop reason</label>
        <input id="force-stop-reason" maxLength={300} value={reason} onChange={(event) => setReason(event.target.value)} />
        <button className="danger-action" disabled={busy || !reason.trim() || !["ACTIVE", "PAUSED", "STOPPED"].includes(state ?? "")} onClick={() => void mainAction("end_game")}>FORCE-STOP</button>
      </section>

      <section className="panel admin-section">
        <h2>Six fictional status values</h2>
        <form className="admin-actions" onSubmit={(event) => void updateStatuses(event)}>
          {STATUS_VARIABLES.map(({ key, label }) => (
            <label className="grid gap-1 text-sm" htmlFor={`status-${key}`} key={key}>
              {label}
              <input
                id={`status-${key}`}
                maxLength={40}
                onChange={(event) => setStatusDraft((current) => ({ ...current, [key]: event.target.value }))}
                required
                value={statusDraft[key]}
              />
            </label>
          ))}
          <label className="grid gap-1 text-sm" htmlFor="status-change-reason">
            Change reason
            <input
              id="status-change-reason"
              maxLength={300}
              onChange={(event) => setStatusReason(event.target.value)}
              required
              value={statusReason}
            />
          </label>
          <button className="primary-action" disabled={busy || !data} type="submit">UPDATE VALUES</button>
        </form>
      </section>

      <section className="panel admin-section">
        <h2>Publish scheduled event</h2>
        <form onSubmit={publishEvent} className="admin-actions">
          <select name="eventCode" defaultValue="E01" aria-label="Event code">
            {["E01","E02","E03","E04","E05","E06","E07","E08","E09","E10","E11","E12","E13","E14","E15","E16","E17"].map((code) => <option key={code}>{code}</option>)}
          </select>
          <input name="eventReason" required maxLength={300} placeholder="Release reason" />
          <button className="primary-action" disabled={busy} type="submit">PUBLISH</button>
        </form>
      </section>

      <FinalTerminalAdminControls />
    </main>
  );
}
