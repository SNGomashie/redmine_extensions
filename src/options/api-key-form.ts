// Options page, per site: where the API key comes from, paste a key, test it, forget it.
// The key itself is never put in the DOM.
import { h } from '../lib/dom';
import { t } from '../lib/i18n';
import { forgetApiKey, readApiKey, saveApiKey, type StoredApiKey } from '../lib/api-key';
import { createClient } from '../lib/redmine/client';
import { checkConnection, type ConnectionResult } from '../lib/redmine/current-user';

export interface ApiKeyControls {
  element: HTMLElement;
  /** Re-reads the stored key and updates the status (after a storage change). */
  refresh: () => Promise<void>;
}

function statusText(stored: StoredApiKey | null): string {
  if (!stored) return t('options_key_status_none');
  return stored.source === 'page' ? t('options_key_status_page', stored.login) : t('options_key_status_pasted');
}

function resultText(site: string, result: ConnectionResult): string {
  switch (result.kind) {
    case 'ok':
      return t('options_key_ok', result.name);
    case 'rejected':
      return t('options_key_rejected');
    case 'disabled':
      return t('options_key_disabled');
    case 'unreachable':
      return t('options_key_unreachable', site);
    case 'error':
      return t('options_key_error', String(result.status));
  }
}

export function mountApiKey(site: string): ApiKeyControls {
  const status = h('strong', { class: 'rb-key-status' });
  const input = h('input', {
    type: 'password',
    class: 'rb-key-input',
    size: 42,
    autocomplete: 'off',
    spellcheck: 'false',
  });
  const result = h('span', { class: 'rb-key-result', role: 'status' });
  const testButton = h('button', { type: 'button', class: 'rb-key-test', onclick: () => void test() }, t('options_key_test'));
  const forgetButton = h(
    'button',
    { type: 'button', class: 'rb-key-forget', onclick: () => void forget() },
    t('options_key_forget'),
  );

  function show(stored: StoredApiKey | null): void {
    status.textContent = statusText(stored);
    testButton.disabled = stored === null;
    forgetButton.disabled = stored === null;
  }

  async function refresh(): Promise<void> {
    show(await readApiKey(site));
  }

  function setResult(message: string, ok = false): void {
    result.textContent = message;
    result.classList.toggle('rb-error', message !== '' && !ok);
  }

  async function check(key: string): Promise<ConnectionResult> {
    setResult(t('options_key_checking'), true);
    const outcome = await checkConnection(createClient({ baseUrl: site, apiKey: key }));
    setResult(resultText(site, outcome), outcome.kind === 'ok');
    return outcome;
  }

  async function save(event: Event): Promise<void> {
    event.preventDefault();
    const key = input.value.trim();
    if (!key) {
      setResult(t('options_key_empty'));
      return;
    }
    try {
      await saveApiKey(site, { key, source: 'pasted', login: '' });
    } catch {
      setResult(t('options_key_error_save'));
      return;
    }
    input.value = '';
    await refresh();
    const outcome = await check(key);
    // Record whose key it is, so the content script keeps it while that user is signed in. Only if the key was
    // not replaced or forgotten meanwhile.
    const current = await readApiKey(site);
    if (outcome.kind === 'ok' && current?.key === key && current.source === 'pasted') {
      await saveApiKey(site, { key, source: 'pasted', login: outcome.login }).catch(() => undefined);
    }
  }

  async function test(): Promise<void> {
    const stored = await readApiKey(site);
    if (!stored) {
      show(null);
      return;
    }
    await check(stored.key);
  }

  async function forget(): Promise<void> {
    try {
      await forgetApiKey(site);
    } catch {
      setResult(t('options_key_error_save'));
      return;
    }
    setResult('');
    await refresh();
  }

  const element = h(
    'div',
    { class: 'rb-key' },
    h('p', {}, t('options_key_status_label'), ' ', status),
    h(
      'form',
      { class: 'rb-key-form', novalidate: true, onsubmit: (event) => void save(event) },
      h('label', {}, t('options_key_label'), ' ', input),
      ' ',
      h('button', { type: 'submit', class: 'rb-key-save' }, t('options_key_save')),
    ),
    h('p', {}, testButton, ' ', forgetButton, ' ', result),
  );
  show(null);
  return { element, refresh };
}
