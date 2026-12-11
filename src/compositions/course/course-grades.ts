import {
  compute,
  each,
  former,
  is,
  no,
  now,
  view,
  where,
  whether,
} from "@mit-sdg/sync-engine/language";
import { endpoint, receive, respond } from "@mit-sdg/sync-engine/boundary";
import { activeUser } from "../access/session.ts";
import {
  isActiveStudent,
  isNotActiveStudent,
  mayChangeCourseGrades,
  mayNotChangeCourseGrades,
  mayNotReadClassGrades,
  mayReadClassGrades,
} from "../access/policy.ts";
import { LECTURES } from "../live/lectures.ts";
import { computations as c, concepts } from "../../concepts.ts";

const {
  Assigning,
  Banking,
  CourseGradePublishing,
  CourseGradeSnapshotting,
  Grading,
  Overriding,
  Pinning,
  Policymaking,
  Profiling,
  Publishing,
  Responding,
  Rostering,
  Submitting,
} = concepts;

/** The reserved material whose editions are releases to the class. */
export const COURSE_GRADES = "course-grades";

/**
 * Everything the course-grade calculation reads, gathered from one-row,
 * class-wide reads: assignments, releases, attempts, ratings, standing late
 * days, active students with names, lecture runs with who joined, the class
 * time zone, and standing overrides.
 */
export const theCourseGradeInputs = view(
  "the course-grade inputs",
  (
    _inputs,
    { inputs },
    {
      assignments,
      releases,
      attempts,
      ratings,
      uses,
      unitHours,
      students,
      users,
      names,
      lectures,
      editions,
      parts,
      subjects,
      participation,
      detail,
      overrides,
    },
  ) =>
    where(
      Assigning._courseAssignments({}).is({ assignments }),
      Assigning._courseReleases({}).is({ releases }),
      Submitting._allAttempts({}).is({ attempts }),
      Grading._courseRatings({}).is({ ratings }),
      Banking._standingUses({}).is({ uses }),
      Banking._getTerms({}).is({ unitHours }),
      Rostering._activeStudentList({}).is({ students }),
      compute(c.studentUsers, { students }, users),
      Profiling._namesOf({ users }).is({ names }),
      Pinning._pinnedItems({ scope: LECTURES }).is({ items: lectures }),
      Publishing._editionsAmong({ editions: lectures }).is({ editions }),
      Publishing._partsAmong({ wholes: lectures }).is({ parts }),
      compute(c.lectureSubjectList, { lectures, parts }, subjects),
      Responding._participationAmong({ subjects }).is({ participation }),
      whether(Rostering._getClass({}).is({ detail })),
      Overriding._overrides({}).is({ overrides }),
      compute(
        c.courseGradeInputs,
        {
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
        },
        inputs,
      ),
    ),
).optional();

/** The final policy at its current version, as a release keeps it. */
export const theFinalPolicy = view(
  "the final course-grade policy",
  (_inputs, { final }, { policy, name, version, specification }) =>
    where(
      Policymaking._final({}).is({ policy, name, version, specification }),
      compute(c.releasedPolicy, { policy, name, version, specification }, final),
    ),
).optional();

/** Every policy, without its specification. */
export const thePolicies = former(
  "the course-grade policies",
  (_inputs, { policy, name, version, author, authorName, savedAt, final }) =>
    each(Policymaking._policies({}).is({ policy, name, version, author, savedAt, final }))
      .where(whether(Profiling._getProfileFields({ user: author }).is({ displayName: authorName })))
      .form({ policy, name, version, author, authorName, savedAt, final }),
);

/** The open release of final grades, whether or not its grades were kept. */
const theOpenRelease = view("the open final-grade release", (_inputs, { release }, _bindings) =>
  where(CourseGradePublishing._openEditions({}).is({ edition: release, material: COURSE_GRADES })),
).optional();

