"use client";

import { ChevronDown, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { cn } from "@/lib/utils";
import type { UngradedLine } from "./class-helpers";

const KEY = "course-grades:not-graded:hidden";

/** The students hidden from the not-graded list, kept in this browser. */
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

/** "14 not graded", which opens and closes the list. */
export function NotGradedToggle({
  count,
  open,
  onToggle,
}: {
  count: number;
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
      <b className="font-semibold tabular-nums text-foreground">{count}</b> not
      graded
      <ChevronDown
        aria-hidden
        className={cn("size-4 transition-transform", open && "rotate-180")}
      />
    </button>
  );
}

/** Handed-in work with no released grade: one line per assignment, linking to its staff page. */
export function NotGradedList({
  lines,
  hidden,
  onHide,
  onShowAll,
}: {
  lines: readonly UngradedLine[];
  /** How many students are hidden. */
  hidden: number;
  onHide: (student: string) => void;
  onShowAll: () => void;
}) {
  return (
    <section
      aria-label="Not graded"
      className="grid gap-1.5 rounded-xl border border-border bg-card px-3 py-2.5 text-sm"
    >
      {lines.map((line) => (
        <div
          key={line.assignment}
          className="grid items-baseline gap-x-3 gap-y-1 sm:grid-cols-[12rem_minmax(0,1fr)]"
        >
          <Link
            href={`/staff/assignments/${line.assignment}?tab=submissions`}
            className="truncate font-medium hover:underline"
          >
            {line.title}
          </Link>
          <span className="flex flex-wrap gap-1.5">
            {line.names.map((name) => (
              <span
                key={name.key}
                className="inline-flex items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 text-xs"
              >
                {name.name}
                {name.draft && (
                  <span className="text-muted-foreground">draft</span>
                )}
                {name.student !== null && (
                  <button
                    type="button"
                    aria-label={`Hide ${name.name}`}
                    onClick={() => onHide(name.student as string)}
                    className="rounded text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    <X aria-hidden className="size-3" />
                  </button>
                )}
              </span>
            ))}
          </span>
        </div>
      ))}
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
