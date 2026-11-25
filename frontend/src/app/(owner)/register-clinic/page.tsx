'use client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Input, Select, Textarea } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { InlineAlert } from '@/components/ui/states';
import { Checkbox } from '@/components/ui/switch';
import { ME_KEY, useSession } from '@/hooks/use-session';
import { api, errorMessage } from '@/lib/api';

const TIMEZONES = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : ['UTC'];

export default function RegisterClinicPage() {
  const { me } = useSession();
  const router = useRouter();
  const qc = useQueryClient();
  const [v, setV] = useState({ name: '', legalName: '', registrationNumber: '', country: '', email: me?.email ?? '', phone: '', website: '', description: '', licenseInfo: '', responsibleVetName: '', currency: 'USD' });
  const [b, setB] = useState({ name: 'Main branch', addressLine1: '', city: '', postalCode: '', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
  const [vet, setVet] = useState(true);
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((s) => ({ ...s, [k]: e.target.value }));
  const setBr = (k: keyof typeof b) => (e: { target: { value: string } }) => setB((s) => ({ ...s, [k]: e.target.value }));
  const reg = useMutation({
    mutationFn: () => api.post<{ id: string }>('/clinics', { ...v, website: v.website || undefined, registrationNumber: v.registrationNumber || undefined, iAmVeterinarian: vet, mainBranch: { ...b, country: v.country, postalCode: b.postalCode || undefined } }),
    meta: { silent: true },
    onSuccess: async (c) => { await qc.invalidateQueries({ queryKey: ME_KEY }); try { localStorage.setItem('pc_clinic', c.id); } catch { /* ignore */ } router.replace(`/clinic/settings?clinic=${c.id}&tab=verification`); },
  });
  if (me && !me.emailVerified) return <InlineAlert tone="warning" title="Verify your email first">Clinic registration requires a verified email address.</InlineAlert>;
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Register your clinic" description="Start on the Clinic Starter feature set. Your clinic appears publicly and accepts online bookings after PetCare verifies its registration." />
      <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); reg.mutate(); }}>
        {reg.error && <InlineAlert tone="danger">{errorMessage(reg.error)}</InlineAlert>}
        <Card><CardHeader><CardTitle>Clinic</CardTitle></CardHeader><CardContent className="grid gap-4 sm:grid-cols-2">
          <Field label="Clinic name" htmlFor="c-name" required><Input id="c-name" required value={v.name} onChange={set('name')} /></Field>
          <Field label="Legal business name" htmlFor="c-legal" required><Input id="c-legal" required value={v.legalName} onChange={set('legalName')} /></Field>
          <Field label="Registration number" htmlFor="c-reg"><Input id="c-reg" value={v.registrationNumber} onChange={set('registrationNumber')} /></Field>
          <Field label="Country (2-letter code)" htmlFor="c-country" required><Input id="c-country" required maxLength={2} value={v.country} onChange={(e) => setV((s) => ({ ...s, country: e.target.value.toUpperCase() }))} placeholder="GB" /></Field>
          <Field label="Contact email" htmlFor="c-email" required><Input id="c-email" type="email" required value={v.email} onChange={set('email')} /></Field>
          <Field label="Phone" htmlFor="c-phone" required><Input id="c-phone" required value={v.phone} onChange={set('phone')} /></Field>
          <Field label="Website" htmlFor="c-web"><Input id="c-web" type="url" value={v.website} onChange={set('website')} placeholder="https://" /></Field>
          <Field label="Currency" htmlFor="c-cur"><Select id="c-cur" value={v.currency} onChange={set('currency')}>{['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'NZD', 'INR', 'PKR', 'AED', 'SGD', 'ZAR', 'JPY', 'BRL', 'MXN'].map((c) => <option key={c}>{c}</option>)}</Select></Field>
          <Field label="Veterinary license information" htmlFor="c-lic"><Input id="c-lic" value={v.licenseInfo} onChange={set('licenseInfo')} /></Field>
          <Field label="Responsible veterinarian" htmlFor="c-vet"><Input id="c-vet" value={v.responsibleVetName} onChange={set('responsibleVetName')} /></Field>
          <Field label="Description" htmlFor="c-desc" className="sm:col-span-2"><Textarea id="c-desc" value={v.description} onChange={set('description')} /></Field>
        </CardContent></Card>
        <Card><CardHeader><CardTitle>Main branch</CardTitle></CardHeader><CardContent className="grid gap-4 sm:grid-cols-2">
          <Field label="Branch name" htmlFor="b-name" required><Input id="b-name" required value={b.name} onChange={setBr('name')} /></Field>
          <Field label="Street address" htmlFor="b-addr" required><Input id="b-addr" required value={b.addressLine1} onChange={setBr('addressLine1')} /></Field>
          <Field label="City" htmlFor="b-city" required><Input id="b-city" required value={b.city} onChange={setBr('city')} /></Field>
          <Field label="Postal code" htmlFor="b-post"><Input id="b-post" value={b.postalCode} onChange={setBr('postalCode')} /></Field>
          <Field label="Timezone" htmlFor="b-tz" className="sm:col-span-2" hint="Appointments are scheduled in the branch’s local time."><Select id="b-tz" value={b.timezone} onChange={setBr('timezone')}>{TIMEZONES.map((t) => <option key={t}>{t}</option>)}</Select></Field>
        </CardContent></Card>
        <label className="flex items-center gap-2 text-sm"><Checkbox checked={vet} onCheckedChange={(c) => setVet(c === true)} />I am also a veterinarian at this clinic (creates my doctor profile)</label>
        <div className="flex justify-end"><Button type="submit" size="lg" loading={reg.isPending}>Register clinic</Button></div>
      </form>
    </div>
  );
}
