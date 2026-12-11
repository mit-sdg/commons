import { describe, expect, test } from "bun:test";
import { giveFullPoints, ungradedWork } from "./full-points";

const row = (assignee: string, extra: Record<string, unknown> = {}) =>
  ({
    assignee,
    through: assignee,
    team: false,
    members: [{ assignee, enrolment: "ACTIVE" }],
    ...extra,
  }) as never;
const attempt = (submitter: string, number: number, status = "SUBMITTED") =>
  ({
    submitter,
    submission: `${submitter}-${number}`,
    number,
    submittedAt: `2026-09-0${number}T12:00:00.000Z`,
    status,
  }) as never;
const grade = (learner: string, evidence: string, status = "DRAFT") =>
  ({ learner, evidence, status }) as never;

describe("work that Give full points grades", () => {
  test("each student's latest handed-in attempt, once", () => {
    expect(
      ungradedWork(
        [row("ana"), row("ben")],
        [attempt("ana", 1), attempt("ana", 2), attempt("ben", 1)],
        [],
      ),
    ).toEqual([
      { through: "ana", evidence: "ana-2" },
      { through: "ben", evidence: "ben-1" },
    ]);
  });

  test("leaves a student any grader has touched to that grader", () => {
    const touched = (name: string, record: never) =>
      ungradedWork([row(name)], [attempt(name, 1), attempt(name, 2)], [record]);
    expect(touched("ana", grade("ana", "ana-2", "RELEASED"))).toEqual([]);
    expect(touched("ana", grade("ana", "ana-2"))).toEqual([]);
    // A grade or a draft on the earlier attempt, with a newer attempt ungraded.
    expect(touched("ana", grade("ana", "ana-1", "RELEASED"))).toEqual([]);
    expect(touched("ana", grade("ana", "ana-1"))).toEqual([]);
    expect(touched("ana", grade("ana", "", "EXCUSED"))).toEqual([]);
  });

  test("leaves out withdrawn and never handed-in work, and students who dropped", () => {
    expect(
      ungradedWork(
        [
          row("withdrawn"),
          row("nothing"),
          row("dropped", {
            members: [{ assignee: "dropped", enrolment: "DROPPED" }],
          }),
        ],
        [attempt("withdrawn", 1, "WITHDRAWN"), attempt("dropped", 1)],
        [],
      ),
    ).toEqual([]);
  });

  test("a team's attempt is graded through a member, unless every member dropped", () => {
    const team = (members: string[]) =>
      row("tidepool", {
        team: true,
        through: "sam",
        members: members.map((enrolment) => ({ enrolment })),
      });
    expect(
      ungradedWork([team(["DROPPED", "ACTIVE"])], [attempt("tidepool", 1)], []),
    ).toEqual([{ through: "sam", evidence: "tidepool-1" }]);
    expect(
      ungradedWork(
        [team(["DROPPED", "DROPPED"])],
        [attempt("tidepool", 1)],
        [],
      ),
    ).toEqual([]);
  });
});

describe("giving full points", () => {
  const setup = {
    method: "POINTS",
    revision: 3,
    criteria: [
      { kind: "POINTS", criterion: "c1", maxPoints: 1 },
      { kind: "POINTS", criterion: "c2", maxPoints: 0 },
    ],
  } as never;
  const work = ["a", "b", "c", "d", "e"].map((name) => ({
    through: name,
    evidence: `${name}-1`,
  }));

  test("starts each attempt at the setup's revision and saves every criterion at its maximum", async () => {
    const calls: unknown[] = [];
    const result = await giveFullPoints("prep", setup, work, {
      record: async (input: unknown) => {
        calls.push(input);
        return { grade: "g", version: 1, method: "POINTS" };
      },
      save: async (input: unknown) => {
        calls.push(input);
        return { grade: "g", version: 2 };
      },
      discard: async () => ({ grade: "g" }),
    } as never);
    expect(result).toEqual({ saved: 5, skipped: 0 });
    expect(calls).toContainEqual({
      learner: "e",
      item: "prep",
      evidence: "e-1",
      revision: 3,
    });
    expect(calls).toContainEqual({
      grade: "g",
      version: 1,
      feedback: "",
      judgments: [
        { kind: "POINTS", criterion: "c1", score: 1 },
        { kind: "POINTS", criterion: "c2", score: 0 },
      ],
    });
  });

  test("skips a draft someone else started, a refused start, and a failed save, discarding the draft it started", async () => {
    const saved: string[] = [];
    const discarded: string[] = [];
    const result = await giveFullPoints("prep", setup, work, {
      record: async ({ learner }: { learner: string }) =>
        learner === "a"
          ? { grade: "a", version: 2, method: "POINTS" }
          : learner === "b"
            ? { error: "CONFLICT" }
            : { grade: learner, version: 1, method: "POINTS" },
      save: async ({ grade }: { grade: string }) => {
        if (grade === "c") return { error: "GRADE_CONFLICT" };
        if (grade === "d") throw new Error("offline");
        saved.push(grade);
        return { grade, version: 2 };
      },
      discard: async ({ grade }: { grade: string }) => {
        discarded.push(grade);
        return { grade };
      },
    } as never);
    expect(result).toEqual({ saved: 1, skipped: 4 });
    expect(saved).toEqual(["e"]);
    expect(discarded.sort()).toEqual(["c", "d"]);
  });
});
