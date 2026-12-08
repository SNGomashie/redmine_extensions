// Repository files outside the workflows: Dependabot, zizmor, issue and pull request templates, the GitHub settings
// script and the release-notes script the release workflow runs.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { REPOSITORY_URL, UPDATE_URL } from '../../src/manifest';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const read = (path: string): string => readFileSync(join(ROOT, path), 'utf8');
/** `text` as a literal inside a RegExp. */
const literal = (text: string): string => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

/** The `- package-ecosystem: <name>` entry of dependabot.yml, up to the next entry. */
function ecosystem(text: string, name: string): string {
  const parts = text.split(/\n(?= {2}- package-ecosystem: )/);
  const found = parts.find((part) => part.trimStart().startsWith(`- package-ecosystem: ${name}\n`));
  if (!found) throw new Error(`no ${name} entry`);
  return found;
}

describe('repository URL', () => {
  it('is the one public repository, and the Firefox update URL is built from it', () => {
    expect(REPOSITORY_URL).toBe('https://github.com/SNGomashie/redmine_extensions');
    expect(UPDATE_URL).toBe(`${REPOSITORY_URL}/releases/latest/download/updates.json`);
  });

  it('public files link to no other GitHub repository', () => {
    const files = ['README.md', 'CONTRIBUTING.md', 'SECURITY.md', '.github/ISSUE_TEMPLATE/config.yml'];
    for (const file of files) {
      for (const match of read(file).matchAll(/https:\/\/github\.com\/[\w.-]+\/[\w.-]*[\w-]/g)) {
        expect(match[0].replace(/\.git$/, ''), file).toBe(REPOSITORY_URL);
      }
    }
  });

  it('reads a trailing full stop or .git as part of the sentence, not the repository name', () => {
    const urls = (text: string): string[] =>
      [...text.matchAll(/https:\/\/github\.com\/[\w.-]+\/[\w.-]*[\w-]/g)].map((m) => m[0].replace(/\.git$/, ''));
    expect(urls(`See ${REPOSITORY_URL}. Clone ${REPOSITORY_URL}.git`)).toEqual([REPOSITORY_URL, REPOSITORY_URL]);
  });
});

