"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { ConfirmAction } from "@/components/confirm-action";
import {
  type ChangedRow,
  changedSince,
  type FinalRow,
  type FinalSort,
  finalCounts,
  finalRows,
  releaseLabel,
} from "@/components/lms/course-grades/final-helpers";
import { FinalGradeCard } from "@/components/lms/final-grade-card";
import { BackLink, PageContainer, PageHeader } from "@/components/page";
import { ErrorState, LoadingState } from "@/components/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useQuery } from "@/hooks/use-query";
import { useAuth } from "@/lib/auth";
import {
  type CourseGradesPage,
  type CoursePolicy,
  courseGradeActions,
  finalGrades,
  loadCourseGradesPage,
  loadPolicy,
} from "@/lib/course-grades";
import { dateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

const BACK = "/staff/gradebook";

export default function FinalGradesPageRoute() {
  const { session, permissions } = useAuth();
  const query = useQuery(session ? () => loadCourseGradesPage() : null, [
    session,
  ]);
  const page = query.data ?? null;
  const finalEntry = page?.policies.find((entry) => entry.final) ?? null;
  const finalId = finalEntry?.policy ?? null;
  // Read again when the final policy is saved, so the newest version is shown.
  const final = useQuery(finalId ? () => loadPolicy(finalId) : null, [
    finalId,
    finalEntry?.version,
  ]);

  if ((query.loading && !page) || (finalId && !final.data && !final.error))
    return (
      <PageContainer>
        <LoadingState label="Loading final grades…" />
      </PageContainer>
    );
  if (query.error || !page || final.error)
    return (
      <PageContainer>
        <ErrorState
          message={
            query.error ?? final.error ?? "Final grades are unavailable."
          }
          refused={query.refused}
          onRetry={query.refetch}
        />
      </PageContainer>
    );
  if (!finalId || !final.data)
    return (
      <PageContainer>
        <BackLink href={BACK}>Course grades</BackLink>
        <PageHeader eyebrow="Staff" title="Final grades" />
        <p className="text-muted-foreground">No policy is final yet.</p>
      </PageContainer>
    );
  return (
    <FinalGrades
      page={page}
      policy={{
        policy: finalId,
        name: final.data.name,
        version: final.data.version,
        specification: final.data.specification,
      }}
      canRelease={permissions.can("grade-policies")}
      refetch={query.refetch}
    />
  );
}

function FinalGrades({
  page,
  policy,
  canRelease,
  refetch,
}: {
  page: CourseGradesPage;
  policy: {
    policy: string;
    name: string;
    version: number;
    specification: CoursePolicy;
  };
  canRelease: boolean;
  refetch: () => void;
}) {
  const { inputs } = page;
  const spec = policy.specification;
  // The grades as they stand now: what the next release gives each student.
  const today = useMemo(
    () => finalGrades({ policy, inputs, at: new Date() }).letters,
    [policy, inputs],
  );
  const open = page.releases.find((entry) => entry.open) ?? null;
  const released = open?.release ?? null;
  // Once released, the list is what students read; before, what they will.
  const letters = released ? released.letters : today;
  const changed = released ? changedSince(inputs, released.letters, today) : [];

  const [sort, setSort] = useState<FinalSort>("name");
  const rows = finalRows(inputs, letters, spec, sort);
  const graded = rows.filter((row) => row.grade !== null);
  const ungraded = rows.filter((row) => row.grade === null);
  const counts = finalCounts(rows, spec);
  const [chosen, setChosen] = useState<string | null>(null);
  const picked =
    rows.find((row) => row.student === chosen) ?? graded[0] ?? rows[0] ?? null;

  async function release() {
    const result = await courseGradeActions.release(today);
    if (!result.ok)
      toast.error(
        result.code === "CONFLICT"
          ? "The list changed. Check it again."
          : result.error,
      );
    refetch();
  }

  async function hide() {
    const result = await courseGradeActions.hide();
    if (!result.ok) toast.error(result.error);
    refetch();
  }

  const going = Object.keys(today).length;
  const again = released !== null;
  return (
    <PageContainer>
      <BackLink href={BACK}>Course grades</BackLink>
      <PageHeader
        eyebrow="Staff"
        title={
          <span className="flex flex-wrap items-center gap-3">
            Final grades
            {released && open ? (
              <Badge variant="secondary" className="font-sans tracking-normal">
                Released {dateTime(open.openedAt)}
                {open.authorName ? ` by ${open.authorName}` : ""}
              </Badge>
            ) : (
              <Badge variant="outline" className="font-sans tracking-normal">
                Not released
              </Badge>
            )}
          </span>
        }
        tab={["Final grades"]}
        description={`${policy.name}, version ${policy.version}`}
        actions={
          canRelease && (
            <>
              {released && (
                <ConfirmAction
                  trigger={
                    <Button variant="outline">Hide from students</Button>
                  }
                  title="Hide final grades from students?"
                  description="Students see no final grade until the next release."
                  confirmLabel="Hide"
                  onConfirm={hide}
                />
              )}
              {(!released || changed.length > 0) && (
                <ConfirmAction
                  trigger={
                    <Button disabled={going === 0}>
                      {releaseLabel(going, again)}
                    </Button>
                  }
                  title={`${releaseLabel(going, again)}?`}
                  description="Each student sees their letter on their Grades page."
                  confirmLabel="Release"
                  onConfirm={release}
                />
              )}
            </>
          )
        }
      />

      {changed.length > 0 && <Changed rows={changed} />}

      <ul className="mb-5 flex flex-wrap gap-2 text-sm tabular-nums">
        {counts.map((entry) => (
          <li key={entry.grade} className="rounded-full bg-muted px-3 py-1">
            <span className="font-semibold">{entry.grade}</span> {entry.count}
          </li>
        ))}
      </ul>

      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="grid min-w-0 gap-6">
          <FinalTable
            rows={graded}
            picked={picked?.student ?? null}
            onPick={setChosen}
            sort={sort}
            onSort={setSort}
          />
          {ungraded.length > 0 && (
            <section className="grid gap-2">
              <h2 className="text-xs font-medium text-muted-foreground">
                No final grade
              </h2>
              <FinalTable
                rows={ungraded}
                picked={picked?.student ?? null}
                onPick={setChosen}
              />
            </section>
          )}
        </div>
        {picked && <StudentView row={picked} />}
      </div>
    </PageContainer>
  );
}

/** Students whose grade today is not the letter released to them. */
function Changed({ rows }: { rows: ChangedRow[] }) {
  return (
    <section className="mb-5 rounded-xl border border-border bg-card px-4 py-3 text-sm">
      <h2 className="font-semibold">Changed since release</h2>
      <ul className="mt-1.5 grid gap-1">
        {rows.map((row) => (
          <li key={row.student} className="flex flex-wrap gap-x-2">
            <span className="font-medium">{row.name}</span>
            <span className="text-muted-foreground">
              sees {row.sees ?? "no grade"}, now {row.now ?? "no grade"}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

const HEAD =
  "px-3 pt-2.5 pb-2 text-left text-xs font-medium whitespace-nowrap text-muted-foreground";

/** Each column's sort key, heading, and cell classes; a phone shows the name and the grade. */
const COLUMNS: [FinalSort, string, string][] = [
  ["name", "Student", ""],
  ["email", "Email", "hidden w-[42%] sm:table-cell"],
  ["grade", "Grade", "w-20"],
];
const [NAME_CELL, EMAIL_CELL, GRADE_CELL] = COLUMNS.map(
  ([, , cell]) => cell,
) as [string, string, string];

/** Students with the letter each one reads; a name opens that student's view. */
function FinalTable({
  rows,
  picked,
  onPick,
  sort,
  onSort,
}: {
  rows: FinalRow[];
  picked: string | null;
  onPick: (student: string) => void;
  /** With these, the columns sort; without, the table has no header row. */
  sort?: FinalSort;
  onSort?: (sort: FinalSort) => void;
}) {
  return (
    <div className="overflow-x-auto rounded-xl border border-border bg-card">
      <table className="w-full table-fixed border-collapse text-sm">
        {sort && onSort ? (
          <thead>
            <tr className="border-b border-border">
              {COLUMNS.map(([key, label, width]) => (
                <th
                  key={key}
                  className={cn(HEAD, width)}
                  aria-sort={sort === key ? "ascending" : undefined}
                >
                  <button
                    type="button"
                    className={cn(
                      "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                      sort === key && "text-foreground",
                    )}
                    onClick={() => onSort(key)}
                  >
                    {label}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
        ) : null}
        <tbody>
          {rows.map((row) => {
            const isPicked = row.student === picked;
            return (
              <tr
                key={row.student}
                className={cn(
                  "cursor-pointer border-b border-border last:border-b-0 hover:bg-foreground/[0.04]",
                  isPicked && "bg-accent",
                )}
                onClick={() => onPick(row.student)}
              >
                <td className={cn("truncate px-3 py-2", NAME_CELL)}>
                  <button
                    type="button"
                    aria-pressed={isPicked}
                    className={cn(
                      "text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                      isPicked && "font-semibold",
                    )}
                    onClick={(event) => {
                      event.stopPropagation();
                      onPick(row.student);
                    }}
                  >
                    {row.name}
                  </button>
                </td>
                <td
                  className={cn(
                    "truncate px-3 py-2 text-muted-foreground",
                    EMAIL_CELL,
                  )}
                >
                  {row.email}
                </td>
                <td
                  className={cn(
                    "px-3 py-2 text-[15px] font-semibold",
                    GRADE_CELL,
                  )}
                >
                  {row.grade ?? (
                    <span className="font-normal text-muted-foreground">–</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** The top of one student's Grades page, drawn with the card the student gets. */
function StudentView({ row }: { row: FinalRow }) {
  return (
    <aside className="grid gap-3 lg:sticky lg:top-6">
      <h2 className="text-xs font-medium text-muted-foreground">
        What {row.name} sees
      </h2>
      <div className="grid gap-4 rounded-xl border border-border bg-background p-5">
        <div className="space-y-1">
          <p className="eyebrow">Course</p>
          <p className="font-display text-2xl font-semibold">Grades</p>
        </div>
        {row.grade !== null && (
          <FinalGradeCard grade={row.grade} className="px-4 py-4" />
        )}
        <div aria-hidden className="grid gap-2">
          <div className="h-3 w-3/4 rounded bg-muted" />
          <div className="h-3 w-1/2 rounded bg-muted" />
          <div className="h-3 w-2/3 rounded bg-muted" />
        </div>
      </div>
    </aside>
  );
}
