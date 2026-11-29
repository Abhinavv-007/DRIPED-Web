import { applyEvent, initialRightsState, type RightsEvent, type RightsState } from "@driped/rights";
import type { LocalRightsEvent, LocalRightsRequest } from "./store";

function stateEvent(event: LocalRightsEvent): RightsEvent | null {
  switch (event.event) {
    case "sent":
      return { type: "sent", at: event.at, ...(event.replyDays === undefined ? {} : { replyDays: event.replyDays }) };
    case "reply":
      return { type: "reply", at: event.at };
    case "no_reply":
      return { type: "no_reply", at: event.at };
    case "grievance_sent":
      return { type: "grievance_sent", at: event.at, penaltyAcknowledged: event.penaltyAcknowledged === true || Boolean(event.receipt) };
    case "grievance_answered":
      return { type: "grievance_answered", at: event.at, unsatisfactory: event.unsatisfactory === true };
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
  return serverState.lastEventAt >= derived.lastEventAt ? serverState : derived;
}
