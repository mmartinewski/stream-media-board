import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import ContentStage from '../components/ContentRenderer';
import type { ContentPanelSnapshot } from '../lib/contentPanels';

/**
 * Dedicated OBS Browser Source for one reserved content panel. It renders only
 * the content currently assigned to the panel and stays transparent otherwise.
 */
export default function ContentPanelOverlayPage() {
  const { key = '' } = useParams<{ key: string }>();
  const [snapshot, setSnapshot] = useState<ContentPanelSnapshot | null>(null);

  useEffect(() => {
    document.documentElement.classList.add('browser-source-root');
    document.body.classList.add('browser-source-root');
    return () => {
      document.documentElement.classList.remove('browser-source-root');
      document.body.classList.remove('browser-source-root');
    };
  }, []);

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    setSnapshot(null);

    const load = async () => {
      try {
        const next = await apiFetchSnapshot(key);
        if (!cancelled) setSnapshot(next);
      } catch {
        if (!cancelled) setSnapshot(null);
      }
    };
    void load();

    const source = new EventSource(`/api/content-panels/${encodeURIComponent(key)}/events`);
    source.onopen = () => {
      // Re-sync after reconnects in case an event was missed while offline.
      void load();
    };
    source.onmessage = (message) => {
      try {
        const event = JSON.parse(message.data) as ContentPanelSnapshot;
        if (!cancelled && event.type === 'content_panel') setSnapshot(event);
      } catch {
        /* ignore malformed event */
      }
    };

    return () => {
      cancelled = true;
      source.close();
    };
  }, [key]);

  if (!snapshot?.content) {
    return <div className="h-screen w-screen overflow-hidden bg-transparent" aria-hidden="true" />;
  }

  const content = snapshot.content;
  const keyForAnimations = `${snapshot.revision}-${content.id}`;

  return (
    <div
      className="flex h-screen w-screen items-center justify-center overflow-hidden bg-transparent"
      aria-hidden="true"
    >
      <div style={{ width: 'min(100vw, calc(100vh * 16 / 9))' }}>
        <ContentStage
          key={keyForAnimations}
          backgroundUrl={content.background_url}
          layers={content.layers}
          fonts={content.fonts}
        />
      </div>
    </div>
  );
}

async function apiFetchSnapshot(key: string): Promise<ContentPanelSnapshot> {
  const res = await fetch(
    `/api/content-panels/by-key/${encodeURIComponent(key)}`,
    { cache: 'no-store' },
  );
  if (!res.ok) throw new Error('Content panel not found');
  return (await res.json()) as ContentPanelSnapshot;
}
