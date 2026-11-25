'use client';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Star } from 'lucide-react';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Input, Textarea } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { ErrorState, InlineAlert } from '@/components/ui/states';
import { Checkbox } from '@/components/ui/switch';
import { api, errorMessage } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { Appointment } from '@/types/clinic';

export default function ReviewPage() {
  const { appointmentId } = useParams<{ appointmentId: string }>();
  const router = useRouter();
  const a = useQuery({ queryKey: ['appointment', appointmentId], queryFn: () => api.get<Appointment>(`/appointments/${appointmentId}`) });
  const [rating, setRating] = useState(0);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [rateDoctor, setRateDoctor] = useState(true);
  const save = useMutation({ mutationFn: () => api.post(`/appointments/${appointmentId}/review`, { rating, title: title || undefined, body, rateDoctor }), meta: { silent: true }, onSuccess: () => { toast.success('Thank you! Your verified review is published.'); router.replace(`/appointments/${appointmentId}`); } });
  if (a.isLoading) return <CardSkeleton />;
  if (a.isError || !a.data) return <ErrorState error={a.error} />;
  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title={`Review ${a.data.clinic.name}`} description={`${a.data.service?.name ?? 'Visit'} with ${a.data.doctor.displayName} on ${fmtDate(a.data.startAt)}`} />
      <Card><CardContent className="space-y-4 pt-5">
        {save.error && <InlineAlert tone="danger">{errorMessage(save.error)}</InlineAlert>}
        <div><p className="mb-1.5 text-sm font-medium">Your rating</p><div className="flex gap-1" role="radiogroup" aria-label="Rating">{[1, 2, 3, 4, 5].map((n) => <button key={n} role="radio" aria-checked={rating === n} aria-label={`${n} star${n > 1 ? 's' : ''}`} onClick={() => setRating(n)} className="cursor-pointer"><Star className={cn('h-8 w-8', n <= rating ? 'fill-amber-400 text-amber-400' : 'text-muted-foreground/40')} /></button>)}</div></div>
        <Field label="Title (optional)" htmlFor="rv-t"><Input id="rv-t" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} /></Field>
        <Field label="Your experience" htmlFor="rv-b" hint="At least 10 characters. Please don’t include medical details you wouldn’t want public."><Textarea id="rv-b" rows={5} value={body} onChange={(e) => setBody(e.target.value)} maxLength={3000} /></Field>
        <label className="flex items-center gap-2 text-sm"><Checkbox checked={rateDoctor} onCheckedChange={(c) => setRateDoctor(c === true)} />Also count this rating for {a.data.doctor.displayName}</label>
        <Button onClick={() => save.mutate()} disabled={!rating || body.trim().length < 10} loading={save.isPending}>Publish review</Button>
      </CardContent></Card>
    </div>
  );
}
