// Kanban feature module: the menu tab on every project page, the board on the board route.
import type { Feature } from '../types';
import { insertKanbanTab } from './menu-tab';
import { mountBoardPage } from './page';

export const kanban: Feature = {
  id: 'kanban',
  matches: (route) => route?.view === 'kanban',
  mount: mountBoardPage,
  decorate: insertKanbanTab,
};
