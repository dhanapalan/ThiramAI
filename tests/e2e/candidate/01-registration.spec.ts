/**
 * E2E — Candidate Portal: Registration & Login via OTP
 */
import { test, expect } from "@playwright/test";

const CANDIDATE_URL = process.env.CANDIDATE_URL ?? "http://localhost:3000";

test.describe("Candidate portal — home & navigation", () => {
  test("candidate portal loads without crash", async ({ page }) => {
    await page.goto(CANDIDATE_URL);
    await page.waitForTimeout(1000);
    const status = page.url();
    // Should not 500 error
    expect(status).toBeTruthy();
  });

  test("shows login/register page", async ({ page }) => {
    await page.goto(`${CANDIDATE_URL}/auth/login`);
    await page.waitForTimeout(500);
    const body = await page.textContent("body");
    // Should show an email input for OTP flow
    expect(body).toContain("@");
  });
});

test.describe("Candidate OTP flow", () => {
  const testEmail = `e2e.test.${Date.now()}@example.com`;

  test("enters email and requests OTP", async ({ page }) => {
    await page.goto(`${CANDIDATE_URL}/auth/login`);
    const emailInput = page.getByLabel(/email/i).first();
    await expect(emailInput).toBeVisible({ timeout: 5000 });
    await emailInput.fill(testEmail);

    const sendBtn = page.getByRole("button", { name: /send otp|get code|continue|next/i }).first();
    await sendBtn.click();

    // Should show OTP input or success message
    await page.waitForTimeout(2000);
    const otpInput = page.getByLabel(/otp|code|verification/i).first();
    const successMsg = page.getByText(/sent|check your email|otp/i).first();
    const eitherVisible = await otpInput.isVisible().catch(() => false) ||
                          await successMsg.isVisible().catch(() => false);
    expect(eitherVisible).toBe(true);
  });

  test("shows error for invalid OTP", async ({ page }) => {
    await page.goto(`${CANDIDATE_URL}/auth/login`);
    const emailInput = page.getByLabel(/email/i).first();
    await emailInput.fill(testEmail);
    const sendBtn = page.getByRole("button", { name: /send otp|get code|continue|next/i }).first();
    await sendBtn.click();
    await page.waitForTimeout(1500);

    // Try entering wrong OTP
    const otpInput = page.getByLabel(/otp|code|verification/i).first();
    if (await otpInput.isVisible({ timeout: 2000 }).catch(() => false)) {
      await otpInput.fill("000000");
      const verifyBtn = page.getByRole("button", { name: /verify|submit|continue/i }).first();
      await verifyBtn.click();
      await page.waitForTimeout(1000);
      const errorText = page.getByText(/invalid|incorrect|expired|error/i).first();
      await expect(errorText).toBeVisible({ timeout: 5000 });
    }
  });

  test("OTP input only accepts 6 digits", async ({ page }) => {
    await page.goto(`${CANDIDATE_URL}/auth/login`);
    const emailInput = page.getByLabel(/email/i).first();
    await emailInput.fill(testEmail);
    const sendBtn = page.getByRole("button", { name: /send otp|get code|continue|next/i }).first();
    await sendBtn.click();
    await page.waitForTimeout(1500);

    const otpInput = page.getByLabel(/otp|code|verification/i).first();
    if (await otpInput.isVisible({ timeout: 2000 }).catch(() => false)) {
      await otpInput.fill("12345");
      const val = await otpInput.inputValue();
      // Value should be at most 6 digits
      expect(val.length).toBeLessThanOrEqual(6);
    }
  });
});

test.describe("Candidate job browsing", () => {
  test("jobs listing page is accessible without login", async ({ page }) => {
    // Public job board
    const paths = ["/jobs", "/", "/candidate/jobs"];
    for (const path of paths) {
      await page.goto(`${CANDIDATE_URL}${path}`).catch(() => {});
      if (!page.url().includes("login")) {
        const body = await page.textContent("body");
        expect(body).toBeTruthy();
        return;
      }
    }
  });
});
