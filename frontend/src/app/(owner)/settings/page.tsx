'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { toast } from 'sonner';
import { OwnerAccessTier } from '@/components/account/access-tier';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm';
import { Field } from '@/components/ui/field';
import { Input, Select } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { ErrorState, InlineAlert } from '@/components/ui/states';
import { Switch } from '@/components/ui/switch';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ME_KEY, useSession } from '@/hooks/use-session';
import { api, errorMessage } from '@/lib/api';
import { disablePush, enablePush, pushState, type PushState } from '@/lib/push';
import { fmtDateTime, fromNow } from '@/lib/format';
import { titleCase } from '@/lib/utils';
import type { Me } from '@/types/api';

const TIMEZONES = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : ['UTC'];

function Profile() {
  const { me } = useSession();
  if (!me) return <CardSkeleton />;
  return <ProfileForm key={me.id} me={me} />;
}

function ProfileForm({ me }: { me: Me }) {
  const qc = useQueryClient();
  const [v, setV] = useState({ firstName: me.profile.firstName, lastName: me.profile.lastName, phone: me.profile.phone ?? '', timezone: me.profile.timezone, unitSystem: me.profile.unitSystem as string });
  const save = useMutation({ mutationFn: () => api.patch('/auth/me', { ...v, phone: v.phone || undefined }), onSuccess: (data) => { qc.setQueryData(ME_KEY, data); toast.success('Profile saved'); } });
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((s) => ({ ...s, [k]: e.target.value }));
  return (
    <Card className="max-w-2xl">
      <CardHeader><div><CardTitle>Profile</CardTitle><CardDescription>{me.email}{me.emailVerified ? '' : ' (not verified)'}</CardDescription></div></CardHeader>
      <CardContent>
        <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <Field label="First name" htmlFor="fn"><Input id="fn" value={v.firstName} onChange={set('firstName')} /></Field>
          <Field label="Last name" htmlFor="ln"><Input id="ln" value={v.lastName} onChange={set('lastName')} /></Field>
          <Field label="Mobile phone" htmlFor="ph" hint="Used for SMS reminders if enabled."><Input id="ph" type="tel" value={v.phone} onChange={set('phone')} /></Field>
          <Field label="Units" htmlFor="un"><Select id="un" value={v.unitSystem} onChange={set('unitSystem')}><option value="METRIC">Metric (kg, cm)</option><option value="IMPERIAL">Imperial (lb, in)</option></Select></Field>
          <Field label="Timezone" htmlFor="tz" className="sm:col-span-2" hint="Reminders are scheduled in this timezone."><Select id="tz" value={v.timezone} onChange={set('timezone')}>{TIMEZONES.map((t) => <option key={t} value={t}>{t}</option>)}</Select></Field>
          <div className="sm:col-span-2"><Button type="submit" loading={save.isPending}>Save profile</Button></div>
        </form>
      </CardContent>
    </Card>
  );
}

interface Prefs { quietHoursStart: string | null; quietHoursEnd: string | null; channels: { push: boolean; sms: boolean }; preferences: { category: string; inApp: boolean; email: boolean; push: boolean; sms: boolean; leadTimeMinutes: number | null }[] }
const PUSH_TEXT: Record<PushState, string> = {
  unsupported: 'This browser does not support push notifications.',
  unavailable: 'Browser push is not enabled on this PetCare deployment.',
  denied: 'Notifications are blocked for PetCare in your browser settings. Allow them there, then try again.',
  enabled: 'This device receives PetCare notifications for the categories switched on below.',
  disabled: 'Get reminders and updates on this device even when PetCare is closed.',
};

