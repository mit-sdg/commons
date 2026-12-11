/**
 * The course-grade calculation: how a policy turns released competency
 * ratings into each student's average, letter, and breakdown. The Course
 * grades page, the release, and the download run this same code, the page in
 * the browser and the rest on the server, over the same inputs.
 */
import {
  type Attempt,
  earlierReleased,
  effectiveDue,
  handedInAttempt,
  sectionDueOverride,
  selectAttemptAssessment,
  studentDue,
  submitterFor,
} from "./coursework.ts";
import { lectureAttendance } from "./lectures.ts";

/* ---------- The policy ---------- */

export const RATING_NAMES = ["DEFICIENT", "EMERGENT", "COMPETENT", "EXPERT"] as const;
export type RatingName = (typeof RATING_NAMES)[number];

export type Combine = "average" | "best" | "dropLowest";
export type SkillCount = "latest" | "best" | "average";
export type SkillFrom = "personal" | "all";
export type GradeSet = "letters" | "plusMinus";

export type PolicyRow =
  | { key: string; type: "assignment"; assignment: string; weight: number }
  | {
      key: string;
      type: "skill";
      standard: string;
      weight: number;
      count: SkillCount;
      from: SkillFrom;
    };

export interface PolicyGroup {
  key: string;
  name: string;
  weight: number;
  combine: Combine;
  rows: PolicyRow[];
}

export interface GradeLine {
  grade: string;
  at: number;
}

export interface AttendanceRule {
  key: string;
  /** Fewer than this percent of lectures… */
  below: number;
  /** …caps the letter at this grade. */
  atMost: string;
}

/** A policy's specification, the value Policymaking saves. */
export interface CoursePolicy {
  ratings: Record<RatingName, number>;
  missing: number;
  late: "missing" | "graded";
  /** Work handed in up to this many minutes late counts as on time; absent reads as 0. */
  graceMinutes?: number;
  /** Per assignment, the weight of each skill by standard; a skill not listed weighs 1. */
  skillWeights: Record<string, Record<string, number>>;
  groups: PolicyGroup[];
  attendance: AttendanceRule[];
  gradeSet: GradeSet;
  lines: Record<GradeSet, GradeLine[]>;
}

/** The assignment kind whose work is team work. */
export const TEAM_KIND = "FINAL_PROJECT";

/* ---------- The inputs ---------- */

export interface AssignmentInput {
  assignment: string;
  title: string;
  kind: string;
  dueAt: string | Date;
  acceptsSubmissions: boolean;
  /** `STUDENT` or `SECTION`; absent reads as `STUDENT`. */
  submittedBy?: string;
}
export interface ReleaseInput {
  assignment: string;
  assignee: string;
  dueOverride: string | Date | null;
}
export interface AttemptInput extends Attempt {
  assignment: string;
  submitter: string;
}
export interface CriterionInput {
  criterion: string;
  kind: string;
  standard: string;
  name: string;
  maxPoints: number;
}
export interface JudgmentInput {
  criterion: string;
  rating: string | null;
  score: number | null;
}
export interface AssessmentInput {
  learner: string;
  item: string;
  evidence: string;
  status: string;
  method: string;
  createdAt: string | Date;
  updatedAt: string | Date | null;
  criteria: CriterionInput[];
  /** Present only for released assessments. */
  judgments: JudgmentInput[];
}
export interface UseInput {
  learner: string;
  item: string;
  days: number;
}
export interface OverrideInput {
  subject: string;
  value: string;
  reason: string;
  replaced: string;
  author: string;
  setAt: string | Date;
}

export interface StudentInput {
  user: string;
  section: string | null;
  email: string;
  name: string;
}
export interface LectureRunInput {
  run: string;
  openedAt: string | Date;
  /** Everyone who joined the run or one of its rounds. */
  joined: string[];
}

export interface CourseGradeInputs {
  assignments: AssignmentInput[];
  releases: ReleaseInput[];
  attempts: AttemptInput[];
  assessments: AssessmentInput[];
  uses: UseInput[];
  unitHours: number;
  students: StudentInput[];
  lectureRuns: LectureRunInput[];
  timezone: string | null;
  overrides: OverrideInput[];
}

