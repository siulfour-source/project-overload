import { NextResponse } from "next/server";
import { containsPrivateClueReference } from "@/utils/game/announcement";
import {
  EVENT_RELEASE_MINUTES,
  isEventCode,
} from "@/utils/game/event-schedule";
import {
  PUBLIC_EVENT_GUIDE,
} from "@/utils/game/public-event-guide";
import {
  getGameRuntime,
} from "@/utils/game/runtime";
import { getReleasedEvents } from "@/utils/game/released-events";

type PublicEventItem = {
  event_code: string;
  release_minute: number | null;
  title_en: string;
  title_zh: string;
  body_en: string;
  body_zh: string;
  released_at: string | null;
};

type PublicEventRow = {
  event_code: string | null;
  release_minute: number | null;
  body_en: string;
  body_zh: string;
  released_at: string | null;
};

function makePublicText(value: string, releasedClueIds: ReadonlySet<string>) {
  return value
    .replace(/\bC[\s-]*31\b/gi, "private instruction")
    .replace(/\bC\d{2}\b/g, (clueId) =>
      releasedClueIds.has(clueId) ? clueId : "[REDACTED]",
    );
}

export async function GET() {
  try {
    const runtime = await getGameRuntime();
    const { data: events, error } = await runtime.admin
      .from("events")
      .select("event_code, title_en, title_zh, body_en, body_zh, release_minute, released_at")
      .not("event_code", "is", null)
      .order("released_at", { ascending: true });

    if (error) {
      return NextResponse.json(
        { error: "Public events are temporarily unavailable." },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }

    const releasedRows = getReleasedEvents(
      (events ?? []) as PublicEventRow[],
      runtime.board.game_started_at,
    );
    const scheduleEligibleRows = releasedRows.filter((event) => {
      if (!isEventCode(event.event_code)) return false;
      if (event.event_code === "E18") return false;
      if (
        runtime.board.p12_status === "SUCCESS" &&
        runtime.board.p12_accepted_at &&
        Date.parse(event.released_at ?? "") > Date.parse(runtime.board.p12_accepted_at)
      ) {
        return false;
      }
      const releaseMinute = EVENT_RELEASE_MINUTES[event.event_code];
      if (releaseMinute === null) return false;
      return runtime.elapsedSeconds >= releaseMinute * 60;
    });
    const releasedClueIds = new Set<string>();
    for (const event of scheduleEligibleRows) {
      if (!isEventCode(event.event_code)) continue;
      for (const clueId of PUBLIC_EVENT_GUIDE[event.event_code].clueIds) {
        if (clueId !== "C31") releasedClueIds.add(clueId);
      }
    }

    const releasedEvents: PublicEventItem[] = [];
    for (const event of scheduleEligibleRows) {
      if (!isEventCode(event.event_code)) continue;
      const guide = PUBLIC_EVENT_GUIDE[event.event_code];
      const useOfficialAnnouncement =
        event.event_code === "E03" || event.event_code === "E04";
      releasedEvents.push({
        event_code: event.event_code,
        title_en: makePublicText(guide.titleEn, releasedClueIds),
        title_zh: makePublicText(guide.titleZh, releasedClueIds),
        body_en: makePublicText(useOfficialAnnouncement || containsPrivateClueReference(event.body_en)
          ? guide.announcement.en
          : event.body_en, releasedClueIds),
        body_zh: makePublicText(useOfficialAnnouncement || containsPrivateClueReference(event.body_zh)
          ? guide.announcement.zh
          : event.body_zh, releasedClueIds),
        release_minute: guide.releaseMinute,
        released_at: event.released_at,
      });
    }

    releasedEvents.sort(
      (left, right) =>
        Date.parse(left.released_at ?? "") - Date.parse(right.released_at ?? ""),
    );

    return NextResponse.json(releasedEvents, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return NextResponse.json(
      { error: "Public events are temporarily unavailable." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
