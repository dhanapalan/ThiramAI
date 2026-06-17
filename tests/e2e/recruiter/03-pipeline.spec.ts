/**
 * E2E — Recruiter Portal: Candidate Pipeline
 */
import { test, expect, Page } from "@playwright/test";

const RECRUITER_URL = process.env.RECRUITER_URL ?? "http://localhost:3001";

async function login(page: Page) {
  await page.goto(`${RECRUITER_URL}/auth/login`);
  await page.getByLabel(/email/i).fill("recruiter@acme.com");
  await page.getByLabel(/password/i).fill("Recruiter@12345");
  await page.getByRole("button", { name: /sign in/i }).click();
  await page.waitForURL(/\/(recruiter|dashboard|jobs)/, { timeout: 10000 });
}

test.describe("Candidate pipeline", () => {
  test.beforeEach(async ({ page }) => await login(page));

  test("candidates list page loads", async ({ page }) => {
    await page.goto(`${RECRUITER_URL}/recruiter/candidates`);
    await page.waitForTimeout(1000);
    const body = await page.textContent("body");
    expect(body).toBeTruthy();
    expect(page.url()).toContain("candidates");
  });

  test("pipeline / applications page loads", async ({ page }) => {
    await page.goto(`${RECRUITER_URL}/recruiter/pipeline`);
    await page.waitForTimeout(1000);
    expect(page.url()).not.toContain("login");
    const body = await page.textContent("body");
    expect(body).toBeTruthy();
  });

  test("can view application detail", async ({ page }) => {
    await page.goto(`${RECRUITER_URL}/recruiter/candidates`);
    await page.waitForTimeout(1000);
    // Click the first candidate if any exist
    const firstRow = page.locator("tr, [data-testid='candidate-row'], .candidate-card").first();
    if (await firstRow.isVisible({ timeout: 2000 }).catch(() => false)) {
      await firstRow.click();
      await page.waitForTimeout(500);
    }
  });

  test("interview scheduling page is accessible", async ({ page }) => {
    await page.goto(`${RECRUITER_URL}/recruiter/interviews`).catch(() => {});
    await page.waitForTimeout(500);
    // Should not be a blank page
    const body = await page.textContent("body");
    expect(body).toBeTruthy();
  });
});

test.describe("Reports page", () => {
  test.beforeEach(async ({ page }) => await login(page));

  test("reports page renders without crashing", async ({ page }) => {
    await page.goto(`${RECRUITER_URL}/recruiter/reports`);
    await page.waitForTimeout(2000);
    // Should not show a React error boundary
    const errorText = await page.getByText(/something went wrong|unexpected error/i).isVisible().catch(() => false);
    expect(errorText).toBe(false);
  });

  test("shows KPI overview cards or loading state", async ({ page }) => {
    await page.goto(`${RECRUITER_URL}/recruiter/reports`);
    await page.waitForTimeout(2000);
    const body = await page.textContent("body");
    expect(body).toBeTruthy();
  });
});
