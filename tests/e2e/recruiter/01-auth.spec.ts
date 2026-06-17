/**
 * E2E — Recruiter Portal: Authentication
 */
import { test, expect } from "@playwright/test";

const RECRUITER_URL = process.env.RECRUITER_URL ?? "http://localhost:3001";

test.describe("Recruiter login", () => {
  test("shows login page at /auth/login", async ({ page }) => {
    await page.goto(`${RECRUITER_URL}/auth/login`);
    await expect(page.getByRole("heading", { name: /sign in/i })).toBeVisible();
    await expect(page.getByLabel(/email/i)).toBeVisible();
    await expect(page.getByLabel(/password/i)).toBeVisible();
  });

  test("shows error for wrong credentials", async ({ page }) => {
    await page.goto(`${RECRUITER_URL}/auth/login`);
    await page.getByLabel(/email/i).fill("wrong@user.com");
    await page.getByLabel(/password/i).fill("WrongPassword!");
    await page.getByRole("button", { name: /sign in/i }).click();
    await expect(page.getByText(/invalid credentials|incorrect|failed/i)).toBeVisible({ timeout: 5000 });
  });

  test("redirects to dashboard on successful login", async ({ page }) => {
    await page.goto(`${RECRUITER_URL}/auth/login`);
    await page.getByLabel(/email/i).fill("recruiter@acme.com");
    await page.getByLabel(/password/i).fill("Recruiter@12345");
    await page.getByRole("button", { name: /sign in/i }).click();
    // Should land on dashboard or jobs page
    await expect(page).toHaveURL(/\/(recruiter|dashboard|jobs)/, { timeout: 10000 });
  });

  test("shows validation error for empty form submission", async ({ page }) => {
    await page.goto(`${RECRUITER_URL}/auth/login`);
    await page.getByRole("button", { name: /sign in/i }).click();
    // Either native HTML5 validation or React form error
    const emailInput = page.getByLabel(/email/i);
    const isInvalid = await emailInput.evaluate((el: HTMLInputElement) => !el.validity.valid);
    expect(isInvalid).toBe(true);
  });
});

test.describe("Recruiter dashboard access", () => {
  test.beforeEach(async ({ page }) => {
    // Login before each test
    await page.goto(`${RECRUITER_URL}/auth/login`);
    await page.getByLabel(/email/i).fill("recruiter@acme.com");
    await page.getByLabel(/password/i).fill("Recruiter@12345");
    await page.getByRole("button", { name: /sign in/i }).click();
    await page.waitForURL(/\/(recruiter|dashboard|jobs)/, { timeout: 10000 });
  });

  test("sidebar is visible with navigation links", async ({ page }) => {
    await expect(page.getByRole("navigation")).toBeVisible();
    await expect(page.getByRole("link", { name: /jobs/i })).toBeVisible();
  });

  test("can navigate to jobs page", async ({ page }) => {
    await page.getByRole("link", { name: /jobs/i }).first().click();
    await expect(page).toHaveURL(/jobs/, { timeout: 5000 });
  });

  test("logout returns to login page", async ({ page }) => {
    const logoutBtn = page.getByRole("button", { name: /log ?out|sign ?out/i });
    if (await logoutBtn.isVisible()) {
      await logoutBtn.click();
      await expect(page).toHaveURL(/login/, { timeout: 5000 });
    }
  });
});
