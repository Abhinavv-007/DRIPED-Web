import type { RightType } from "./templates.js";
export type RightsStatus = "draft" | "sent" | "replied" | "no_reply" | "grievance_sent" | "grievance_answered" | "grievance_overdue" | "board_ready" | "closed";
export interface RightsState {
    status: RightsStatus;
    createdAt: number;
    lastEventAt: number;
    requestType?: RightType;
    replyDays?: number;
    sentAt?: number;
    replyBy?: number;
    hasSentReceipt?: boolean;
    grievanceSentAt?: number;
    unsatisfactory?: boolean;
    late?: true;
    closedAt?: number;
}
export type RightsEvent = {
    type: "sent" | "form_submitted";
    at: number;
    replyDays?: number;
} | {
    type: "reply";
    at: number;
    receivedAt?: number;
} | {
    type: "no_reply";
    at: number;
} | {
    type: "grievance_sent";
    at: number;
    penaltyAcknowledged?: boolean;
} | {
    type: "grievance_answered";
    at: number;
    unsatisfactory?: boolean;
    receivedAt?: number;
} | {
    type: "grievance_overdue";
    at: number;
} | {
    type: "board_ready";
    at: number;
    penaltyAcknowledged?: boolean;
} | {
    type: "closed";
    at: number;
};
export interface OpenRequest {
    companyId: string;
    type: RightType;
    status: RightsStatus;
}
export declare function initialRightsState(createdAt?: number, requestType?: RightType): RightsState;
export declare function applyEvent(state: RightsState, event: RightsEvent): RightsState;
export declare function canOpen(openRequests: readonly OpenRequest[], companyId: string, type: RightType): boolean;
//# sourceMappingURL=state.d.ts.map