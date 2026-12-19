import type { RadarrMovie, RadarrCalendarItem, RadarrSystemStatus, RadarrLookupResult } from '@/lib/types/radarr';

const BASE_URL = process.env.RADARR_URL || 'http://radarr:7878';
const API_KEY = process.env.RADARR_API_KEY || '';

export async function radarrFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const url = `${BASE_URL}/api/v3${path}`;
  const res = await fetch(url, {
    ...init,
    headers: {
      'X-Api-Key': API_KEY,
      'Content-Type': 'application/json',
      ...init?.headers,
    },
    cache: 'no-store',
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Radarr API error: ${res.status} ${res.statusText} — ${body}`);
  }
  return res.json();
}

export async function getMovies(): Promise<RadarrMovie[]> {
  return radarrFetch<RadarrMovie[]>('/movie');
}

export async function getMovieById(id: number): Promise<RadarrMovie> {
  return radarrFetch<RadarrMovie>(`/movie/${id}`);
}

export async function deleteMovie(id: number, deleteFiles = false): Promise<void> {
  const url = `${BASE_URL}/api/v3/movie/${id}?deleteFiles=${deleteFiles}&addImportListExclusion=false`;
  const res = await fetch(url, {
    method: 'DELETE',
    headers: { 'X-Api-Key': API_KEY },
    cache: 'no-store',
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Radarr API error: ${res.status} ${res.statusText} — ${body}`);
  }
}

export async function addMovie(movie: Partial<RadarrMovie>): Promise<RadarrMovie> {
  return radarrFetch<RadarrMovie>('/movie', {
    method: 'POST',
    body: JSON.stringify(movie),
  });
}

export async function lookupMovie(term: string): Promise<RadarrLookupResult[]> {
  return radarrFetch<RadarrLookupResult[]>(`/movie/lookup?term=${encodeURIComponent(term)}`);
}

export async function getCalendar(start: string, end: string): Promise<RadarrCalendarItem[]> {
  return radarrFetch<RadarrCalendarItem[]>(`/calendar?start=${start}&end=${end}`);
}

export async function getQueue() {
  return radarrFetch<{ records: unknown[] }>('/queue?includeUnknownMovieItems=true');
}

export async function getSystemStatus(): Promise<RadarrSystemStatus> {
  return radarrFetch<RadarrSystemStatus>('/system/status');
}

export async function getHistory(page = 1, pageSize = 20) {
  return radarrFetch<{ records: unknown[] }>(`/history?page=${page}&pageSize=${pageSize}&sortKey=date&sortDirection=descending`);
}

export async function getLogs(page = 1, pageSize = 50) {
  return radarrFetch<{ records: unknown[] }>(`/log?page=${page}&pageSize=${pageSize}&sortKey=time&sortDirection=descending`);
}

// --- Configuration APIs ---

export async function getRootFolders(): Promise<{ id: number; path: string }[]> {
  return radarrFetch('/rootfolder');
}

export async function addRootFolder(path: string): Promise<{ id: number; path: string }> {
  return radarrFetch('/rootfolder', {
    method: 'POST',
    body: JSON.stringify({ path }),
  });
}

export async function getQualityProfiles(): Promise<{ id: number; name: string; upgradeAllowed: boolean; cutoff: number; items: unknown[] }[]> {
  return radarrFetch('/qualityprofile');
}

export async function updateQualityProfile(profile: Record<string, unknown>): Promise<void> {
  await radarrFetch(`/qualityprofile/${profile.id}`, {
    method: 'PUT',
    body: JSON.stringify(profile),
  });
}

export async function deleteRootFolder(id: number): Promise<void> {
  await radarrFetch(`/rootfolder/${id}`, { method: 'DELETE' });
}

export async function massUpdateMovies(movieIds: number[], rootFolderPath: string, qualityProfileId?: number): Promise<void> {
  const body: Record<string, unknown> = { movieIds };
  if (rootFolderPath) body.rootFolderPath = rootFolderPath;
  if (qualityProfileId !== undefined) body.qualityProfileId = qualityProfileId;
  await radarrFetch('/movie/editor', {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

export async function getDownloadClients(): Promise<{ id: number; name: string; implementation: string }[]> {
  return radarrFetch('/downloadclient');
}

export async function addDownloadClient(client: Record<string, unknown>): Promise<void> {
  await radarrFetch('/downloadclient', {
    method: 'POST',
    body: JSON.stringify(client),
  });
}

export async function getNaming(): Promise<Record<string, unknown>> {
  return radarrFetch('/config/naming');
}

export async function updateNaming(naming: Record<string, unknown>): Promise<void> {
  await radarrFetch('/config/naming', {
    method: 'PUT',
    body: JSON.stringify(naming),
  });
}

export async function deleteQueueItem(id: number, blocklist = true, removeFromClient = true): Promise<void> {
  const url = `${BASE_URL}/api/v3/queue/${id}?blocklist=${blocklist}&removeFromClient=${removeFromClient}`;
  const res = await fetch(url, {
    method: 'DELETE',
    headers: { 'X-Api-Key': API_KEY },
    cache: 'no-store',
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Radarr API error: ${res.status} ${res.statusText} — ${body}`);
  }
}

export async function runCommand(body: Record<string, unknown>): Promise<{ id: number }> {
  return radarrFetch('/command', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function getQueueDetails(movieId?: number): Promise<{ records: { movieId: number; title: string }[] }> {
  const params = movieId ? `?movieId=${movieId}&includeUnknownMovieItems=true` : '?includeUnknownMovieItems=true';
  return radarrFetch(`/queue${params}`);
}
