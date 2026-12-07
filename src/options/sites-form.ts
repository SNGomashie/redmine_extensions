// Options page section: add a Redmine address (asking for its host permission), list and remove saved sites.
import { h } from '../lib/dom';
import { permissions, storage } from '../lib/browser';
import { API_KEY_PREFIX, forgetApiKey } from '../lib/api-key';
import { t } from '../lib/i18n';
import { readSites, writeSites } from '../lib/sites';
import { normalizeBaseUrl, originPattern, type BaseUrlError } from '../lib/url';
import { mountApiKey, type ApiKeyControls } from './api-key-form';

function urlErrorMessage(error: BaseUrlError): string {
  return error === 'scheme' ? t('options_error_url_scheme') : t('options_error_url_invalid');
}

export async function mountSites(root: HTMLElement): Promise<void> {
  const input = h('input', {
    id: 'rb-site-url',
    type: 'text',
    size: 50,
    placeholder: 'https://redmine.example.com',
    autocomplete: 'url',
    spellcheck: 'false',
  });
  const error = h('em', { id: 'rb-site-error', class: 'rb-error', role: 'alert' });
  const list = h('ul', { id: 'rb-sites', class: 'rb-sites' });
  let sites = await readSites();
  let keyControls: ApiKeyControls[] = [];

  function showError(message: string): void {
    error.textContent = message;
    if (message) {
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', 'rb-site-error');
    } else {
      input.removeAttribute('aria-invalid');
      input.removeAttribute('aria-describedby');
    }
  }

  function render(): void {
    if (sites.length === 0) {
      list.replaceChildren(h('li', { class: 'rb-sites-empty' }, t('options_sites_empty')));
      return;
    }
    keyControls = sites.map((site) => mountApiKey(site));
    list.replaceChildren(
      ...sites.map((site, i) =>
        h(
          'li',
          {},
          h('span', { class: 'rb-site-url' }, site),
          ' ',
          h('button', { type: 'button', class: 'rb-site-remove', onclick: () => void remove(site) }, t('options_site_remove')),
          keyControls[i]?.element,
        ),
      ),
    );
    void refreshKeys();
  }

  async function refreshKeys(): Promise<void> {
    await Promise.all(keyControls.map((c) => c.refresh()));
  }

  async function add(event: Event): Promise<void> {
    event.preventDefault();
    const result = normalizeBaseUrl(input.value);
    if (!result.ok) {
      showError(urlErrorMessage(result.error));
      return;
    }
    const site = result.url;
    // First await of the handler: Firefox keeps the user gesture only until then. A site already in the list
    // (synced from another device) is asked for again: the permission is per browser.
    const granted = await permissions.request({ origins: [originPattern(site)] }).catch(() => false);
    if (!granted) {
      showError(t('options_error_denied'));
      return;
    }
    try {
      const saved = await readSites();
      if (!saved.includes(site)) await writeSites([...saved, site]);
      sites = await readSites();
    } catch {
      showError(t('options_error_save'));
      return;
    }
    input.value = '';
    showError('');
    render();
  }

  async function remove(site: string): Promise<void> {
    try {
      await writeSites((await readSites()).filter((s) => s !== site));
      sites = await readSites();
    } catch {
      showError(t('options_error_save'));
      return;
    }
    render();
    // The key belongs to the site: it goes with it.
    await forgetApiKey(site).catch(() => undefined);
    const pattern = originPattern(site);
    if (!sites.some((s) => originPattern(s) === pattern)) {
      // A permission the manifest requires cannot be removed; the site is gone from storage either way.
      await permissions.remove({ origins: [pattern] }).catch(() => false);
    }
  }

  const form = h(
    'form',
    { id: 'rb-site-form', class: 'tabular', novalidate: true, onsubmit: (event) => void add(event) },
    h(
      'p',
      {},
      h('label', { for: 'rb-site-url' }, t('options_site_label')),
      input,
      ' ',
      h('button', { type: 'submit' }, t('options_site_add')),
      ' ',
      error,
    ),
  );

  // A key read by the content script (or changed in another tab) while this page is open.
  storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && Object.keys(changes).some((k) => k.startsWith(API_KEY_PREFIX))) void refreshKeys();
  });

  render();
  await refreshKeys();
  root.append(
    h('h2', {}, t('options_sites_heading')),
    h('div', { class: 'box' }, form, h('p', { class: 'info' }, t('options_site_hint')), h('p', { class: 'info' }, t('options_key_hint')), list),
  );
}
