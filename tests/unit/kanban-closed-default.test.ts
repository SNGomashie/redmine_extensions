import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  closedDefaultKey,
  effectiveClosedWindow,
  parseClosedDefault,
  readClosedDefault,
  writeClosedDefault,
} from '../../src/features/kanban/closed-default';
import { installChromeFake, uninstallChromeFake, type ChromeFake } from './fakes/chrome';

const SITE = 'http://redmine:3000/redmine';
const KEY = 'kanban:closed:http://redmine:3000/redmine:boards-demo';

describe('parseClosedDefault', () => {
  it('keeps an allowed window, None included', () => {
    for (const days of [0, 7, 14, 30, 90, 365]) expect(parseClosedDefault(days)).toBe(days);
  });

  it('reads anything else as 14 days', () => {
    for (const value of [undefined, null, 15, -7, 1.5, '90', [90], { days: 90 }, Number.NaN]) {
      expect(parseClosedDefault(value)).toBe(14);
    }
  });
});

describe('effectiveClosedWindow', () => {
  it('uses rb_closed from the URL when set, else the project default', () => {
    expect(effectiveClosedWindow({}, 90)).toBe(90);
    expect(effectiveClosedWindow({ closed: 0 }, 90)).toBe(0);
    expect(effectiveClosedWindow({ closed: 30 }, 0)).toBe(30);
    expect(effectiveClosedWindow({ tracker: '1' }, 14)).toBe(14);
  });
});

describe('stored closed-issue default', () => {
  let chrome: ChromeFake;
  beforeEach(() => {
    chrome = installChromeFake();
  });
  afterEach(() => uninstallChromeFake());

  it('keys the setting by base URL and project identifier', () => {
    expect(closedDefaultKey(SITE, 'boards-demo')).toBe(KEY);
    expect(closedDefaultKey('http://redmine:3000', 'other')).toBe('kanban:closed:http://redmine:3000:other');
  });

  it('writes a number to storage.sync and reads it back, per site and project', async () => {
    await writeClosedDefault(SITE, 'boards-demo', 90);
    expect(chrome.storage.sync.data).toEqual({ [KEY]: 90 });
    expect(chrome.storage.local.data).toEqual({});
    expect(await readClosedDefault(SITE, 'boards-demo')).toBe(90);
    expect(await readClosedDefault(SITE, 'other')).toBe(14);
    expect(await readClosedDefault('http://redmine:3000', 'boards-demo')).toBe(14);
    await writeClosedDefault(SITE, 'boards-demo', 0);
    expect(chrome.storage.sync.data).toEqual({ [KEY]: 0 });
    expect(await readClosedDefault(SITE, 'boards-demo')).toBe(0);
  });

  it('reads a stored value outside the list as 14 days', async () => {
    chrome.storage.sync.data[KEY] = 45;
    expect(await readClosedDefault(SITE, 'boards-demo')).toBe(14);
    chrome.storage.sync.data[KEY] = '90';
    expect(await readClosedDefault(SITE, 'boards-demo')).toBe(14);
  });

  it('removes the entry at the default of 14 days', async () => {
    await writeClosedDefault(SITE, 'boards-demo', 30);
    expect(chrome.storage.sync.data).toEqual({ [KEY]: 30 });
    await writeClosedDefault(SITE, 'boards-demo', 14);
    expect(chrome.storage.sync.data).toEqual({});
  });
});
