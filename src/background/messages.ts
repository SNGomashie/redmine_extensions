// Messages from this extension's content scripts.
import { runtime } from '../lib/browser';

function isOpenOptions(message: unknown): boolean {
  return typeof message === 'object' && message !== null && (message as { type?: unknown }).type === 'rb-open-options';
}

/** "Open the options page" from the board's "No API key" warning (content scripts cannot open it themselves). */
export function listenForMessages(): void {
  runtime.onMessage.addListener((message: unknown, sender: chrome.runtime.MessageSender) => {
    if (sender.id !== runtime.id || !isOpenOptions(message)) return;
    runtime.openOptionsPage().catch((error: unknown) => {
      console.error('Boards for Redmine: could not open the options page', error);
    });
  });
}
