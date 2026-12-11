import { expect, type Page } from "@playwright/test";
import { authenticate, call, test } from "./support/browser.ts";
import {
  retireGradeScenarios,
  type SeededScenario,
  seedGradeScenario,
} from "./support/grade-scenarios.ts";

/**
 * Does each new screen open in a browser and carry its first journey: a
 * policy saved and marked final, a student's late work squared, the work
 * nobody graded listed and given full points, and the attendance pages?
 */

let seeded: SeededScenario;
let origin: string;

test.beforeAll(async ({ browserName: _browserName }, testInfo) => {
  test.setTimeout(180_000);
  origin = String(testInfo.project.use.baseURL);
  seeded = await seedGradeScenario(origin, "small-mixed");
});

test.afterAll(async () => {
  test.setTimeout(180_000);
  if (seeded) await retireGradeScenarios(origin, [seeded]);
});

function failOnPageErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  return () => expect(errors).toEqual([]);
}

test("staff save a policy and mark it final", async ({ page }) => {
  test.setTimeout(120_000);
  const noErrors = failOnPageErrors(page);
  await authenticate(page);
  await page.goto("/staff/gradebook");
  await expect(page.getByRole("heading", { name: "Course grades" })).toBeVisible();
  await expect(page.getByText(/median of \d+ students?/)).toBeVisible();
  await expect(page.getByText("Not saved yet")).toBeVisible();

  const download = page.getByRole("button", { name: "Download final grades" });
  await expect(download).toBeDisabled();

  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText(/^Saved .+/)).toBeVisible();
  await page.getByRole("button", { name: /More actions for/ }).click();
  await page.getByRole("menuitem", { name: "Mark final" }).click();
  await expect(page.getByText("Final", { exact: true }).first()).toBeVisible();
  await expect(download).toBeEnabled();

  // An edit opens one step, and Saved counts who changes letter while it is unsaved.
  await page.getByRole("button", { name: "Edit Grade lines" }).click();
  await page.getByRole("spinbutton", { name: "B line" }).fill("2.5");
  await expect(page.getByText("Unsaved edits")).toBeVisible();
  await page.getByRole("button", { name: /^Saved/ }).click();
  await expect(page.getByRole("heading", { name: /changes? letter$/ })).toBeVisible();
  noErrors();
});

