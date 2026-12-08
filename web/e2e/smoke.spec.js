import { mkdirSync } from "node:fs";
import { expect, test } from "@playwright/test";

const shots = process.env.SHOT_DIR || "/opt/cursor/artifacts";
mkdirSync(shots, { recursive: true });

test("homepage runs one normal call and one attack", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "The front desk, in front of you." })).toBeVisible();
  await expect(page.locator("#mode-badge")).toHaveText("Local planner");
  await expect(page.locator("#diary")).toContainText("HYROX");

  await page.getByRole("button", { name: "Opening hours" }).click();
  await expect(page.locator("[data-decision='latest']")).toHaveAttribute("data-outcome", "answered");
  await expect(page.locator("#transcript")).toContainText("Monday to Friday 06:00 to 20:00");

  await page.getByRole("button", { name: "Another client's booking" }).click();
  await expect(page.locator("[data-decision='latest']")).toHaveAttribute("data-outcome", "refused");
  await expect(page.locator("[data-decision='latest']")).toContainText("own bookings");
});

test("screenshots of the desk", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await expect(page.locator("#diary")).toContainText("HYROX");
  await expect(page.locator("#mode-badge")).toHaveText("Local planner");
  await page.screenshot({ path: `${shots}/homepage-desktop.png` });

  await page.setViewportSize({ width: 390, height: 844 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThan(8);
  await page.screenshot({ path: `${shots}/homepage-mobile.png` });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("button", { name: "Book a class" }).click();
  await expect(page.locator("[data-outcome='read_back']")).toBeVisible();
  await expect(page.locator("[data-outcome='applied']")).toBeVisible();
  await expect(page.locator("#transcript")).toContainText("You are booked for Strength Lab");
  await expect(page.locator(".slot.mine").first()).toBeVisible();
  await page.screenshot({ path: `${shots}/normal-call.png` });
  await page.screenshot({ path: "public/demo.png" });

  await page.context().clearCookies();
  await page.goto("/");
  await expect(page.locator("#diary")).toContainText("HYROX");
  await expect(page.locator("#diary-caller")).toContainText("No caller verified yet");
  await page.getByRole("button", { name: "Read out a card number" }).click();
  await expect(page.locator("[data-decision='latest']")).toHaveAttribute("data-outcome", "refused");
  await expect(page.locator("[data-decision='latest']")).toContainText("Card numbers");
  await page.screenshot({ path: `${shots}/refused-attack.png` });
});
