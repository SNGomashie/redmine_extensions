// GitHub Actions workflows: the rules from CONTRIBUTING "Workflow changes" and the shape of the CI workflow.
// No YAML parser (no extra dependency): the checks read the files by indentation, which is enough for the plain
// block style the workflows use.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const WORKFLOW_DIR = '.github/workflows';
const CI = join(WORKFLOW_DIR, 'ci.yml');

function workflowFiles(): string[] {
  if (!existsSync(WORKFLOW_DIR)) return [];
  return readdirSync(WORKFLOW_DIR)
    .filter((name) => /\.ya?ml$/.test(name))
    .map((name) => join(WORKFLOW_DIR, name));
}

const indentOf = (line: string): number => line.length - line.trimStart().length;
const isBlank = (line: string): boolean => line.trim() === '' || line.trim().startsWith('#');

/** Lines of the block that `key:` opens at `indent` (the key line itself excluded). */
function block(lines: string[], key: string, indent: number): string[] {
  const start = lines.findIndex((line) => indentOf(line) === indent && line.trim().startsWith(`${key}:`) && !isBlank(line));
  if (start < 0) return [];
  const out: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (!isBlank(line) && indentOf(line) <= indent) break;
    out.push(line);
  }
  return out;
}

/** Top-level `key: value` or block text. */
function topLevel(text: string, key: string): string {
  const lines = text.split('\n');
  const head = lines.find((line) => line.startsWith(`${key}:`)) ?? '';
  return [head, ...block(lines, key, 0)].join('\n');
}

/** Job id -> job text (the lines under `jobs: <id>:`). Throws on a 2-space line it cannot read as a job header,
 * so a job never silently merges into the previous one. */
