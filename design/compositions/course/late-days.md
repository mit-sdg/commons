# Late days

[Course.lateDays.Policy](reaction:Course.lateDays.Policy) lets callers holding `student-records` read the current allowance,
per-assignment limit, and hours per day. [Course.lateDays.ConfigurePolicy](reaction:Course.lateDays.ConfigurePolicy)
replaces those terms, so every learner's next computed balance immediately uses
the new default. [Course.lateDays.Grant](reaction:Course.lateDays.Grant) adds a positive, time-stamped grant
to one learner; grants are retained rather than folded into a stored balance.

An active student uses [Course.lateDays.Apply](reaction:Course.lateDays.Apply) to spend days on an assignment.
[Course.lateDays.Change](reaction:Course.lateDays.Change) replaces the amount of that student's standing use.
[Course.lateDays.Cancel](reaction:Course.lateDays.Cancel) cancels the standing use without removing its history.
[Course.lateDays.List](reaction:Course.lateDays.List) forms the student's
[complete applied and canceled use history](former:Course.lateDays.theLateDayUsesOf) beside the policy's hours per day and per-assignment limit.
[Course.lateDays.Balance](reaction:Course.lateDays.Balance) forms the learner's
[current granted, used, and remaining balance](former:Course.lateDays.theLateDayBalanceOf)
for the learner or a caller holding `student-records`. Requests naming a non-student, and unauthorized
requests for someone else's balance, are hidden as `NOT_FOUND`.

[Course.lateDays.StaffApply](reaction:Course.lateDays.StaffApply) lets callers holding `student-records` spend an active
student's days on an assignment released to that student, when no use stands there yet.
[Course.lateDays.StaffChange](reaction:Course.lateDays.StaffChange) lets the same callers replace another active
student's standing use. [Course.lateDays.StaffCancel](reaction:Course.lateDays.StaffCancel) lets the same callers cancel another active
student's standing use. [Course.lateDays.ForAssignment](reaction:Course.lateDays.ForAssignment) gives them
[the current uses on one assignment](former:Course.lateDays.theLateDayUsesOn). Every staff path here enforces the one
`student-records` capability; general policy reads return `FORBIDDEN` when it is
missing.

Banking owns balance and per-item limits but treats an assignment as opaque. A student may apply or change days only on a published assignment released to them and submitted by each student; a student may cancel a standing use on any assignment, including one archived since or one submitted by each section. Staff may apply or change a student's days on an archived assignment too, so late work is squared after the term's work has closed. On an assignment submitted by each section, a student's apply or change and a staff apply or change answer `CONFLICT` and write nothing, because a section's attempt has no one student whose balance pays for it. Lateness on such an assignment counts no late days, including days that stood before staff switched it to section submission. Days may be applied, changed, or canceled at any time, before or after the due date. No backend computes an effective due date: the student's due date is their due override or the assignment's due date, and pages that show lateness add the standing use's days times the hours per day. The close date is a separate cutoff that late days don't move, and the submission gate reads it as set. A later archive prevents a student's further changes but leaves use history in place.

```endpoints
Course.lateDays.Apply at /late-days/apply
Course.lateDays.Balance at /late-days/balance
Course.lateDays.Cancel at /late-days/cancel
Course.lateDays.Change at /late-days/change
Course.lateDays.ConfigurePolicy at /late-days/configure-policy
Course.lateDays.ForAssignment at /late-days/for-assignment
Course.lateDays.Grant at /late-days/grant
Course.lateDays.List at /late-days/list
Course.lateDays.Policy at /late-days/policy
Course.lateDays.StaffApply at /late-days/staff-apply
Course.lateDays.StaffCancel at /late-days/staff-cancel
Course.lateDays.StaffChange at /late-days/staff-change
```
