/* eslint-disable no-restricted-syntax -- the test cases name the banned sinks as strings. */
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const FIXTURE = 'tests/unit/lint-fixture.ts';

// Lints a snippet with the project config, as an in-memory file (it never exists on disk).
async function lint(code: string): Promise<(string | null)[]> {
  const eslint = new ESLint({
    cwd: process.cwd(),
    overrideConfig: {
      languageOptions: { parserOptions: { projectService: { allowDefaultProject: [FIXTURE] } } },
    },
  });
  const [result] = await eslint.lintText(code, { filePath: FIXTURE });
  return (result?.messages ?? []).map((m) => m.ruleId);
}

describe('eslint security rules', () => {
  it.each([
    ['innerHTML', 'export function f(el: HTMLElement, x: string): void { el.innerHTML = x; }', 'no-restricted-syntax'],
    ['innerHTML (computed)', "export function f(el: HTMLElement, x: string): void { el['innerHTML'] = x; }", 'no-restricted-syntax'],
    ['outerHTML', 'export function f(el: HTMLElement, x: string): void { el.outerHTML = x; }', 'no-restricted-syntax'],
    ['insertAdjacentHTML', "export function f(el: HTMLElement, x: string): void { el.insertAdjacentHTML('beforeend', x); }", 'no-restricted-syntax'],
    ['innerHTML (template key)', 'export function f(el: HTMLElement, x: string): void { el[`innerHTML`] = x; }', 'no-restricted-syntax'],
    ['innerHTML (object key)', 'export function f(el: HTMLElement, x: string): void { Object.assign(el, { innerHTML: x }); }', 'no-restricted-syntax'],
    ['outerHTML (quoted key)', "export function f(el: HTMLElement, x: string): void { Reflect.set(el, 'outerHTML', x); }", 'no-restricted-syntax'],
    ['setHTMLUnsafe', 'export function f(el: HTMLElement, x: string): void { el.setHTMLUnsafe(x); }', 'no-restricted-syntax'],
    ['createContextualFragment', 'export function f(x: string): Node { return document.createRange().createContextualFragment(x); }', 'no-restricted-syntax'],
    ['srcdoc', 'export function f(el: HTMLIFrameElement, x: string): void { el.srcdoc = x; }', 'no-restricted-syntax'],
    ['document.write', 'export function f(x: string): void { document.write(x); }', 'no-restricted-properties'],
    ['eval', 'export function f(x: string): unknown { return eval(x); }', 'no-eval'],
    ['new Function', 'export function f(x: string): unknown { return new Function(x); }', 'no-new-func'],
    ['any', 'export function f(x: any): string { return String(x); }', '@typescript-eslint/no-explicit-any'],
  ])('rejects %s', async (_name, code, rule) => {
    expect(await lint(code)).toContain(rule);
  });

  it('accepts textContent', async () => {
    expect(await lint('export function f(el: HTMLElement, x: string): void { el.textContent = x; }\n')).toEqual([]);
  });
});
