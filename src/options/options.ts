// Options page entry.
import { t } from '../lib/i18n';
import { mountSites } from './sites-form';

document.title = t('ext_name');

const root = document.getElementById('rb-options');
if (root) {
  const heading = document.createElement('h1');
  heading.textContent = t('options_title');
  root.append(heading);
  void mountSites(root);
}