/** Every release of final grades, newest first, with the grades it keeps. */
export const theFinalGradeReleases = former(
  "the final-grade releases",
  (_inputs, { edition, open, openedAt, closedAt, author, authorName, subject, value, release }) =>
    each(
      CourseGradePublishing._editionsFor({ material: COURSE_GRADES }).is({
        edition,
        open,
        openedAt,
        closedAt,
      }),
    )
      .where(
        CourseGradePublishing._edition({ edition }).is({ author }),
        whether(Profiling._getProfileFields({ user: author }).is({ displayName: authorName })),
        compute(c.releaseKey, { at: openedAt }, subject),
        whether(CourseGradeSnapshotting._snapshot({ subject }).is({ value })),
        compute(c.releasedGrades, { value }, release),
      )
      .form({ edition, open, openedAt, closedAt, authorName, release }),
);

/** The page's read: the inputs, the policies, the releases, and the sections. */
export const theCourseGradesPage = former(
  "the course grades page",
  (_inputs, { inputs, section, name }) =>
    where(theCourseGradeInputs({}).is({ inputs })).form({
      inputs,
      policies: thePolicies({}),
      releases: theFinalGradeReleases({}),
      sections: each(Rostering._getSections({}).is({ section, name })).form({ section, name }),
    }),
).optional();

export const Read = endpoint("/course-grades/read", ({ session, user }) =>
  receive({ session }).then(
    where(activeUser({ session }).is({ user }), mayReadClassGrades({ user }))
      .then(respond({ page: theCourseGradesPage({}) }))
      .named("success"),
    where(activeUser({ session }).is({ user }), mayNotReadClassGrades({ user }))
      .then(respond({ error: "FORBIDDEN" }))
      .named("forbidden"),
  ),
);

export const ReadPolicy = endpoint(
  "/course-grades/policy",
  ({ session, user, policy, name, version, specification, author, authorName, savedAt, final }) =>
    receive({ session, policy }).then(
      where(
        activeUser({ session }).is({ user }),
        mayReadClassGrades({ user }),
        Policymaking._policy({ policy }).is({
          name,
          version,
          specification,
          author,
          savedAt,
          final,
        }),
        whether(Profiling._getProfileFields({ user: author }).is({ displayName: authorName })),
      )
        .then(respond({ policy, name, version, specification, author, authorName, savedAt, final }))
        .named("success"),
      where(
        activeUser({ session }).is({ user }),
        mayReadClassGrades({ user }),
        no(Policymaking._policy({ policy })),
      )
        .then(respond({ error: "POLICY_NOT_FOUND" }))
        .named("missing"),
      where(activeUser({ session }).is({ user }), mayNotReadClassGrades({ user }))
        .then(respond({ error: "FORBIDDEN" }))
        .named("forbidden"),
    ),
  { input: { required: ["session", "policy"] } },
);

export const ReadVersion = endpoint(
  "/course-grades/version",
  ({ session, user, policy, version, specification, author, savedAt }) =>
    receive({ session, policy, version }).then(
      where(
        activeUser({ session }).is({ user }),
        mayReadClassGrades({ user }),
        Policymaking._version({ policy, version }).is({ specification, author, savedAt }),
      )
        .then(respond({ policy, version, specification, author, savedAt }))
        .named("success"),
      where(
        activeUser({ session }).is({ user }),
        mayReadClassGrades({ user }),
        no(Policymaking._version({ policy, version })),
      )
        .then(respond({ error: "POLICY_NOT_FOUND" }))
        .named("missing"),
      where(activeUser({ session }).is({ user }), mayNotReadClassGrades({ user }))
        .then(respond({ error: "FORBIDDEN" }))
        .named("forbidden"),
    ),
  { input: { required: ["session", "policy", "version"] } },
);

export const CreatePolicy = endpoint(
  "/course-grades/create",
  ({ session, user, name, specification, valid, at, policy, version }) =>
    receive({ session, name, specification }).then(
      where(
        now(at),
        activeUser({ session }).is({ user }),
        mayChangeCourseGrades({ user }),
        compute(c.policyIsWellFormed, { specification }, valid),
        is.among(valid, [true]),
      )
        .then(
          Policymaking.create({ name, specification, author: user, at }).responds({
            policy,
            version,
          }),
        )
        .then(respond({ policy, version }))
        .named("success"),
      where(
        activeUser({ session }).is({ user }),
        mayChangeCourseGrades({ user }),
        compute(c.policyIsWellFormed, { specification }, valid),
        is.among(valid, [false]),
      )
        .then(respond({ error: "INVALID_POLICY" }))
        .named("invalid"),
      where(activeUser({ session }).is({ user }), mayNotChangeCourseGrades({ user }))
        .then(respond({ error: "FORBIDDEN" }))
        .named("forbidden"),
    ),
  { input: { required: ["session", "name", "specification"] } },
);

