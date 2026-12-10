import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

async function expectNoAccessibilityViolations(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
}

test("supports keyboard proposal review on the built server", async ({
  page,
}) => {
  const consoleErrors: string[] = [];
  const status = page.locator("#status-message");
  const skipLink = page.getByRole("link", { name: "Skip to main content" });
  const main = page.getByRole("main");
  const tryScenario = page.getByRole("button", {
    name: "Try the Medicine X scenario",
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
  await page.goto("/planner/overview");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(skipLink).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(main).toBeFocused();
  await expect(status).toContainText("Synthetic dashboard ready.");
  await expectNoAccessibilityViolations(page);

  await tryScenario.focus();
  await page.keyboard.press("Enter");
  await expect(status).toContainText("Proposal calculated.");
  await expect(
    page.getByRole("heading", { name: "Why this action?" }),
  ).toBeFocused();
  await expectNoAccessibilityViolations(page);

  await page.getByLabel("Simulated demo role").selectOption("approver");
  await expect(status).toContainText("Synthetic dashboard ready.");
  const approveButton = page.getByRole("button", { name: "Approve proposal" });
  await expect(approveButton).toBeVisible();
  await expectNoAccessibilityViolations(page);
  await approveButton.focus();
  await page.keyboard.press("Enter");
  await expect(status).toContainText("Proposal approved.");
  await expectNoAccessibilityViolations(page);

  await tryScenario.click();
  await expect(status).toContainText("Proposal calculated.");
  const rejectButton = page.getByRole("button", { name: "Reject proposal" });
  await expect(rejectButton).toBeVisible();
  await rejectButton.focus();
  await page.keyboard.press("Enter");
  await expect(status).toContainText("Proposal rejected.");
  await expect(page.getByText("proposal approved").first()).toBeVisible();
  await expectNoAccessibilityViolations(page);
  expect(consoleErrors).toEqual([]);
});
