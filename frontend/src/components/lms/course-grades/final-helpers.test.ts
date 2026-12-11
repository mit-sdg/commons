import { describe, expect, test } from "bun:test";
import { type CourseGradeInputs, startingPolicy } from "@/lib/course-grades";
import {
  changedSince,
  finalCounts,
  finalRows,
  releaseLabel,
} from "./final-helpers";

const student = (user: string, name: string) => ({
  user,
  name,
  email: `${user}@example.edu`,
  section: null,
});
const inputs = {
  students: [
    student("zed", "Ana Ruiz"),
    student("bo", "Ben Okafor"),
    student("al", "Cy Novak"),
    student("di", "Dana Brooks"),
  ],
} as unknown as Pick<CourseGradeInputs, "students">;
const policy = startingPolicy({
  assignments: [],
  releases: [],
  attempts: [],
  assessments: [],
  uses: [],
  unitHours: 24,
  students: [],
  lectureRuns: [],
  timezone: null,
  overrides: [],
});
const letters = { zed: "A", bo: "A+", al: "C" };

describe("the Final grades list", () => {
  test("every active student is listed by name with their letter, or with none", () => {
    expect(
      finalRows(inputs, letters, policy).map((row) => [row.name, row.grade]),
    ).toEqual([
      ["Ana Ruiz", "A"],
      ["Ben Okafor", "A+"],
      ["Cy Novak", "C"],
      ["Dana Brooks", null],
    ]);
  });

  test("the list sorts by email, or by grade with A+ first and no grade last", () => {
    const names = (sort: "email" | "grade") =>
      finalRows(inputs, letters, policy, sort).map((row) => row.name);
    expect(names("email")).toEqual([
      "Cy Novak",
      "Ben Okafor",
      "Dana Brooks",
      "Ana Ruiz",
    ]);
    expect(names("grade")).toEqual([
      "Ben Okafor",
      "Ana Ruiz",
      "Cy Novak",
      "Dana Brooks",
    ]);
  });

  test("a letter that is not a student's own property gives no grade", () => {
    const odd = {
      students: [student("constructor", "Odd Name")],
    } as unknown as Pick<CourseGradeInputs, "students">;
    expect(finalRows(odd, {}, policy)[0]?.grade).toBeNull();
  });

  test("the counts name each letter someone reads, best first", () => {
    expect(finalCounts(finalRows(inputs, letters, policy), policy)).toEqual([
      { grade: "A+", count: 1 },
      { grade: "A", count: 1 },
      { grade: "C", count: 1 },
    ]);
  });

  test("a student changed since release when today's grade is not the released letter", () => {
    expect(
      changedSince(inputs, letters, { zed: "A", bo: "A", di: "B" }),
    ).toEqual([
      { student: "bo", name: "Ben Okafor", sees: "A+", now: "A" },
      { student: "al", name: "Cy Novak", sees: "C", now: null },
      { student: "di", name: "Dana Brooks", sees: null, now: "B" },
    ]);
    expect(changedSince(inputs, letters, letters)).toEqual([]);
  });

  test("the button counts the students who will read a letter", () => {
    expect(releaseLabel(62, false)).toBe("Release to 62 students");
    expect(releaseLabel(1, true)).toBe("Release again to 1 student");
  });
});
