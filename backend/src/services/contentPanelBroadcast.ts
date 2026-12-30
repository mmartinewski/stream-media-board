import type { Database as BetterDatabase } from 'better-sqlite3';
import {
  getPanelIdsShowingContent,
  getPanelSnapshotByKey,
} from '../db/repositories/contentPanels.js';
import { publishContentPanelSnapshot } from './contentPanelHub.js';

export function broadcastContentPanel(db: BetterDatabase, panelKey: string): number {
  const snapshot = getPanelSnapshotByKey(db, panelKey);
  if (!snapshot) return 0;
  return publishContentPanelSnapshot(snapshot.panel.id, panelKey, snapshot);
}

export function broadcastPanelsShowingContent(db: BetterDatabase, contentId: number): void {
  for (const panel of getPanelIdsShowingContent(db, contentId)) {
    broadcastContentPanel(db, panel.key);
  }
}
