import { applyEvent, initialRightsState, type RightsEvent, type RightsState } from "@driped/rights";
import type { LocalRightsEvent, LocalRightsRequest } from "./store";

function stateEvent(event: LocalRightsEvent): RightsEvent | null {
  switch (event.event) {
    case "sent":
      return { type: "sent", at: event.at, ...(event.replyDays === undefined ? {} : { replyDays: event.replyDays }) };
    case "reply":
      return {
        type: "reply",
        at: event.at,
        ...(event.receivedAt === undefined ? {} : { receivedAt: event.receivedAt }),
      };
    case "no_reply":
      return { type: "no_reply", at: event.at };
    case "grievance_sent":
      return { type: "grievance_sent", at: event.at, penaltyAcknowledged: event.penaltyAcknowledged === true || Boolean(event.receipt) };
    case "grievance_answered":
      return {
        type: "grievance_answered",
        at: event.at,
        unsatisfactory: event.unsatisfactory === true,
        ...(event.receivedAt === undefined ? {} : { receivedAt: event.receivedAt }),
      };
    case "grievance_overdue":
      return { type: "grievance_overdue", at: event.at };
    case "board_ready":
      return { type: "board_ready", at: event.at, penaltyAcknowledged: event.penaltyAcknowledged !== false };
    case "closed":
      return { type: "closed", at: event.at };
    default:
      return null;
  }
}

export function replayLocalRightsState(
  record: LocalRightsRequest,
  fallback: RightsState = record.state,
): RightsState {
  let state = initialRightsState(record.createdAt, record.type);
  const events = record.events
    .map((event, index) => ({ event, index, transition: stateEvent(event) }))
    .filter((item): item is { event: LocalRightsEvent; index: number; transition: RightsEvent } => item.transition !== null)
    .sort((left, right) => left.transition.at - right.transition.at || left.index - right.index);

  for (const item of events) {
    try {
      state = applyEvent(state, item.transition);
    } catch {
      continue;
    }
  }
  return fallback.lastEventAt >= state.lastEventAt ? fallback : state;
}

export function rightsStateForReplyHandling(
  serverState: RightsState,
  record: LocalRightsRequest,
): RightsState {
  const derived = replayLocalRightsState(record);
  const state = serverState.lastEventAt >= derived.lastEventAt ? serverState : derived;
  if (state.status !== "replied" || state.late !== true || state.replyBy === undefined) return state;
  const reply = [...record.events]
    .filter(
      (event) =>
        event.event === "reply" &&
        event.receivedAt === undefined &&
        event.gmailDate !== undefined,
    )
    .sort((left, right) => right.at - left.at)[0];
  if (reply && replyEvidenceIsLate(reply.gmailDate, state.replyBy) === false) {
    const onTimeState = { ...state };
    delete onTimeState.late;
    return onTimeState;
  }
  return state;
}

export function replyEvidenceIsLate(gmailDate: number | undefined, replyBy: number | undefined): boolean | undefined {
  if (gmailDate === undefined || replyBy === undefined) return undefined;
  return gmailDate > replyBy;
}

export function replyLateFromState(
  state: RightsState,
  gmailDate: number | undefined,
  receivedAt: number | undefined,
): boolean {
  if (receivedAt !== undefined) return state.late === true;
  return replyEvidenceIsLate(gmailDate, state.replyBy) ?? state.late === true;
}
