import { NextResponse } from "next/server";
import { getGuardianUser } from "@/utils/supabase/guardian";
import { createAdminClient } from "@/utils/supabase/admin";
import {
  GAME_DURATION_SECONDS,
  getGameRuntime,
} from "@/utils/game/runtime";
import {
  EVENT_RELEASE_MINUTES,
  EVENT_TITLES_EN,
  type EventCode,
  isEventCode,
} from "@/utils/game/event-schedule";
import {
  containsPrivateClueReference,
  formatAnnouncement,
  hasStructuredAnnouncement,
} from "@/utils/game/announcement";
import { PUBLIC_EVENT_GUIDE } from "@/utils/game/public-event-guide";
import {
  STATUS_VARIABLES,
} from "@/utils/game/status-variables";

type EventAnnouncement = {
  event_code: string | null;
  release_minute: number | null;
  title_en: string;
  title_zh: string;
  body_en: string;
  body_zh: string;
  released_at?: string | null;
  manual_release?: boolean;
};

function errorResponse(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

function validText(value: unknown, maxLength: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= maxLength;
}

function hasPreparedEventSchedule(events: EventAnnouncement[] | null) {
  return (
    (events ?? []).filter(
      (event) =>
        isEventCode(event.event_code) &&
        EVENT_RELEASE_MINUTES[event.event_code] === event.release_minute &&
        EVENT_TITLES_EN[event.event_code] === event.title_en &&
        validText(event.title_en, 160) &&
        validText(event.title_zh, 160) &&
        validText(event.body_en, 5000) &&
        validText(event.body_zh, 5000) &&
        hasStructuredAnnouncement(event.body_en, "en") &&
        hasStructuredAnnouncement(event.body_zh, "zh"),
    ).length === 18
  );
}

function formatPublicEventBody(eventCode: EventCode, language: "en" | "zh") {
  const guide = PUBLIC_EVENT_GUIDE[eventCode];
  const makePublic = (text: string) =>
    text.replace(/\bC[\s-]*31\b/gi, "private instruction");

  return formatAnnouncement(
    {
      situation: makePublic(guide.announcement[language]),
      investigationFocus: makePublic(guide.playerExperience[language]),
      departmentCoordination: makePublic(guide.playerActions[language]),
      objective: makePublic(guide.followUp[language]),
    },
    language,
  );
}

async function prepareCanonicalEventSchedule(
  admin: ReturnType<typeof createAdminClient>,
) {
  const eventCodes = Object.keys(PUBLIC_EVENT_GUIDE) as EventCode[];
  const { data: existingEvents, error: existingError } = await admin
    .from("events")
    .select("event_code")
    .in("event_code", eventCodes);
  if (existingError) return existingError;

  const existingCodes = new Set((existingEvents ?? []).map((event) => event.event_code));
  const scheduledAtBase = Date.now();
  const results = await Promise.all(
    eventCodes.map((eventCode) => {
      const guide = PUBLIC_EVENT_GUIDE[eventCode];
      const eventData = {
        event_code: eventCode,
        release_minute: guide.releaseMinute,
        title_en: guide.titleEn,
        title_zh: guide.titleZh,
        body_en: formatPublicEventBody(eventCode, "en"),
        body_zh: formatPublicEventBody(eventCode, "zh"),
        scheduled_at: new Date(
          scheduledAtBase + (guide.releaseMinute ?? GAME_DURATION_SECONDS / 60 + 1) * 60_000,
        ).toISOString(),
        published_at: null,
        released_at: null,
        manual_release: false,
        release_reason: null,
        released_by: null,
        paused: false,
      };

      return existingCodes.has(eventCode)
        ? admin.from("events").update(eventData).eq("event_code", eventCode)
        : admin.from("events").insert(eventData);
    }),
  );

  return results.find((result) => result.error)?.error ?? null;
}

async function writeAudit(
  admin: ReturnType<typeof createAdminClient>,
  guardianId: string,
  action: string,
  details: Record<string, unknown> = {},
) {
  const { error } = await admin.from("admin_action_history").insert({
    guardian_user_id: guardianId,
    action,
    details,
  });
  if (error) throw new Error("Action completed but its audit record could not be saved.");
}

export async function GET() {
  const guardian = await getGuardianUser();
  if (!guardian) return errorResponse("Guardian access required.", 401);

  const runtime = await getGameRuntime();
  return NextResponse.json(
    {
      board: {
        game_state: runtime.gameState,
        elapsed_seconds: runtime.elapsedSeconds,
        p12_status: (runtime.board as Record<string, unknown>).p12_status ?? "OPEN",
        game_status: (runtime.board as Record<string, unknown>).game_status ?? "ACTIVE",
        x1_hold_used: (runtime.board as Record<string, unknown>).x1_hold_used ?? false,
        x2_choice: (runtime.board as Record<string, unknown>).x2_choice ?? null,
        x2_final_lock_active: (runtime.board as Record<string, unknown>).x2_final_lock_active ?? false,
        p12_accepted_at: runtime.board.p12_accepted_at,
        p12_action_source: (runtime.board as Record<string, unknown>).p12_action_source ?? null,
        statuses: {
          city_stability: runtime.board.city_stability,
          infection_index: runtime.board.infection_index,
          power_grid: runtime.board.power_grid,
          network_integrity: runtime.board.network_integrity,
          public_trust: runtime.board.public_trust,
          radiation_index: runtime.board.radiation_index,
        },
        operation_status_en: runtime.board.operation_status_en,
        operation_status_zh: runtime.board.operation_status_zh,
      },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: Request) {
  const guardian = await getGuardianUser();
  if (!guardian) return errorResponse("Guardian access required.", 401);

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return errorResponse("Invalid action request.");
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return errorResponse("Invalid action request.");
  }

  if (typeof body.action !== "string") return errorResponse("Action is required.");

  const runtime = await getGameRuntime();
  const admin = runtime.admin;

  const gameActions: Record<string, string> = {
    start_game: "start",
    restart_game: "start",
    pause_game: "pause",
    resume_game: "resume",
    reset_game: "reset",
    stop_game: "stop",
  };
  const gameControlAction =
    typeof body.action === "string" &&
    Object.prototype.hasOwnProperty.call(gameActions, body.action)
      ? gameActions[body.action]
      : null;
  if (typeof body.action === "string" && gameControlAction) {
    const restartingCompletedGame = body.action === "restart_game";
    if (restartingCompletedGame && runtime.gameState !== "COMPLETED") {
      return errorResponse("Only a completed operation can be restarted.", 409);
    }
    if (
      body.action === "reset_game" &&
      (runtime.gameState === "ACTIVE" || runtime.gameState === "PAUSED")
    ) {
      return errorResponse("The timer cannot be reset during live play.", 409);
    }
    if (
      body.action === "reset_game" &&
      (runtime.board as Record<string, unknown>).p12_status === "SUCCESS"
    ) {
      return errorResponse("A successful P12 ending cannot be reset.", 409);
    }

    if (body.action === "start_game" || restartingCompletedGame) {
      const preparationError = await prepareCanonicalEventSchedule(admin);
      if (preparationError) {
        return errorResponse("The built-in bilingual event schedule could not be prepared.", 503);
      }

      const { data: eventCopies, error: eventCopiesError } = await admin
        .from("events")
        .select("event_code, release_minute, title_en, title_zh, body_en, body_zh");
      if (eventCopiesError) return errorResponse("Event schedule could not be checked.", 503);
      if (!hasPreparedEventSchedule(eventCopies)) {
        return errorResponse("The built-in event schedule is incomplete; starting was blocked.", 409);
      }
    }

    if (restartingCompletedGame) {
      const { error: resetError } = await admin.rpc("guardian_control_game", {
        p_action: "reset",
      });
      if (resetError) {
        return errorResponse(resetError.message || "The completed operation could not be reset.", 409);
      }
      await writeAudit(admin, guardian.id, "game_reset");
    }

    const { data, error } = await admin.rpc("guardian_control_game", {
      p_action: gameControlAction,
    });
    if (error) {
      return errorResponse(error.message || "Game control could not be completed.", 409);
    }

    const auditActions: Record<string, string> = {
      start_game: "game_started",
      restart_game: "game_started",
      pause_game: "game_paused",
      resume_game: "game_resumed",
      reset_game: "game_reset",
      stop_game: "game_stopped",
    };
    const auditAction = auditActions[body.action];
    await writeAudit(admin, guardian.id, auditAction);
    return NextResponse.json({ ok: true, result: data });
  }

  if (body.action === "end_game") {
    if (!validText(body.reason, 300)) {
      return errorResponse("Enter the safety or technical reason for the force-stop.");
    }
    const { data, error } = await admin.rpc("guardian_end_game");
    if (error) return errorResponse(error.message || "Operation could not be ended.", 409);
    await writeAudit(admin, guardian.id, "game_ended", {
      reason: body.reason.trim(),
      source: "ADMIN_FORCE_STOP",
    });
    return NextResponse.json({ ok: true, result: data });
  }

  if (body.action === "update_status") {
    const statuses = body.statuses;
    if (!statuses || typeof statuses !== "object" || Array.isArray(statuses)) {
      return errorResponse("Exactly six status values are required.");
    }
    if (!validText(body.reason, 300)) {
      return errorResponse("Enter the script or operational reason for this status change.");
    }
    const values = statuses as Record<string, unknown>;
    if (
      Object.keys(values).length !== STATUS_VARIABLES.length ||
      STATUS_VARIABLES.some(({ key }) => !Object.prototype.hasOwnProperty.call(values, key))
    ) {
      return errorResponse("Exactly these six status values are supported.");
    }
    for (const { key } of STATUS_VARIABLES) {
      const value = values[key];
      if (
        value !== null &&
        (typeof value !== "string" || value.trim().length === 0 || value.length > 40)
      ) {
        return errorResponse("Each status value must be 40 characters or fewer.");
      }
      if (containsPrivateClueReference(value)) {
        return errorResponse("Private role-material references cannot be placed on public status.");
      }
    }
    if (!validText(body.operationStatusEn, 100) || !validText(body.operationStatusZh, 100)) {
      return errorResponse("Operation status must be provided in both languages.");
    }
    if (
      containsPrivateClueReference(body.operationStatusEn) ||
      containsPrivateClueReference(body.operationStatusZh)
    ) {
      return errorResponse("Private role-material references cannot be placed on public status.");
    }
    const { error } = await admin.rpc("guardian_update_status", {
      p_statuses: values,
      p_operation_status_en: body.operationStatusEn.trim(),
      p_operation_status_zh: body.operationStatusZh.trim(),
      p_reason: body.reason.trim(),
      p_guardian_id: guardian.id,
    });
    if (error) return errorResponse("Status values could not be updated.", 503);
    await writeAudit(admin, guardian.id, "status_updated", {
      statuses: values,
      operationStatusEn: body.operationStatusEn.trim(),
      operationStatusZh: body.operationStatusZh.trim(),
      reason: body.reason.trim(),
    });
    return NextResponse.json({ ok: true });
  }

  if (body.action === "schedule_status_change") {
    return errorResponse(
      "Automatic status changes are disabled until a producer-approved signed change table is configured.",
      409,
    );
  }

  if (body.action === "release_event") {
    if ((runtime.board as Record<string, unknown>).p12_status === "SUCCESS") {
      return errorResponse("Events cannot be released after P12 success.", 409);
    }
    if (
      !isEventCode(body.eventCode) ||
      body.eventCode === "E18" ||
      !validText(body.reason, 300)
    ) {
      return errorResponse("Choose a canonical event and provide a release reason.");
    }
    const { data: releasedAt, error } = await admin.rpc("guardian_manual_release_event", {
      p_event_code: body.eventCode,
      p_guardian_id: guardian.id,
      p_reason: body.reason.trim(),
    });
    if (error) return errorResponse(error.message || "Event could not be released.", 409);
    return NextResponse.json({ ok: true, releasedAt });
  }

  if (body.action === "complete_timeline_action") {
    if ((runtime.board as Record<string, unknown>).p12_status === "SUCCESS") {
      return errorResponse("Physical actions cannot be recorded after P12 success.", 409);
    }
    const actionCode = body.actionCode;
    if (
      actionCode !== "C24_STAR_TAG_DISPLAY" &&
      actionCode !== "C32_PHYSICAL_RELEASE"
    ) {
      return errorResponse("Choose a scheduled physical action.");
    }
    const { data: completedAt, error } = await admin.rpc(
      "guardian_complete_timeline_action",
      { p_action_code: actionCode, p_guardian_id: guardian.id },
    );
    if (error) return errorResponse(error.message || "Physical action could not be recorded.", 409);
    return NextResponse.json({ ok: true, completedAt });
  }

  return errorResponse("Unknown Guardian action.");
}
