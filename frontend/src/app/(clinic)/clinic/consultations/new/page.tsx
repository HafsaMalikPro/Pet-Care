'use client';
import { useMutation } from '@tanstack/react-query';
import { Stethoscope } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef } from 'react';
import { CardSkeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { api } from '@/lib/api';

function Start() {
  const router = useRouter();
  const appointmentId = useSearchParams().get('appointment');
  const started = useRef(false);
  const start = useMutation({ mutationFn: () => api.post<{ id: string }>('/clinic/consultations', { appointmentId }, { clinic: true }), meta: { silent: true }, onSuccess: (c) => router.replace(`/clinic/consultations/${c.id}`) });
  useEffect(() => { if (appointmentId && !started.current) { started.current = true; start.mutate(); } }, [appointmentId, start]);
  // Consultations start from an appointment (or a walk-in booking); without one there is nothing to start.
  if (!appointmentId) return <EmptyState icon={Stethoscope} title="Start a consultation from an appointment" description="Open a checked-in appointment and choose “Start consultation”. For a walk-in, book the patient first from Appointments." action={<Button asChild><Link href="/clinic/appointments">Go to appointments</Link></Button>} />;
  if (start.isError) return <ErrorState error={start.error} onRetry={() => start.mutate()} />;
  return <CardSkeleton rows={4} />;
}
export default function NewConsultationPage() {
  return <Suspense><Start /></Suspense>;
}
