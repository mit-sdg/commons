"use client";

import { useCourse } from "@/lib/course";
import { cn } from "@/lib/utils";

/** A student's final grade as they read it: the course, the term on a line of its own, and one letter. */
export function FinalGradeCard({
  grade,
  className,
}: {
  grade: string;
  className?: string;
}) {
  const course = useCourse();
  const name = [course.code, course.title].filter(Boolean).join(" ");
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
        {(name || course.term) && (
          <div className="text-sm text-muted-foreground">
            {name && <p>{name}</p>}
            {course.term && <p className="whitespace-nowrap">{course.term}</p>}
          </div>
        )}
      </div>
      <p className="font-display text-6xl leading-none font-medium">{grade}</p>
    </section>
  );
}
