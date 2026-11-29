import { RightsError } from "./errors.js";
export function initialRightsState(createdAt = 0, requestType) {
    if (!Number.isSafeInteger(createdAt) || createdAt < 0) {
        throw new RightsError("Creation time must be Unix seconds", "TIMESTAMP_INVALID");
    }
    return {
        status: "draft",
        createdAt,
        lastEventAt: createdAt,
        ...(requestType === undefined ? {} : { requestType })
    };
}
function assertTimestamp(state, at) {
    if (!Number.isSafeInteger(at) || at < state.lastEventAt) {
        throw new RightsError("Event timestamps must be monotonic Unix seconds", "TIMESTAMP_NON_MONOTONIC");
    }
}
function grievanceDeadline(grievanceSentAt) {
    return grievanceSentAt + 90 * 86400;
}
function assertReceivedAt(receivedAt, at, startAt) {
    if (receivedAt !== undefined &&
        (!Number.isSafeInteger(receivedAt) ||
            startAt === undefined ||
            receivedAt < startAt ||
            receivedAt > at)) {
        throw new RightsError("Received time is invalid for this event", "EVENT_INVALID");
    }
}
function withLateness(state, late) {
    if (late === undefined)
        return state;
    const result = { ...state };
    if (late)
        result.late = true;
    else
        delete result.late;
    return result;
}
export function applyEvent(state, event) {
    assertTimestamp(state, event.at);
    if (state.status === "closed")
        throw new RightsError("Request is closed", "REQUEST_CLOSED");
    if (event.type === "closed") {
        if (state.status === "draft")
            throw new RightsError("Draft requests cannot be closed", "EVENT_INVALID");
        return { ...state, status: "closed", lastEventAt: event.at, closedAt: event.at };
    }
    if (event.type === "sent" || event.type === "form_submitted") {
        if (state.status !== "draft")
            throw new RightsError("Only drafts can be sent", "EVENT_INVALID");
        const replyDays = event.replyDays ?? 30;
        if (!Number.isSafeInteger(replyDays) || replyDays < 7 || replyDays > 90) {
            throw new RightsError("Reply period must be between 7 and 90 days", "REPLY_DAYS_INVALID");
        }
        return {
            ...state,
            status: "sent",
            lastEventAt: event.at,
            sentAt: event.at,
            replyDays,
            replyBy: event.at + replyDays * 86400,
            hasSentReceipt: true
        };
    }
    if (event.type === "reply") {
        if (state.status !== "sent" && state.status !== "no_reply")
            throw new RightsError("Only sent requests can be answered", "EVENT_INVALID");
        assertReceivedAt(event.receivedAt, event.at, state.sentAt);
        if (event.receivedAt !== undefined && state.replyBy === undefined) {
            throw new RightsError("Reply deadline is unavailable", "EVENT_INVALID");
        }
        const nextState = {
            ...state,
            status: "replied",
            lastEventAt: event.at,
            ...(state.status === "no_reply" && event.receivedAt === undefined
                ? { late: true }
                : {})
        };
        return withLateness(nextState, event.receivedAt === undefined
            ? state.status === "no_reply"
                ? true
                : undefined
            : event.receivedAt > state.replyBy);
    }
    if (event.type === "no_reply") {
        if (state.status !== "sent" || state.replyBy === undefined || event.at < state.replyBy) {
            throw new RightsError("The reply deadline has not passed", "DEADLINE_NOT_REACHED");
        }
        return { ...state, status: "no_reply", lastEventAt: event.at };
    }
    if (event.type === "grievance_sent") {
        if (state.status !== "replied" && state.status !== "no_reply") {
            throw new RightsError("A grievance requires a prior request response window", "EVENT_INVALID");
        }
        if (state.hasSentReceipt !== true) {
            throw new RightsError("A grievance requires a sent receipt", "SENT_RECEIPT_REQUIRED");
        }
        if (event.penaltyAcknowledged !== true) {
            throw new RightsError("A penalty acknowledgement is required", "PENALTY_ACK_REQUIRED");
        }
        return {
            ...state,
            status: "grievance_sent",
            lastEventAt: event.at,
            grievanceSentAt: event.at
        };
    }
    if (event.type === "grievance_answered") {
        if (state.status !== "grievance_sent" && state.status !== "grievance_overdue")
            throw new RightsError("No grievance is pending", "EVENT_INVALID");
        assertReceivedAt(event.receivedAt, event.at, state.grievanceSentAt);
        if (event.receivedAt !== undefined && state.grievanceSentAt === undefined) {
            throw new RightsError("Grievance deadline is unavailable", "EVENT_INVALID");
        }
        const nextState = {
            ...state,
            status: "grievance_answered",
            lastEventAt: event.at,
            unsatisfactory: event.unsatisfactory === true,
            ...(state.status === "grievance_overdue" && event.receivedAt === undefined
                ? { late: true }
                : {})
        };
        return withLateness(nextState, event.receivedAt === undefined
            ? state.status === "grievance_overdue"
                ? true
                : undefined
            : event.receivedAt > grievanceDeadline(state.grievanceSentAt));
    }
    if (event.type === "grievance_overdue") {
        if (state.status !== "grievance_sent" ||
            state.grievanceSentAt === undefined ||
            event.at < grievanceDeadline(state.grievanceSentAt)) {
            throw new RightsError("The grievance deadline has not passed", "DEADLINE_NOT_REACHED");
        }
        return { ...state, status: "grievance_overdue", lastEventAt: event.at };
    }
    if (event.type === "board_ready") {
        if ((state.status !== "grievance_overdue" &&
            !(state.status === "grievance_answered" && state.unsatisfactory === true)) ||
            event.penaltyAcknowledged !== true) {
            throw new RightsError("Board pack eligibility requirements are not met", "BOARD_NOT_READY");
        }
        return { ...state, status: "board_ready", lastEventAt: event.at };
    }
    throw new RightsError("Unsupported rights event", "EVENT_INVALID");
}
export function canOpen(openRequests, companyId, type) {
    return !openRequests.some((request) => request.companyId === companyId && request.type === type && request.status !== "closed");
}
//# sourceMappingURL=state.js.map