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

test("staff save a policy and mark it final, with nothing to release", async ({ page }) => {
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
  await expect(page.getByRole("button", { name: /Release/ })).toHaveCount(0);
  noErrors();
});

test("staff square a student's late work, undo it, and set a grace period", async ({ page }) => {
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
  await page
    .getByRole("group", { name: "Show" })
    .getByRole("button", { name: /^Late \d+$/ })
    .click();
  const student = page.getByRole("button", { name: learner.name, exact: true });
  await student.click();
  const late = page.getByRole("region", { name: "Late work" });
  await expect(late).toContainText(seeded.title);
  await expect(late).toContainText("3 days 1 hour late");
  await expect(late).toContainText("5 late days left");
  const toast = (words: string) => page.locator("[data-sonner-toast]", { hasText: words });

  // Late days: the work stops being late, the student stays open, and Undo puts it back.
  await late.getByRole("button", { name: "Use 4 late days" }).click();
  const used = toast(`4 late days used on ${seeded.title}`);
  await expect(used).toBeVisible();
  await expect(late).toHaveCount(0);
  await expect(student).toHaveAttribute("aria-expanded", "true");
  await used.getByRole("button", { name: "Undo" }).click();
  await expect(late.getByRole("button", { name: "Use 4 late days" })).toBeVisible();
  await expect(late).toContainText("5 late days left");

  // Counting as on time does the same through the student's due date.
  await late.getByRole("button", { name: "Count as on time", exact: true }).click();
  const counted = toast(`${seeded.title} counts as on time`);
  await expect(counted).toBeVisible();
  await expect(late).toHaveCount(0);
  await counted.getByRole("button", { name: "Undo" }).click();
  await expect(late.getByRole("button", { name: "Count as on time", exact: true })).toBeVisible();
  await expect(late).toContainText("3 days 1 hour late");

  // An hour's grace takes one day off what the work needs, and Download waits for a save.
  await page.getByRole("button", { name: "Edit Ratings" }).click();
  await page.getByRole("spinbutton", { name: "Grace period, minutes" }).fill("60");
  await expect(late.getByRole("button", { name: "Use 3 late days" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Download final grades" })).toBeDisabled();
  noErrors();
});

test("staff list handed-in work without a released grade and hide a student from it", async ({
  page,
}) => {
  const noErrors = failOnPageErrors(page);
  await authenticate(page);
  const waiting = seeded.learners.find((entry) => entry.state === "not-started")!;
  await page.goto("/staff/gradebook");
  const toggle = page.getByRole("button", { name: /^\d+ not graded$/ });
  const before = Number((await toggle.innerText()).match(/\d+/)?.[0]);
  await toggle.click();
  const list = page.getByRole("region", { name: "Not graded" });
  await expect(list.getByRole("link", { name: seeded.title })).toHaveAttribute(
    "href",
    `/staff/assignments/${seeded.assignment}?tab=submissions`,
  );
  await expect(list).toContainText("draft");

  // A hidden student stays hidden after a reload, until Show.
  await list.getByRole("button", { name: `Hide ${waiting.name}` }).click();
  await expect(page.getByRole("button", { name: `${before - 1} not graded` })).toBeVisible();
  await expect(list).toContainText("1 hidden");
  await page.reload();
  await page.getByRole("button", { name: `${before - 1} not graded` }).click();
  await list.getByRole("button", { name: "Show" }).click();
  await expect(page.getByRole("button", { name: `${before} not graded` })).toBeVisible();
  await expect(list.getByRole("button", { name: `Hide ${waiting.name}` })).toBeVisible();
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
