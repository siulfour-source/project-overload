import { NextResponse } from "next/server";
import { normalizeFinalCode, PROJECT_EVERGREEN_P12 } from "@/utils/game/final-code";
import {
  FINAL_CODE_RELEASE_SECONDS,
  getGameRuntime,
} from "@/utils/game/runtime";

async function availability() {
  const runtime = await getGameRuntime();
  const board = runtime.board as Record<string, unknown>;
  return {
    open:
      runtime.gameState === "ACTIVE" &&
      runtime.elapsedSeconds >= FINAL_CODE_RELEASE_SECONDS &&
      runtime.elapsedSeconds < 4500 &&
      board.p12_status === "OPEN",
    p12Status: board.p12_status ?? "OPEN",
    holdExpiresAt: board.hold_expires_at ?? null,
    lockUntil: board.lock_until ?? null,
    gameStatus: board.game_status ?? "ACTIVE",
    elapsedSeconds: runtime.elapsedSeconds,
  };
}

export async function GET() {
  try {
    const result = await availability();
    return NextResponse.json(result, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return NextResponse.json(
      { open: false, error: "Final Code status is temporarily unavailable." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}

export async function POST(request: Request) {
  let code: unknown;
  try {
    code = (await request.json() as { code?: unknown }).code;
  } catch {
    return NextResponse.json({ error: "Invalid submission." }, { status: 400 });
  }
  if (typeof code !== "string" || code.length > 200) {
    return NextResponse.json({ error: "Invalid submission." }, { status: 400 });
  }

  let runtime;
  try {
    runtime = await getGameRuntime();
  } catch {
    return NextResponse.json(
      { error: "Final Code status is temporarily unavailable." },
      { status: 503 },
    );
  }
  const { data, error } = await runtime.admin.rpc("guardian_submit_p12", {
    p_succeeded: normalizeFinalCode(code) === normalizeFinalCode(PROJECT_EVERGREEN_P12),
    p_action_source: "web",
  });
  if (error) {
    return NextResponse.json(
      { error: "Submission could not be processed." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  const result = data as {
    accepted?: boolean;
    message?: string;
    error?: string;
  };
  if (result.accepted) {
    return NextResponse.json(
      { succeeded: true, message: "AUTHORIZATION ACCEPTED" },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  return NextResponse.json(
    {
      succeeded: false,
      message: result.error ?? result.message ?? "NO MATCHING AUTHORIZATION",
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
