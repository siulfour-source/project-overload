import { NextResponse } from "next/server";
import { containsPrivateClueReference } from "@/utils/game/announcement";
import {
  EVENT_RELEASE_MINUTES,
  isEventCode,
} from "@/utils/game/event-schedule";
import { PUBLIC_EVENT_GUIDE } from "@/utils/game/public-event-guide";
import { MORSE_SIGNAL_WORDS } from "@/utils/game/morse-signal";
import {
  FINAL_CODE_RELEASE_SECONDS,
  GAME_DURATION_SECONDS,
  MORSE_SIGNAL_RELEASE_SECONDS,
  getGameRuntime,
} from "@/utils/game/runtime";
import { getReleasedEvents } from "@/utils/game/released-events";

type PublicAnnouncement = {
  eventCode: string | null;
  titleEn: string;
  titleZh: string;
  bodyEn: string;
  bodyZh: string;
  releaseMinute: number | null;
  releasedAt: string;
};

function safeStatus(value: string | null) {
  return containsPrivateClueReference(value) ? null : value;
}

export async function GET() {
  try {
    const runtime = await getGameRuntime();
    const { data: events, error: eventsError } = await runtime.admin
          .from("events")
          .select("event_code, title_en, title_zh, body_en, body_zh, release_minute, released_at")
          .not("event_code", "is", null)
          .order("released_at", { ascending: true });

    if (eventsError) {
      return NextResponse.json(
        { error: "Public status is temporarily unavailable." },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }

    const releasedEvents = getReleasedEvents(
      events,
      runtime.board.game_started_at,
    );
    const eventAnnouncements: PublicAnnouncement[] = releasedEvents.flatMap((event) => {
      if (!isEventCode(event.event_code)) return [];
      if (event.event_code === "E18") return [];
      if (
        runtime.board.p12_status === "SUCCESS" &&
        runtime.board.p12_accepted_at &&
        Date.parse(event.released_at ?? "") > Date.parse(runtime.board.p12_accepted_at)
      ) {
        return [];
      }
      const releaseMinute = EVENT_RELEASE_MINUTES[event.event_code];
      if (releaseMinute === null || runtime.elapsedSeconds < releaseMinute * 60) return [];
      const guide = PUBLIC_EVENT_GUIDE[event.event_code];
      const useOfficialAnnouncement =
        event.event_code === "E03" || event.event_code === "E04";
      return [{
        eventCode: event.event_code,
        titleEn: guide.titleEn,
        titleZh: guide.titleZh,
        bodyEn: useOfficialAnnouncement || containsPrivateClueReference(event.body_en)
          ? guide.announcement.en
          : event.body_en,
        bodyZh: useOfficialAnnouncement || containsPrivateClueReference(event.body_zh)
          ? guide.announcement.zh
          : event.body_zh,
        releaseMinute: guide.releaseMinute,
        releasedAt: event.released_at!,
      }];
    });

    const latestAnnouncement =
      eventAnnouncements
        .sort((left, right) => Date.parse(left.releasedAt) - Date.parse(right.releasedAt))
        .at(-1) ?? null;
    const currentPublicEvent = latestAnnouncement;
    const morseSignalStartSeconds = MORSE_SIGNAL_RELEASE_SECONDS;
    const morseSignalAvailable =
      runtime.board.game_started_at !== null &&
      runtime.gameState === "ACTIVE" &&
      runtime.board.game_status === "ACTIVE" &&
      runtime.board.p12_status !== "SUCCESS" &&
      runtime.elapsedSeconds >= morseSignalStartSeconds;
    const morseTextFallbackAvailable =
      morseSignalAvailable;

    return NextResponse.json(
      {
        gameStatus: (runtime.board as Record<string, unknown>).game_status ?? "ACTIVE",
        p12: {
          status: (runtime.board as Record<string, unknown>).p12_status ?? "OPEN",
          gameStatus: (runtime.board as Record<string, unknown>).game_status ?? "ACTIVE",
          holdExpiresAt: (runtime.board as Record<string, unknown>).hold_expires_at ?? null,
          lockUntil: (runtime.board as Record<string, unknown>).lock_until ?? null,
          successAt: runtime.board.p12_accepted_at ?? null,
          actionSource: (runtime.board as Record<string, unknown>).p12_action_source ?? null,
        },
        statuses: {
          cityStability: safeStatus(runtime.board.city_stability),
          infectionIndex: safeStatus(runtime.board.infection_index),
          powerGrid: safeStatus(runtime.board.power_grid),
          networkIntegrity: safeStatus(runtime.board.network_integrity),
          publicTrust: safeStatus(runtime.board.public_trust),
          radiationIndex: safeStatus(runtime.board.radiation_index),
        },
        gameState: runtime.gameState,
        p12Status: runtime.board.p12_status,
        p12AcceptedAt: runtime.board.p12_accepted_at,
        p12ActionSource: runtime.board.p12_action_source,
        holdExpiresAt: runtime.board.hold_expires_at,
        lockUntil: runtime.board.lock_until,
        gameStartedAt: runtime.board.game_started_at,
        operationStatus: {
          en:
            runtime.gameState === "READY" ||
            containsPrivateClueReference(runtime.board.operation_status_en)
              ? runtime.gameState === "READY" ? "NOT STARTED" : "STATUS UNAVAILABLE"
              : runtime.board.operation_status_en,
          zh:
            runtime.gameState === "READY" ||
            containsPrivateClueReference(runtime.board.operation_status_zh)
              ? runtime.gameState === "READY" ? "尚未開始" : "狀態未能顯示"
              : runtime.board.operation_status_zh,
        },
        currentEventCode: currentPublicEvent?.eventCode ?? null,
        latestAnnouncement,
        timer: {
          running: runtime.running,
          elapsedSeconds: runtime.elapsedSeconds,
          remainingSeconds:
            runtime.gameState === "READY"
              ? GAME_DURATION_SECONDS
              : runtime.remainingSeconds,
        },
        finalCodeOpen:
          runtime.board.game_started_at !== null &&
          runtime.gameState === "ACTIVE" &&
          runtime.board.p12_status === "OPEN" &&
          runtime.elapsedSeconds >= FINAL_CODE_RELEASE_SECONDS &&
          runtime.elapsedSeconds < GAME_DURATION_SECONDS,
        morseWarning:
          runtime.board.game_started_at !== null &&
          runtime.gameState === "ACTIVE" &&
          runtime.elapsedSeconds >= Math.max(0, morseSignalStartSeconds - 30),
        signalAvailable: morseSignalAvailable,
        morseWords: morseSignalAvailable ? MORSE_SIGNAL_WORDS : null,
        morseSignalStartSeconds,
        morseTextFallbackAvailable,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      { error: "Public status is temporarily unavailable." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