/* ---------- The results ---------- */

/**
 * Where one assignment stands for one student. Statuses that are left out
 * scale the remaining weights up; `missing` and `late` count as the Missing
 * value (`late` only under the "counts as missing" rule).
 */
export type WorkStatus =
  | "rated"
  | "lateRated"
  | "missing"
  | "late"
  | "notDue"
  | "notAssigned"
  | "excused"
  | "draft"
  | "ungraded"
  | "notAssessed";

const COUNTED = new Set<WorkStatus>(["rated", "lateRated", "missing", "late"]);

/** How late a piece of work was handed in, and the late days on it. */
export interface Lateness {
  submittedAt: string | Date;
  /** Past the student's due date before late days, in milliseconds. */
  lateMs: number;
  /**
   * On an assignment submitted by each student: the late days standing on it,
   * null when no use stands, and the total that covers the lateness with the
   * grace. Null on an assignment submitted by each section, where no late
   * days count.
   */
  days: { standing: number | null; needed: number } | null;
}

export interface WorkResult {
  assignment: string;
  status: WorkStatus;
  /** On the rating scale; null when left out. */
  value: number | null;
  /** Ratings by standard from a released assessment. */
  skills: Record<string, RatingName>;
  points: { score: number; outOf: number } | null;
  /** Set when the status is `late` or `lateRated`. */
  lateness: Lateness | null;
  /**
   * Set when an earlier attempt's released grade counts: whether the newest
   * attempt has no grade or a draft.
   */
  newAttempt: "ungraded" | "draft" | null;
  /** Whether a row of the policy reads this assignment, by itself or through a skill. */
  counted: boolean;
}

export interface RowResult {
  key: string;
  value: number | null;
  /** For a skill row, the assignments whose ratings counted. */
  counted: string[];
  dropped: boolean;
}

export interface GroupResult {
  key: string;
  name: string;
  weight: number;
  value: number | null;
  rows: RowResult[];
}

export interface StudentGrade {
  student: string;
  work: Record<string, WorkResult>;
  groups: GroupResult[];
  /** Rounded to two decimals once; graded from this value. */
  average: number | null;
  /** The letter from the lines alone. */
  lineGrade: string | null;
  /** The letter after the attendance rule. */
  policyGrade: string | null;
  /** The letter after any override; null under an override to no grade. */
  grade: string | null;
  cappedBy: AttendanceRule | null;
  override: OverrideInput | null;
  lectures: { attended: number; total: number };
}

/* ---------- The calculation ---------- */

/**
 * Two decimals, with an exact half rounding up: 0.7 × 1.85 + 0.3 × 3 is 2.195
 * on paper but 2.19499… in binary, so the value is read to 15 digits first.
 */
export function round2(value: number): number {
  const text = value.toPrecision(15);
  return text.includes("e") ? Math.round(value * 100) / 100 : Math.round(Number(`${text}e2`)) / 100;
}
const time = (value: string | Date) => new Date(value).getTime();
const HOUR = 3_600_000;
const MINUTE = 60_000;

function ratingRange(policy: CoursePolicy) {
  const values = RATING_NAMES.map((name) => policy.ratings[name]);
  return { low: Math.min(...values), high: Math.max(...values) };
}

/** The assignments that can count, in course due order: those that accept submissions. */
export function countedAssignments(
  inputs: Pick<CourseGradeInputs, "assignments">,
): AssignmentInput[] {
  return inputs.assignments
    .filter((assignment) => assignment.acceptsSubmissions)
    .sort((left, right) => time(left.dueAt) - time(right.dueAt));
}

