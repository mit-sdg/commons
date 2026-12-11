"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { InlineHelp } from "@/components/ui/inline-help";
import { useQuery } from "@/hooks/use-query";
import { api, unwrap } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import {
  type CourseGradeInputs,
  courseGradeActions,
  type StudentGrade,
} from "@/lib/course-grades";
import { count } from "@/lib/format";
import { loadLateDayBalance } from "@/lib/lms";
import { howLate, lateDayOffer, lateWork } from "./class-helpers";

type Answer = { ok: boolean; error?: string };

const instant = (value: string | Date) =>
  typeof value === "string" ? value : value.toISOString();

/**
 * A student's late work that counts as Missing. Staff spend the student's
 * late days on it or count it as on time. The toast undoes either, except a
 * team's due date, which is written for every member.
 */
export function LateWork({
  grade,
  inputs,
  readOnly,
  onChanged,
}: {
  grade: StudentGrade;
  inputs: CourseGradeInputs;
  readOnly: boolean;
  onChanged: () => void;
}) {
  const { permissions } = useAuth();
  const rows = lateWork(grade);
  const canUseDays = !readOnly && permissions.can("student-records");
  const canSetDue = !readOnly && permissions.can("course:manage");
  const takesDays = rows.some((row) => row.lateness.days !== null);
  const terms = useQuery(
    canUseDays && takesDays
      ? async () => {
          const [{ balance }, policy] = await Promise.all([
            loadLateDayBalance(grade.student),
            api["late-days"].policy({}).then(unwrap),
          ]);
          return {
            remaining: balance.remaining,
            perItemLimit: policy.maxDaysPerItem,
          };
        }
      : null,
    [grade.student, canUseDays, takesDays],
    { refreshOn: [inputs] },
  );
  const [running, setRunning] = useState(false);
  // The class as it was read when the last action succeeded: the buttons wait
  // for the next read, so a second click never acts on what the first changed.
  const [acted, setActed] = useState<CourseGradeInputs | null>(null);
  const busy = running || acted === inputs || terms.loading;
  if (rows.length === 0) return null;

  const assignments = new Map(
    inputs.assignments.map((assignment) => [assignment.assignment, assignment]),
  );
  const onTeam =
    inputs.students.find((student) => student.user === grade.student)
      ?.section != null;

  async function act(
    run: () => Promise<Answer>,
    done: string,
    undo: (() => Promise<Answer>) | null,
  ) {
    setRunning(true);
    const result = await run();
    setRunning(false);
    if (!result.ok) return void toast.error(result.error);
    setActed(inputs);
    onChanged();
    toast.success(
      done,
      undo === null
        ? undefined
        : {
            action: {
              label: "Undo",
              onClick: async () => {
                const undone = await undo();
                if (!undone.ok) toast.error(undone.error);
                onChanged();
              },
            },
          },
    );
  }

  return (
    <section aria-label="Late work" className="grid gap-1.5">
      <h4 className="flex flex-wrap items-baseline gap-x-3 font-semibold">
        Late work
        {terms.data && (
          <span className="font-normal text-muted-foreground">
            {count(terms.data.remaining, "late day")} left
          </span>
        )}
        {terms.error && !terms.data && (
          <span className="font-normal text-muted-foreground">
            Late days didn&apos;t load
          </span>
        )}
      </h4>
      {rows.map(({ assignment, lateness }) => {
        const entry = assignments.get(assignment);
        const title = entry?.title ?? "";
        const team = entry?.submittedBy === "SECTION" && onTeam;
        const standing = lateness.days?.standing ?? null;
        const offer =
          lateness.days && terms.data
            ? lateDayOffer(lateness.days, terms.data)
            : null;
        const dueBefore =
          inputs.releases.find(
            (release) =>
              release.assignment === assignment &&
              release.assignee === grade.student,
          )?.dueOverride ?? null;
        return (
          <div
            key={assignment}
            className="grid items-center gap-x-3 gap-y-1 sm:grid-cols-[12rem_minmax(0,1fr)]"
          >
            <span className="truncate text-muted-foreground">{title}</span>
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>{howLate(lateness.lateMs)}</span>
              {standing !== null && standing > 0 && (
                <span className="text-muted-foreground">
                  {count(standing, "late day")} used
                </span>
              )}
              {offer && "needs" in offer && (
                <span className="text-muted-foreground">{offer.needs}</span>
              )}
              {offer && "use" in offer && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    void act(
                      () =>
                        courseGradeActions.useLateDays(
                          grade.student,
                          assignment,
                          offer.total,
                          standing,
                        ),
                      `${count(offer.total - (standing ?? 0), "late day")} used on ${title}`,
                      () =>
                        standing === null
                          ? courseGradeActions.cancelLateDays(
                              grade.student,
                              assignment,
                            )
                          : courseGradeActions.useLateDays(
                              grade.student,
                              assignment,
                              standing,
                              standing,
                            ),
                    )
                  }
                >
                  {offer.use}
                </Button>
              )}
              {canSetDue && (
                <span className="inline-flex items-center gap-1">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() =>
                      void act(
                        () =>
                          courseGradeActions.setDueDate(
                            grade.student,
                            assignment,
                            instant(lateness.submittedAt),
                          ),
                        `${title} counts as on time`,
                        team
                          ? null
                          : () =>
                              courseGradeActions.setDueDate(
                                grade.student,
                                assignment,
                                dueBefore === null ? null : instant(dueBefore),
                              ),
                      )
                    }
                  >
                    {team
                      ? "Count as on time for the team"
                      : "Count as on time"}
                  </Button>
                  <InlineHelp label="About Count as on time">
                    {team
                      ? "The team's due date becomes when the work was handed in."
                      : "The student's due date becomes when the work was handed in. Late days already used stay used."}
                  </InlineHelp>
                </span>
              )}
            </span>
          </div>
        );
      })}
    </section>
  );
}
