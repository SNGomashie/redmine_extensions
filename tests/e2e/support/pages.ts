// Page helpers shared by the specs.
import { expect, type Page } from '@playwright/test';

/** Loads `url` until the content script has marked the page (it registers a moment after the site is added). */
export async function openActive(page: Page, url: string): Promise<void> {
  await expect(async () => {
    await page.goto(url);
    await expect(page.locator('html[data-rb-ext="active"]')).toBeAttached({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
}
