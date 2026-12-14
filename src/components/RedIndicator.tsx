"use client";

import Link from "next/link";
import type { GameState } from "@/utils/game/constants";

export function RedIndicator({
  gameState,
  morseWarning,
  signalAvailable,
  textFallbackAvailable,
}: {
  gameState: GameState;
  morseWarning: boolean;
  signalAvailable: boolean;
  textFallbackAvailable: boolean;
}) {
  const available = signalAvailable && gameState === "ACTIVE";
  return (
    <div className="signal-display" aria-label="Optional Morse signal">
      {morseWarning && !available && (
        <p className="panel-copy" role="status">MORSE-S1 signal pending.</p>
      )}
      {available && (
        <p className="panel-copy" role="status">
          Morse signal available. <Link className="text-link" href="/morse-code">Open playback controls</Link>
        </p>
      )}
      {available && textFallbackAvailable && (
        <p className="panel-copy">Static dot-dash transcript available on the Morse page.</p>
      )}
    </div>
  );
}