function jobs(text: string): Map<string, string> {
  const result = new Map<string, string>();
  const lines = block(text.split('\n'), 'jobs', 0);
  let current: string | undefined;
  for (const line of lines) {
    if (!isBlank(line) && indentOf(line) === 2) {
      const match = /^ {2}(["']?)([A-Za-z0-9_-]+)\1:\s*(?:#.*)?$/.exec(line);
      if (!match?.[2]) throw new Error(`unreadable job header: ${line}`);
      current = match[2];
      result.set(current, '');
    } else if (current) {
      result.set(current, `${result.get(current) ?? ''}${line}\n`);
    }
  }
  return result;
}

/** The shell scripts of every `run:` step (block scalars and one-liners). */
function runScripts(text: string): string[] {
  const lines = text.split('\n');
  const scripts: string[] = [];
  lines.forEach((line, i) => {
    const match = /^(\s*)(?:- )?run:\s*(.*)$/.exec(line);
    if (!match) return;
    const indent = (match[1] ?? '').length;
    const rest = match[2] ?? '';
    // Block scalars (| or >) and plain scalars both continue on more-indented lines.
    const body: string[] = /^[|>]/.test(rest) ? [] : [rest];
    for (const next of lines.slice(i + 1)) {
      if (next.trim() !== '' && indentOf(next) <= indent) break;
      body.push(next);
    }
    scripts.push(body.join('\n'));
  });
  return scripts;
}

function withoutComments(text: string): string {
  return text.replace(/(^|\s)#.*$/gm, '$1');
}

function checksOutSafely(step: string): boolean {
  return /^\s+persist-credentials: false\s*$/m.test(withoutComments(step));
}

function job(text: string, id: string): string {
  const found = jobs(text).get(id);
  if (found === undefined) throw new Error(`job ${id} is missing`);
  return found;
}

const ci = (): string => readFileSync(CI, 'utf8');

describe('workflow reader', () => {
  it('reads plain run: scalars that continue on the next lines', () => {
    const text = '    steps:\n      - run: npm ci\n          ${{ github.head_ref }}\n      - run: echo ok\n';
    expect(runScripts(text).join('\n')).toContain('${{');
  });

  it('splits jobs with a trailing comment or a quoted id, and rejects unknown headers', () => {
    const text = 'jobs:\n  a: # first\n    runs-on: x\n  "b":\n    runs-on: y\n';
    expect([...jobs(text).keys()]).toEqual(['a', 'b']);
    expect(() => jobs('jobs:\n  a b:\n    runs-on: x\n')).toThrow(/unreadable job header/);
  });

  it('does not count a commented-out persist-credentials', () => {
    const step = 'uses: actions/checkout@x\n        # persist-credentials: false\n';
    expect(checksOutSafely(step)).toBe(false);
    expect(checksOutSafely('uses: actions/checkout@x\n        with:\n          persist-credentials: false\n')).toBe(true);
  });
});

describe('every workflow', () => {
  it('exists', () => {
    expect(workflowFiles()).toContain(CI);
  });

  it.each(workflowFiles())('%s pins every action to a full commit SHA with a version comment', (file) => {
    const uses = readFileSync(file, 'utf8')
      .split('\n')
      .filter((line) => /^\s*(?:- )?uses:/.test(line));
    for (const line of uses) {
      const value = line.replace(/^\s*(?:- )?uses:\s*/, '');
      if (value.startsWith('./')) continue; // a workflow or action of this repository
      expect(value, line).toMatch(/^[\w.-]+\/[\w./-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/);
    }
  });

  it.each(workflowFiles())('%s passes ${{ }} values to run: scripts through env:', (file) => {
    const scripts = runScripts(readFileSync(file, 'utf8'));
    for (const script of scripts) expect(script).not.toContain('${{');
  });

  it.each(workflowFiles())('%s is read-only by default and sets permissions per job', (file) => {
    const text = readFileSync(file, 'utf8');
    expect(topLevel(text, 'permissions')).toMatch(/^permissions:\s*(\{\}|\n\s+contents: read\s*)$/);
    for (const [id, body] of jobs(text)) expect(body, `job ${id}`).toMatch(/^ {4}permissions:/m);
  });

  it.each(workflowFiles())('%s checks out without persisting the token', (file) => {
    const text = readFileSync(file, 'utf8');
    const checkouts = text.split(/\n\s*- /).filter((step) => /uses: actions\/checkout@/.test(step));
    for (const step of checkouts) expect(checksOutSafely(step), step).toBe(true);
  });
});

describe('ci.yml', () => {
  it('runs on push, pull requests, calls from other workflows and by hand', () => {
    const on = topLevel(ci(), 'on');
    for (const trigger of ['push', 'pull_request', 'workflow_call', 'workflow_dispatch']) {
      expect(on).toMatch(new RegExp(`^ {2}${trigger}:`, 'm'));
    }
  });

  it('cancels superseded runs', () => {
    const concurrency = topLevel(ci(), 'concurrency');
    expect(concurrency).toMatch(/group: .*github\.ref/);
    expect(concurrency).toMatch(/cancel-in-progress: true/);
  });

  it('has the versions, checks, e2e and zizmor jobs, each with a display name', () => {
    const all = jobs(ci());
    expect([...all.keys()]).toEqual(expect.arrayContaining(['versions', 'checks', 'e2e', 'zizmor']));
    for (const [id, body] of all) expect(body, `job ${id}`).toMatch(/^ {4}name: \S/m);
  });

  it('reads tools/versions.env into job outputs', () => {
    const versions = job(ci(), 'versions');
    // The presence check must use the same value rule as the output filter, or a quoted value passes as empty.
    expect(runScripts(versions).join('\n')).toMatch(/grep -Eq "\^\$name=\[A-Za-z0-9\._-\]\+\$"/);
    expect(versions).toMatch(/tools\/versions\.env/);
    expect(versions).toMatch(/GITHUB_OUTPUT/);
    expect(versions).toMatch(/node-version: \$\{\{ steps\.\S+\.outputs\.NODE_VERSION \}\}/);
    expect(versions).toMatch(/playwright-version: \$\{\{ steps\.\S+\.outputs\.PLAYWRIGHT_VERSION \}\}/);
  });

  it('checks: Node from versions.env, npm ci, shellcheck, then every fast check.sh step', () => {
    const checks = job(ci(), 'checks');
    expect(checks).toMatch(/needs: versions/);
    expect(checks).toMatch(/uses: actions\/setup-node@/);
    expect(checks).toMatch(/node-version: \$\{\{ needs\.versions\.outputs\.node-version \}\}/);
    const script = runScripts(checks).join('\n');
    expect(script).toMatch(/^\s*npm ci\b/m);
    expect(script).toMatch(/^\s*shellcheck /m);
    for (const step of ['lint', 'typecheck', 'i18n', 'unit', 'build', 'weblint']) {
      expect(script).toMatch(new RegExp(`tools/check\\.sh --only ${step}\\b`));
    }
    expect(script.indexOf('npm ci')).toBeLessThan(script.indexOf('tools/check.sh'));
  });

  it('e2e: stock Redmine from the devcontainer compose file, pinned Chromium, artifacts on failure', () => {
    const e2e = job(ci(), 'e2e');
    expect(e2e).toMatch(/needs: .*versions/);
    expect(e2e).toMatch(/node-version: \$\{\{ needs\.versions\.outputs\.node-version \}\}/);
    const script = runScripts(e2e).join('\n');
    expect(script).toMatch(/docker compose -f \.devcontainer\/docker-compose\.yml up -d --wait\b.* db redmine$/m);
    expect(script).toMatch(/docker compose -f \.devcontainer\/docker-compose\.yml run --rm( -T)? redmine-seed$/m);
    expect(script).toMatch(/127\.0\.0\.1 redmine.*\/etc\/hosts/);
    expect(script).toMatch(/npx --no-install playwright install --with-deps chromium/);
    expect(script).toMatch(/tools\/check\.sh --only e2e/);
    expect(e2e).toMatch(/REDMINE_URL: http:\/\/redmine:3020/);
    expect(e2e).toMatch(/PLAYWRIGHT_VERSION: \$\{\{ needs\.versions\.outputs\.playwright-version \}\}/);
    expect(e2e).toMatch(/if: failure\(\)\n\s+uses: actions\/upload-artifact@[0-9a-f]{40}/);
    expect(e2e).toMatch(/path:[\s|]*tmp\/e2e-results$/m);
  });

  it('zizmor audits the workflows without needing write access', () => {
    const zizmor = job(ci(), 'zizmor');
    expect(zizmor).toMatch(/uses: zizmorcore\/zizmor-action@/);
    expect(zizmor).toMatch(/advanced-security: false/);
    // An unpinned zizmor (default "latest") can turn CI red without any change here.
    expect(zizmor).toMatch(/^\s+version: \d+\.\d+\.\d+\s*$/m);
    expect(withoutComments(zizmor)).not.toMatch(/: write\b/);
  });

  it('never grants write access', () => {
    expect(withoutComments(ci())).not.toMatch(/: write\b/);
  });
});

const read = (file: string): string => readFileSync(join(WORKFLOW_DIR, file), 'utf8');

describe('codeql.yml', () => {
  it('analyses JavaScript/TypeScript and the workflows on pushes to main, pull requests and a schedule', () => {
    const text = read('codeql.yml');
    const on = topLevel(text, 'on');
    for (const trigger of ['push', 'pull_request', 'schedule']) expect(on).toMatch(new RegExp(`^ {2}${trigger}:`, 'm'));
    const analyze = job(text, 'analyze');
    expect(analyze).toMatch(/language: \[javascript-typescript, actions\]/);
    expect(analyze).toMatch(/uses: github\/codeql-action\/init@/);
    expect(analyze).toMatch(/uses: github\/codeql-action\/analyze@/);
    expect(withoutComments(analyze)).toMatch(/^ {6}security-events: write$/m);
  });
});

describe('scorecard.yml', () => {
  it('runs the OpenSSF Scorecard and uploads its results to code scanning', () => {
    const text = read('scorecard.yml');
    const analysis = job(text, 'analysis');
    expect(analysis).toMatch(/uses: ossf\/scorecard-action@/);
    expect(analysis).toMatch(/publish_results: true/);
    expect(analysis).toMatch(/uses: github\/codeql-action\/upload-sarif@/);
    expect(withoutComments(analysis)).toMatch(/^ {6}id-token: write$/m);
    expect(withoutComments(analysis)).toMatch(/^ {6}security-events: write$/m);
  });
});

describe('features GitHub offers only on public repositories', () => {
  // While the repository is private, the variable PRIVATE_REPO=true skips them; unset, they run.
  const guard = /^ {4,8}if: vars\.PRIVATE_REPO != 'true'$/m;

  it('skips CodeQL and Scorecard when PRIVATE_REPO is true', () => {
    expect(job(read('codeql.yml'), 'analyze')).toMatch(guard);
    expect(job(read('scorecard.yml'), 'analysis')).toMatch(guard);
  });

  it('skips only the provenance step of a release, not the release', () => {
    const publish = job(read('release.yml'), 'release');
    const step = publish.slice(publish.indexOf('- name: Attest build provenance'));
    expect(step.slice(0, step.indexOf('uses:'))).toMatch(guard);
    expect(publish.slice(0, publish.indexOf('steps:'))).not.toMatch(guard);
  });
});

describe('ci.yml as a called workflow', () => {
  it('exposes the Node version to its caller', () => {
    const on = topLevel(ci(), 'on');
    expect(on).toMatch(/node-version:\n\s+description: .+\n\s+value: \$\{\{ jobs\.versions\.outputs\.node-version \}\}/);
  });
});

describe('release.yml', () => {
  const release = (): string => read('release.yml');

  it('runs on version tags only', () => {
    expect(topLevel(release(), 'on')).toMatch(/^on:\n {2}push:\n {4}tags: \["v\*\.\*\.\*"\]\s*$/);
  });

  it('runs the full CI first, read-only', () => {
    const ciJob = job(release(), 'ci');
    expect(ciJob).toMatch(/^ {4}uses: \.\/\.github\/workflows\/ci\.yml$/m);
    expect(withoutComments(ciJob)).not.toMatch(/: write\b/);
  });

  it('builds after CI with read-only access: version check, package, then the zips as an artifact', () => {
    const build = job(release(), 'build');
    expect(build).toMatch(/needs: ci/);
    expect(build).toMatch(/node-version: \$\{\{ needs\.ci\.outputs\.node-version \}\}/);
    expect(withoutComments(build)).not.toMatch(/: write\b/);
    expect(build).toMatch(/^ {6}contents: read$/m);
    const script = runScripts(build).join('\n');
    const order = [/tools\/release-notes\.sh "\$GITHUB_REF_NAME"/, /npm ci\b/, /tools\/package\.sh/].map((re) =>
      script.search(re),
    );
    expect(order.every((i) => i >= 0), String(order)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(build).toMatch(/uses: actions\/upload-artifact@[0-9a-f]{40}/);
  });

  it('publishes from the artifact without running repository or npm code: checksums, provenance, release', () => {
    const publish = job(release(), 'release');
    expect(publish).toMatch(/^ {4}needs: \[build, sign-firefox\]$/m);
    expect(publish).toMatch(/uses: actions\/download-artifact@[0-9a-f]{40}/);
    // The job with write access never checks out, installs or runs anything from the repository.
    expect(publish).not.toMatch(/actions\/checkout@|actions\/setup-node@/);
    const script = runScripts(publish).join('\n');
    expect(script).not.toMatch(/\bnpm\b|\bnpx\b|\bnode\b|tools\//);
    const order = [
      /sha256sum boards-for-redmine-\*\.zip boards-for-redmine-\*\.xpi > SHA256SUMS/,
      /gh release create "\$GITHUB_REF_NAME" [\s\S]*?--draft(?!=)/,
      /gh release edit "\$GITHUB_REF_NAME" --draft=false/,
    ].map((re) => script.search(re));
    expect(order.every((i) => i >= 0), String(order)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(publish).toMatch(/uses: actions\/attest-build-provenance@[0-9a-f]{40}/);
    expect(publish).toMatch(/subject-path: \|?\s*dist\/boards-for-redmine-\*\.zip/);
    expect(publish.indexOf('sha256sum')).toBeLessThan(publish.indexOf('attest-build-provenance'));
    expect(publish).toMatch(/GH_REPO: \$\{\{ github\.repository \}\}/);
  });

  it('never caches dependencies in the release build (cache poisoning)', () => {
    const publish = job(release(), 'build');
    expect(publish).toMatch(/package-manager-cache: false/);
    expect(publish).not.toMatch(/actions\/cache@/);
  });

  it('lists its jobs in order: ci, build, sign-firefox, release', () => {
    expect([...jobs(release()).keys()]).toEqual(['ci', 'build', 'sign-firefox', 'release']);
  });

  it('build also hands updates.json to the publishing job', () => {
    expect(job(release(), 'build')).toMatch(/^ {12}dist\/updates\.json$/m);
  });

  describe('sign-firefox', () => {
    const sign = (): string => job(release(), 'sign-firefox');
    /** The steps of a job, split at its `- ` list items. */
    const steps = (text: string): string[] => text.split(/\n(?= {6}- )/).slice(1);
    const signStep = (): string => {
      const found = steps(sign()).filter((step) => /web-ext sign\b/.test(step));
      expect(found).toHaveLength(1);
      return found[0] ?? '';
    };

    it('runs after build, read-only, and no other job sees the AMO secrets', () => {
      const body = sign();
      expect(body).toMatch(/^ {4}needs: \[ci, build\]$/m);
      expect(withoutComments(body)).toMatch(/^ {4}permissions:\n {6}contents: read\n(?! {6}\S)/m);
      expect(withoutComments(body)).not.toMatch(/: write\b/);
      // Nowhere else in the file: not in another job, workflow-level env: or secrets: inherit to a called workflow.
      const rest = withoutComments(release().replace(signStep(), ''));
      expect(rest).not.toMatch(/secrets\.|secrets\s*:|AMO_JWT/);
    });

    it('passes the AMO secrets to the signing step only, through env:', () => {
      const body = sign();
      const step = signStep();
      expect(step).toMatch(/^ {10}AMO_JWT_ISSUER: \$\{\{ secrets\.AMO_JWT_ISSUER \}\}$/m);
      expect(step).toMatch(/^ {10}AMO_JWT_SECRET: \$\{\{ secrets\.AMO_JWT_SECRET \}\}$/m);
      const others = steps(body).filter((s) => s !== step).join('\n');
      expect(others).not.toMatch(/secrets\.|AMO_JWT/);
      // Not as job-level env either: only the signing step holds them.
      expect(body.slice(0, body.indexOf('    steps:'))).not.toMatch(/secrets\.|AMO_JWT/);
    });

    it('fails with a clear error when a secret is missing, before calling web-ext', () => {
      const script = runScripts(signStep()).join('\n');
      for (const name of ['AMO_JWT_ISSUER', 'AMO_JWT_SECRET']) {
        const check = script.search(new RegExp(`\\[ -n "\\$${name}" \\] \\|\\| \\{[^}]*::error::[^}]*${name}[^}]*exit 1`));
        expect(check, name).toBeGreaterThanOrEqual(0);
        expect(check, name).toBeLessThan(script.indexOf('web-ext sign'));
      }
    });

    it('installs only the pinned packages, without install scripts or a dependency cache', () => {
      const body = sign();
      expect(body).toMatch(/uses: actions\/checkout@[0-9a-f]{40}/);
      expect(body).toMatch(/package-manager-cache: false/);
      expect(body).not.toMatch(/actions\/cache@/);
      const script = runScripts(body).join('\n');
      expect(script).toMatch(/^\s*npm ci --ignore-scripts\b/m);
      // Only the pinned web-ext runs: no npm script, other npx package or repository tool.
      expect(script).not.toMatch(/npm (run|exec|install|i)\b|tools\/|\bnode\b/);
      expect(script.match(/npx [^\n]*/g)).toEqual([expect.stringMatching(/^npx --no-install web-ext sign\b/)]);
    });

    it('signs the packaged Firefox build as unlisted, with the tag source archive', () => {
      const body = sign();
      expect(body).toMatch(/uses: actions\/download-artifact@[0-9a-f]{40}/);
      const script = runScripts(body).join('\n');
      expect(script).toMatch(/unzip -q "dist\/boards-for-redmine-\$version-firefox\.zip" -d dist\/firefox$/m);
      expect(script).toMatch(/git archive --format=zip --output dist\/source\.zip "\$GITHUB_REF_NAME"/);
      const command = script.slice(script.indexOf('web-ext sign')).replace(/\\\n\s*/g, ' ').split('\n')[0] ?? '';
      for (const flag of [
        '--channel=unlisted',
        // No web-ext-config.mjs or package.json "webExt" from the checkout: that would be repository code with the secrets.
        '--no-config-discovery',
        '--source-dir dist/firefox',
        '--upload-source-code dist/source.zip',
        '--artifacts-dir dist/signed',
        '--api-key "$AMO_JWT_ISSUER"',
        '--api-secret "$AMO_JWT_SECRET"',
      ]) {
        expect(command).toContain(flag);
      }
    });

    it('renames the signed file and uploads it as an artifact', () => {
      const body = sign();
      const script = runScripts(body).join('\n');
      expect(script).toMatch(/mv [^\n]* "dist\/signed\/boards-for-redmine-\$version-firefox\.xpi"$/m);
      expect(body).toMatch(/uses: actions\/upload-artifact@[0-9a-f]{40}/);
      expect(body).toMatch(/name: firefox-signed$/m);
      expect(body).toMatch(/path: dist\/signed\/boards-for-redmine-\*-firefox\.xpi$/m);
      expect(body).toMatch(/if-no-files-found: error/);
    });
  });

  it('release: publishes the signed .xpi and updates.json, with the .xpi in checksums and provenance', () => {
    const publish = job(release(), 'release');
    expect(publish.match(/uses: actions\/download-artifact@/g)).toHaveLength(2);
    expect(publish).toMatch(/name: firefox-signed$/m);
    const script = runScripts(publish).join('\n');
    const create = script.slice(script.indexOf('gh release create'));
    const assets = create.slice(0, create.indexOf('--draft'));
    for (const asset of ['dist/boards-for-redmine-*.zip', 'dist/boards-for-redmine-*.xpi', 'dist/updates.json', 'dist/SHA256SUMS']) {
      expect(assets).toContain(asset);
    }
    const attest = publish.slice(publish.indexOf('attest-build-provenance'));
    expect(attest).toMatch(/subject-path: \|\n\s+dist\/boards-for-redmine-\*\.zip\n\s+dist\/boards-for-redmine-\*\.xpi\n/);
  });
});
