import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth';
import { sanitizeError } from '@/lib/security';
import { getFailedItems, addDismissed } from '@/lib/failed-downloads';
import { runCommand as sonarrCommand } from '@/lib/api/sonarr';
import { runCommand as radarrCommand } from '@/lib/api/radarr';

export async function GET() {
  try {
    return NextResponse.json({ items: await getFailedItems() });
  } catch (err) {
    return NextResponse.json({ error: 'Failed to load failed downloads', details: sanitizeError(err) }, { status: 500 });
  }
}

// body: { action: 'retry' | 'dismiss' | 'dismissAll', keys?: string[] }
export async function POST(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  try {
    const body = await request.json();
    const action = body?.action as string;
    const all = await getFailedItems();
    const keys: string[] = Array.isArray(body?.keys) ? body.keys : [];
    const selected = action === 'dismissAll' ? all : all.filter((i) => keys.includes(i.key));

    if (action === 'dismiss' || action === 'dismissAll') {
      addDismissed(selected.map((i) => i.key));
      return NextResponse.json({ ok: true, dismissed: selected.length });
    }
    if (action === 'retry') {
      if (selected.length === 0) return NextResponse.json({ error: 'Nothing to retry' }, { status: 404 });
      // one search per distinct episode / movie
      const sonarrIds = [...new Set(selected.filter((i) => i.service === 'sonarr').map((i) => i.mediaId))];
      const radarrIds = [...new Set(selected.filter((i) => i.service === 'radarr').map((i) => i.mediaId))];
      if (sonarrIds.length) await sonarrCommand({ name: 'EpisodeSearch', episodeIds: sonarrIds });
      if (radarrIds.length) await radarrCommand({ name: 'MoviesSearch', movieIds: radarrIds });
      addDismissed(selected.map((i) => i.key));
      return NextResponse.json({ ok: true, searched: sonarrIds.length + radarrIds.length });
    }
    return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
  } catch (err) {
    return NextResponse.json({ error: 'Failed to process request', details: sanitizeError(err) }, { status: 500 });
  }
}
