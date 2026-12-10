import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

async function expectNoAccessibilityViolations(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
}

async function expectAccessibilityMatrix(page: Page): Promise<void> {
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await expectNoAccessibilityViolations(page);
    }
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ colorScheme: "light" });
}

test("supports keyboard proposal review on the built server", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const consoleErrors: string[] = [];
  const status = page.locator("#status-message");
  const skipLink = page.getByRole("link", { name: "Skip to main content" });
  const main = page.getByRole("main");
  const tryScenario = page.getByRole("button", {
    name: "Run selected medicine scenario",
  });
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));

  for (const assetPath of [
    "/robots.txt",
    "/favicon.svg",
    "/.well-known/security.txt",
  ]) {
    const asset = await page.request.get(assetPath);
    expect(asset.status()).toBe(200);
  }
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Planning assumptions and limits" }),
  ).toBeVisible();
  await expect(page.locator("#forecast-list")).toContainText(
    "4.0 days of cover",
  );
  await expect(page.locator("#forecast-list")).toContainText("high confidence");
  await expect(page.locator("#audit-list")).toContainText(
    "No audit events have been recorded.",
  );
  await expect(page.locator("#expiry-list")).toContainText(
    /days until expiry|days past expiry/,
  );
  await expect(page.locator("#procurement-list")).toContainText(
    "Supplier lead time",
  );
  await expect(page.locator("#procurement-list")).toContainText(
    "minimum order quantity",
  );
  await page.keyboard.press("Tab");
  await expect(skipLink).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(main).toBeFocused();
  await expect(status).toContainText("Synthetic dashboard ready.");
  expect(await page.locator("html").getAttribute("lang")).toBeTruthy();
  await expectAccessibilityMatrix(page);
  await page.setViewportSize({ width: 320, height: 900 });
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    ),
  ).toBe(true);
  await page.setViewportSize({ width: 1280, height: 900 });

  await tryScenario.focus();
  await page.keyboard.press("Enter");
  await expect(status).toContainText("Proposal calculated.");
  await expect(page.locator("#proposal-content")).toContainText("Facility B");
  await expect(page.locator("#proposal-content")).toContainText("Facility A");
  await expect(page.locator("#explanation-source")).toContainText(
    "deterministic template",
  );
  await expect(page.locator("#explanation-content")).toContainText(
    "cover is below the 8-day supplier lead time",
  );
  await expect(
    page.getByRole("heading", { name: "Why this action?" }),
  ).toBeFocused();
  await expectAccessibilityMatrix(page);

  await page.getByLabel("Simulated demo role").selectOption("approver");
  await expect(status).toContainText("Synthetic dashboard ready.");
  const approveButton = page.getByRole("button", { name: "Approve proposal" });
  await expect(approveButton).toBeVisible();
  await expectAccessibilityMatrix(page);
  await approveButton.focus();
  await page.keyboard.press("Enter");
  await expect(status).toContainText("Proposal approved.");
  await expectAccessibilityMatrix(page);

  await tryScenario.click();
  await expect(status).toContainText("Proposal calculated.");
  const rejectButton = page.getByRole("button", { name: "Reject proposal" });
  await expect(rejectButton).toBeVisible();
  await rejectButton.focus();
  await page.keyboard.press("Enter");
  await expect(status).toContainText("Proposal rejected.");
  await expect(page.getByText("proposal approved").first()).toBeVisible();
  await expectNoAccessibilityViolations(page);
  for (const medicine of ["medicine-y-stockout", "medicine-z-stockout"]) {
    await page.getByLabel("Seeded medicine scenario").selectOption(medicine);
    await tryScenario.click();
    await expect(status).toContainText("Proposal calculated.");
    await expect(page.locator("#proposal-content")).toContainText(
      "No safe transfer is proposed",
    );
    await expect(page.locator("#proposal-content")).toContainText(
      "Procurement fallback:",
    );
    await expectAccessibilityMatrix(page);
  }
  await page.route("**/api/dashboard", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ unexpected: "Synthetic malformed dashboard." }),
    }),
  );
  await page.getByRole("button", { name: "Refresh dashboard" }).click();
  await expect(status).toContainText("The request did not complete.");
  await expect(page.getByRole("alert")).toBeVisible();
  await expectAccessibilityMatrix(page);
  expect(consoleErrors).toEqual([]);
});
