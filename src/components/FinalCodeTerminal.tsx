"use client";

import { FormEvent, useEffect, useState } from "react";

type State = {
  open: boolean;
  unavailable?: boolean;
  p12Status?: "OPEN" | "HOLD" | "FINAL_LOCK" | "SUCCESS";
  gameStatus?: "ACTIVE" | "ENDED_SUCCESS" | "ENDED_HTW" | "ENDED_NO_WIN";
  holdExpiresAt?: string | null;
  elapsedSeconds?: number;
};

export function FinalCodeTerminal({ compact = false }: { compact?: boolean }) {
  const [state, setState] = useState<State | null>(null);
  const [code, setCode] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [now, setNow] = useState(0);

  async function refresh() {
    try {
      const response = await fetch("/api/final-code", { cache: "no-store" });
      if (!response.ok) throw new Error("Terminal status could not be loaded.");
      setState(await response.json() as State);
      setNow(Date.now());
    } catch {
      setState({ open: false, unavailable: true });
    }
  }

  useEffect(() => {
    const initialId = window.setTimeout(() => void refresh(), 0);
    const intervalId = window.setInterval(() => void refresh(), 3000);
    const clockId = window.setInterval(() => setNow(Date.now()), 250);
    return () => {
      window.clearTimeout(initialId);
      window.clearInterval(intervalId);
      window.clearInterval(clockId);
    };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setMessage("");
    try {
      const response = await fetch("/api/final-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const result = await response.json() as { succeeded?: boolean; message?: string; error?: string };
      if (result.succeeded) {
        setState({ open: false, p12Status: "SUCCESS", gameStatus: "ENDED_SUCCESS" });
        window.dispatchEvent(new Event("p12-success"));
        return;
      } else {
        setMessage(result.message ?? result.error ?? "NO MATCHING AUTHORIZATION");
      }
      await refresh();
    } catch {
      setMessage("Submission could not be processed. Please retry when service is available.");
    } finally {
      setLoading(false);
    }
  }

  if (
    state?.p12Status === "SUCCESS" ||
    state?.gameStatus === "ENDED_SUCCESS" ||
    state?.gameStatus === "ENDED_HTW" ||
    state?.gameStatus === "ENDED_NO_WIN"
  ) {
    return null;
  }

  if (state?.unavailable) {
    return (
      <div className="terminal-state" role="alert">
        <span className="eyebrow">AUTHORIZATION CHANNEL</span>
        <h2>TERMINAL STATUS UNAVAILABLE</h2>
        <p>Code entry is disabled until the server connection is restored.</p>
      </div>
    );
  }

  const held = state?.p12Status === "HOLD";
  const locked = state?.p12Status === "FINAL_LOCK";
  const holdRemaining =
    held && state?.holdExpiresAt
      ? Math.max(0, Math.ceil((Date.parse(state.holdExpiresAt) - now) / 1000))
      : 0;

  const content = held ? (
    <div className="terminal-state" role="status">
      <span className="eyebrow">AUTHORIZATION CHANNEL</span>
      <h2>AUTHORIZATION TEMPORARILY HELD</h2>
      <p className="terminal-countdown mono">{Math.floor(holdRemaining / 60)}:{String(holdRemaining % 60).padStart(2, "0")}</p>
      <p>Code submissions are disabled during the hold.</p>
    </div>
  ) : locked ? (
    <div className="terminal-state" role="status">
      <span className="eyebrow">AUTHORIZATION CHANNEL</span>
      <h2>EXECUTIVE AUTHORIZATION LOCKED</h2>
      <p>Rejecting website and paper fallback attempts until T+75.</p>
    </div>
  ) : state?.open ? (
    <form className="authorization-form" onSubmit={submit}>
      <label htmlFor="p12-code">FINAL CODE</label>
      <input
        autoComplete="off"
        disabled={loading}
        id="p12-code"
        maxLength={200}
        onChange={(event) => setCode(event.target.value)}
        value={code}
        required
      />
      <button className="primary-action" disabled={loading} type="submit">
        {loading ? "VERIFYING..." : "SUBMIT"}
      </button>
      {message && <p className="terminal-response" role="alert">{message}</p>}
    </form>
  ) : (
    <div className="terminal-state" role="status">
      <span className="eyebrow">AUTHORIZATION CHANNEL</span>
      <h2>FINAL CODE LOCKED</h2>
      <p>Available at T+57 when the game is active.</p>
    </div>
  );

  if (compact) {
    return (
      <section className="compact-final-code" aria-label="Final code entry">
        <h2>FINAL CODE · P12</h2>
        {content}
      </section>
    );
  }
  return (
    <main className="page-shell">
      <header className="page-heading">
        <div>
          <span className="section-label">H-001 AUTHORIZATION</span>
          <h1>FINAL CODE</h1>
        </div>
      </header>
      <section className="authorization-terminal panel">{content}</section>
    </main>
  );
}
