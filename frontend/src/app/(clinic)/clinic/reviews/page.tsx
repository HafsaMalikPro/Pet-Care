'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Star } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Rating } from '@/components/clinics/clinic-bits';
import { QuickFormDialog } from '@/components/forms/quick-form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { StatusBadge } from '@/components/ui/status-badge';
import { Pagination } from '@/components/ui/table';
import { clinicKeys, useClinic } from '@/features/clinic/context';
import { api } from '@/lib/api';
import { fmtDate } from '@/lib/format';

interface R { id: string; rating: number; title: string | null; body: string; status: string; createdAt: string; author: string; isVerifiedAppointment: boolean; doctor: { displayName: string } | null; service: { name: string } | null; clinicResponse: string | null }

export default function ClinicReviewsPage() {
  const clinic = useClinic();
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [dialog, setDialog] = useState<{ kind: 'respond' | 'flag'; r: R } | null>(null);
  const q = useQuery({ queryKey: clinicKeys.sub(clinic.clinicId, 'reviews', page), queryFn: () => api.list<R>('/clinic/reviews', { clinic: true, query: { page, pageSize: 20 } }) });
  return (
    <>
      <PageHeader title="Reviews" description="Verified reviews from owners after completed appointments. You can respond publicly or ask PetCare to moderate; reviews can’t be deleted by clinics." />
      {q.isLoading ? <CardSkeleton rows={4} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data?.data.length ? <EmptyState icon={Star} title="No reviews yet" /> : (
        <div className="space-y-3">{q.data.data.map((r) => (
          <Card key={r.id}><CardContent className="space-y-2 pt-4 text-sm">
            <div className="flex flex-wrap items-center gap-2"><Rating value={r.rating} count={1} />{r.isVerifiedAppointment && <Badge tone="success">Verified appointment</Badge>}{r.status !== 'PUBLISHED' && <StatusBadge status={r.status} />}<span className="text-xs text-muted-foreground">{r.author} · {fmtDate(r.createdAt)}{r.doctor ? ` · ${r.doctor.displayName}` : ''}{r.service ? ` · ${r.service.name}` : ''}</span></div>
            {r.title && <p className="font-medium">{r.title}</p>}<p>{r.body}</p>
            {r.clinicResponse && <p className="rounded-md bg-muted p-2 text-xs"><span className="font-semibold">Your response: </span>{r.clinicResponse}</p>}
            <div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => setDialog({ kind: 'respond', r })}>{r.clinicResponse ? 'Edit response' : 'Respond'}</Button><Button size="sm" variant="ghost" onClick={() => setDialog({ kind: 'flag', r })}>Report to PetCare</Button></div>
          </CardContent></Card>
        ))}<Pagination meta={q.data.meta} onPage={setPage} /></div>
      )}
      <QuickFormDialog key={`${dialog?.kind}-${dialog?.r.id}`} open={!!dialog} onOpenChange={(o) => !o && setDialog(null)} title={dialog?.kind === 'flag' ? 'Report this review' : 'Public response'} description={dialog?.kind === 'flag' ? 'Explain why it breaks the review guidelines (e.g. not a real visit, abusive). A moderator decides.' : 'Shown under the review on your public profile.'}
        fields={[{ name: 'text', label: dialog?.kind === 'flag' ? 'Reason' : 'Response', type: 'textarea', required: true, defaultValue: dialog?.kind === 'respond' ? dialog.r.clinicResponse ?? '' : '' }]}
        onSubmit={async (v) => { await api.post(`/clinic/reviews/${dialog!.r.id}/${dialog!.kind === 'flag' ? 'flag' : 'respond'}`, { text: v.text }, { clinic: true }); qc.invalidateQueries({ queryKey: clinicKeys.sub(clinic.clinicId, 'reviews') }); toast.success(dialog!.kind === 'flag' ? 'Sent for moderation' : 'Response published'); }} />
    </>
  );
}