export const SavePolicy = endpoint(
  "/course-grades/save",
  ({ session, user, policy, version, specification, valid, at, saved }) =>
    receive({ session, policy, version, specification }).then(
      where(
        now(at),
        activeUser({ session }).is({ user }),
        mayChangeCourseGrades({ user }),
        compute(c.policyIsWellFormed, { specification }, valid),
        is.among(valid, [true]),
      )
        .then(
          Policymaking.save({ policy, version, specification, author: user, at }).responds({
            version: saved,
          }),
        )
        .then(respond({ policy, version: saved }))
        .named("success"),
      where(
        activeUser({ session }).is({ user }),
        mayChangeCourseGrades({ user }),
        compute(c.policyIsWellFormed, { specification }, valid),
        is.among(valid, [false]),
      )
        .then(respond({ error: "INVALID_POLICY" }))
        .named("invalid"),
      where(activeUser({ session }).is({ user }), mayNotChangeCourseGrades({ user }))
        .then(respond({ error: "FORBIDDEN" }))
        .named("forbidden"),
    ),
  { input: { required: ["session", "policy", "version", "specification"] } },
);

export const RenamePolicy = endpoint(
  "/course-grades/rename",
  ({ session, user, policy, name }) =>
    receive({ session, policy, name }).then(
      where(activeUser({ session }).is({ user }), mayChangeCourseGrades({ user }))
        .then(Policymaking.rename({ policy, name }).responds())
        .then(respond({ policy, name }))
        .named("success"),
      where(activeUser({ session }).is({ user }), mayNotChangeCourseGrades({ user }))
        .then(respond({ error: "FORBIDDEN" }))
        .named("forbidden"),
    ),
  { input: { required: ["session", "policy", "name"] } },
);

export const RemovePolicy = endpoint(
  "/course-grades/remove",
  ({ session, user, policy }) =>
    receive({ session, policy }).then(
      where(activeUser({ session }).is({ user }), mayChangeCourseGrades({ user }))
        .then(Policymaking.remove({ policy }).responds())
        .then(respond({ policy }))
        .named("success"),
      where(activeUser({ session }).is({ user }), mayNotChangeCourseGrades({ user }))
        .then(respond({ error: "FORBIDDEN" }))
        .named("forbidden"),
    ),
  { input: { required: ["session", "policy"] } },
);

export const MarkFinal = endpoint(
  "/course-grades/mark-final",
  ({ session, user, policy }) =>
    receive({ session, policy }).then(
      where(activeUser({ session }).is({ user }), mayChangeCourseGrades({ user }))
        .then(Policymaking.markFinal({ policy }).responds())
        .then(respond({ policy, final: true }))
        .named("success"),
      where(activeUser({ session }).is({ user }), mayNotChangeCourseGrades({ user }))
        .then(respond({ error: "FORBIDDEN" }))
        .named("forbidden"),
    ),
  { input: { required: ["session", "policy"] } },
);

/**
 * An override sets A+, one of the named policy's letters, or no grade. It
 * records the grade it replaced, computed here from the policy's saved version
 * over the current inputs; the browser never supplies it.
 */
