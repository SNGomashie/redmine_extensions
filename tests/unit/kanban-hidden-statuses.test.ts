import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  hiddenStatusesKey,
  parseHiddenStatusIds,
  readHiddenStatusIds,
  writeHiddenStatusIds,
} from '../../src/features/kanban/hidden-statuses';
import { installChromeFake, uninstallChromeFake, type ChromeFake } from './fakes/chrome';

const SITE = 'http://redmine:3000/redmine';
const KNOWN = [1, 2, 3, 4, 5, 6];

describe('hidden board statuses', () => {
  let chrome: ChromeFake;
  beforeEach(() => {
    chrome = installChromeFake();
  });
  afterEach(() => uninstallChromeFake());

  it('keys the setting by base URL and project identifier', () => {
    expect(hiddenStatusesKey(SITE, 'boards-demo')).toBe('kanban:hidden:http://redmine:3000/redmine:boards-demo');
    expect(hiddenStatusesKey('http://redmine:3000', 'other')).toBe('kanban:hidden:http://redmine:3000:other');
  });

  it('keeps known integer ids only, sorted and without duplicates', () => {
    expect(parseHiddenStatusIds([4, 2, 4, 99, '3', 1.5, null], KNOWN)).toEqual([2, 4]);
    expect(parseHiddenStatusIds('4', KNOWN)).toEqual([]);
    expect(parseHiddenStatusIds(undefined, KNOWN)).toEqual([]);
    expect(parseHiddenStatusIds({ 0: 4 }, KNOWN)).toEqual([]);
  });

  it('shows every status when the stored value would hide them all (a status was deleted, another device)', () => {
    expect(parseHiddenStatusIds([1, 2, 3], [1, 2, 3])).toEqual([]);
    expect(parseHiddenStatusIds([1, 2, 3, 4], [1, 2, 3])).toEqual([]);
  });

  it('writes sorted ids to storage.sync and reads them back', async () => {
    await writeHiddenStatusIds(SITE, 'boards-demo', [6, 4, 6]);
    expect(chrome.storage.sync.data).toEqual({ 'kanban:hidden:http://redmine:3000/redmine:boards-demo': [4, 6] });
    expect(chrome.storage.local.data).toEqual({});
    expect(await readHiddenStatusIds(SITE, 'boards-demo', KNOWN)).toEqual([4, 6]);
    expect(await readHiddenStatusIds(SITE, 'other', KNOWN)).toEqual([]);
    expect(await readHiddenStatusIds('http://redmine:3000', 'boards-demo', KNOWN)).toEqual([]);
  });

  it('drops ids of statuses that no longer exist on read', async () => {
    chrome.storage.sync.data['kanban:hidden:http://redmine:3000/redmine:boards-demo'] = [4, 42];
    expect(await readHiddenStatusIds(SITE, 'boards-demo', KNOWN)).toEqual([4]);
  });

  it('removes the entry when nothing is hidden', async () => {
    await writeHiddenStatusIds(SITE, 'boards-demo', [4]);
    await writeHiddenStatusIds(SITE, 'boards-demo', []);
    expect(chrome.storage.sync.data).toEqual({});
  });
});
