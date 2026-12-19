'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { RotateCcw, X, XCircle, Tv, Film } from 'lucide-react';
import { fetchApi } from '@/lib/utils/fetchApi';
import { formatRelativeDate } from '@/lib/utils/formatters';
import { toast } from 'sonner';

export interface FailedItem {
  key: string;
  service: 'sonarr' | 'radarr';
  title: string;
  mediaTitle: string;
  date: string;
  reason: string;
  mediaId: number;
}

const pill = 'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors';

export function FailedHistory({ isAdmin }: { isAdmin: boolean }) {
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery<{ items: FailedItem[] }>({
    queryKey: ['failed-downloads'],
    queryFn: () => fetchApi<{ items: FailedItem[] }>('/api/downloads/failed'),
    refetchInterval: 30000,
  });
  const items = data?.items ?? [];

  const act = useMutation({
    mutationFn: (b: { action: 'retry' | 'dismiss' | 'dismissAll'; keys?: string[] }) =>
      fetchApi<{ searched?: number; dismissed?: number }>('/api/downloads/failed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(b),
      }),
    onSuccess: (r, b) => {
      queryClient.invalidateQueries({ queryKey: ['failed-downloads'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-history'] });
      if (b.action === 'retry') toast.success('Searching for a replacement release');
      else toast.success('Dismissed');
    },
    onError: () => toast.error('Action failed'),
  });

  if (isLoading || items.length === 0) {
    return isLoading ? null : (
      <div className="mt-4 text-sm text-muted-foreground">No failed downloads in history.</div>
    );
  }

  return (
    <div className="mt-4 space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium">Failed history ({items.length})</p>
        {isAdmin && (
          <button
            onClick={() => { if (confirm(`Dismiss all ${items.length} failed entries from this list?`)) act.mutate({ action: 'dismissAll' }); }}
            className={`${pill} border-border text-muted-foreground hover:bg-muted hover:text-foreground`}
          >
            <X className="h-3.5 w-3.5" /> Dismiss all
          </button>
        )}
      </div>
      {items.map((it) => (
        <div key={it.key} className="rounded-lg border border-danger/30 bg-card p-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                {it.service === 'sonarr' ? <Tv className="h-3.5 w-3.5 shrink-0 text-muted-foreground" /> : <Film className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
                <p className="truncate text-sm font-medium">{it.mediaTitle}</p>
                <span className="shrink-0 text-xs text-muted-foreground">{formatRelativeDate(it.date)}</span>
              </div>
              <p className="mt-1 break-all text-xs text-muted-foreground">{it.title}</p>
              <p className="mt-1 flex items-start gap-1.5 text-xs text-danger">
                <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{it.reason}</span>
              </p>
            </div>
            {isAdmin && (
              <div className="flex shrink-0 flex-wrap justify-end gap-2">
                <button
                  onClick={() => { if (confirm(`Search again for "${it.mediaTitle}"? This may start a new download.`)) act.mutate({ action: 'retry', keys: [it.key] }); }}
                  className={`${pill} border-primary/40 text-primary hover:bg-primary/20`}
                  title="Search for another release"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Retry
                </button>
                <button
                  onClick={() => act.mutate({ action: 'dismiss', keys: [it.key] })}
                  className={`${pill} border-danger/40 text-danger hover:bg-danger/20`}
                  title="Remove from this list"
                >
                  <X className="h-3.5 w-3.5" /> Dismiss
                </button>
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
