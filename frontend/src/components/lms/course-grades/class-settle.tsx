"use client";

import { ArrowUpRight, ChevronDown } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { InlineHelp } from "@/components/ui/inline-help";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useQuery } from "@/hooks/use-query";
import { api, unwrap } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import {
  type CourseGradeInputs,
  courseGradeActions,
} from "@/lib/course-grades";
import { count } from "@/lib/format";
import { loadLateDayBalance } from "@/lib/lms";
import { cn } from "@/lib/utils";
import {
  howLate,
  lateDayOffer,
  type SettleLine,
  type SettleName,
} from "./class-helpers";

const KEY = "course-grades:not-graded:hidden";
/** A line with more names than this shows their count until opened. */
const FOLD = 12;
const CHIP =
  "inline-flex items-baseline gap-1.5 rounded-md px-1.5 py-0.5 text-xs hover:ring-1 hover:ring-foreground/30 focus-visible:outline-2 focus-visible:outline-ring data-[state=open]:ring-2 data-[state=open]:ring-foreground";

type Answer = { ok: boolean; error?: string };
type Act = (
  run: () => Promise<Answer>,
  done: string,
  undo: (() => Promise<Answer>) | null,
) => void;

const instant = (value: string | Date) =>
  typeof value === "string" ? value : value.toISOString();

/** The students hidden from the list, kept in this browser. */
export function useHiddenStudents() {
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => {
    try {
      return new Set(
        JSON.parse(window.localStorage.getItem(KEY) ?? "[]") as string[],
      );
    } catch {
      return new Set();
    }
  });
  function hide(next: ReadonlySet<string>) {
    setHidden(next);
    try {
      window.localStorage.setItem(KEY, JSON.stringify([...next]));
    } catch {}
  }
  return [hidden, hide] as const;
}

/** "9 late 24 not graded", which opens and closes the list. */
export function SettleToggle({
  late,
  notGraded,
  open,
  onToggle,
}: {
  late: number;
  notGraded: number;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      className="ml-auto inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-sm text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      {late > 0 && (
        <>
          <b className="font-semibold tabular-nums text-foreground">{late}</b>{" "}
          late{" "}
        </>
      )}
      {(notGraded > 0 || late === 0) && (
        <>
          <b
            className={cn(
              "font-semibold tabular-nums text-foreground",
              late > 0 && "ml-1",
            )}
          >
            {notGraded}
          </b>{" "}
          not graded
        </>
      )}
      <ChevronDown
        aria-hidden
        className={cn("size-4 transition-transform", open && "rotate-180")}
      />
    </button>
  );
}

/**
 * What is left to settle, one line per assignment: late work that counts as
 * Missing, then handed-in work with no released grade. A name opens the fix:
 * late days or a due date for late work, the paper, and hiding the student.
 * The toast undoes a fix, except a team's due date, which is written for
 * every member.
 */
export function SettleList({
  lines,
  hidden,
  inputs,
  readOnly,
  onChanged,
  onHide,
  onShowAll,
}: {
  lines: readonly SettleLine[];
  /** How many students are hidden. */
  hidden: number;
  inputs: CourseGradeInputs;
  readOnly: boolean;
  onChanged: () => void;
  onHide: (student: string) => void;
  onShowAll: () => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set());
  const [running, setRunning] = useState(false);
  // The class as it was read when the last fix succeeded: the buttons wait
  // for the next read, so a second click never acts on what the first changed.
  const [acted, setActed] = useState<CourseGradeInputs | null>(null);
  const busy = running || acted === inputs;

  const act: Act = async (run, done, undo) => {
    setRunning(true);
    const result = await run();
    setRunning(false);
    if (!result.ok) return void toast.error(result.error);
    setActed(inputs);
    setOpen(null);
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
  };

  return (
    <section
      aria-label="Left to settle"
      className="grid gap-2 rounded-xl border border-border bg-card px-3 py-2.5 text-sm"
    >
      {lines.map((line) => {
        const late = line.names.filter((name) => name.lateness !== null);
        const rest = line.names.filter((name) => name.lateness === null);
        const folded = rest.length > FOLD && !unfolded.has(line.assignment);
        return (
          <div key={line.assignment} className="grid justify-items-start gap-1">
            <a
              href={`/staff/assignments/${line.assignment}?tab=submissions`}
              target="_blank"
              rel="noreferrer"
              className="font-medium hover:underline"
            >
              {line.title}
              <ArrowUpRight
                aria-hidden
                className="ml-0.5 inline size-3 text-muted-foreground"
              />
            </a>
            <span className="flex flex-wrap gap-1.5">
              {(folded ? late : line.names).map((name) => {
                const id = `${line.assignment}:${name.key}`;
                return (
                  <Popover
                    key={name.key}
                    open={open === id}
                    onOpenChange={(on) => setOpen(on ? id : null)}
                  >
                    <PopoverTrigger
                      className={cn(
                        CHIP,
                        name.lateness ? "bg-accent" : "bg-muted",
                      )}
                    >
                      {name.name}
                      {name.lateness && (
                        <span className="font-medium text-accent-foreground">
                          {howLate(name.lateness.lateMs)}
                        </span>
                      )}
                      {name.draft && (
                        <span className="text-muted-foreground">draft</span>
                      )}
                      {name.newAttempt && (
                        <span className="text-muted-foreground">
                          new attempt
                        </span>
                      )}
                    </PopoverTrigger>
                    <PopoverContent
                      align="start"
                      className="grid w-80 gap-2.5 p-3 text-sm"
                      // Focus lands on the popover, not on the hint, which opens on focus.
                      onOpenAutoFocus={(event) => {
                        event.preventDefault();
                        (event.currentTarget as HTMLElement).focus();
                      }}
                    >
                      <div>
                        <p className="font-semibold">{name.name}</p>
                        <p className="text-muted-foreground">{line.title}</p>
                      </div>
                      {name.lateness && (
                        <LateFix
                          line={line}
                          name={name}
                          lateness={name.lateness}
                          inputs={inputs}
                          readOnly={readOnly}
                          busy={busy}
                          act={act}
                        />
                      )}
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button asChild size="sm" variant="outline">
                          <a
                            href={`/staff/assignments/${line.assignment}?tab=submissions${name.submission ? `#attempt-${name.submission}` : ""}`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Open paper <ArrowUpRight aria-hidden />
                          </a>
                        </Button>
                        {name.student !== null && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setOpen(null);
                              onHide(name.student as string);
                            }}
                          >
                            Hide
                          </Button>
                        )}
                      </div>
                    </PopoverContent>
                  </Popover>
                );
              })}
              {folded && (
                <button
                  type="button"
                  aria-expanded={false}
                  onClick={() =>
                    setUnfolded(new Set([...unfolded, line.assignment]))
                  }
                  className={cn(CHIP, "items-center bg-muted")}
                >
                  {rest.length} not graded
                  <ChevronDown aria-hidden className="size-3" />
                </button>
              )}
            </span>
          </div>
        );
      })}
      {hidden > 0 && (
        <p className="flex items-baseline gap-2 text-xs text-muted-foreground">
          {hidden} hidden
          <button
            type="button"
            onClick={onShowAll}
            className="font-medium text-foreground hover:underline"
          >
            Show
          </button>
        </p>
      )}
    </section>
  );
}

