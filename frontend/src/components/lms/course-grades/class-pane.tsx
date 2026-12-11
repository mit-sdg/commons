"use client";

import { Search } from "lucide-react";
import { useMemo, useState } from "react";
import { InlineHelp } from "@/components/ui/inline-help";
import { Input } from "@/components/ui/input";
import {
  letterCounts,
  medianGrade,
  type StudentGrade,
} from "@/lib/course-grades";
import { cn } from "@/lib/utils";
import {
  bySkill,
  CHIPS,
  type Chip,
  differingStudents,
  type Filters,
  headline,
  isFiltered,
  lateWork,
  leftOut,
  matchesFilters,
  NO_FILTERS,
  notCountedHint,
  notGraded,
  rankGrades,
  showLetter,
  withDividers,
  withoutHidden,
} from "./class-helpers";
import { DotStrip } from "./class-strip";
import { OpenedStudent } from "./class-student";
import { ClassTable } from "./class-table";
import {
  NotGradedList,
  NotGradedToggle,
  useHiddenStudents,
} from "./class-ungraded";
import type { ClassPaneProps } from "./types";

const PILL =
  "inline-flex items-baseline gap-1.5 rounded-full border px-2.5 py-1 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

/** The class pane: the headline, the dot strip, and the table. */
export function ClassPane({
  inputs,
  policy,
  onChange,
  grades,
  comparison,
  compare,
  showAs,
  sections,
  readOnly,
  savedPolicy,
  onChanged,
  studentActions,
}: ClassPaneProps) {
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [open, setOpen] = useState<string | null>(null);

  const students = useMemo(
    () => new Map(inputs.students.map((student) => [student.user, student])),
    [inputs],
  );
  const nameOf = (student: string) => students.get(student)?.name ?? "";
  const sectionNames = new Map(
    sections.map((entry) => [entry.section, entry.name]),
  );
  const grid = useMemo(() => bySkill(inputs), [inputs]);

  const median = medianGrade(grades, policy);
  const differ = useMemo(
    () =>
      comparison
        ? differingStudents(grades, policy, comparison)
        : new Set<string>(),
    [grades, policy, comparison],
  );
  const said = headline({
    grades,
    median: median === null ? null : showLetter(median, policy, showAs),
    comparison: comparison
      ? {
          differ: differ.size,
          by:
            comparison.copies &&
            ![...comparison.copies.values()].some(
              (copy) => copy.kind === "letter",
            )
              ? "average"
              : "letter",
        }
      : null,
  });
  const hint = notCountedHint(leftOut(grades), policy.missing);
  const [listed, setListed] = useState(false);
  const [hidden, setHidden] = useHiddenStudents();
  const gaps = notGraded(
    grades,
    inputs,
    (section) => sectionNames.get(section) ?? null,
  );
  const ungraded = withoutHidden(gaps, hidden);
  const counts = letterCounts(grades, policy);

  // Changed shows only while comparing; without a comparison it is Everyone.
  const shown: Filters =
    !comparison && "chip" in filters.filter && filters.filter.chip === "changed"
      ? { ...filters, filter: { chip: "everyone" } }
      : filters;
  // Under Late, the open student stays listed once their late work is
  // squared, so the grade is seen to move; search and the section still apply.
  const onLate = "chip" in shown.filter && shown.filter.chip === "late";
  const visible = grades.filter((grade) =>
    matchesFilters(
      grade,
      students.get(grade.student),
      policy,
      onLate && grade.student === open
        ? { ...shown, filter: { chip: "everyone" } }
        : shown,
      comparison ? differ : null,
    ),
  );
  const filtered = isFiltered(shown);
  const late = grades.filter((grade) => lateWork(grade).length > 0).length;
  const chips: [Chip, string, number?][] = [
    ...(comparison
      ? ([["changed", "Changed", differ.size]] as [Chip, string, number][])
      : []),
    ...CHIPS.map(([chip, label]): [Chip, string, number?] =>
      chip === "late" ? [chip, label, late] : [chip, label],
    ),
  ];

  function choose(key: string | null) {
    compare.onSelect(key);
    setFilters({
      ...filters,
      filter: { chip: key === null ? "everyone" : "changed" },
    });
  }
  const rows = withDividers(
    rankGrades(visible, nameOf),
    policy.lines[policy.gradeSet],
  );
  const compared = useMemo(
    () =>
      comparison
        ? {
            policy: comparison.policy,
            grades: new Map(
              comparison.grades.map((grade) => [grade.student, grade]),
            ),
            copies: comparison.copies,
            differ,
          }
        : null,
    [comparison, differ],
  );
  const showReasons =
    "chip" in shown.filter && shown.filter.chip === "adjusted";

  function openStudent(student: string) {
    if (!visible.some((grade) => grade.student === student))
      setFilters(NO_FILTERS);
    setOpen(student);
    requestAnimationFrame(() =>
      document
        .getElementById(`course-grade-${student}`)
        ?.scrollIntoView({ block: "nearest", behavior: "smooth" }),
    );
  }

  return (
    <section aria-label="Class" className="grid min-w-0 gap-4">
      {compare.options.length > 0 && (
        <div
          role="group"
          aria-label="Compare with"
          className="flex flex-wrap items-center gap-1.5 text-sm"
        >
          <span className="mr-0.5 text-muted-foreground">Compare with</span>
          {compare.options.map((option) => {
            const on = compare.selected === option.key;
            return (
              <button
                key={option.key}
                type="button"
                aria-pressed={on}
                onClick={() => choose(on ? null : option.key)}
                className={cn(
                  PILL,
                  "py-0.5",
                  on
                    ? "border-foreground bg-foreground text-background"
                    : "border-border bg-card hover:border-foreground/40",
                )}
              >
                {option.name}
                {option.count !== null && !on && (
                  <span
                    className={cn(
                      "tabular-nums",
                      option.count > 0
                        ? "font-bold"
                        : on
                          ? "text-background/75"
                          : "text-muted-foreground",
                    )}
                  >
                    {option.count}
                  </span>
                )}
              </button>
            );
          })}
          <InlineHelp label="Compare">
            Shows who gets a different letter under another policy, or under the
            saved version while you have unsaved edits. Overrides are left out.
            The number on Saved counts them as you edit.
          </InlineHelp>
        </div>
      )}
      <div className="grid gap-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h2 className="font-display text-2xl font-semibold">{said}</h2>
          {hint && <InlineHelp label="What counts">{hint}</InlineHelp>}
          {gaps.length > 0 && (
            <NotGradedToggle
              count={ungraded.count}
              open={listed}
              onToggle={() => setListed(!listed)}
            />
          )}
        </div>
        {listed && gaps.length > 0 && (
          <NotGradedList
            lines={ungraded.lines}
            hidden={ungraded.hidden}
            onHide={(student) => setHidden(new Set([...hidden, student]))}
            onShowAll={() => setHidden(new Set())}
          />
        )}
        {comparison && comparison.differsIn.length > 0 && (
          <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm">
            <span className="text-muted-foreground">Differs in</span>
            {comparison.differsIn.map((name) => (
              <span
                key={name}
                className="rounded-md bg-muted px-1.5 py-0.5 text-xs font-medium"
              >
                {name}
              </span>
            ))}
          </p>
        )}
      </div>

      <DotStrip
        grades={grades}
        policy={policy}
        showAs={showAs}
        readOnly={readOnly}
        onChange={onChange}
        highlighted={
          filtered ? new Set(visible.map((grade) => grade.student)) : null
        }
        compared={comparison && !comparison.copies ? comparison.policy : null}
        nameOf={nameOf}
        onOpen={openStudent}
      />

      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Grades">
        {counts.map(({ grade, count }) => {
          const on =
            "letter" in filters.filter && filters.filter.letter === grade;
          return (
            <button
              key={grade}
              type="button"
              aria-pressed={on}
              onClick={() =>
                setFilters({
                  ...filters,
                  filter: on ? { chip: "everyone" } : { letter: grade },
                })
              }
              className={cn(
                PILL,
                on
                  ? "border-foreground bg-foreground text-background"
                  : "border-border bg-card",
              )}
            >
              <b className="font-semibold">
                {showLetter(grade, policy, showAs)}
              </b>
              <span
                className={cn(
                  "tabular-nums",
                  on ? "text-background/75" : "text-muted-foreground",
                )}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-3.5 gap-y-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <div className="relative w-56 max-w-full">
            <Search
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              type="search"
              aria-label="Find a student"
              placeholder="Find a student"
              className="h-9 bg-card pl-8"
              value={filters.search}
              onChange={(event) =>
                setFilters({ ...filters, search: event.target.value })
              }
            />
          </div>
          {sections.length > 0 && (
            <select
              aria-label="Team"
              className="h-9 max-w-full rounded-md border border-input bg-card px-2 text-sm"
              value={filters.section}
              onChange={(event) =>
                setFilters({ ...filters, section: event.target.value })
              }
            >
              <option value="">All teams</option>
              {sections.map((entry) => (
                <option key={entry.section} value={entry.section}>
                  {entry.name}
                </option>
              ))}
            </select>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Show">
          {chips.map(([chip, label, count]) => {
            const on = "chip" in shown.filter && shown.filter.chip === chip;
            return (
              <button
                key={chip}
                type="button"
                aria-pressed={on}
                onClick={() => {
                  // Late opens on late work only: a student opened elsewhere closes.
                  if (
                    chip === "late" &&
                    !grades.some(
                      (grade) =>
                        grade.student === open && lateWork(grade).length > 0,
                    )
                  )
                    setOpen(null);
                  setFilters({ ...filters, filter: { chip } });
                }}
                className={cn(
                  PILL,
                  "py-0.5",
                  on
                    ? "border-foreground font-medium text-foreground"
                    : "border-transparent text-muted-foreground hover:bg-muted",
                )}
              >
                {label}
                {count !== undefined && (
                  <b className="font-bold tabular-nums">{count}</b>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <ClassTable
        rows={rows}
        policy={policy}
        showAs={showAs}
        studentOf={(student) =>
          students.get(student) ?? { name: "", section: null }
        }
        sectionName={(section) =>
          section === null ? null : (sectionNames.get(section) ?? null)
        }
        compared={compared}
        showReasons={showReasons}
        open={open}
        onToggle={(student) =>
          setOpen((current) => (current === student ? null : student))
        }
        renderOpened={(grade: StudentGrade) => (
          <OpenedStudent
            grade={grade}
            inputs={inputs}
            policy={policy}
            showAs={showAs}
            grid={grid}
            readOnly={readOnly}
            savedPolicy={savedPolicy}
            onChanged={onChanged}
            actions={studentActions?.(grade.student)}
          />
        )}
      />
    </section>
  );
}
