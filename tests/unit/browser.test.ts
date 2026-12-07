import { afterEach, describe, expect, it } from 'vitest';
import { storage } from '../../src/lib/browser';

describe('browser wrapper', () => {
  afterEach(() => {
    Reflect.deleteProperty(globalThis, 'chrome');
  });

  it('reads chrome.storage at call time, not at import time', () => {
    const local = { kind: 'local' };
    const sync = { kind: 'sync' };
    Reflect.set(globalThis, 'chrome', { storage: { local, sync } });
    expect(storage.local).toBe(local);
    expect(storage.sync).toBe(sync);
  });
});
