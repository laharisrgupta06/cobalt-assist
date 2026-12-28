/**
 * An ordinary AI edit is compared as "no result should change", so a correct rule change is flagged too, and
 * a repair can pass by taking the rule out again. The run cannot tell which one it is; these texts tell the
 * reviewer what to check. Pure: they come from the run's own intent and counts.
 */
import { resultOf } from "./execution";
import type { ValidationRun } from "./useValidation";

export const MAY_BE_INTENDED =
  "This test assumed that no result should change. If you asked for a new or changed rule, these differences may be correct: check each one in the results. To keep the change, use Apply locally, then Save all. A repair could remove your rule.";

export const MAY_BE_REMOVED =
  "After this repair, no result changes. If you asked for a new or changed rule, the repair may have removed it. Read the full diff before you accept.";

/** What to check before trusting this run's verdict, if anything. `repairs`: repairs made so far. */
export function ruleChangeNote(run: ValidationRun | undefined, repairs: number): string | null {
  const r = resultOf(run);
  const counts = r?.characterization?.counts;
  if (!r || !counts || r.intent.expectChange.length) return null;
  const verdict = run?.assessment?.verdict ?? r.verdict;
  if (verdict === "needs-review" && counts.unexpected > 0) return MAY_BE_INTENDED;
  // Getting the earlier results back is what a repair of the saved code is for.
  if (r.comparedWith && verdict === "pass") return null;
  if (verdict === "pass" && repairs > 0 && counts.total > 0 && counts.unchanged === counts.total)
    return MAY_BE_REMOVED;
  return null;
}
