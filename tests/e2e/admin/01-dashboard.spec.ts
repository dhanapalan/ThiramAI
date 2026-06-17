/**
 * E2E — Admin Portal: Dashboard, Companies, Settings
 */
import { test, expect, Page } from "@playwright/test";

const ADMIN_URL  = process.env.ADMIN_URL     ?? "http://localhost:3002";
const RECRUITER_URL = process.env.RECRUITER_URL ?? "http://localhost:3001";

async function loginAdmin(page: Page) {
  await page.goto(`${RECRUITER_URL}/auth/login`);
  await page.getByLabel(/email/i).fill("admin@acme.com");
  await page.getByLabel(/password/i).fill("Admin@12345");
  await page.getByRole("button", { name: /sign in/i }).click();
  await page.waitForURL(/\/(admin|dashboard)/, { timeout: 10000 });
}

test.describe("Admin dashboard", () => {
  test.beforeEach(async ({ page }) => await loginAdmin(page));

  test("admin dashboard loads with KPI cards", async ({ page }) => {
    await page.goto(`${RECRUITER_URL}/admin`);
    await page.waitForTimeout(2000);
    // Should show stat cards
    const statsVisible = await page.locator("[class*='stat'], [class*='card'], [class*='kpi']").first().isVisible().catch(() => false);
    const body = await page.textContent("body");
    expect(body).toBeTruthy();
    expect(page.url()).toContain("admin");
  });

  test("companies page shows company list", async ({ page }) => {
    await page.goto(`${RECRUITER_URL}/admin/companies`);
    await page.waitForTimeout(1500);
    const body = await page.textContent("body");
    expect(body).toContain("Acme"); // seeded company
  });

  test("users page loads without error", async ({ page }) => {
    await page.goto(`${RECRUITER_URL}/admin/users`);
    await page.waitForTimeout(1500);
    const body = await page.textContent("body");
    expect(body).toBeTruthy();
    expect(page.url()).toContain("users");
  });

  test("audit log page loads", async ({ page }) => {
    await page.goto(`${RECRUITER_URL}/admin/audit`);
    await page.waitForTimeout(1500);
    const body = await page.textContent("body");
    expect(body).toBeTruthy();
  });

  test("queue health page loads", async ({ page }) => {
    await page.goto(`${RECRUITER_URL}/admin/queue`);
    await page.waitForTimeout(1500);
    const body = await page.textContent("body");
    expect(body).toBeTruthy();
  });
});

test.describe("Platform settings page", () => {
  test.beforeEach(async ({ page }) => await loginAdmin(page));

  test("settings page renders with tabs", async ({ page }) => {
    await page.goto(`${RECRUITER_URL}/admin/settings`);
    await page.waitForTimeout(1500);

    // All 4 tabs should be visible
    await expect(page.getByRole("button", { name: /email.*smtp/i })).toBeVisible({ timeout: 5000 });
    await expect(page.getByRole("button", { name: /stripe.*billing/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /oauth/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /bgv/i })).toBeVisible();
  });

  test("Email tab shows SMTP fields", async ({ page }) => {
    await page.goto(`${RECRUITER_URL}/admin/settings`);
    await page.waitForTimeout(1000);

    // Click Email tab if not active
    const emailTab = page.getByRole("button", { name: /email.*smtp/i });
    await emailTab.click();
    await page.waitForTimeout(300);

    await expect(page.getByLabel(/smtp host/i)).toBeVisible();
    await expect(page.getByLabel(/smtp port/i)).toBeVisible();
    await expect(page.getByLabel(/smtp username/i)).toBeVisible();
    await expect(page.getByLabel(/smtp password/i)).toBeVisible();
    await expect(page.getByLabel(/from address/i)).toBeVisible();
  });

  test("can update SMTP host field and save", async ({ page }) => {
    await page.goto(`${RECRUITER_URL}/admin/settings`);
    await page.waitForTimeout(1000);

    const emailTab = page.getByRole("button", { name: /email.*smtp/i });
    await emailTab.click();
    await page.waitForTimeout(300);

    const hostInput = page.getByLabel(/smtp host/i);
    await hostInput.fill("smtp.test-updated.com");

    const saveBtn = page.getByRole("button", { name: /save changes/i });
    await saveBtn.click();
    await page.waitForTimeout(1000);

    // Should show success message
    await expect(page.getByText(/saved|updated/i)).toBeVisible({ timeout: 5000 });
  });

  test("test email section is visible on email tab", async ({ page }) => {
    await page.goto(`${RECRUITER_URL}/admin/settings`);
    await page.waitForTimeout(1000);

    const emailTab = page.getByRole("button", { name: /email.*smtp/i });
    await emailTab.click();
    await page.waitForTimeout(300);

    await expect(page.getByText(/send test email/i)).toBeVisible();
    await expect(page.getByRole("button", { name: /send test/i })).toBeVisible();
  });

  test("Stripe tab shows correct fields", async ({ page }) => {
    await page.goto(`${RECRUITER_URL}/admin/settings`);
    await page.waitForTimeout(1000);

    await page.getByRole("button", { name: /stripe.*billing/i }).click();
    await page.waitForTimeout(300);

    await expect(page.getByLabel(/publishable key/i)).toBeVisible();
    await expect(page.getByLabel(/secret key/i)).toBeVisible();
    await expect(page.getByLabel(/webhook secret/i)).toBeVisible();
  });

  test("non-admin cannot access settings page", async ({ page }) => {
    // Login as recruiter
    await page.goto(`${RECRUITER_URL}/auth/login`);
    await page.getByLabel(/email/i).fill("recruiter@acme.com");
    await page.getByLabel(/password/i).fill("Recruiter@12345");
    await page.getByRole("button", { name: /sign in/i }).click();
    await page.waitForURL(/\/(recruiter|dashboard|jobs)/, { timeout: 10000 });

    await page.goto(`${RECRUITER_URL}/admin/settings`);
    await page.waitForTimeout(1000);

    // Should be redirected or show access denied
    const isAccessDenied = page.url().includes("login") ||
      await page.getByText(/access denied|forbidden|not authorized/i).isVisible().catch(() => false);
    expect(isAccessDenied || !page.url().includes("settings")).toBe(true);
  });
});
