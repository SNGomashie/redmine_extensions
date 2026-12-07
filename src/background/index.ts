// Background script (Chrome service worker / Firefox event page): content-script registration for saved sites,
// messages from the content script.
import { listenForMessages } from './messages';
import { listenForChanges } from './registration';

listenForChanges();
listenForMessages();
