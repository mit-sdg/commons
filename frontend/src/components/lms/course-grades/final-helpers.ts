/**
 * Pure helpers for the Final grades page: the list of students with the
 * letter each one reads, the count of each letter, and the students whose
 * grade today differs from the letter released to them.
 */
import type { CourseGradeInputs, CoursePolicy } from "@/lib/course-grades";
import { gradeOrder } from "@/lib/course-grades";
import { A_PLUS } from "../../../../../src/computations/course-grades.ts";

export interface FinalRow {
  student: string;
  name: string;
  email: string;
  /** The letter the student reads; null for a student with no final grade. */
  grade: string | null;
}

export type FinalSort = "name" | "email" | "grade";

/** A letter's place for sorting: A+ first, then the policy's order, then anything else, then no grade. */
function place(policy: CoursePolicy, grade: string | null): number {
  if (grade === null) return Number.POSITIVE_INFINITY;
  if (grade === A_PLUS) return -1;
  const at = gradeOrder(policy).indexOf(grade);
  return at < 0 ? Number.MAX_SAFE_INTEGER : at;
}

/** Every active student with their letter, in the chosen order; ties fall back to the name. */
export function finalRows(
  inputs: Pick<CourseGradeInputs, "students">,
  letters: Readonly<Record<string, string>>,
  policy: CoursePolicy,
  sort: FinalSort = "name",
): FinalRow[] {
  const rows = inputs.students.map((student) => ({
    student: student.user,
    name: student.name,
    email: student.email,
    grade: Object.hasOwn(letters, student.user) ? letters[student.user]! : null,
  }));
  const byName = (left: FinalRow, right: FinalRow) =>
    left.name.localeCompare(right.name) ||
    left.email.localeCompare(right.email);
  return rows.sort((left, right) => {
    if (sort === "email")
      return left.email.localeCompare(right.email) || byName(left, right);
    if (sort === "grade") {
      const [mine, theirs] = [
        place(policy, left.grade),
        place(policy, right.grade),
      ];
      if (mine !== theirs) return mine < theirs ? -1 : 1;
    }
    return byName(left, right);
  });
}

/** How many students read each letter, best first, leaving out letters nobody reads. */
export function finalCounts(
  rows: readonly FinalRow[],
  policy: CoursePolicy,
): { grade: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const row of rows)
    if (row.grade !== null)
      counts.set(row.grade, (counts.get(row.grade) ?? 0) + 1);
  return [...counts]
    .map(([grade, count]) => ({ grade, count }))
    .sort(
      (left, right) => place(policy, left.grade) - place(policy, right.grade),
    );
}

export interface ChangedRow {
  student: string;
  name: string;
  /** The letter released to the student; null when the release left them out. */
  sees: string | null;
  /** The student's grade today; null for a student with no final grade. */
  now: string | null;
}

/** The active students whose grade today is not the letter released to them, by name. */
export function changedSince(
  inputs: Pick<CourseGradeInputs, "students">,
  released: Readonly<Record<string, string>>,
  today: Readonly<Record<string, string>>,
): ChangedRow[] {
  const letter = (
    letters: Readonly<Record<string, string>>,
    student: string,
  ) => (Object.hasOwn(letters, student) ? letters[student]! : null);
  return inputs.students
    .map((student) => ({
      student: student.user,
      name: student.name,
      sees: letter(released, student.user),
      now: letter(today, student.user),
    }))
    .filter((row) => row.sees !== row.now)
    .sort((left, right) => left.name.localeCompare(right.name));
}

/** "Release to 62 students": the button, counting the students who will read a letter. */
export function releaseLabel(students: number, again: boolean): string {
  const to = students === 1 ? "1 student" : `${students} students`;
  return again ? `Release again to ${to}` : `Release to ${to}`;
}
