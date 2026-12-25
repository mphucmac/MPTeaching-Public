import { expect, test } from "@playwright/test";

test.describe("LexisForge Smoke & Security Suite", () => {
  test("GET /api/health returns service status and security headers", async ({ request }) => {
    const res = await request.get("/api/health");
    expect(res.ok()).toBeTruthy();

    const body = await res.json();
    expect(body.status).toBe("ok");
    expect(body.app).toBe("LexisForge");
    expect(body.services).toBeDefined();

    const headers = res.headers();
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["x-frame-options"]).toBe("DENY");
  });

  test("Login page renders LexisForge branding and theme toggle", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByRole("heading", { name: "LexisForge" })).toBeVisible();
    await expect(page.locator("html")).not.toHaveClass(/dark/);
  });

  test("Protected tutor and student routes redirect unauthenticated visitors to /login", async ({
    page,
  }) => {
    await page.goto("/tutor");
    await expect(page).toHaveURL(/\/login/);

    await page.goto("/student");
    await expect(page).toHaveURL(/\/login/);
  });
});
