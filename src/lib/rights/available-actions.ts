import type { RightsState } from "@driped/rights";

export type RightsTimelineAction =
  | "confirm_sent"
  | "check_replies"
  | "start_grievance"
  | "prepare_board_pack"
  | "download_board_pack"
  | "close";

export function availableRightsActions(state: RightsState): RightsTimelineAction[] {
  const actions: RightsTimelineAction[] = [];
  if (state.status === "draft") return ["confirm_sent"];
  if (["sent", "no_reply", "grievance_sent", "grievance_overdue"].includes(state.status)) {
    actions.push("check_replies");
  }
  if (state.status === "no_reply" || (state.status === "replied" && state.late === true)) {
    actions.push("start_grievance");
  }
  if (
    state.status === "grievance_overdue" ||
    (state.status === "grievance_answered" && state.unsatisfactory === true)
  ) {
    actions.push("prepare_board_pack");
  }
  if (state.status === "board_ready") actions.push("download_board_pack");
  if (state.status !== "closed") actions.push("close");
  return actions;
}
