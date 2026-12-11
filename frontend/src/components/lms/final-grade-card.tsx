"use client";

import { useCourse } from "@/lib/course";
import { cn } from "@/lib/utils";

/** "6.1040 Software Design, Fall 2026", from whichever parts the class has. */
export function courseLine(course: {
  code: string;
  title: string;
  term: string;
}): string {
  const name = [course.code, course.title].filter(Boolean).join(" ");
  return [name, course.term].filter(Boolean).join(", ");
}

/** A student's final grade as they read it: the course and one letter. */
export function FinalGradeCard({
  grade,
  className,
}: {
  grade: string;
  className?: string;
}) {
  const line = courseLine(useCourse());
  return (
    <section
      aria-label="Final grade"
      className={cn(
        "flex items-center justify-between gap-4 rounded-xl border border-border bg-card px-6 py-5",
        className,
      )}
    >
      <div className="min-w-0 space-y-1">
        <h2 className="text-base font-semibold">Final grade</h2>
        {line && <p className="text-sm text-muted-foreground">{line}</p>}
      </div>
      <p className="font-display text-6xl leading-none font-medium">{grade}</p>
    </section>
  );
}
