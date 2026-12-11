import { createCommonsFixture } from "../support/fixtures.ts";
import { stopTestDb, testDb } from "../../src/concepts/testing.ts";
import { afterAll, beforeAll, describe, expect, test } from "vite-plus/test";
import { createEdge } from "../../src/edge.ts";
import { type CoursePolicy, releaseKey } from "../../src/computations/course-grades.ts";
import { gradePoliciesForCourseManagers } from "../../src/migrations/20261102T000100-grade-policies-for-course-managers.ts";

type Edge = ReturnType<typeof createEdge>;
type Body = Record<string, unknown>;

afterAll(stopTestDb);

const post = (edge: Edge, path: string, body: unknown, cookie?: string) =>
  edge.fetch(
    new Request(`http://edge/api${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(cookie !== undefined ? { Cookie: cookie } : {}),
      },
      body: JSON.stringify(body),
    }),
  );

const past = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

function guide(): CoursePolicy {
  return {
    ratings: { DEFICIENT: 1, EMERGENT: 2, COMPETENT: 3, EXPERT: 4 },
    missing: 0,
    late: "missing",
    skillWeights: {},
    groups: [{ key: "g", name: "Personal", weight: 100, combine: "average", rows: [] }],
    attendance: [],
    gradeSet: "letters",
    lines: {
      letters: [
        { grade: "A", at: 3.4 },
        { grade: "B", at: 2.8 },
        { grade: "C", at: 2.2 },
        { grade: "D", at: 1.6 },
      ],
      plusMinus: [{ grade: "A", at: 3.6 }],
    },
  };
}

const UNKNOWN = { error: "NOT_FOUND" };

describe("course grades", () => {
  let edge: Edge;
  const cookies: Record<string, string> = {};
  const users: Record<string, string> = {};
  let exercise = "";
  const call = async (who: string, path: string, body: Body = {}) =>
    (await (await post(edge, path, body, cookies[who])).json()) as Body;

  async function person(name: string, capabilities: string[], student = false) {
    const concepts = edge.application.concepts;
    const password = `pw-${name}-123`;
    const { user } = await concepts.Authenticating.register({
      username: name,
      password,
      email: `${name}@example.edu`,
    });
    await concepts.Profiling.createProfile({ user, displayName: name });
    if (student)
      await concepts.Rostering.enrol({
        user,
        email: `${name}@example.edu`,
        kind: "STUDENT",
        section: null,
      });
    if (capabilities.length > 0) {
      const { role } = await concepts.Roling.ensureRole({ name: `${name}-role`, capabilities });
      await concepts.Roling.assign({ user, context: "commons", role });
    }
    const login = await post(edge, "/auth/login", { username: name, password });
    cookies[name] = login.headers.get("Set-Cookie")?.split(";")[0] as string;
    users[name] = user;
  }

  /** Hands in and releases one rating for a student on the exercise. */
  async function rate(student: string, rating: string) {
    const concepts = edge.application.concepts;
    const at = new Date(past(3));
    const { submission } = await concepts.Submitting.submit({
      assignment: exercise,
      submitter: users[student]!,
      artifact: `${student}-work`,
      at,
    });
    const recorded = await concepts.Grading.record({
      learner: users[student]!,
      item: exercise,
      evidence: submission,
      grader: users.manager!,
      method: "COMPETENCY",
      setupRevision: 1,
      criteria: [
        {
          kind: "COMPETENCY",
          criterion: "framing",
          position: 0,
          basis: "framing-v1",
          standard: "pf",
          number: 1,
          name: "Problem framing",
          description: "",
          deficient: "d",
          emergent: "e",
          competent: "c",
          expert: "x",
          referenceUrl: "",
        },
      ],
      at,
    });
    const saved = await concepts.Grading.save({
      ...recorded,
      grader: users.manager!,
      judgments: [{ kind: "COMPETENCY", criterion: "framing", rating, feedback: "" }],
      feedback: "",
      at,
    });
    return concepts.Grading.release({ ...saved, grader: users.manager!, at });
  }

  beforeAll(async () => {
    edge = (await createCommonsFixture()).edge;
    await person("manager", ["course:manage", "grade", "grade-policies"]);
    await person("grader", ["grade"]);
    await person("tara", ["grade"], true);
    await person("ana", [], true);
    await person("ben", [], true);
    const concepts = edge.application.concepts;
    const at = new Date(past(30));
    ({ assignment: exercise } = await concepts.Assigning.createDraft({
      author: users.manager!,
      title: "Exercise 1",
      instructions: "",
      kind: "EXERCISE",
      availableAt: past(30),
      dueAt: past(2),
      closeAt: past(-60),
      acceptsSubmissions: true,
      audience: "EVERYONE",
      targets: [],
      submittedBy: "STUDENT",
      at,
    }));
    await concepts.Assigning.publish({ assignment: exercise, at });
    for (const student of ["ana", "ben", "tara"])
      await concepts.Assigning.assign({ assignment: exercise, assignee: users[student]!, at });
    await rate("ana", "EXPERT");
    await rate("ben", "DEFICIENT");
    await edge.application.whenIdle();
  });

  const policy = () => {
    const spec = guide();
    spec.groups[0]!.rows = [{ key: "e1", type: "assignment", assignment: exercise, weight: 1 }];
    return spec;
  };

  test("a grader enrolled as a student is refused the class's grades; a grader reads but can't change them", async () => {
    expect(await call("tara", "/course-grades/read")).toEqual({ error: "FORBIDDEN" });
    expect(await call("tara", "/grades/gradebook")).toEqual({ error: "FORBIDDEN" });
    expect(await call("grader", "/grades/gradebook")).toHaveProperty("gradebook");
    const read = (await call("grader", "/course-grades/read")) as {
      page: { inputs: { students: unknown[] } };
    };
    expect(read.page.inputs.students).toHaveLength(3);
    expect(
      await call("grader", "/course-grades/create", { name: "Mine", specification: policy() }),
    ).toEqual({
      error: "FORBIDDEN",
    });
    for (const [path, body] of [
      ["/course-grades/override", { student: users.ana, value: "A", reason: "r", policy: "p" }],
      ["/grades/export", {}],
    ] as const)
      expect(await call("grader", path, body)).toEqual({ error: "FORBIDDEN" });
  });

  test("Grade policies without grade changes and downloads nothing", async () => {
    await person("organizer", ["course:manage", "grade-policies"]);
    for (const [path, body] of [
      ["/course-grades/read", {}],
      ["/grades/export", {}],
      ["/course-grades/create", { name: "Theirs", specification: policy() }],
      ["/course-grades/override", { student: users.ana, value: "A", reason: "r", policy: "p" }],
    ] as const)
      expect(await call("organizer", path, body)).toEqual({ error: "FORBIDDEN" });
  });

  test("a save from an older version is refused, and a malformed policy never saves", async () => {
    const created = await call("manager", "/course-grades/create", {
      name: "Draft",
      specification: policy(),
    });
    expect(created).toMatchObject({ version: 1 });
    expect(
      await call("manager", "/course-grades/save", {
        policy: created.policy,
        version: 1,
        specification: policy(),
      }),
    ).toMatchObject({ version: 2 });
    expect(
      await call("manager", "/course-grades/save", {
        policy: created.policy,
        version: 1,
        specification: policy(),
      }),
    ).toEqual({ error: "CONFLICT" });
    expect(
      await call("manager", "/course-grades/save", {
        policy: created.policy,
        version: 2,
        specification: { ...policy(), late: "never" },
      }),
    ).toEqual({ error: "INVALID_REQUEST" });
    await call("manager", "/course-grades/remove", { policy: created.policy });
  });

  test("a student reaches no policy or version, and no route updates one student's release", async () => {
    const { policy: guideId } = await call("manager", "/course-grades/create", {
      name: "Course guide",
      specification: policy(),
    });
    await call("manager", "/course-grades/mark-final", { policy: guideId });
    expect(await call("ana", "/course-grades/policy", { policy: guideId })).toEqual({
      error: "FORBIDDEN",
    });
    expect(await call("ana", "/course-grades/version", { policy: guideId, version: 1 })).toEqual({
      error: "FORBIDDEN",
    });
    expect(await call("ana", "/course-grades/read")).toEqual({ error: "FORBIDDEN" });
    expect(
      await call("manager", "/course-grades/update-student", { student: users.ana, reason: "r" }),
    ).toEqual(UNKNOWN);
  });

  test("an override records the grade it replaced, worked out on the server", async () => {
    const { policy: other } = await call("manager", "/course-grades/create", {
      name: "Override check",
      specification: policy(),
    });
    expect(
      await call("manager", "/course-grades/override", {
        student: users.ben,
        value: "C",
        reason: "Strong late work",
        policy: other,
        replaced: "A",
      }),
    ).toEqual({ student: users.ben, value: "C", reason: "Strong late work", replaced: "F" });
    expect(
      await call("manager", "/course-grades/override", {
        student: users.ben,
        value: "C",
        reason: " ",
        policy: other,
      }),
    ).toEqual({ error: "INVALID_REQUEST" });
    const csv = (await call("manager", "/grades/export")).csv as string;
    expect(csv.split("\r\n")[0]).toBe(
      "Student name,Email,Team,Personal,Average,Grade,Policy grade,Reason,Lectures attended,Lectures,Policy,Version,As of",
    );
    expect(csv).toContain("ben,ben@example.edu,,1,1,C,F,Strong late work,0,0,Course guide,1,");
    await call("manager", "/course-grades/clear-override", { student: users.ben });
    expect((await call("manager", "/grades/export")).csv).toContain(
      "ben,ben@example.edu,,1,1,F,F,,0,0",
    );
  });

  describe("final grades", () => {
    type Release = {
      open: boolean;
      authorName: string | null;
      release: { policy: { name: string }; letters: Record<string, string> } | null;
    };
    const releases = async () =>
      ((await call("manager", "/course-grades/read")) as { page: { releases: Release[] } }).page
        .releases;
    const finalPolicy = async () =>
      (
        (await call("manager", "/course-grades/read")) as {
          page: { policies: { policy: string; final: boolean }[] };
        }
      ).page.policies.find((entry) => entry.final)!.policy;
    const override = async (student: string, value: string, reason = "r") =>
      call("manager", "/course-grades/override", {
        student: users[student],
        value,
        reason,
        policy: await finalPolicy(),
      });
    const release = (who: string, letters: Record<string, string>) =>
      call(who, "/course-grades/release", { letters });

    test("an override sets A+, one of the policy's letters, or no grade, and nothing else", async () => {
      for (const value of ["B+", "Z", "a+", "no grade"])
        expect(await override("ana", value)).toEqual({ error: "INVALID_REQUEST" });
      expect(await override("ana", "A+", "Exceptional project")).toMatchObject({
        value: "A+",
        replaced: "A",
      });
      expect(await override("ben", "No grade", "Dropped")).toMatchObject({
        value: "No grade",
        replaced: "F",
      });
      const csv = (await call("manager", "/grades/export")).csv as string;
      expect(csv).toContain("ana,ana@example.edu,,4,4,A+,A,Exceptional project,");
      expect(csv).toContain("ben,ben@example.edu,,1,1,,F,Dropped,");
    });

    test("only someone who may change course grades releases or hides, and only a student reads a letter", async () => {
      const letters = { [users.ana!]: "A+", [users.tara!]: "F" };
      for (const who of ["grader", "tara", "ana"]) {
        expect(await release(who, letters)).toEqual({ error: "FORBIDDEN" });
        expect(await call(who, "/course-grades/hide")).toEqual({ error: "FORBIDDEN" });
      }
      for (const who of ["grader", "manager"])
        expect(await call(who, "/course-grades/mine")).toEqual({ error: "FORBIDDEN" });
      expect(await call("manager", "/course-grades/hide")).toEqual({ error: "CONFLICT" });
      expect(await call("ana", "/course-grades/mine")).toEqual({ grade: null });
      expect(await releases()).toEqual([]);
    });

    test("a release is refused unless it carries exactly the letters worked out on the server", async () => {
      for (const letters of [
        { [users.ana!]: "A", [users.tara!]: "F" },
        { [users.ana!]: "A+" },
        { [users.ana!]: "A+", [users.tara!]: "F", [users.ben!]: "F" },
        {},
        "A+",
        null,
      ])
        expect(await release("manager", letters as never)).toEqual({ error: "CONFLICT" });
      expect(await releases()).toEqual([]);
      expect(await call("ana", "/course-grades/mine")).toEqual({ grade: null });
    });

    test("each student reads their own letter, a student left out reads nothing, and the letters stay as released", async () => {
      const letters = { [users.ana!]: "A+", [users.tara!]: "F" };
      expect(await release("manager", letters)).toHaveProperty("release");
      expect(await call("ana", "/course-grades/mine")).toEqual({ grade: "A+" });
      expect(await call("tara", "/course-grades/mine")).toEqual({ grade: "F" });
      expect(await call("ben", "/course-grades/mine")).toEqual({ grade: null });
      expect(await releases()).toMatchObject([
        {
          open: true,
          authorName: "manager",
          release: { policy: { name: "Course guide" }, letters },
        },
      ]);

      // Later changes reach no student until the next release.
      await call("manager", "/course-grades/clear-override", { student: users.ana });
      await call("manager", "/course-grades/clear-override", { student: users.ben });
      expect(await call("ana", "/course-grades/mine")).toEqual({ grade: "A+" });
      expect(await call("ben", "/course-grades/mine")).toEqual({ grade: null });
      expect(await release("manager", letters)).toEqual({ error: "CONFLICT" });

      const next = { [users.ana!]: "A", [users.ben!]: "F", [users.tara!]: "F" };
      expect(await release("manager", next)).toHaveProperty("release");
      expect(await call("ana", "/course-grades/mine")).toEqual({ grade: "A" });
      expect(await call("ben", "/course-grades/mine")).toEqual({ grade: "F" });
      expect(await releases()).toMatchObject([
        { open: true, release: { letters: next } },
        { open: false, release: { letters } },
      ]);
    });

    test("hiding shows students nothing, and a student enrolled after a release reads nothing", async () => {
      await person("cyrus", [], true);
      expect(await call("cyrus", "/course-grades/mine")).toEqual({ grade: null });
      expect(await call("manager", "/course-grades/hide")).toHaveProperty("hidden");
      for (const who of ["ana", "ben", "tara"])
        expect(await call(who, "/course-grades/mine")).toEqual({ grade: null });
      expect(await call("manager", "/course-grades/hide")).toEqual({ error: "CONFLICT" });
      expect((await releases()).map((entry) => entry.open)).toEqual([false, false]);
    });

    test("an open release with no grades kept shows students nothing and gives way to the next release", async () => {
      await edge.application.concepts.CourseGradePublishing.publish({
        author: users.manager!,
        material: "course-grades",
        at: new Date(),
      });
      expect(await call("ana", "/course-grades/mine")).toEqual({ grade: null });
      expect((await releases())[0]).toMatchObject({ open: true, release: null });

      // Cyrus was assigned nothing, so he has no course grade and no letter.
      const letters = { [users.ana!]: "A", [users.ben!]: "F", [users.tara!]: "F" };
      expect(await release("manager", letters)).toHaveProperty("release");
      expect(await call("ana", "/course-grades/mine")).toEqual({ grade: "A" });
      expect((await releases()).map((entry) => entry.open)).toEqual([true, false, false, false]);
    });

    test("students read the open release, even when a closed one opened later", async () => {
      const { CourseGradePublishing, CourseGradeSnapshotting } = edge.application.concepts;
      const later = new Date(Date.now() + 60_000);
      const earlier = new Date(Date.now() + 30_000);
      await call("manager", "/course-grades/hide");
      const { edition } = await CourseGradePublishing.publish({
        author: users.manager!,
        material: "course-grades",
        at: later,
      });
      await CourseGradePublishing.close({ edition, at: earlier });
      await CourseGradeSnapshotting.capture({
        subject: releaseKey({ at: earlier }),
        value: { policy: {}, letters: { [users.ana!]: "B" } },
      });
      await CourseGradePublishing.publish({
        author: users.manager!,
        material: "course-grades",
        at: earlier,
      });
      await edge.application.whenIdle();
      expect(await call("ana", "/course-grades/mine")).toEqual({ grade: "B" });
      expect(await call("ben", "/course-grades/mine")).toEqual({ grade: null });
    });
  });
});

test("the migration gives grade-policies to every role that manages the course", async () => {
  const db = await testDb();
  const roles = db.collection("roling.roles");
  await roles.insertMany([
    { _id: "manager" as never, name: "Manager", capabilities: ["course:manage", "grade"], seq: 1 },
    { _id: "ta" as never, name: "TA", capabilities: ["grade"], seq: 2 },
  ]);
  await gradePoliciesForCourseManagers.up(db);
  await gradePoliciesForCourseManagers.up(db);
  expect(
    await roles
      .find()
      .sort({ seq: 1 })
      .map((role) => role.capabilities)
      .toArray(),
  ).toEqual([["course:manage", "grade", "grade-policies"], ["grade"]]);
});
