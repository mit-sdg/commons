# Course grades

Course staff turn released competency ratings into a course grade. A policy
says how: the value of each rating and of missing work, a grace period, what
late work without late days counts as, groups of assignments or skills with
their weights, an attendance rule, and the grade lines. Staff try policies side by side, record
the few judgments a policy can't make as overrides, download the final
grades, and release each student's final grade to them as one letter.

## Who reads and changes what

The page shows every student's average and rank, so it is read by a caller
holding `grade` who is not enrolled as an active student; the same rule
guards the staff gradebook. Changing policies and overrides, downloading,
and releasing or hiding the final grades need `grade-policies` as well as
reading the page. Administrators hold both through `administer`. An active
student reads one thing: their own letter in the open release.

## The inputs

[The course-grade inputs](view:Course.courseGrades.theCourseGradeInputs)
gather the class in one row, each from a read that answers a whole list:
published and archived assignments with who submits each, every release with
its due override, every attempt, every grade without rubric text or feedback
(judgments only for released grades), standing late days and the hours per day, the active
students with their names, the runs held as lectures with everyone who joined
them or their rounds, the class time zone, and the standing overrides.
[courseGradeInputs](computation:courseGradeInputs) shapes them for the
calculation; on an assignment submitted by each section, a member's release
carries [the section's due override](computation:sectionDueOverride), the
latest among its current members. The page returns these inputs to the
browser, which runs the same calculation the server runs for overrides and the
download.

## The calculation

A student's work on an assignment is their own, or on an assignment submitted
by each section, their current section's: Submitting's submitter and Grading's
learner hold the section for that work, so one released grade counts for every
current member, a student moved to another section is graded on that section's
work, and a student in no section is graded on their own. It counts through
the latest submitted attempt once that attempt's grade is released. While the
latest attempt has a draft or no grade, the latest earlier submitted attempt
with a released grade counts in its place, lateness is judged on that attempt,
and the work is marked as having a newer attempt. An excused attempt between
the two ends that search, so nothing earlier counts. An excusal on the latest
attempt, or one for the assignment while the latest attempt has no grade,
leaves the work out. Work not yet due, excused, a draft (including a grade
retracted for correction) or a submitted attempt not graded yet with no
earlier released grade, and an assignment the student wasn't assigned are left
out, and the remaining weights scale up. Work past the student's own due date, with their due override and
late days (none count on an assignment submitted by each section), with
nothing handed in counts as the policy's Missing value; work handed in after
that date plus the policy's grace period counts as Missing or as graded, by
the policy's rule. Only this calculation reads the grace period: the
assignment pages and the submissions export call the same work late.
Late work carries when it was handed in, how late it was, and on an
assignment submitted by each student the late days standing on it and the
total that would cover it, so the page offers staff the two corrections:
spending the student's late days through `/late-days/staff-apply` or
`/late-days/staff-change`, or setting the student's due date to the moment the
work was handed in through `/assignments/set-due-override`. Both change the
student's records, and the page reads the class again.
A competency assignment averages its skills by the policy's skill weights,
leaving out `NOT_ASSESSED`; a points assignment counts its share of the rating
range. A skill row follows one skill across the term by its latest, best, or
average rating, from personal work or from all work; team work is the work of
kind Final project. Each average is rounded to two decimals once and graded
from the rounded value. The letter comes from the lines in the policy's grade
set, then the attendance rule caps it, then an override replaces it. An
override to A+ ranks as an A wherever letters are compared. An override to no
grade leaves the student without a course grade.

## Policies and overrides

[Course.courseGrades.Read](reaction:Course.courseGrades.Read) forms
[the page](former:Course.courseGrades.theCourseGradesPage): the inputs,
[every policy](former:Course.courseGrades.thePolicies) without its
specification, [the releases of final grades](former:Course.courseGrades.theFinalGradeReleases),
and the sections. [Course.courseGrades.ReadPolicy](reaction:Course.courseGrades.ReadPolicy)
reads one policy's current specification and
[Course.courseGrades.ReadVersion](reaction:Course.courseGrades.ReadVersion) one
saved version, for loading, comparing, and naming what a colleague changed.

[Course.courseGrades.CreatePolicy](reaction:Course.courseGrades.CreatePolicy)
and [Course.courseGrades.SavePolicy](reaction:Course.courseGrades.SavePolicy)
check a specification's shape with [policyIsWellFormed](computation:policyIsWellFormed),
which the browser runs too, and answer `INVALID_POLICY` for one that fails.
Save names the version it was made from, and Policymaking refuses it with
`POLICY_STALE` when someone saved since; Save a copy is a create.
[Course.courseGrades.RenamePolicy](reaction:Course.courseGrades.RenamePolicy),
[Course.courseGrades.RemovePolicy](reaction:Course.courseGrades.RemovePolicy),
and [Course.courseGrades.MarkFinal](reaction:Course.courseGrades.MarkFinal)
pass straight to Policymaking.

[Course.courseGrades.SetOverride](reaction:Course.courseGrades.SetOverride)
records a grade and a reason for an active student. The grade is A+, one of
the named policy's letters, or no grade, checked by
[overrideValueAllowed](computation:overrideValueAllowed); any other text is
answered with `INVALID_OVERRIDE`. The grade it replaced is
worked out here by [overrideReplaced](computation:overrideReplaced) from the
named policy's saved version over the current inputs; the browser never
supplies it. [Course.courseGrades.ClearOverride](reaction:Course.courseGrades.ClearOverride)
removes one.

## Releasing final grades

A release gives each student their final grade as one letter, with no average
and no breakdown. [finalGrades](computation:finalGrades) works the letters out
under the final policy as saved, over the inputs as of now, and leaves out a
student without a course grade.

The request carries the letters the person releasing was shown.
[sameLetters](computation:sameLetters) compares them with the letters worked
out here, and a request whose letters differ is answered with `GRADES_CHANGED`
and changes nothing, so the grades staff confirmed are the grades released.

[Course.courseGrades.Release](reaction:Course.courseGrades.Release) keeps the
grades in CourseGradeSnapshotting under [releaseKey](computation:releaseKey),
a subject made from the moment of the release, and then publishes an edition
of the reserved material `course-grades` in CourseGradePublishing at that same
moment. The grades are kept before the edition opens: a release that stops
between the two steps leaves no open edition, students read nothing, and the
release can be made again.
[Course.courseGrades.ReleaseAgain](reaction:Course.courseGrades.ReleaseAgain)
runs when an edition is open: it keeps the new grades, closes the open
edition, and publishes the next. Every release stays in the record with who
made it and when, and its kept grades never change.
[Course.courseGrades.ReleaseRefused](reaction:Course.courseGrades.ReleaseRefused)
answers `GRADES_CHANGED`, `NO_FINAL_POLICY` when no policy is final, and
`FORBIDDEN`. [Course.courseGrades.Hide](reaction:Course.courseGrades.Hide)
closes the open edition, and students read nothing until the next release.

The releases the page reads are those editions, newest first, each with the
grades kept for it through [releasedGrades](computation:releasedGrades).

[Course.courseGrades.Mine](reaction:Course.courseGrades.Mine) answers an
active student with their own letter in the grades kept for the open edition,
whichever edition opened last, picked out here by
[ownFinalGrade](computation:ownFinalGrade), and with nothing else the release
keeps. A student the release leaves out, a student added after it, and every
student while no release is open are answered alike, with no grade.

## The download

[Course.courseGrades.Export](reaction:Course.courseGrades.Export) writes the
final grades as CSV with [courseGradesCsv](computation:courseGradesCsv): one
row per active student under [the final policy](view:Course.courseGrades.theFinalPolicy) as of now, with name, email,
section, each group, the average, the grade, the policy's grade, the reason
for an override or attendance cap, lectures, and the policy's name and version.

```computations
courseGradeInputs(assignments: Seq, releases: Seq, attempts: Seq, ratings: Seq, uses: Seq, unitHours: Number, students: Seq, names: Seq, lectures: Seq, editions: Seq, parts: Seq, participation: Seq, detail: Class, overrides: Seq) : Json
  Shapes the class-wide reads into the calculation's inputs, joining each lecture run to everyone who responded to it or its rounds and giving each member's release on an assignment submitted by each section the section's due override.

lectureSubjectList(lectures: Seq, parts: Seq) : Seq
  Lists the lecture runs and their rounds, the subjects whose participants count.

studentUsers(students: Seq) : Seq
  Lists the active students' identities.

policyIsWellFormed(specification: Json) : Bool
  Says whether a value is a complete policy: rating values, Missing, the late rule, a grace period of no minutes or more when one is given, skill weights, groups with rows, attendance rules, the grade set, and both sets of lines.

overrideReplaced(specification: Json, inputs: Json, student: String, at: Date) : String
  Answers the student's grade under the policy after the attendance rule, as of now.

overrideValueAllowed(specification: Json, value: String) : Bool
  Says whether an override may set this grade under the policy: A+, one of the policy's letters, or no grade.

releasedPolicy(policy: String, name: String, version: Number, specification: Json) : Json
  Keeps the final policy's identity, name, version, and specification together.

finalGrades(policy: Json, inputs: Json, at: Date) : Json
  Answers the policy with each student's letter under it as of now, leaving out a student without a course grade.

sameLetters(value: Json, letters: Json) : Bool
  Says whether the letters a request carries are exactly the letters worked out for the release, student for student.

releaseKey(at: Date) : String
  Answers the subject a release's grades are kept under, made from the moment the release opens.

releasedGrades(value: Json) : Json
  Answers a release's kept policy and letters, or nothing when no readable grades were kept.

ownFinalGrade(student: String, value: Json) : String
  Answers the student's letter when the kept grades name them, and nothing otherwise.

courseGradesCsv(policy: Json, inputs: Json, sections: Seq, at: Date) : String
  Writes the final grades as CSV with CRLF line endings, quoting text that needs it.
```

```endpoints
Course.courseGrades.ClearOverride at /course-grades/clear-override
Course.courseGrades.CreatePolicy at /course-grades/create
Course.courseGrades.Export at /grades/export
Course.courseGrades.Hide at /course-grades/hide
Course.courseGrades.MarkFinal at /course-grades/mark-final
Course.courseGrades.Mine at /course-grades/mine
Course.courseGrades.Read at /course-grades/read
Course.courseGrades.ReadPolicy at /course-grades/policy
Course.courseGrades.ReadVersion at /course-grades/version
Course.courseGrades.Release at /course-grades/release
Course.courseGrades.ReleaseAgain at /course-grades/release
Course.courseGrades.ReleaseRefused at /course-grades/release
Course.courseGrades.RemovePolicy at /course-grades/remove
Course.courseGrades.RenamePolicy at /course-grades/rename
Course.courseGrades.SavePolicy at /course-grades/save
Course.courseGrades.SetOverride at /course-grades/override
```