function workFor(
  policy: CoursePolicy,
  inputs: CourseGradeInputs,
  index: Indexes,
  student: string,
  assignment: AssignmentInput,
  dueBy: Date,
  at: Date,
): Omit<WorkResult, "counted"> {
  const result = (
    status: WorkStatus,
    value: number | null = null,
    skills: Record<string, RatingName> = {},
    points: WorkResult["points"] = null,
    lateness: Lateness | null = null,
  ): Omit<WorkResult, "counted"> => ({
    assignment: assignment.assignment,
    status,
    value,
    skills,
    points,
    lateness,
    newAttempt: null,
  });
  const release = index.releases.get(`${assignment.assignment}:${student}`);
  if (!release) return result("notAssigned");
  if (time(assignment.dueAt) > dueBy.getTime()) return result("notDue");
  const submitter = index.submitter(assignment, student);
  const attempts = index.attempts.get(`${assignment.assignment}:${submitter}`) ?? [];
  const handedIn = handedInAttempt(attempts);
  const records = index.assessments.get(`${assignment.assignment}:${submitter}`) ?? [];
  const { record } = selectAttemptAssessment(records, handedIn);
  if (record?.status === "EXCUSED") return result("excused");
  const standing = index.uses.get(`${assignment.assignment}:${student}`) ?? null;
  const due = {
    dueAt: assignment.dueAt,
    dueOverride: release.dueOverride,
    lateDays: standing ?? 0,
    unitHours: inputs.unitHours,
    submittedBy: assignment.submittedBy ?? null,
  };
  if (!handedIn) {
    return effectiveDue(due) < at.getTime() ? result("missing", policy.missing) : result("notDue");
  }
  function ratedWork(counted: AttemptInput, record: AssessmentInput): Omit<WorkResult, "counted"> {
    const graceMs = (policy.graceMinutes ?? 0) * MINUTE;
    const late = time(counted.submittedAt) > effectiveDue(due) + graceMs;
    const lateMs = time(counted.submittedAt) - studentDue(due.dueAt, due.dueOverride);
    const dayMs = inputs.unitHours * HOUR;
    const lateness: Lateness | null = late
      ? {
          submittedAt: counted.submittedAt,
          lateMs,
          days:
            due.submittedBy === "SECTION" || dayMs <= 0
              ? null
              : { standing, needed: Math.ceil((lateMs - graceMs) / dayMs) },
        }
      : null;
    if (late && policy.late === "missing") {
      return result("late", policy.missing, {}, null, lateness);
    }
    const status: WorkStatus = late ? "lateRated" : "rated";
    if (record.method === "POINTS") {
      const outOf = record.criteria.reduce((sum, criterion) => sum + criterion.maxPoints, 0);
      const score = record.judgments.reduce((sum, judgment) => sum + (judgment.score ?? 0), 0);
      if (outOf <= 0) return result("notAssessed");
      const { low, high } = ratingRange(policy);
      return result(status, low + (score / outOf) * (high - low), {}, { score, outOf }, lateness);
    }
    const standardOf = new Map(
      record.criteria.map((criterion) => [criterion.criterion, criterion.standard]),
    );
    const weights = policy.skillWeights[assignment.assignment] ?? {};
    const skills: Record<string, RatingName> = {};
    let sum = 0;
    let weight = 0;
    for (const judgment of record.judgments) {
      const rating = judgment.rating as RatingName | null;
      if (rating === null || !RATING_NAMES.includes(rating)) continue;
      const standard = standardOf.get(judgment.criterion) ?? "";
      skills[standard] = rating;
      const w = weights[standard] ?? 1;
      sum += w * policy.ratings[rating];
      weight += w;
    }
    return weight > 0
      ? result(status, sum / weight, skills, null, lateness)
      : result("notAssessed");
  }
  const newest = record ? "draft" : "ungraded";
  if (record?.status !== "RELEASED") {
    // An earlier attempt's released grade counts until the newest has one, lateness with it.
    const earlier = earlierReleased(attempts, records, handedIn);
    return earlier
      ? { ...ratedWork(earlier.attempt, earlier.record), newAttempt: newest }
      : result(newest);
  }
  return ratedWork(handedIn, record);
}

interface Lectures {
  total: number;
  attended: Map<string, Set<string>>;
}

