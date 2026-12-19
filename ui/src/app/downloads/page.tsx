'use client';

import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Shield, ShieldAlert, ShieldCheck, Download, ArrowDownAZ, ArrowUp, ArrowDown, Percent, Loader2, XCircle } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { DownloadQueue } from '@/components/downloads/DownloadQueue';
import { FailedHistory } from '@/components/downloads/FailedHistory';
import { POLLING, STALE_TIME } from '@/lib/utils/polling';
import { cn } from '@/lib/utils';
import { fetchApi } from '@/lib/utils/fetchApi';
import type { DownloadItem } from '@/lib/types/common';
import type { VpnStatus } from '@/lib/types/common';
import { toast } from 'sonner';

type TabKey = 'active' | 'completed' | 'failed';
type SortMode = 'default' | 'name' | 'progress-asc' | 'progress-desc';

type ClientStatus = 'online' | 'offline' | 'disabled';

interface DownloadsResponse {
  items: DownloadItem[];
  clients: { torrent: ClientStatus; usenet: ClientStatus };
}

export default function DownloadsPage() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<TabKey>('active');
  const [sortMode, setSortMode] = useState<SortMode>('default');
  const [showCancelAll, setShowCancelAll] = useState(false);
  const [cancelAllFiles, setCancelAllFiles] = useState(true);
  const { isAdmin } = useAuth();

  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get('tab');
    if (t === 'failed' || t === 'completed' || t === 'active') setActiveTab(t);
  }, []);

  const { data: failedData } = useQuery<{ items: unknown[] }>({
    queryKey: ['failed-downloads'],
    queryFn: () => fetchApi<{ items: unknown[] }>('/api/downloads/failed'),
    refetchInterval: 30000,
  });
  const failedHistoryCount = failedData?.items?.length ?? 0;

  const { data: downloadsData, isLoading } = useQuery<DownloadsResponse>({
    queryKey: ['downloads'],
    queryFn: () => fetchApi<DownloadsResponse>('/api/downloads'),
    refetchInterval: POLLING.DOWNLOADS,
    staleTime: STALE_TIME.DOWNLOADS,
  });

  const downloads = downloadsData?.items ?? [];
  const clients = downloadsData?.clients;

  const { data: vpn } = useQuery<VpnStatus>({
    queryKey: ['vpn'],
    queryFn: () => fetchApi<VpnStatus>('/api/vpn'),
    refetchInterval: POLLING.VPN,
    staleTime: STALE_TIME.VPN,
  });

  const actionMutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: string }) =>
      fetchApi(`/api/downloads/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      }),
    onSuccess: (_data, { action }) => {
      queryClient.invalidateQueries({ queryKey: ['downloads'] });
      const labels: Record<string, string> = { pause: 'paused', resume: 'resumed', forceStart: 'force started' };
      toast.success(`Download ${labels[action] || action}`);
    },
    onError: (_err, { action }) => toast.error(`Failed to ${action} download`),
  });

  const deleteMutation = useMutation({
    mutationFn: ({ id, deleteFiles }: { id: string; deleteFiles: boolean }) =>
      fetchApi(`/api/downloads/${id}?deleteFiles=${deleteFiles}`, { method: 'DELETE' }),
    onSuccess: (_data, { deleteFiles }) => {
      queryClient.invalidateQueries({ queryKey: ['downloads'] });
      toast.success(deleteFiles ? 'Download and files removed' : 'Download removed');
    },
    onError: () => toast.error('Failed to remove download'),
  });

  const ACTIVE_STATUSES = ['downloading', 'paused', 'queued', 'extracting'];

  const cancelAllMutation = useMutation({
    mutationFn: async ({ ids, deleteFiles }: { ids: string[]; deleteFiles: boolean }) => {
      let failed = 0;
      for (const id of ids) {
        try {
          await fetchApi(`/api/downloads/${id}?deleteFiles=${deleteFiles}`, { method: 'DELETE' });
        } catch {
          failed += 1;
        }
      }
      return { total: ids.length, failed };
    },
    onSuccess: ({ total, failed }) => {
      queryClient.invalidateQueries({ queryKey: ['downloads'] });
      setShowCancelAll(false);
      if (failed === 0) toast.success(`Cancelled ${total} download${total === 1 ? '' : 's'}`);
      else toast.error(`Cancelled ${total - failed} of ${total}; ${failed} failed`);
    },
    onError: () => toast.error('Failed to cancel downloads'),
  });

  const blocklistMutation = useMutation({
    mutationFn: ({ item, searchAfter }: { item: DownloadItem; searchAfter: boolean }) =>
      fetchApi(`/api/downloads/queue/${item.arrQueueId}?searchAfter=${searchAfter}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          service: item.arrService,
          mediaId: item.arrMediaId,
          episodeId: item.arrEpisodeId,
        }),
      }),
    onSuccess: (_data, { searchAfter }) => {
      queryClient.invalidateQueries({ queryKey: ['downloads'] });
      toast.success(searchAfter ? 'Blocklisted — searching for replacement' : 'Blocklisted and removed');
    },
    onError: () => toast.error('Failed to blocklist item'),
  });

  const tabs: { key: TabKey; label: string; count: number }[] = [
    { key: 'active', label: 'Active', count: downloads.filter(d => ['downloading', 'paused', 'queued', 'extracting'].includes(d.status)).length },
    { key: 'completed', label: 'Completed', count: downloads.filter(d => ['completed', 'seeding'].includes(d.status)).length },
    { key: 'failed', label: 'Failed', count: downloads.filter(d => d.status === 'failed' || d.status === 'warning').length + failedHistoryCount },
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Download className="h-6 w-6" />
        <h1 className="text-2xl font-bold">Downloads</h1>
      </div>

      {/* VPN Banner */}
      {vpn?.status === 'connected' && (
        <div className="flex items-center gap-2 rounded-lg bg-success/10 px-4 py-3 text-success">
          <ShieldCheck className="h-5 w-5 shrink-0" />
          <p className="text-sm">
            VPN Connected — {vpn.ip}{vpn.country ? ` (${vpn.country})` : ''}
          </p>
        </div>
      )}
      {vpn?.status === 'connecting' && (
        <div className="flex items-center gap-2 rounded-lg bg-warning/10 px-4 py-3 text-warning">
          <Loader2 className="h-5 w-5 shrink-0 animate-spin" />
          <p className="text-sm font-medium">
            VPN Connecting — {vpn.statusMessage}
          </p>
        </div>
      )}
      {vpn?.status === 'error' && (
        <div className="flex items-center gap-2 rounded-lg bg-danger/10 px-4 py-3 text-danger">
          <ShieldAlert className="h-5 w-5 shrink-0" />
          <p className="text-sm font-medium">
            VPN Error — {vpn.statusMessage}
          </p>
        </div>
      )}
      {vpn && vpn.status === 'disconnected' && (
        <div className="flex items-center gap-2 rounded-lg bg-danger/10 px-4 py-3 text-danger">
          <ShieldAlert className="h-5 w-5 shrink-0" />
          <p className="text-sm font-medium">
            VPN Disconnected — downloads are paused for your protection.
          </p>
        </div>
      )}

      {clients && (() => {
        // Only complain about clients the user has actually enabled.
        const enabledOffline = [
          clients.torrent === 'offline' ? 'qBittorrent' : null,
          clients.usenet === 'offline' ? 'SABnzbd' : null,
        ].filter(Boolean);
        if (enabledOffline.length === 0) return null;
        return (
          <div className="flex items-center gap-2 rounded-lg border border-warning/30 bg-warning/10 px-4 py-3 text-sm text-warning">
            <Download className="h-4 w-4 shrink-0" />
            {enabledOffline.length === 2
              ? 'Both download clients are unreachable. qBittorrent and SABnzbd may be offline.'
              : `${enabledOffline[0]} is unreachable — check the System page.`}
          </div>
        );
      })()}

      {/* Tabs and sort */}
      <div className="flex items-center gap-2">
        <div className="flex flex-1 gap-1 rounded-lg bg-muted p-1">
          {tabs.map((tab) => (
            <button
              key={tab.key}
              onClick={() => setActiveTab(tab.key)}
              className={cn(
                'flex-1 rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
                activeTab === tab.key
                  ? 'bg-background text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {tab.label} ({tab.count})
            </button>
          ))}
        </div>
        <button
          onClick={() => setSortMode(prev => prev === 'name' ? 'default' : 'name')}
          title="Sort by name"
          className={cn(
            'rounded-md border p-2 transition-colors',
            sortMode === 'name'
              ? 'border-primary bg-primary/10 text-primary'
              : 'border-input text-muted-foreground hover:text-foreground hover:bg-muted'
          )}
        >
          <ArrowDownAZ className="h-4 w-4" />
        </button>
        <button
          onClick={() => setSortMode(prev => prev === 'progress-asc' ? 'progress-desc' : 'progress-asc')}
          title={sortMode === 'progress-asc' ? 'Sort by progress (highest first)' : 'Sort by progress (lowest first)'}
          className={cn(
            'flex items-center gap-0.5 rounded-md border p-2 transition-colors',
            sortMode === 'progress-asc' || sortMode === 'progress-desc'
              ? 'border-primary bg-primary/10 text-primary'
              : 'border-input text-muted-foreground hover:text-foreground hover:bg-muted'
          )}
        >
          <Percent className="h-4 w-4" />
          {sortMode === 'progress-desc' ? (
            <ArrowDown className="h-3 w-3" />
          ) : (
            <ArrowUp className="h-3 w-3" />
          )}
        </button>
      </div>

      {isAdmin && activeTab === 'active' && tabs[0].count > 0 && (
        <div className="rounded-lg border border-border bg-card p-3">
          {!showCancelAll ? (
            <button
              onClick={() => setShowCancelAll(true)}
              className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-danger"
            >
              <XCircle className="h-4 w-4" />
              Cancel all active downloads ({tabs[0].count})
            </button>
          ) : (
            <div className="flex items-center justify-between gap-3">
              <div className="space-y-1">
                <p className="text-sm font-medium">
                  Cancel all {tabs[0].count} active downloads?
                </p>
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={cancelAllFiles}
                    onChange={(e) => setCancelAllFiles(e.target.checked)}
                    className="rounded border-border"
                  />
                  Also delete the partly downloaded files
                </label>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => setShowCancelAll(false)}
                  disabled={cancelAllMutation.isPending}
                  className="rounded-md border border-border px-3 py-1.5 text-xs font-medium transition-colors hover:bg-muted"
                >
                  Keep downloading
                </button>
                <button
                  onClick={() =>
                    cancelAllMutation.mutate({
                      ids: downloads.filter((d) => ACTIVE_STATUSES.includes(d.status)).map((d) => d.id),
                      deleteFiles: cancelAllFiles,
                    })
                  }
                  disabled={cancelAllMutation.isPending}
                  className="rounded-md bg-danger px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-danger/80 disabled:opacity-60"
                >
                  {cancelAllMutation.isPending ? 'Cancelling…' : 'Cancel all'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      <DownloadQueue
        items={downloads}
        isLoading={isLoading}
        activeTab={activeTab}
        sortMode={sortMode}
        onPause={isAdmin ? (id) => actionMutation.mutate({ id, action: 'pause' }) : undefined}
        onResume={isAdmin ? (id) => actionMutation.mutate({ id, action: 'resume' }) : undefined}
        onForceStart={isAdmin ? (id) => actionMutation.mutate({ id, action: 'forceStart' }) : undefined}
        onDelete={isAdmin ? (id, deleteFiles) => deleteMutation.mutate({ id, deleteFiles }) : undefined}
        onBlocklist={isAdmin ? (item) => blocklistMutation.mutate({ item, searchAfter: false }) : undefined}
        onBlocklistAndSearch={isAdmin ? (item) => blocklistMutation.mutate({ item, searchAfter: true }) : undefined}
      />
      {activeTab === 'failed' && <FailedHistory isAdmin={isAdmin} />}
    </div>
  );
}
