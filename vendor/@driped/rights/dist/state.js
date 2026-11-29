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
        return {
            ...state,
            status: "replied",
            lastEventAt: event.at,
            ...(state.status === "no_reply" ? { late: true } : {})
        };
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
        return {
            ...state,
            status: "grievance_answered",
            lastEventAt: event.at,
            unsatisfactory: event.unsatisfactory === true,
            ...(state.status === "grievance_overdue" ? { late: true } : {})
        };
    }
    if (event.type === "grievance_overdue") {
        if (state.status !== "grievance_sent" ||
            state.grievanceSentAt === undefined ||
            event.at < state.grievanceSentAt + 90 * 86400) {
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