describe('.github/dependabot.yml', () => {
  const text = (): string => read('.github/dependabot.yml');

  it.each([
    ['npm', '/', 'build(deps)'],
    ['github-actions', '/', 'ci(deps)'],
    ['docker', '/.devcontainer', 'build(deps)'],
  ])('%s: monthly, 7-day cooldown, minor and patch grouped, Conventional Commit prefix', (name, dir, prefix) => {
    const entry = ecosystem(text(), name);
    expect(entry).toMatch(new RegExp(`^ {4}directory: ${literal(dir)}$`, 'm'));
    expect(entry).toMatch(/interval: monthly/);
    expect(entry).toMatch(/cooldown:\n\s+default-days: 7/);
    // Line by line: the update-types line comes after the groups key (no backtracking regex over the file).
    const lines = entry.split('\n');
    const groups = lines.findIndex((line) => /^ {4}groups:$/.test(line));
    expect(groups).toBeGreaterThan(-1);
    expect(lines.slice(groups + 1).some((line) => line.trim() === 'update-types: ["minor", "patch"]')).toBe(true);
    expect(entry).toMatch(new RegExp(`prefix: "${literal(prefix)}"`));
    // The commit-msg hook only knows these types and scopes; Dependabot adds ": " after a closing parenthesis.
    const hook = read('.githooks/commit-msg');
    const [type, scope] = /^(\w+)\((\w+)\)$/.exec(prefix)?.slice(1) ?? [];
    expect(hook).toMatch(new RegExp(`types='[^']*\\b${type}\\b`));
    expect(hook).toMatch(new RegExp(`scopes='[^']*\\b${scope}\\b`));
  });

  it('grouped update titles fit the 72-character commit header limit', () => {
    // main squash-merges with the pull request title as the header. Dependabot's grouped title:
    // "<prefix>: bump the <group> group[ in <dir>] with <n> updates".
    for (const name of ['npm', 'github-actions', 'docker']) {
      const entry = ecosystem(text(), name);
      const prefix = /prefix: "([^"]+)"/.exec(entry)?.[1] ?? '';
      const dir = /^ {4}directory: (\S+)$/m.exec(entry)?.[1] ?? '';
      for (const group of entry.matchAll(/^ {6}([\w-]+):$/gm)) {
        const title = `${prefix}: bump the ${group[1] ?? ''} group${dir === '/' ? '' : ` in ${dir}`} with 99 updates`;
        expect(title.length, title).toBeLessThanOrEqual(72);
      }
    }
  });

  it('npm never bumps @playwright/test (its browsers are in the image)', () => {
    expect(ecosystem(text(), 'npm')).toMatch(/ignore:\n\s+- dependency-name: "@playwright\/test"/);
  });

  it('npm skips TypeScript major updates until typescript-eslint supports them', () => {
    const entry = ecosystem(text(), 'npm');
    const ignore = /^ {4}ignore:\n((?: {6}.*\n| {4}#.*\n)*)/m.exec(entry)?.[1] ?? '';
    expect(ignore).toMatch(
      /^ {6}- dependency-name: "typescript"\n {8}update-types: \["version-update:semver-major"\]$/m,
    );
    // Only majors: minor and patch updates of TypeScript still come in the grouped pull request.
    expect(ignore).not.toMatch(/"typescript"\n(?! {8}update-types)/);
    expect(entry).toMatch(/#.*TypeScript 7\.1.*typescript-eslint/i);
  });
});

describe('.github/zizmor.yml', () => {
  it('requires every action to be pinned to a commit SHA', () => {
    expect(read('.github/zizmor.yml')).toMatch(/unpinned-uses:\n\s+config:\n\s+policies:\n\s+"\*": hash-pin/);
  });
});

describe('issue and pull request templates', () => {
  it('has bug and feature forms, and points security reports to private advisories', () => {
    for (const form of ['bug_report.yml', 'feature_request.yml']) {
      const text = read(`.github/ISSUE_TEMPLATE/${form}`);
      expect(text).toMatch(/^name: \S/m);
      expect(text).toMatch(/^body:/m);
      expect(text).not.toMatch(/plugin/i);
    }
    const config = read('.github/ISSUE_TEMPLATE/config.yml');
    expect(config).toMatch(/blank_issues_enabled: false/);
    expect(config).toContain('https://github.com/SNGomashie/redmine_extensions/security/advisories/new');
  });

  it('bug report asks for the extension, browser and Redmine versions', () => {
    const text = read('.github/ISSUE_TEMPLATE/bug_report.yml');
    for (const id of ['extension-version', 'browser', 'redmine-version']) {
      expect(text).toMatch(new RegExp(`id: ${id}\\n(?:\\s+.*\\n)*?\\s+required: true`));
    }
  });

  it('pull request template asks for the gate and the docs', () => {
    const text = read('.github/PULL_REQUEST_TEMPLATE.md');
    expect(text).toContain('tools/check.sh --changed');
    expect(text).toContain('CHANGELOG');
    expect(text).toContain('boards-demo');
  });
});

describe('tools/github-settings.sh', () => {
  const script = (): string => read('tools/github-settings.sh');

  /** The JSON document after `<<'JSON'` that follows `marker`. */
  function json(marker: string): unknown {
    const text = script();
    const start = text.indexOf("<<'JSON'", text.indexOf(marker));
    const body = text.slice(text.indexOf('\n', start) + 1, text.indexOf('\nJSON\n', start));
    return JSON.parse(body);
  }

  it('merges by squash only and deletes merged branches', () => {
    expect(json('--- repository')).toMatchObject({
      allow_squash_merge: true,
      allow_merge_commit: false,
      allow_rebase_merge: false,
      delete_branch_on_merge: true,
    });
  });

  it('turns on the security features', () => {
    for (const endpoint of ['vulnerability-alerts', 'automated-security-fixes', 'private-vulnerability-reporting']) {
      expect(script()).toContain(`"repos/$repo/${endpoint}"`);
    }
    expect(script()).toMatch(/secret_scanning_push_protection/);
  });

  it('allows GitHub-owned actions and exactly the third-party actions the workflows use', () => {
    const dir = join(ROOT, '.github/workflows');
    const used = new Set<string>();
    for (const file of readdirSync(dir)) {
      for (const match of readFileSync(join(dir, file), 'utf8').matchAll(/uses: ([\w.-]+)\/([\w.-]+)[\w./-]*@/g)) {
        const [owner, repo] = [match[1] ?? '', match[2] ?? ''];
        if (owner !== 'actions' && owner !== 'github') used.add(`${owner}/${repo}@*`);
      }
    }
    expect(used.size).toBeGreaterThan(0);
    const allow = json('selected-actions') as { github_owned_allowed: boolean; patterns_allowed: string[] };
    expect(allow.github_owned_allowed).toBe(true);
    expect([...allow.patterns_allowed].sort()).toEqual([...used].sort());
  });

  it('requires exactly the CI job names on main', () => {
    const names = [...read('.github/workflows/ci.yml').matchAll(/^ {4}name: (.+)$/gm)].map((m) => m[1]?.trim());
    expect(names.length).toBeGreaterThan(0);
    const main = json('ruleset main') as {
      rules: { type: string; parameters?: { required_status_checks?: { context: string }[]; allowed_merge_methods?: string[] } }[];
    };
    const checks = main.rules.find((rule) => rule.type === 'required_status_checks');
    expect(checks?.parameters?.required_status_checks?.map((c) => c.context).sort()).toEqual([...names].sort());
    const pr = main.rules.find((rule) => rule.type === 'pull_request');
    expect(pr?.parameters?.allowed_merge_methods).toEqual(['squash']);
  });

  it('protects v* release tags', () => {
    expect(json('ruleset "release tags"')).toMatchObject({
      target: 'tag',
      conditions: { ref_name: { include: ['refs/tags/v*'] } },
    });
  });
});

describe('tools/release-notes.sh', () => {
  let dir = '';
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  function run(tag: string, version: string, changelog: string): { status: number | null; stdout: string; stderr: string } {
    dir = mkdtempSync(join(tmpdir(), 'release-notes-'));
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ version }));
    writeFileSync(join(dir, 'CHANGELOG.md'), changelog);
    const result = spawnSync(join(ROOT, 'tools/release-notes.sh'), [tag, join(dir, 'package.json'), join(dir, 'CHANGELOG.md')], {
      encoding: 'utf8',
    });
    return { status: result.status, stdout: result.stdout, stderr: result.stderr };
  }

  const CHANGELOG = [
    '# Changelog',
    '',
    '## [Unreleased]',
    '',
    '## [1.2.0] - 2026-12-01',
    '',
    '### Added',
    '',
    '- A board.',
    '',
    '## [1.1.0] - 2026-11-01',
    '',
    '- Older.',
    '',
  ].join('\n');

  it('prints the CHANGELOG section of the tagged version', () => {
    const result = run('v1.2.0', '1.2.0', CHANGELOG);
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('- A board.');
    expect(result.stdout).not.toContain('Older');
    expect(result.stdout).not.toContain('1.2.0');
  });

  it('fails when the tag is not the package.json version', () => {
    const result = run('v1.2.1', '1.2.0', CHANGELOG);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/v1\.2\.1.*1\.2\.0/);
  });

  it('fails when the tag is not v<version>', () => {
    expect(run('1.2.0', '1.2.0', CHANGELOG).status).not.toBe(0);
  });

  it('fails when the CHANGELOG has no section for the version', () => {
    const result = run('v1.1.1', '1.1.1', CHANGELOG);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/CHANGELOG/);
  });

  it('does not read a dot in the version as any character', () => {
    expect(run('v1.2.0', '1.2.0', CHANGELOG.replace('[1.2.0]', '[1x2x0]')).status).not.toBe(0);
  });

  it('accepts the tag of the current package.json version with the repository CHANGELOG', () => {
    const version = (JSON.parse(read('package.json')) as { version: string }).version;
    const result = spawnSync(join(ROOT, 'tools/release-notes.sh'), [`v${version}`], { encoding: 'utf8' });
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.stdout).toMatch(/^- /m);
  });

  it('exists and is executable', () => {
    const script = join(ROOT, 'tools/release-notes.sh');
    expect(existsSync(script)).toBe(true);
    expect(statSync(script).mode & 0o111).not.toBe(0);
  });
});

