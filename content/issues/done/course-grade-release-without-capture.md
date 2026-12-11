---
milestone: public-deployment
concepts:
  - Publishing
  - Snapshotting
---

# A course-grade release that publishes but never captures can't be cleared

## Resolution at completion

A release of final grades keeps its letters before it opens to students.
`/course-grades/release` writes the grades to CourseGradeSnapshotting under a
subject made from the moment of the release, and only then publishes the
`course-grades` edition at that same moment. A release that stops between the
two steps leaves kept grades and no open edition: students read nothing, the
Final grades page says Not released, and Release works again.

An open edition with nothing kept for it, however it came to be, no longer
blocks anything. Students read no grade from it, the page shows it as not
released, Hide closes it, and the next release closes it and opens its own.

## Decision at completion

The release writes its value before it publishes, and Release and Hide treat
any open edition as closable. Both hold, so neither order of failure leaves a
state that needs the database.

## Verification at completion

`tests/app/course-grades.test.ts` publishes an edition with nothing kept,
reads no grade as a student, releases again, and reads the new letter.