export const SetOverride = endpoint(
  "/course-grades/override",
  ({
    session,
    user,
    student,
    value,
    reason,
    policy,
    specification,
    inputs,
    replaced,
    allowed,
    at,
    override,
  }) =>
    receive({ session, student, value, reason, policy }).then(
      where(
        now(at),
        activeUser({ session }).is({ user }),
        mayChangeCourseGrades({ user }),
        isActiveStudent({ user: student }),
        Policymaking._policy({ policy }).is({ specification }),
        compute(c.overrideValueAllowed, { specification, value }, allowed),
        is.among(allowed, [true]),
        theCourseGradeInputs({}).is({ inputs }),
        compute(c.overrideReplaced, { specification, inputs, student, at }, replaced),
      )
        .then(
          Overriding.set({ subject: student, value, reason, replaced, author: user, at }).responds({
            override,
          }),
        )
        .then(respond({ student, value, reason, replaced }))
        .named("success"),
      where(
        activeUser({ session }).is({ user }),
        mayChangeCourseGrades({ user }),
        isActiveStudent({ user: student }),
        Policymaking._policy({ policy }).is({ specification }),
        compute(c.overrideValueAllowed, { specification, value }, allowed),
        is.among(allowed, [false]),
      )
        .then(respond({ error: "INVALID_OVERRIDE" }))
        .named("invalid"),
      where(
        activeUser({ session }).is({ user }),
        mayChangeCourseGrades({ user }),
        isActiveStudent({ user: student }),
        no(Policymaking._policy({ policy })),
      )
        .then(respond({ error: "POLICY_NOT_FOUND" }))
        .named("no-policy"),
      where(
        activeUser({ session }).is({ user }),
        mayChangeCourseGrades({ user }),
        isNotActiveStudent({ user: student }),
      )
        .then(respond({ error: "NOT_FOUND" }))
        .named("not-a-student"),
      where(activeUser({ session }).is({ user }), mayNotChangeCourseGrades({ user }))
        .then(respond({ error: "FORBIDDEN" }))
        .named("forbidden"),
    ),
  { input: { required: ["session", "student", "value", "reason", "policy"] } },
);

export const ClearOverride = endpoint(
  "/course-grades/clear-override",
  ({ session, user, student }) =>
    receive({ session, student }).then(
      where(activeUser({ session }).is({ user }), mayChangeCourseGrades({ user }))
        .then(Overriding.clear({ subject: student }).responds())
        .then(respond({ student }))
        .named("success"),
      where(activeUser({ session }).is({ user }), mayNotChangeCourseGrades({ user }))
        .then(respond({ error: "FORBIDDEN" }))
        .named("forbidden"),
    ),
  { input: { required: ["session", "student"] } },
);

const RELEASE_INPUT = { input: { required: ["session", "letters"] } };

/**
 * The final grades as they stand now under the final policy as saved, for a
 * person who may release them and was shown exactly these letters.
 */
const theGradesToRelease = view(
  "the final grades (session) may release, shown as (letters), at (at)",
  ({ session, letters, at }, { value }, { user, final, inputs, same }) =>
    where(
      activeUser({ session }).is({ user }),
      mayChangeCourseGrades({ user }),
      theFinalPolicy({}).is({ final }),
      theCourseGradeInputs({}).is({ inputs }),
      compute(c.finalGrades, { policy: final, inputs, at }, value),
      compute(c.sameLetters, { value, letters }, same),
      is.among(same, [true]),
    ),
).optional();

/**
 * Releases each student's final grade as one letter. The grades are kept
 * first and opened to students second, so a release that stops between the
 * two shows students nothing and can be made again.
 */
export const Release = endpoint(
  "/course-grades/release",
  ({ session, letters, user, at, value, subject, edition }) =>
    receive({ session, letters })
      .then(
        where(
          now(at),
          theGradesToRelease({ session, letters, at }).is({ value }),
          no(theOpenRelease({})),
          compute(c.releaseKey, { at }, subject),
        ).then(CourseGradeSnapshotting.capture({ subject, value }).responds()),
      )
      .then(
        where(activeUser({ session }).is({ user }))
          .then(
            CourseGradePublishing.publish({ author: user, material: COURSE_GRADES, at }).responds({
              edition,
            }),
          )
          .then(respond({ release: edition }))
          .named("released"),
      ),
  RELEASE_INPUT,
);

/** Releasing again closes the open release, so students read the newest grades. */
export const ReleaseAgain = endpoint(
  "/course-grades/release",
  ({ session, letters, user, at, value, subject, open, edition }) =>
    receive({ session, letters })
      .then(
        where(
          now(at),
          theGradesToRelease({ session, letters, at }).is({ value }),
          theOpenRelease({}),
          compute(c.releaseKey, { at }, subject),
        ).then(CourseGradeSnapshotting.capture({ subject, value }).responds()),
      )
      .then(
        where(theOpenRelease({}).is({ release: open })).then(
          CourseGradePublishing.close({ edition: open, at }).responds(),
        ),
      )
      .then(
        where(activeUser({ session }).is({ user }))
          .then(
            CourseGradePublishing.publish({ author: user, material: COURSE_GRADES, at }).responds({
              edition,
            }),
          )
          .then(respond({ release: edition }))
          .named("released"),
      ),
);

