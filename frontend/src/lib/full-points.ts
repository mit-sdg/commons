import { api } from "@/lib/api";
import { type GradingSetup, pointCriteria } from "@/lib/grading";
import {
  type ItemAssessment,
  type LearnerAttempt,
  selectSubmissionAttempt,
} from "@/lib/submissions-export";
import type { SubmitterRow } from "@/lib/submitter-rows";

/** One attempt to grade: the member a request names, and the attempt. */
export interface UngradedWork {
  through: string;
  evidence: string;
}

/**
 * The latest handed-in attempt of each row nobody has graded: one per student
 * or team, however many attempts they made. A row with an assessment on any
 * attempt, started or released, or an excusal, is left to its grader, and so
 * is a row whose students have all dropped.
 */
export function ungradedWork(
  rows: readonly SubmitterRow[],
  submissions: readonly LearnerAttempt[],
  grades: readonly ItemAssessment[],
): UngradedWork[] {
  const assessed = new Set(grades.map((grade) => String(grade.learner)));
  return rows.flatMap((row) => {
    const submitter = String(row.assignee);
    if (assessed.has(submitter)) return [];
    if (row.members.every((member) => member.enrolment === "DROPPED"))
      return [];
    const latest = selectSubmissionAttempt(
      submissions.filter((attempt) => String(attempt.submitter) === submitter),
    );
    return latest?.status === "SUBMITTED"
      ? [{ through: row.through, evidence: String(latest.submission) }]
      : [];
  });
}

type Grades = Pick<typeof api.grades, "record" | "save" | "discard">;

/**
 * Saves a draft with every criterion at its maximum for each attempt, a few
 * at a time. An attempt someone started meanwhile, and one a request is
 * refused for, are skipped; a draft started here that can't be saved is
 * discarded, so the attempt can be tried again.
 */
export async function giveFullPoints(
  item: string,
  setup: GradingSetup,
  work: readonly UngradedWork[],
  grades: Grades = api.grades,
): Promise<{ saved: number; skipped: number }> {
  const judgments = pointCriteria(setup.criteria).map((criterion) => ({
    kind: "POINTS" as const,
    criterion: criterion.criterion,
    score: criterion.maxPoints,
  }));
  async function one({ through, evidence }: UngradedWork): Promise<boolean> {
    try {
      const started = await grades.record({
        learner: through,
        item,
        evidence,
        revision: setup.revision,
      });
      // A draft is new at version 1; a later one is a grader's own.
      if ("error" in started || started.version !== 1) return false;
      const draft = { grade: started.grade, version: started.version };
      const saved = await grades
        .save({ ...draft, feedback: "", judgments })
        .catch(() => ({ error: "NETWORK_ERROR" as const }));
      if (!("error" in saved)) return true;
      await grades.discard(draft);
      return false;
    } catch {
      return false;
    }
  }
  let saved = 0;
  for (let start = 0; start < work.length; start += 4) {
    const done = await Promise.all(work.slice(start, start + 4).map(one));
    saved += done.filter(Boolean).length;
  }
  return { saved, skipped: work.length - saved };
}