/** The lectures held by the cutoff, and the dates each student was present. */
function lecturesBy(inputs: CourseGradeInputs, dueBy: Date): Lectures {
  const { lectures, attended } = lectureAttendance({
    runs: inputs.lectureRuns
      .filter((run) => time(run.openedAt) <= dueBy.getTime())
      .map((run) => ({ ...run, title: "", kind: "", signedOut: [] })),
    students: inputs.students.map((student) => student.user),
    timezone: inputs.timezone,
  });
  return { total: lectures.length, attended };
}

/** Whose attempts and grades stand for a student on an assignment, by the student's current section. */
function submitters(inputs: {
  students: readonly { user: string; section: string | null }[];
}): (assignment: Pick<AssignmentInput, "submittedBy">, student: string) => string {
  const sectionOf = new Map(inputs.students.map((row) => [row.user, row.section]));
  return (assignment, student) =>
    submitterFor({
      submittedBy: assignment.submittedBy ?? null,
      section: sectionOf.get(student) ?? null,
      student,
    });
}

interface Indexes {
  submitter: (assignment: AssignmentInput, student: string) => string;
  releases: Map<string, ReleaseInput>;
  attempts: Map<string, AttemptInput[]>;
  assessments: Map<string, AssessmentInput[]>;
  uses: Map<string, number>;
  overrides: Map<string, OverrideInput>;
}

function indexes(inputs: CourseGradeInputs): Indexes {
  const group = <T>(rows: readonly T[], key: (row: T) => string) => {
    const map = new Map<string, T[]>();
    for (const row of rows) map.set(key(row), [...(map.get(key(row)) ?? []), row]);
    return map;
  };
  return {
    submitter: submitters(inputs),
    releases: new Map(inputs.releases.map((row) => [`${row.assignment}:${row.assignee}`, row])),
    attempts: group(inputs.attempts, (row) => `${row.assignment}:${row.submitter}`),
    assessments: group(inputs.assessments, (row) => `${row.item}:${row.learner}`),
    uses: new Map(inputs.uses.map((row) => [`${row.item}:${row.learner}`, row.days])),
    overrides: new Map(inputs.overrides.map((row) => [row.subject, row])),
  };
}

function skillRow(
  policy: CoursePolicy,
  row: Extract<PolicyRow, { type: "skill" }>,
  assignments: AssignmentInput[],
  work: Record<string, WorkResult>,
): RowResult {
  const rated = assignments
    .filter((assignment) => row.from === "all" || assignment.kind !== TEAM_KIND)
    .flatMap((assignment) => {
      const result = work[assignment.assignment];
      const rating = result && COUNTED.has(result.status) ? result.skills[row.standard] : undefined;
      return rating ? [{ assignment: assignment.assignment, value: policy.ratings[rating] }] : [];
    });
  if (rated.length === 0) return { key: row.key, value: null, counted: [], dropped: false };
  if (row.count === "latest") {
    const last = rated.at(-1)!;
    return { key: row.key, value: last.value, counted: [last.assignment], dropped: false };
  }
  if (row.count === "best") {
    const best = rated.reduce((top, entry) => (entry.value >= top.value ? entry : top));
    return { key: row.key, value: best.value, counted: [best.assignment], dropped: false };
  }
  return {
    key: row.key,
    value: rated.reduce((sum, entry) => sum + entry.value, 0) / rated.length,
    counted: rated.map((entry) => entry.assignment),
    dropped: false,
  };
}

function weightedAverage(entries: { value: number; weight: number }[]): number | null {
  const weight = entries.reduce((sum, entry) => sum + entry.weight, 0);
  return weight > 0
    ? entries.reduce((sum, entry) => sum + entry.weight * entry.value, 0) / weight
    : null;
}

