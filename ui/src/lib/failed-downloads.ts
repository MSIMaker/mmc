import { readFileSync, writeFileSync, mkdirSync, renameSync } from 'fs';
import { dirname } from 'path';
import { sonarrFetch } from '@/lib/api/sonarr';
import { radarrFetch } from '@/lib/api/radarr';

const CONFIG_DIR = (() => {
  if (process.env.CONFIG_ROOT) return process.env.CONFIG_ROOT;
  const hostProjectDir = process.env.HOST_PROJECT_DIR || '';
  const homeMatch = hostProjectDir.match(/^(\/home\/[^/]+)/);
  const home = homeMatch ? homeMatch[1] : process.env.HOME || '/root';
  return `${home}/.mmc/config`;
})();
const DISMISSED_FILE = `${CONFIG_DIR}/dismissed-failures.json`;

export interface FailedItem {
  key: string;            // s-<historyId> | r-<historyId>
  service: 'sonarr' | 'radarr';
  title: string;          // release name
  mediaTitle: string;     // Series SxxExx / Movie (year)
  date: string;
  reason: string;
  mediaId: number;        // episodeId (sonarr) | movieId (radarr)
}

export function readDismissed(): string[] {
  try {
    const v = JSON.parse(readFileSync(DISMISSED_FILE, 'utf-8'));
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function addDismissed(keys: string[]): void {
  const set = new Set(readDismissed());
  keys.forEach((k) => set.add(k));
  mkdirSync(dirname(DISMISSED_FILE), { recursive: true });
  const tmp = `${DISMISSED_FILE}.tmp`;
  writeFileSync(tmp, JSON.stringify([...set], null, 2));
  renameSync(tmp, DISMISSED_FILE);
}

type Rec = Record<string, unknown>;

function reasonOf(r: Rec): string {
  const d = (r.data as Rec) || {};
  return (d.message as string) || 'Download failed (no reason recorded)';
}

export async function getFailedItems(includeDismissed = false): Promise<FailedItem[]> {
  const dismissed = new Set(includeDismissed ? [] : readDismissed());
  const items: FailedItem[] = [];

  try {
    const s = await sonarrFetch<{ records: Rec[] }>(
      '/history?page=1&pageSize=100&sortKey=date&sortDirection=descending&eventType=4&includeEpisode=true&includeSeries=true');
    for (const r of s.records || []) {
      const key = `s-${r.id}`;
      if (dismissed.has(key)) continue;
      const ep = (r.episode as Rec) || {};
      const series = (r.series as Rec) || {};
      const sn = ep.seasonNumber as number | undefined;
      const en = ep.episodeNumber as number | undefined;
      const code = sn !== undefined && en !== undefined ? ` S${String(sn).padStart(2, '0')}E${String(en).padStart(2, '0')}` : '';
      items.push({
        key, service: 'sonarr', title: r.sourceTitle as string,
        mediaTitle: `${(series.title as string) || 'Series'}${code}`,
        date: r.date as string, reason: reasonOf(r), mediaId: r.episodeId as number,
      });
    }
  } catch { /* Sonarr unavailable */ }

  try {
    const m = await radarrFetch<{ records: Rec[] }>(
      '/history?page=1&pageSize=100&sortKey=date&sortDirection=descending&eventType=4');
    const movieIds = [...new Set((m.records || []).map((r) => r.movieId as number))];
    const names: Record<number, string> = {};
    try {
      const all = await radarrFetch<Rec[]>('/movie');
      for (const mv of all) if (movieIds.includes(mv.id as number)) names[mv.id as number] = `${mv.title}${mv.year ? ` (${mv.year})` : ''}`;
    } catch { /* names optional */ }
    for (const r of m.records || []) {
      const key = `r-${r.id}`;
      if (dismissed.has(key)) continue;
      items.push({
        key, service: 'radarr', title: r.sourceTitle as string,
        mediaTitle: names[r.movieId as number] || 'Movie',
        date: r.date as string, reason: reasonOf(r), mediaId: r.movieId as number,
      });
    }
  } catch { /* Radarr unavailable */ }

  // Skip entries someone marked failed by hand (clean-ups), they are not real failures
  const real = items.filter((i) => !i.reason.startsWith('Manually marked as failed'));
  real.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  return real;
}