function DevicePush() {
  const qc = useQueryClient();
  const state = useQuery({ queryKey: ['push-state'], queryFn: pushState, retry: false });
  const toggle = useMutation({
    mutationFn: (on: boolean) => (on ? enablePush() : disablePush()),
    onSuccess: (s) => { qc.setQueryData(['push-state'], s); if (s === 'enabled') toast.success('Notifications enabled on this device'); else if (s === 'denied') toast.error('Notifications are blocked in your browser settings'); },
  });
  if (state.isLoading) return <CardSkeleton rows={2} />;
  if (state.isError) return <ErrorState error={state.error} onRetry={() => state.refetch()} />;
  const s = state.data ?? 'unsupported';
  return (
    <Card data-testid="device-push">
      <CardHeader><div><CardTitle>Notifications on this device</CardTitle><CardDescription>{PUSH_TEXT[s]}</CardDescription></div></CardHeader>
      {(s === 'enabled' || s === 'disabled') && (
        <CardContent>
          <Button variant={s === 'enabled' ? 'outline' : 'default'} onClick={() => toggle.mutate(s !== 'enabled')} loading={toggle.isPending}>{s === 'enabled' ? 'Turn off on this device' : 'Turn on for this device'}</Button>
        </CardContent>
      )}
    </Card>
  );
}

function NotificationPrefs() {
  const q = useQuery({ queryKey: ['notification-preferences'], queryFn: () => api.get<Prefs>('/notification-preferences') });
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <CardSkeleton rows={6} />;
  return <div className="space-y-6"><DevicePush /><PrefsForm initial={q.data} /></div>;
}

function PrefsForm({ initial }: { initial: Prefs }) {
  const [state, setState] = useState<Prefs>(initial);
  const save = useMutation({ mutationFn: () => api.put<Prefs>('/notification-preferences', { preferences: state.preferences, quietHoursStart: state.quietHoursStart || null, quietHoursEnd: state.quietHoursEnd || null }), onSuccess: (d) => { setState(d); toast.success('Preferences saved'); } });
  const upd = (cat: string, k: 'inApp' | 'email' | 'push' | 'sms', val: boolean) => setState({ ...state, preferences: state.preferences.map((p) => (p.category === cat ? { ...p, [k]: val } : p)) });
  return (
    <Card>
      <CardHeader><div><CardTitle>Notification preferences</CardTitle><CardDescription>Choose how you hear about each kind of update.</CardDescription></div></CardHeader>
      <CardContent className="space-y-5">
        <Table>
          <THead><TR><TH>Category</TH><TH>In-app</TH><TH>Email</TH><TH>Browser push{!state.channels.push && ' *'}</TH><TH>SMS{!state.channels.sms && ' *'}</TH></TR></THead>
          <TBody>{state.preferences.map((p) => (
            <TR key={p.category}><TD className="font-medium">{titleCase(p.category)}</TD>
              {(['inApp', 'email', 'push', 'sms'] as const).map((k) => <TD key={k}><Switch checked={p[k]} disabled={(k === 'push' && !state.channels.push) || (k === 'sms' && !state.channels.sms)} onCheckedChange={(c) => upd(p.category, k, c)} aria-label={`${titleCase(p.category)} ${k}`} /></TD>)}
            </TR>
          ))}</TBody>
        </Table>
        {(!state.channels.push || !state.channels.sms) && <p className="text-xs text-muted-foreground">* {!state.channels.sms ? 'SMS needs a mobile number in your profile and an SMS provider. ' : ''}{!state.channels.push ? 'Browser push is not configured on this platform.' : ''}</p>}
        <div className="grid max-w-md gap-3 sm:grid-cols-2">
          <Field label="Quiet hours start" htmlFor="qs"><Input id="qs" type="time" value={state.quietHoursStart ?? ''} onChange={(e) => setState({ ...state, quietHoursStart: e.target.value })} /></Field>
          <Field label="Quiet hours end" htmlFor="qe"><Input id="qe" type="time" value={state.quietHoursEnd ?? ''} onChange={(e) => setState({ ...state, quietHoursEnd: e.target.value })} /></Field>
        </div>
        <p className="text-xs text-muted-foreground">During quiet hours, email, push and SMS reminders wait until the end of the quiet period. Urgent changes such as cancellations are still sent.</p>
        <Button onClick={() => save.mutate()} loading={save.isPending}>Save preferences</Button>
      </CardContent>
    </Card>
  );
}