function groupResult(
  policy: CoursePolicy,
  group: PolicyGroup,
  assignments: AssignmentInput[],
  work: Record<string, WorkResult>,
): GroupResult {
  const rows = group.rows.map((row) =>
    row.type === "assignment"
      ? {
          key: row.key,
          value: work[row.assignment]?.value ?? null,
          counted: [] as string[],
          dropped: false,
        }
      : skillRow(policy, row, assignments, work),
  );
  const weightOf = new Map(group.rows.map((row) => [row.key, row.weight]));
  let live = rows.filter(
    (row) => row.value !== null && (group.combine === "best" || (weightOf.get(row.key) ?? 0) > 0),
  );
  if (group.combine === "dropLowest" && live.length > 1) {
    const lowest = live.reduce((low, row) => (row.value! < low.value! ? row : low));
    lowest.dropped = true;
    live = live.filter((row) => row !== lowest);
  }
  const value =
    live.length === 0
      ? null
      : group.combine === "best"
        ? Math.max(...live.map((row) => row.value!))
        : weightedAverage(
            live.map((row) => ({ value: row.value!, weight: weightOf.get(row.key) ?? 0 })),
          );
  return {
    key: group.key,
    name: group.name,
    weight: group.weight,
    value: value === null ? null : round2(value),
    rows,
  };
}

/** The policy's letters, best first, ending with F. */
export function gradeOrder(policy: CoursePolicy): string[] {
  return [
    ...[...policy.lines[policy.gradeSet]]
      .sort((left, right) => right.at - left.at)
      .map((line) => line.grade),
    "F",
  ];
}

/** A letter's place in the policy's order; a letter from the other grade set matches by its first letter. */
export function gradeRank(policy: CoursePolicy, grade: string): number {
  const order = gradeOrder(policy);
  const exact = order.indexOf(grade);
  if (exact >= 0) return exact;
  const first = order.findIndex((entry) => entry[0] === grade[0]);
  return first >= 0 ? first : order.length - 1;
}

/** An override to A+: an A with a mark the lines never give. It ranks as an A. */
export const A_PLUS = "A+";

/** An override that leaves a student without a course grade. */
export const NO_GRADE = "No grade";

/** The grades an override may set under a policy: A+, the policy's letters, and no grade. */
export function overrideValues(policy: CoursePolicy): string[] {
  return [A_PLUS, ...gradeOrder(policy), NO_GRADE];
}

/** The letter for an average under the policy's lines. */
export function lineGrade(policy: CoursePolicy, average: number): string {
  const lines = [...policy.lines[policy.gradeSet]].sort((left, right) => right.at - left.at);
  return lines.find((line) => average >= line.at)?.grade ?? "F";
}

/** Whether a letter is below C in the policy's grade set. */
export function belowC(policy: CoursePolicy, grade: string): boolean {
  return gradeRank(policy, grade) > gradeRank(policy, "C");
}

/** One student's grade: work, groups, average, the lines, then attendance, then any override. */
export function studentGrade(
  policy: CoursePolicy,
  inputs: CourseGradeInputs,
  student: string,
  dueBy: Date,
  at: Date,
  index: Indexes = indexes(inputs),
  lectures: Lectures = lecturesBy(inputs, dueBy),
): StudentGrade {
  const assignments = countedAssignments(inputs);
  const rows = policy.groups.flatMap((group) => group.rows);
  const named = new Set(rows.flatMap((row) => (row.type === "assignment" ? [row.assignment] : [])));
  const skillFrom = new Set(rows.flatMap((row) => (row.type === "skill" ? [row.from] : [])));
  const readByPolicy = (assignment: AssignmentInput) =>
    named.has(assignment.assignment) ||
    skillFrom.has("all") ||
    (skillFrom.has("personal") && assignment.kind !== TEAM_KIND);
  const work: Record<string, WorkResult> = Object.fromEntries(
    assignments.map((assignment) => [
      assignment.assignment,
      {
        ...workFor(policy, inputs, index, student, assignment, dueBy, at),
        counted: readByPolicy(assignment),
      },
    ]),
  );
  const groups = policy.groups.map((group) => groupResult(policy, group, assignments, work));
  const total = weightedAverage(
    groups
      .filter((group) => group.value !== null && group.weight > 0)
      .map((group) => ({ value: group.value!, weight: group.weight })),
  );
  const average = total === null ? null : round2(total);
  const attended = lectures.attended.get(student)?.size ?? 0;
  const fromLines = average === null ? null : lineGrade(policy, average);
  let cappedBy: AttendanceRule | null = null;
  let policyGrade = fromLines;
  if (policyGrade !== null && lectures.total > 0) {
    const percent = (attended / lectures.total) * 100;
    for (const rule of policy.attendance) {
      if (percent < rule.below && gradeRank(policy, rule.atMost) > gradeRank(policy, policyGrade)) {
        cappedBy = rule;
        policyGrade = rule.atMost;
      }
    }
  }
  const override = index.overrides.get(student) ?? null;
  return {
    student,
    work,
    groups,
    average,
    lineGrade: fromLines,
    policyGrade,
    grade: override === null ? policyGrade : override.value === NO_GRADE ? null : override.value,
    cappedBy,
    override,
    lectures: { attended, total: lectures.total },
  };
}