test("staff release final grades, a student reads one letter, and hiding takes it away", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const noErrors = failOnPageErrors(page);
  await authenticate(page);
  // The policy the test above marked final carries unsaved edits there, never here.
  await page.goto("/staff/gradebook");
  await page.getByRole("link", { name: "Final grades" }).click();
  await expect(page.getByRole("heading", { name: /Final grades/ })).toBeVisible();
  await expect(page.getByText("Not released")).toBeVisible();

  // A name opens what that student will see, drawn with the student's own card.
  const learner = seeded.learners.find((entry) => entry.state === "released")!;
  const row = page.getByRole("row").filter({ hasText: learner.email });
  await row.getByRole("button", { name: learner.name }).click();
  const letter = (await row.getByRole("cell").last().innerText()).trim();
  expect(letter).toMatch(/^(A\+|[ABCDF])$/);
  const view = page.getByRole("complementary");
  await expect(view).toContainText(`What ${learner.name} sees`);
  await expect(view.getByRole("region", { name: "Final grade" })).toContainText(letter);

  const student = await browser.newPage();
  await authenticate(student, learner.username);
  const card = student.getByRole("region", { name: "Final grade" });
  await student.goto("/grades");
  await expect(student.getByRole("heading", { name: "Grades" })).toBeVisible();
  await expect(card).toHaveCount(0);

  await page.getByRole("button", { name: /^Release to \d+ students?$/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Release" }).click();
  await expect(page.getByText(/^Released .+ by /)).toBeVisible();
  await expect(page.getByRole("button", { name: /^Release/ })).toHaveCount(0);

  await student.reload();
  await expect(card).toContainText(letter);

  await page.getByRole("button", { name: "Hide from students" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Hide" }).click();
  await expect(page.getByText("Not released")).toBeVisible();
  await student.reload();
  await expect(student.getByRole("heading", { name: "Grades" })).toBeVisible();
  await expect(card).toHaveCount(0);
  await student.close();
  noErrors();
});

test("staff square late work from what is left to settle, undo it, and set a grace period", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const noErrors = failOnPageErrors(page);
  const { cookie } = await authenticate(page);
  // The scenario's work was handed in three days after it was due.
  const learner = seeded.learners.find((entry) => entry.state === "released")!;
  await call(page, cookie, "/late-days/grant", {
    learner: learner.id,
    days: 5,
    reason: "Browser test",
  });

  await page.goto("/staff/gradebook");
  await page.getByRole("button", { name: /^\d+ late/ }).click();
  const list = page.getByRole("region", { name: "Left to settle" });
  const name = list.getByRole("button", { name: `${learner.name} 3 days 1 hour late` });
  const fix = page.getByRole("dialog").filter({ hasText: learner.name });
  const toast = (words: string) => page.locator("[data-sonner-toast]", { hasText: words });
  await name.click();
  await expect(fix).toContainText(seeded.title);
  await expect(fix).toContainText("5 late days left");

  // Late days: the work leaves the list, and Undo puts it back.
  await fix.getByRole("button", { name: "Use 4 late days" }).click();
  const used = toast(`4 late days used for ${learner.name} on ${seeded.title}`);
  await expect(used).toBeVisible();
  await expect(name).toHaveCount(0);
  await used.getByRole("button", { name: "Undo" }).click();
  await name.click();
  await expect(fix).toContainText("5 late days left");

  // Counting as on time does the same through the student's due date.
  await fix.getByRole("button", { name: "Count as on time", exact: true }).click();
  const counted = toast(`${seeded.title} counts as on time for ${learner.name}`);
  await expect(counted).toBeVisible();
  await expect(name).toHaveCount(0);
  await counted.getByRole("button", { name: "Undo" }).click();
  await expect(name).toBeVisible();

  // An hour's grace takes one day off what the work needs, and Download waits for a save.
  await page.getByRole("button", { name: "Edit Ratings" }).click();
  await page.getByRole("spinbutton", { name: "Grace period, minutes" }).fill("60");
  await name.click();
  await expect(fix.getByRole("button", { name: "Use 3 late days" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Download final grades" })).toBeDisabled();
  noErrors();
});

test("staff open a paper nobody graded from what is left to settle, and hide a student", async ({
  page,
}) => {
  const noErrors = failOnPageErrors(page);
  await authenticate(page);
  const waiting = seeded.learners.find((entry) => entry.state === "not-started")!;
  await page.goto("/staff/gradebook");
  const counting = (n: number) =>
    page.getByRole("button", { name: new RegExp(`(^|\\D)${n} not graded( \\d+ new attempts?)?$`) });
  const toggle = page.getByRole("button", { name: /\d+ not graded( \d+ new attempts?)?$/ });
  const before = Number((await toggle.innerText()).match(/(\d+)\s+not graded/)?.[1]);
  await toggle.click();
  const list = page.getByRole("region", { name: "Left to settle" });
  await expect(list.getByRole("link", { name: seeded.title })).toHaveAttribute(
    "href",
    `/staff/assignments/${seeded.assignment}?tab=submissions`,
  );
  await expect(list).toContainText("draft");
  // A second attempt after a released grade is listed while the first attempt counts, late here.
  const again = seeded.learners.find((entry) => entry.state === "new-attempt")!;
  await list
    .getByRole("button", { name: new RegExp(`^${again.name} .*late new attempt$`) })
    .click();
  await expect(page.getByRole("dialog").filter({ hasText: again.name })).toContainText(
    "New attempt, not graded. The earlier attempt counts.",
  );
  await page.keyboard.press("Escape");
  const name = list.getByRole("button", { name: waiting.name, exact: true });
  const fix = page.getByRole("dialog").filter({ hasText: waiting.name });
  await name.click();
  await expect(fix.getByRole("link", { name: "Open paper" })).toHaveAttribute(
    "href",
    new RegExp(`^/staff/assignments/${seeded.assignment}\\?tab=submissions#attempt-.+`),
  );

  // A hidden student stays hidden after a reload, until Show.
  await fix.getByRole("button", { name: "Hide", exact: true }).click();
  await expect(counting(before - 1)).toBeVisible();
  await expect(list).toContainText("1 hidden");
  await page.reload();
  await counting(before - 1).click();
  await list.getByRole("button", { name: "Show" }).click();
  await expect(counting(before)).toBeVisible();
  await expect(name).toBeVisible();
  noErrors();
});

test("staff give full points to ungraded work, on a points assignment only", async ({ page }) => {
  test.setTimeout(240_000);
  const noErrors = failOnPageErrors(page);
  const points = await seedGradeScenario(origin, "points");
  try {
    await authenticate(page);
    const give = page.getByRole("button", { name: /^Give full points \(\d+\)$/ });
    const release = page.getByRole("button", { name: /^Release all drafts \(\d+\)$/ });
    const numberOn = async (button: typeof give) =>
      Number((await button.innerText()).match(/\d+/)?.[0]);

    await page.goto(`${seeded.path}?tab=submissions`);
    await expect(release).toBeVisible();
    await expect(give).toHaveCount(0);

    await page.goto(`${points.path}?tab=submissions`);
    await expect(give).toBeVisible();
    const ungraded = await numberOn(give);
    const drafts = await numberOn(release);
    await give.click();
    await page.getByRole("button", { name: "Give full points", exact: true }).click();
    await expect(page.getByText(new RegExp(`^${ungraded} drafts? saved$`))).toBeVisible();
    await expect(give).toHaveCount(0);
    await expect(release).toHaveText(`Release all drafts (${drafts + ungraded})`);
    noErrors();
  } finally {
    await retireGradeScenarios(origin, [points]);
  }
});

test("staff open attendance and the marking list", async ({ page }) => {
  const noErrors = failOnPageErrors(page);
  await authenticate(page);
  await page.goto("/staff/attendance");
  await expect(page.getByRole("heading", { name: "Attendance" })).toBeVisible();
  await page.goto("/staff/attendance/runs");
  await expect(page.getByRole("heading", { name: "Mark lectures" })).toBeVisible();
  noErrors();
});
