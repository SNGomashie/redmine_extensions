// Every user-visible string goes through t(). Keys live in src/_locales/en/messages.json.
import { i18n } from './browser';

export function t(key: string, substitutions?: string | string[]): string {
  return i18n.getMessage(key, substitutions);
}
