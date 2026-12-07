// Real touch input through CDP: Playwright's touchscreen only taps. Needs a context with `hasTouch: true`.
import type { CDPSession, Page } from '@playwright/test';

export interface Point {
  x: number;
  y: number;
}

export class Finger {
  private constructor(
    private readonly page: Page,
    private readonly cdp: CDPSession,
    private at: Point,
  ) {}

  static async of(page: Page): Promise<Finger> {
    return new Finger(page, await page.context().newCDPSession(page), { x: 0, y: 0 });
  }

  async down(point: Point): Promise<void> {
    this.at = point;
    await this.cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
  }

  /** Moves in `steps` touchMove events, `delayMs` apart. */
  async move(point: Point, steps = 10, delayMs = 16): Promise<void> {
    const from = this.at;
    for (let i = 1; i <= steps; i += 1) {
      const x = from.x + ((point.x - from.x) * i) / steps;
      const y = from.y + ((point.y - from.y) * i) / steps;
      await this.cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
      if (delayMs > 0) await this.page.waitForTimeout(delayMs);
    }
    this.at = point;
  }

  async up(): Promise<void> {
    await this.cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }

  /** Presses at `point` and holds still for `ms` (a long press). */
  async longPress(point: Point, ms = 500): Promise<void> {
    await this.down(point);
    await this.page.waitForTimeout(ms);
  }
}
