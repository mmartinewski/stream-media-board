import type { Response } from 'express';
import type { ContentPanelSnapshot } from './contentPanelTypes.js';

interface PanelClient {
  id: number;
  panelId: number;
  panelKey: string;
  res: Response;
}

let nextClientId = 1;
const clients = new Map<number, PanelClient>();

export function subscribeContentPanel(
  panelId: number,
  panelKey: string,
  res: Response,
  initialSnapshot: ContentPanelSnapshot,
): void {
  const id = nextClientId++;
  clients.set(id, { id, panelId, panelKey, res });

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    'X-Accel-Buffering': 'no',
    Connection: 'keep-alive',
  });
  res.write(': connected\n\n');
  res.write(`data: ${JSON.stringify(initialSnapshot)}\n\n`);

  const heartbeat = setInterval(() => {
    res.write(': heartbeat\n\n');
  }, 25_000);

  res.on('close', () => {
    clearInterval(heartbeat);
    clients.delete(id);
  });
}

export function publishContentPanelSnapshot(
  panelId: number,
  panelKey: string,
  snapshot: ContentPanelSnapshot,
): number {
  const payload = `data: ${JSON.stringify(snapshot)}\n\n`;
  let delivered = 0;
  for (const client of clients.values()) {
    if (client.panelId !== panelId && client.panelKey !== panelKey) continue;
    client.res.write(payload);
    delivered += 1;
  }
  return delivered;
}

export function contentPanelClientCount(panelId: number): number {
  let count = 0;
  for (const client of clients.values()) {
    if (client.panelId === panelId) count += 1;
  }
  return count;
}