export const ReleaseRefused = endpoint(
  "/course-grades/release",
  ({ session, letters, user, at, final, inputs, value, same }) =>
    receive({ session, letters }).then(
      where(
        now(at),
        activeUser({ session }).is({ user }),
        mayChangeCourseGrades({ user }),
        theFinalPolicy({}).is({ final }),
        theCourseGradeInputs({}).is({ inputs }),
        compute(c.finalGrades, { policy: final, inputs, at }, value),
        compute(c.sameLetters, { value, letters }, same),
        is.among(same, [false]),
      )
        .then(respond({ error: "GRADES_CHANGED" }))
        .named("changed"),
      where(
        activeUser({ session }).is({ user }),
        mayChangeCourseGrades({ user }),
        no(theFinalPolicy({})),
      )
        .then(respond({ error: "NO_FINAL_POLICY" }))
        .named("no-final"),
      where(activeUser({ session }).is({ user }), mayNotChangeCourseGrades({ user }))
        .then(respond({ error: "FORBIDDEN" }))
        .named("forbidden"),
    ),
);

/** Hides the final grades from students; the release stays in the record. */
export const Hide = endpoint("/course-grades/hide", ({ session, user, open, at }) =>
  receive({ session }).then(
    where(
      now(at),
      activeUser({ session }).is({ user }),
      mayChangeCourseGrades({ user }),
      theOpenRelease({}).is({ release: open }),
    )
      .then(CourseGradePublishing.close({ edition: open, at }).responds())
      .then(respond({ hidden: open }))
      .named("success"),
    where(
      activeUser({ session }).is({ user }),
      mayChangeCourseGrades({ user }),
      no(theOpenRelease({})),
    )
      .then(respond({ error: "NOT_RELEASED" }))
      .named("not-released"),
    where(activeUser({ session }).is({ user }), mayNotChangeCourseGrades({ user }))
      .then(respond({ error: "FORBIDDEN" }))
      .named("forbidden"),
  ),
);

/**
 * A student's own final grade: their letter in the open release, and nothing
 * else of it. A student the release leaves out reads the same as before any
 * release.
 */
export const Mine = endpoint(
  "/course-grades/mine",
  ({ session, user, openedAt, subject, value, grade }) =>
    receive({ session }).then(
      where(
        activeUser({ session }).is({ user }),
        isActiveStudent({ user }),
        whether(CourseGradePublishing._openEditions({}).is({ material: COURSE_GRADES, openedAt })),
        compute(c.releaseKey, { at: openedAt }, subject),
        whether(CourseGradeSnapshotting._snapshot({ subject }).is({ value })),
        compute(c.ownFinalGrade, { student: user, value }, grade),
      )
        .then(respond({ grade }))
        .named("success"),
      where(activeUser({ session }).is({ user }), isNotActiveStudent({ user }))
        .then(respond({ error: "FORBIDDEN" }))
        .named("forbidden"),
    ),
);

/** The final grades as CSV, under the final policy as saved, as of now. */
export const Export = endpoint(
  "/grades/export",
  ({ session, user, final, inputs, sections, csv, at }) =>
    receive({ session }).then(
      where(
        now(at),
        activeUser({ session }).is({ user }),
        mayChangeCourseGrades({ user }),
        theFinalPolicy({}).is({ final }),
        theCourseGradeInputs({}).is({ inputs }),
        Rostering._sectionList({}).is({ sections }),
        compute(c.courseGradesCsv, { policy: final, inputs, sections, at }, csv),
      )
        .then(respond({ csv }))
        .named("success"),
      where(
        activeUser({ session }).is({ user }),
        mayChangeCourseGrades({ user }),
        no(theFinalPolicy({})),
      )
        .then(respond({ error: "NO_FINAL_POLICY" }))
        .named("no-final"),
      where(activeUser({ session }).is({ user }), mayNotChangeCourseGrades({ user }))
        .then(respond({ error: "FORBIDDEN" }))
        .named("forbidden"),
    ),
);
