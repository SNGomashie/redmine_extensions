import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { listenForMessages } from '../../src/background/messages';
import { flush, installChromeFake, uninstallChromeFake, type ChromeFake } from './fakes/chrome';

describe('background messages', () => {
  let chrome: ChromeFake;
  beforeEach(() => {
    chrome = installChromeFake();
    listenForMessages();
  });
  afterEach(() => {
    uninstallChromeFake();
  });

  it('opens the options page when this extension asks', async () => {
    await chrome.runtime.onMessage.fire({ type: 'rb-open-options' }, { id: 'fake' }, () => undefined);
    await flush();
    expect(chrome.runtime.optionsOpened).toBe(1);
  });

  it('ignores other messages and other senders', async () => {
    await chrome.runtime.onMessage.fire({ type: 'other' }, { id: 'fake' }, () => undefined);
    await chrome.runtime.onMessage.fire({ type: 'rb-open-options' }, { id: 'someone-else' }, () => undefined);
    await chrome.runtime.onMessage.fire('rb-open-options', { id: 'fake' }, () => undefined);
    await flush();
    expect(chrome.runtime.optionsOpened).toBe(0);
  });
});
