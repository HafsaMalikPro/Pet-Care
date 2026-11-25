'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Textarea } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { ErrorState, InlineAlert } from '@/components/ui/states';
import { Switch } from '@/components/ui/switch';
import { api, errorMessage } from '@/lib/api';

interface Flag { key: string; description: string; enabled: boolean }
interface Setting { key: string; value: unknown }

function SettingEditor({ s }: { s: Setting }) {
  const qc = useQueryClient();
  const [text, setText] = useState(() => JSON.stringify(s.value, null, 2));
  const [err, setErr] = useState<string | null>(null);
  const save = useMutation({ mutationFn: (value: unknown) => api.put(`/admin/settings/${s.key}`, { value }), meta: { silent: true }, onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin', 'settings'] }); toast.success(`${s.key} saved`); }, onError: (e) => setErr(errorMessage(e)) });
  const submit = () => { try { setErr(null); save.mutate(JSON.parse(text)); } catch { setErr('Invalid JSON'); } };
  return <div className="space-y-1.5"><p className="font-mono text-sm font-medium">{s.key}</p><Textarea rows={Math.min(10, text.split('\n').length + 1)} className="font-mono text-xs" value={text} onChange={(e) => setText(e.target.value)} aria-label={s.key} />{err && <InlineAlert tone="danger">{err}</InlineAlert>}<Button size="sm" variant="outline" onClick={submit} loading={save.isPending}>Save</Button></div>;
}

export default function AdminSettings() {
  const qc = useQueryClient();
  const flags = useQuery({ queryKey: ['admin', 'flags'], queryFn: () => api.get<Flag[]>('/admin/feature-flags') });
  const settings = useQuery({ queryKey: ['admin', 'settings'], queryFn: () => api.get<Setting[]>('/admin/settings') });
  const toggle = useMutation({ mutationFn: (f: { key: string; enabled: boolean }) => api.put(`/admin/feature-flags/${f.key}`, { enabled: f.enabled }), onSuccess: (_d, f) => { qc.invalidateQueries({ queryKey: ['admin', 'flags'] }); toast.success(`${f.key} ${f.enabled ? 'enabled' : 'disabled'}`); } });
  return (
    <>
      <PageHeader title="Settings & feature flags" description="Changes take effect immediately and are recorded in the audit log." />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card><CardHeader><div><CardTitle>Feature flags</CardTitle><CardDescription>Features that also need a provider (AI, SMS) stay unavailable until it’s configured.</CardDescription></div></CardHeader><CardContent>
          {flags.isLoading ? <CardSkeleton /> : flags.isError ? <ErrorState error={flags.error} /> : <ul className="divide-y">{flags.data!.map((f) => <li key={f.key} className="flex items-center justify-between gap-3 py-2.5"><div><p className="font-mono text-sm">{f.key}</p><p className="text-xs text-muted-foreground">{f.description}</p></div><Switch checked={f.enabled} onCheckedChange={(enabled) => toggle.mutate({ key: f.key, enabled })} aria-label={f.key} /></li>)}</ul>}
        </CardContent></Card>
        <Card><CardHeader><div><CardTitle>Platform settings</CardTitle><CardDescription>Reference lists and configuration values (JSON).</CardDescription></div></CardHeader><CardContent className="space-y-5">
          {settings.isLoading ? <CardSkeleton /> : settings.isError ? <ErrorState error={settings.error} /> : settings.data!.map((s) => <SettingEditor key={s.key} s={s} />)}
        </CardContent></Card>
      </div>
    </>
  );
}
