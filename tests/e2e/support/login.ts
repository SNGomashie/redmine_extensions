// Logs a user in through Redmine's own login form.
import { expect, type Page } from '@playwright/test';
import { redmineUrl } from './env';

export async function loginAs(page: Page, login: string, password: string): Promise<void> {
  await page.goto(`${redmineUrl()}/login`);
  await page.locator('#username').fill(login);
  await page.locator('#password').fill(password);
  await page.locator('#login-submit').click();
  await expect(page.locator('#account .user-login')).toHaveText(`@${login}`);
}