/** Every student's grade under one policy. */
export function courseGrades(
  policy: CoursePolicy,
  inputs: CourseGradeInputs,
  dueBy: Date,
  at: Date,
): StudentGrade[] {
  const index = indexes(inputs);
  const lectures = lecturesBy(inputs, dueBy);
  return inputs.students.map((student) =>
    studentGrade(policy, inputs, student.user, dueBy, at, index, lectures),
  );
}

/* ---------- Building the inputs from the class-wide reads ---------- */

/**
 * The calculation's inputs from the class-wide reads. A lecture run's
 * participants are those who responded to it or to one of its rounds. On an
 * assignment submitted by each section, a member's release carries the
 * section's due override.
 */
export function courseGradeInputs({
  assignments,
  releases,
  attempts,
  ratings,
  uses,
  unitHours,
  students,
  names,
  lectures,
  editions,
  parts,
  participation,
  detail,
  overrides,
}: {
  assignments: AssignmentInput[];
  releases: ReleaseInput[];
  attempts: AttemptInput[];
  ratings: AssessmentInput[];
  uses: UseInput[];
  unitHours: number;
  students: { user: string; section: string | null; email: string }[];
  names: { user: string; displayName: string }[];
  lectures: string[];
  editions: { edition: string; whole: string | null; openedAt: string | Date }[];
  parts: { whole: string; edition: string }[];
  participation: { subject: string; participant: string }[];
  detail: { timezone: string } | null;
  overrides: OverrideInput[];
}): CourseGradeInputs {
  const nameOf = new Map(names.map((entry) => [entry.user, entry.displayName]));
  const assignmentOf = new Map(assignments.map((entry) => [entry.assignment, entry]));
  const submitterOf = submitters({ students });
  const standing = (release: ReleaseInput): ReleaseInput => {
    const submitter = submitterOf(assignmentOf.get(release.assignment) ?? {}, release.assignee);
    return submitter === release.assignee
      ? release
      : {
          ...release,
          dueOverride: sectionDueOverride({
            assignment: release.assignment,
            section: submitter,
            students,
            releases,
          }),
        };
  };
  const runOf = new Map<string, string>();
  for (const run of lectures) runOf.set(run, run);
  for (const part of parts) runOf.set(part.edition, part.whole);
  const joined = new Map<string, Set<string>>();
  for (const { subject, participant } of participation) {
    const run = runOf.get(subject);
    if (run === undefined) continue;
    joined.set(run, (joined.get(run) ?? new Set()).add(participant));
  }
  return {
    assignments,
    releases: releases.map(standing),
    attempts,
    assessments: ratings,
    uses,
    unitHours,
    students: students.map((student) => ({
      ...student,
      name: nameOf.get(student.user) || student.email,
    })),
    lectureRuns: editions
      .filter((edition) => edition.whole === null && lectures.includes(edition.edition))
      .map((edition) => ({
        run: edition.edition,
        openedAt: edition.openedAt,
        joined: [...(joined.get(edition.edition) ?? [])],
      })),
    timezone: detail?.timezone ?? null,
    overrides,
  };
}

/** The lists the calculation's lecture runs are read through: the runs and their rounds. */
export function lectureSubjectList({
  lectures,
  parts,
}: {
  lectures: string[];
  parts: { edition: string }[];
}): string[] {
  return [...lectures, ...parts.map((part) => part.edition)];
}

/* ---------- The final policy ---------- */