function Security() {
  const { me } = useSession();
  const qc = useQueryClient();
  const router = useRouter();
  const sessions = useQuery({ queryKey: ['sessions'], queryFn: () => api.get<{ id: string; userAgent: string | null; ipAddress: string | null; lastSeenAt: string; current: boolean }[]>('/auth/sessions') });
  const history = useQuery({ queryKey: ['login-history'], queryFn: () => api.get<{ id: string; success: boolean; method: string; reason: string | null; ipAddress: string | null; createdAt: string }[]>('/auth/login-history') });
  const [pw, setPw] = useState({ currentPassword: '', newPassword: '' });
  const change = useMutation({ mutationFn: () => api.post<{ otherSessionsRevoked: number }>('/auth/change-password', pw), onSuccess: (r) => { setPw({ currentPassword: '', newPassword: '' }); toast.success(`Password changed. ${r.otherSessionsRevoked} other session(s) signed out.`); qc.invalidateQueries({ queryKey: ['sessions'] }); } });
  const revoke = useMutation({ mutationFn: (id: string) => api.delete(`/auth/sessions/${id}`), onSuccess: () => qc.invalidateQueries({ queryKey: ['sessions'] }) });
  const [mfa, setMfa] = useState<{ secret: string; otpauthUrl: string } | null>(null);
  const [code, setCode] = useState('');
  const setup = useMutation({ mutationFn: () => api.post<{ secret: string; otpauthUrl: string }>('/auth/mfa/setup'), onSuccess: setMfa });
  const enable = useMutation({ mutationFn: () => api.post('/auth/mfa/enable', { code }), onSuccess: () => { setMfa(null); setCode(''); qc.invalidateQueries({ queryKey: ME_KEY }); toast.success('Two-factor authentication enabled'); } });
  const disable = useMutation({ mutationFn: () => api.post('/auth/mfa/disable', { code }), onSuccess: () => { setCode(''); qc.invalidateQueries({ queryKey: ME_KEY }); toast.success('Two-factor authentication disabled'); } });
  const [del, setDel] = useState(false);
  const [delPw, setDelPw] = useState('');
  const remove = useMutation({ mutationFn: () => api.post('/auth/delete-account', { password: delPw || undefined, confirm: 'DELETE' }), meta: { silent: true }, onSuccess: () => { qc.clear(); router.replace('/'); } });
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {me?.hasPassword && (
        <Card><CardHeader><CardTitle>Change password</CardTitle></CardHeader><CardContent>
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); change.mutate(); }}>
            <Field label="Current password" htmlFor="cp"><Input id="cp" type="password" autoComplete="current-password" value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} /></Field>
            <Field label="New password" htmlFor="np" hint="At least 10 characters with upper-case, lower-case and a number."><Input id="np" type="password" autoComplete="new-password" value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} /></Field>
            <Button type="submit" loading={change.isPending} disabled={!pw.currentPassword || !pw.newPassword}>Update password</Button>
          </form>
        </CardContent></Card>
      )}
      <Card><CardHeader><div><CardTitle>Two-factor authentication</CardTitle><CardDescription>Optional extra protection with an authenticator app.</CardDescription></div>{me?.mfaEnabled && <Badge tone="success">On</Badge>}</CardHeader><CardContent className="space-y-3">
        {me?.mfaEnabled ? (
          <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); disable.mutate(); }}><Field label="Code from your app" htmlFor="mfa-off"><Input id="mfa-off" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} className="w-36" /></Field><Button variant="outline" type="submit" loading={disable.isPending}>Turn off</Button></form>
        ) : mfa ? (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); enable.mutate(); }}>
            <p className="text-sm">Add this key to your authenticator app (or open the link on your phone), then enter the 6-digit code.</p>
            <code className="block break-all rounded-md bg-muted p-2 text-xs">{mfa.secret}</code>
            <a href={mfa.otpauthUrl} className="text-xs text-primary underline">Open in authenticator app</a>
            <div className="flex items-end gap-2"><Field label="Code" htmlFor="mfa-on"><Input id="mfa-on" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} className="w-36" /></Field><Button type="submit" loading={enable.isPending}>Verify & enable</Button></div>
          </form>
        ) : <Button variant="outline" onClick={() => setup.mutate()} loading={setup.isPending}>Set up two-factor authentication</Button>}
      </CardContent></Card>
      <Card><CardHeader><CardTitle>Active sessions</CardTitle></CardHeader><CardContent>
        <ul className="divide-y text-sm">{sessions.data?.map((s) => (
          <li key={s.id} className="flex items-center justify-between gap-3 py-2.5"><div className="min-w-0"><p className="truncate">{s.userAgent?.slice(0, 80) ?? 'Unknown device'}</p><p className="text-xs text-muted-foreground">{s.ipAddress ?? '—'} · active {fromNow(s.lastSeenAt)}</p></div>{s.current ? <Badge tone="primary">This device</Badge> : <Button size="sm" variant="outline" onClick={() => revoke.mutate(s.id)}>Sign out</Button>}</li>
        ))}</ul>
      </CardContent></Card>
      <Card><CardHeader><CardTitle>Login history</CardTitle></CardHeader><CardContent>
        <ul className="max-h-72 divide-y overflow-y-auto text-sm">{history.data?.map((h) => (
          <li key={h.id} className="flex items-center justify-between gap-3 py-2"><span>{fmtDateTime(h.createdAt)} · {h.method}{h.ipAddress ? ` · ${h.ipAddress}` : ''}</span><Badge tone={h.success ? 'success' : 'danger'}>{h.success ? 'Success' : titleCase(h.reason ?? 'failed')}</Badge></li>
        ))}</ul>
      </CardContent></Card>
      <Card className="border-danger/30 lg:col-span-2"><CardHeader><div><CardTitle>Delete account</CardTitle><CardDescription>Your personal data is removed and your pets are archived. Clinic records required by law are retained by the clinic. Export your data first from Reports & passport.</CardDescription></div></CardHeader><CardContent><Button variant="danger" onClick={() => setDel(true)}>Delete my account</Button></CardContent></Card>
      <ConfirmDialog open={del} onOpenChange={setDel} title="Delete your account?" description="This can’t be undone." confirmLabel="Delete account" tone="danger" loading={remove.isPending} onConfirm={() => remove.mutate()}>
        {remove.error && <InlineAlert tone="danger" className="mb-3">{errorMessage(remove.error)}</InlineAlert>}
        {me?.hasPassword && <Field label="Confirm with your password" htmlFor="del-pw"><Input id="del-pw" type="password" value={delPw} onChange={(e) => setDelPw(e.target.value)} /></Field>}
      </ConfirmDialog>
    </div>
  );
}

function SettingsInner() {
  const tab = useSearchParams().get('tab') ?? 'profile';
  return (
    <>
      <PageHeader title="Settings" />
      <Tabs defaultValue={tab}>
        <TabsList><TabsTrigger value="profile">Profile</TabsTrigger><TabsTrigger value="notifications">Notifications</TabsTrigger><TabsTrigger value="security">Security</TabsTrigger><TabsTrigger value="plan">Access tier</TabsTrigger></TabsList>
        <TabsContent value="profile"><Profile /></TabsContent>
        <TabsContent value="notifications"><NotificationPrefs /></TabsContent>
        <TabsContent value="security"><Security /></TabsContent>
        <TabsContent value="plan"><OwnerAccessTier /></TabsContent>
      </Tabs>
    </>
  );
}
export default function SettingsPage() {
  return <Suspense><SettingsInner /></Suspense>;
}
