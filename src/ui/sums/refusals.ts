import type { Refusal } from "../../engine/board";

/** What to say when a tile or sign cannot go where it was put, in a battle or a mini game. */
export const REFUSALS: Record<Refusal, string> = {
  needOperator: "Pick a sign first",
  badStep: "That can't go below zero or split unevenly",
};
