// Every feature module the content script knows. The content entry only reads this list.
import { kanban } from './kanban/index';
import type { Feature } from './types';

export const features: readonly Feature[] = [kanban];
