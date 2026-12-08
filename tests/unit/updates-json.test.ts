// The Firefox update manifest (updates.json) each release attaches.
import { describe, expect, it } from 'vitest';
import { GECKO_ID } from '../../src/manifest';
import { updatesJson } from '../../tools/updates-json.mjs';

describe('updatesJson', () => {
  it('lists one update for the extension id, linking to the release .xpi of that version', () => {
    expect(updatesJson('1.2.3')).toEqual({
      addons: {
        'boards-for-redmine@redmine-extensions': {
          updates: [
            {
              version: '1.2.3',
              update_link:
                'https://github.com/SNGomashie/redmine_extensions/releases/download/v1.2.3/boards-for-redmine-1.2.3-firefox.xpi',
            },
          ],
        },
      },
    });
  });

  it('uses the manifest gecko id as its only key', () => {
    expect(Object.keys(updatesJson('0.1.0').addons)).toEqual([GECKO_ID]);
  });

  it('links to https only', () => {
    const link = updatesJson('10.20.30').addons[GECKO_ID]?.updates[0]?.update_link ?? '';
    expect(link).toBe(
      'https://github.com/SNGomashie/redmine_extensions/releases/download/v10.20.30/boards-for-redmine-10.20.30-firefox.xpi',
    );
  });

  it.each(['', '1.2', '1.2.3.4', 'v1.2.3', '1.2.3-beta', '1.2.x', ' 1.2.3', '1.2.3\n', '01.2.3'])(
    'rejects %j',
    (version) => {
      expect(() => updatesJson(version)).toThrow(/x\.y\.z/);
    },
  );
});