/** The final policy as the download and a release keep it. */
export interface ReleasedPolicy {
  policy: string;
  name: string;
  version: number;
  specification: CoursePolicy;
}

/* ---------- Overrides and the download ---------- */

/** The grade an override replaces: the policy's letter after the attendance rule, now. */
export function overrideReplaced({
  specification,
  inputs,
  student,
  at,
}: {
  specification: CoursePolicy;
  inputs: CourseGradeInputs;
  student: string;
  at: Date;
}): string {
  return studentGrade(specification, inputs, student, at, at).policyGrade ?? "";
}

/** Whether an override may set this grade under a policy. */
export function overrideValueAllowed({
  specification,
  value,
}: {
  specification: CoursePolicy;
  value: string;
}): boolean {
  return typeof value === "string" && overrideValues(specification).includes(value.trim());
}

/* ---------- Final grades ---------- */

/** What a release of final grades keeps: the policy it was worked out under and each student's letter. */
export interface FinalGrades {
  policy: ReleasedPolicy;
  /** By student. A student without a course grade is left out. */
  letters: Record<string, string>;
}

/** The final grades under the final policy as saved, as of now. */
export function finalGrades({
  policy,
  inputs,
  at,
}: {
  policy: ReleasedPolicy;
  inputs: CourseGradeInputs;
  at: Date;
}): FinalGrades {
  const letters: Record<string, string> = {};
  for (const grade of courseGrades(policy.specification, inputs, at, at))
    if (grade.grade !== null) letters[grade.student] = grade.grade;
  return { policy, letters };
}

const isLetters = (value: unknown): value is Record<string, string> =>
  object(value) && Object.values(value).every(text);

/** Whether a release would give exactly the letters the person releasing was shown. */
export function sameLetters({
  value,
  letters,
}: {
  value: FinalGrades;
  letters: Record<string, string>;
}): boolean {
  if (!isLetters(letters)) return false;
  const shown = Object.keys(letters);
  return (
    shown.length === Object.keys(value.letters).length &&
    shown.every(
      (student) =>
        Object.hasOwn(value.letters, student) && value.letters[student] === letters[student],
    )
  );
}

/** The subject a release's grades are kept under, from the moment it opens. */
export function releaseKey({ at }: { at: string | Date | null }): string {
  if (at === null) return "";
  const time = new Date(at).getTime();
  return Number.isFinite(time) ? `final-grades:${new Date(time).toISOString()}` : "";
}

/** A release's kept grades, or null when nothing readable was kept. */
export function releasedGrades({ value }: { value: FinalGrades | null }): FinalGrades | null {
  if (!object(value)) return null;
  const { policy, letters } = value as Partial<FinalGrades>;
  return object(policy) && isLetters(letters) ? { policy, letters } : null;
}

/** The one letter a student reads: theirs in the open release's kept grades, else null. */
export function ownFinalGrade({
  student,
  value,
}: {
  student: string;
  value: FinalGrades | null;
}): string | null {
  const kept = releasedGrades({ value });
  return kept !== null && Object.hasOwn(kept.letters, student) ? kept.letters[student]! : null;
}

const CSV_HEADER_START = ["Student name", "Email", "Team"];
const CSV_HEADER_END = [
  "Average",
  "Grade",
  "Policy grade",
  "Reason",
  "Lectures attended",
  "Lectures",
  "Policy",
  "Version",
  "As of",
];