/** How late one piece of work is, the student's late days, and the two fixes. */
function LateFix({
  line,
  name,
  lateness,
  inputs,
  readOnly,
  busy,
  act,
}: {
  line: SettleLine;
  name: SettleName;
  lateness: NonNullable<SettleName["lateness"]>;
  inputs: CourseGradeInputs;
  readOnly: boolean;
  busy: boolean;
  act: Act;
}) {
  const { permissions } = useAuth();
  const canUseDays = !readOnly && permissions.can("student-records");
  const canSetDue = !readOnly && permissions.can("course:manage");
  const takesDays = lateness.days !== null;
  const terms = useQuery(
    canUseDays && takesDays
      ? async () => {
          const [{ balance }, policy] = await Promise.all([
            loadLateDayBalance(name.through),
            api["late-days"].policy({}).then(unwrap),
          ]);
          return {
            remaining: balance.remaining,
            perItemLimit: policy.maxDaysPerItem,
          };
        }
      : null,
    [name.through, canUseDays, takesDays],
    { refreshOn: [inputs] },
  );
  const waiting = busy || terms.loading;
  const team = name.student === null;
  const standing = lateness.days?.standing ?? null;
  const offer =
    lateness.days && terms.data
      ? lateDayOffer(lateness.days, terms.data)
      : null;
  const dueBefore =
    inputs.releases.find(
      (release) =>
        release.assignment === line.assignment &&
        release.assignee === name.through,
    )?.dueOverride ?? null;

  return (
    <>
      <p className="flex flex-wrap justify-between gap-x-3 gap-y-0.5">
        <span>
          {howLate(lateness.lateMs)}
          {standing !== null && standing > 0 && (
            <span className="text-muted-foreground">
              , {count(standing, "late day")} used
            </span>
          )}
        </span>
        {terms.data && (
          <span className="text-muted-foreground">
            {count(terms.data.remaining, "late day")} left
          </span>
        )}
        {terms.error && !terms.data && (
          <span className="text-muted-foreground">
            Late days didn&apos;t load
          </span>
        )}
      </p>
      {offer && "needs" in offer && (
        <p className="text-muted-foreground">{offer.needs}</p>
      )}
      {((offer && "use" in offer) || canSetDue) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {offer && "use" in offer && (
            <Button
              size="sm"
              variant="outline"
              disabled={waiting}
              onClick={() =>
                act(
                  () =>
                    courseGradeActions.useLateDays(
                      name.through,
                      line.assignment,
                      offer.total,
                      standing,
                    ),
                  `${count(offer.total - (standing ?? 0), "late day")} used for ${name.name} on ${line.title}`,
                  () =>
                    standing === null
                      ? courseGradeActions.cancelLateDays(
                          name.through,
                          line.assignment,
                        )
                      : courseGradeActions.useLateDays(
                          name.through,
                          line.assignment,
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
            <>
              <Button
                size="sm"
                variant="outline"
                disabled={waiting}
                onClick={() =>
                  act(
                    () =>
                      courseGradeActions.setDueDate(
                        name.through,
                        line.assignment,
                        instant(lateness.submittedAt),
                      ),
                    `${line.title} counts as on time for ${name.name}`,
                    team
                      ? null
                      : () =>
                          courseGradeActions.setDueDate(
                            name.through,
                            line.assignment,
                            dueBefore === null ? null : instant(dueBefore),
                          ),
                  )
                }
              >
                {team ? "Count as on time for the team" : "Count as on time"}
              </Button>
              <InlineHelp label="About Count as on time">
                {team
                  ? "The team's due date becomes when the work was handed in."
                  : "The student's due date becomes when the work was handed in. Late days already used stay used."}
              </InlineHelp>
            </>
          )}
        </div>
      )}
    </>
  );
}
