import { formatDate } from "./storage";
import type { DtrRecord } from "./storage";

export type Evaluation = {
  id: string;
  studentId: string;
  /** The hours milestone this evaluation was for, e.g. 150 */
  milestone: number;
  /** The week the evaluation happened in (shown in green on the student's DTR) */
  weekNo?: number;
  /** YYYY-MM-DD */
  evaluatedOn: string;
};

export const EVAL_KEY = "ojt_evaluations";

/** Hours at which a student becomes ready for evaluation. Change or add numbers here. */
export const EVAL_MILESTONES = [150, 350];

export type EvalInfo = { done: Evaluation[] } & (
  | { kind: "ready"; milestone: number }
  | { kind: "waiting"; milestone: number; remaining: number }
  | { kind: "complete" }
);

/**
 * Where a student stands. Evaluations go in order: the next one that has not been
 * marked as evaluated is "ready" once the student's total reaches its milestone.
 */
export function evalInfo(total: number, mine: Evaluation[]): EvalInfo {
  const byMilestone = new Map(mine.map((e) => [e.milestone, e]));
  const done = EVAL_MILESTONES.map((m) => byMilestone.get(m)).filter(
    (e): e is Evaluation => !!e
  );
  const next = EVAL_MILESTONES.find((m) => !byMilestone.has(m));
  if (next === undefined) return { kind: "complete", done };
  if (total >= next) return { kind: "ready", milestone: next, done };
  return {
    kind: "waiting",
    milestone: next,
    remaining: Math.round((next - total) * 100) / 100,
    done,
  };
}

const ORDINALS = ["1st", "2nd", "3rd"];

/** "1st evaluation" for the first milestone, "2nd evaluation" for the second, ... */
export function evalLabel(milestone: number) {
  const i = EVAL_MILESTONES.indexOf(milestone);
  const n = i < 0 ? EVAL_MILESTONES.length + 1 : i + 1;
  return `${ORDINALS[n - 1] ?? `${n}th`} evaluation`;
}

export function evalDate(e: Evaluation) {
  return e.evaluatedOn ? formatDate(e.evaluatedOn) : "";
}

/**
 * The week in which the student's running total first reached the milestone.
 * Uses the same order and week numbering as the student's own DTR page.
 */
export function crossingWeek(records: DtrRecord[], milestone: number): number | undefined {
  const sorted = [...records].sort(
    (a, b) => (a.weekNo ?? 0) - (b.weekNo ?? 0) || a.periodStart.localeCompare(b.periodStart)
  );
  let sum = 0;
  for (let i = 0; i < sorted.length; i++) {
    sum += sorted[i].totalHours;
    if (sum >= milestone) return sorted[i].weekNo ?? i + 1;
  }
  return undefined;
}