function csvField(value: string | number | null): string {
  if (value === null) return "";
  const raw =
    typeof value === "number"
      ? String(value)
      : /^[\t\r\n ]*[=+\-@]/.test(value)
        ? `'${value}`
        : value;
  return /[",\r\n]/.test(raw) ? `"${raw.replaceAll('"', '""')}"` : raw;
}

/** The final grades as CSV: one row per active student under the final policy, as of now. */
export function courseGradesCsv({
  policy,
  inputs,
  sections,
  at,
}: {
  policy: ReleasedPolicy;
  inputs: CourseGradeInputs;
  sections: { section: string; name: string }[];
  at: Date;
}): string {
  const spec = policy.specification;
  const sectionName = new Map(sections.map((entry) => [entry.section, entry.name]));
  const studentOf = new Map(inputs.students.map((student) => [student.user, student]));
  const groupNames = spec.groups.map((group) => group.name);
  const used = new Set([...CSV_HEADER_START, ...CSV_HEADER_END]);
  const groupHeaders = groupNames.map((name) => {
    let header = name;
    for (let n = 2; used.has(header); n += 1) header = `${name} (${n})`;
    used.add(header);
    return header;
  });
  const rows = courseGrades(spec, inputs, at, at).map((grade) => {
    const student = studentOf.get(grade.student)!;
    return [
      student.name,
      student.email,
      student.section === null ? "" : (sectionName.get(student.section) ?? ""),
      ...grade.groups.map((group) => group.value),
      grade.average,
      grade.grade,
      grade.policyGrade,
      grade.override?.reason ??
        (grade.cappedBy ? `Fewer than ${grade.cappedBy.below}% of lectures` : ""),
      grade.lectures.attended,
      grade.lectures.total,
      policy.name,
      policy.version,
      at.toISOString(),
    ];
  });
  return [[...CSV_HEADER_START, ...groupHeaders, ...CSV_HEADER_END], ...rows]
    .map((row) => row.map(csvField).join(","))
    .join("\r\n")
    .concat("\r\n");
}

/* ---------- The policy's shape ---------- */

const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);
const text = (value: unknown): value is string => typeof value === "string";
const object = (value: unknown): value is object =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Whether a value is a complete policy specification, checked before it is saved. */
export function policyIsWellFormed({ specification }: { specification: CoursePolicy }): boolean {
  const spec = specification as CoursePolicy | null;
  if (spec === null || typeof spec !== "object") return false;
  if (!spec.ratings || !RATING_NAMES.every((name) => finite(spec.ratings[name]))) return false;
  if (!finite(spec.missing) || !["missing", "graded"].includes(spec.late)) return false;
  if (spec.graceMinutes !== undefined && !(finite(spec.graceMinutes) && spec.graceMinutes >= 0))
    return false;
  if (!["letters", "plusMinus"].includes(spec.gradeSet)) return false;
  if (
    !spec.lines ||
    !(["letters", "plusMinus"] as const).every((set) => Array.isArray(spec.lines[set]))
  )
    return false;
  if (
    !(["letters", "plusMinus"] as const).every((set) =>
      spec.lines[set].every((line) => object(line) && text(line.grade) && finite(line.at)),
    )
  )
    return false;
  if (!spec.skillWeights || typeof spec.skillWeights !== "object") return false;
  if (
    !Object.values(spec.skillWeights).every(
      (weights) => object(weights) && Object.values(weights).every(finite),
    )
  )
    return false;
  if (!Array.isArray(spec.attendance)) return false;
  if (
    !spec.attendance.every(
      (rule) => object(rule) && text(rule.key) && finite(rule.below) && text(rule.atMost),
    )
  )
    return false;
  if (!Array.isArray(spec.groups)) return false;
  return spec.groups.every(
    (group) =>
      object(group) &&
      text(group.key) &&
      text(group.name) &&
      finite(group.weight) &&
      group.weight >= 0 &&
      ["average", "best", "dropLowest"].includes(group.combine) &&
      Array.isArray(group.rows) &&
      group.rows.every(
        (row) =>
          object(row) &&
          text(row.key) &&
          finite(row.weight) &&
          row.weight >= 0 &&
          ((row.type === "assignment" && text(row.assignment)) ||
            (row.type === "skill" &&
              text(row.standard) &&
              ["latest", "best", "average"].includes(row.count) &&
              ["personal", "all"].includes(row.from))),
      ),
  );
}

/* ---------- Small pieces the endpoints read through ---------- */

/** The user identities of the active students. */
export function studentUsers({ students }: { students: { user: string }[] }): string[] {
  return students.map((student) => student.user);
}

/** The final policy as a release keeps it. */
export function releasedPolicy({
  policy,
  name,
  version,
  specification,
}: ReleasedPolicy): ReleasedPolicy {
  return { policy, name, version, specification };
}
