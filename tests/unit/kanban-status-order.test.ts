import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  applyStatusOrder,
  readStatusOrder,
  statusOrderKey,
  writeStatusOrder,
} from '../../src/features/kanban/status-order';
import { installChromeFake, uninstallChromeFake, type ChromeFake } from './fakes/chrome';

const SITE = 'http://redmine:3000/redmine';
const STATUSES = [1, 2, 3, 4, 5, 6].map((id) => ({ id, name: `S${id}` }));
const order = (value: unknown): number[] => applyStatusOrder(STATUSES, value).map((s) => s.id);

describe('applyStatusOrder', () => {
  it('puts the statuses in the stored order', () => {
    expect(order([6, 5, 4, 3, 2, 1])).toEqual([6, 5, 4, 3, 2, 1]);
    expect(order([3, 2, 1, 4, 5, 6])).toEqual([3, 2, 1, 4, 5, 6]);
  });

  it('drops unknown, non-integer and duplicate ids', () => {
    expect(order([3, 99, '2', 3, 1.5, null, 1, 3])).toEqual([3, 1, 2, 4, 5, 6]);
  });

  it('puts statuses missing from the stored order after the ordered ones, in Redmine order', () => {
    expect(order([5, 2])).toEqual([5, 2, 1, 3, 4, 6]);
    expect(order([])).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('uses Redmine order for a value that is not an array', () => {
    for (const value of [undefined, null, '3,2,1', 3, { 0: 3 }]) expect(order(value)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('returns the status objects themselves and leaves the input alone', () => {
    const input = [...STATUSES];
    const result = applyStatusOrder(input, [2]);
    expect(result[0]).toBe(STATUSES[1]);
    expect(input).toEqual(STATUSES);
  });
});

describe('stored column order', () => {
  let chrome: ChromeFake;
  beforeEach(() => {
    chrome = installChromeFake();
  });
  afterEach(() => uninstallChromeFake());

  it('keys the setting by base URL and project identifier', () => {
    expect(statusOrderKey(SITE, 'boards-demo')).toBe('kanban:order:http://redmine:3000/redmine:boards-demo');
    expect(statusOrderKey('http://redmine:3000', 'other')).toBe('kanban:order:http://redmine:3000:other');
  });

  it('writes the order to storage.sync and reads it back, per site and project', async () => {
    await writeStatusOrder(SITE, 'boards-demo', [3, 1, 2, 4, 5, 6], STATUSES);
    expect(chrome.storage.sync.data).toEqual({ 'kanban:order:http://redmine:3000/redmine:boards-demo': [3, 1, 2, 4, 5, 6] });
    expect(chrome.storage.local.data).toEqual({});
    expect(await readStatusOrder(SITE, 'boards-demo', STATUSES)).toEqual([3, 1, 2, 4, 5, 6]);
    expect(await readStatusOrder(SITE, 'other', STATUSES)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(await readStatusOrder('http://redmine:3000', 'boards-demo', STATUSES)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('cleans a stored value on read: unknown ids dropped, new statuses appended', async () => {
    chrome.storage.sync.data['kanban:order:http://redmine:3000/redmine:boards-demo'] = [4, 42, 2];
    expect(await readStatusOrder(SITE, 'boards-demo', STATUSES)).toEqual([4, 2, 1, 3, 5, 6]);
  });

  it('removes the entry when the order equals Redmine order', async () => {
    await writeStatusOrder(SITE, 'boards-demo', [2, 1], STATUSES);
    expect(chrome.storage.sync.data).toEqual({ 'kanban:order:http://redmine:3000/redmine:boards-demo': [2, 1, 3, 4, 5, 6] });
    await writeStatusOrder(SITE, 'boards-demo', [1, 2, 3, 4, 5, 6], STATUSES);
    expect(chrome.storage.sync.data).toEqual({});
    await writeStatusOrder(SITE, 'boards-demo', [1, 2], STATUSES);
    expect(chrome.storage.sync.data).toEqual({});
  });
});