describe('release readiness', () => {
  const version = (): string => (JSON.parse(read('package.json')) as { version: string }).version;

  it('package.json has a released version and package-lock.json matches it', () => {
    expect(version()).toMatch(/^\d+\.\d+\.\d+$/);
    expect(version()).not.toBe('0.0.0');
    const lock = JSON.parse(read('package-lock.json')) as { version: string; packages: Record<string, { version?: string }> };
    expect(lock.version).toBe(version());
    expect(lock.packages['']?.version).toBe(version());
  });

  it('CHANGELOG: "Unreleased" first, then 0.1.0 dated or with the placeholder the checklist says to fill in', () => {
    const changelog = read('CHANGELOG.md');
    const headings = [...changelog.matchAll(/^## \[([^\]]+)\].*$/gm)].map((m) => m[0]);
    expect(headings[0]).toBe('## [Unreleased]');
    expect(headings).toContainEqual(expect.stringMatching(/^## \[0\.1\.0\] - (?:YYYY-MM-DD|\d{4}-\d{2}-\d{2})$/));
    expect(read('docs/dev/release-checklist.md')).toMatch(/YYYY-MM-DD.*date|date.*YYYY-MM-DD/i);
  });

  it('README: the signed .xpi is the normal Firefox install; the temporary add-on is the development route', () => {
    const readme = read('README.md');
    const firefox = /^### Firefox\n([\s\S]*?)^## /m.exec(readme)?.[1] ?? '';
    expect(firefox).toContain('boards-for-redmine-<version>-firefox.xpi');
    expect(firefox).toContain('Install Add-on From File');
    expect(firefox).toMatch(/drag/i);
    expect(firefox).toMatch(/updates itself/);
    expect(firefox).toContain('Load Temporary Add-on');
    expect(firefox.indexOf('.xpi')).toBeLessThan(firefox.indexOf('Load Temporary Add-on'));
    expect(firefox).not.toMatch(/That is planned/);
  });

  it('release checklist: the Firefox smoke list installs the signed .xpi and checks it survives a restart', () => {
    const checklist = read('docs/dev/release-checklist.md');
    expect(checklist).toMatch(/Install Add-on From File[\s\S]*firefox\.xpi|firefox\.xpi[\s\S]*Install Add-on From File/);
    expect(checklist).toMatch(/restart/i);
  });
});
