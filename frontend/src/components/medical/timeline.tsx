'use client';
import { Activity, FileText, FlaskConical, HeartPulse, Paperclip, Pill, Scale, ShieldAlert, Stethoscope, Syringe, Scissors } from 'lucide-react';
import { openDocument } from '@/components/forms/file-upload';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/ui/states';
import { StatusBadge } from '@/components/ui/status-badge';
import { fmtDateTime } from '@/lib/format';
import type { TimelineEntry } from '@/types/domain';

const ICON: Record<string, typeof Pill> = { CONSULTATION: Stethoscope, VACCINATION: Syringe, DIAGNOSIS: HeartPulse, PRESCRIPTION: Pill, MEDICATION_CHANGE: Pill, LAB_ORDER: FlaskConical, LAB_RESULT: FlaskConical, TREATMENT: Activity, SURGERY: Scissors, ALLERGY: ShieldAlert, WEIGHT: Scale, DOCUMENT: FileText, RECORD: FileText };

/** Chronological medical timeline: source, author, clinic, verification and attachments on every entry (Part 5.4). */
export function Timeline({ entries, clinicView = false }: { entries: TimelineEntry[]; clinicView?: boolean }) {
  if (!entries.length) return <EmptyState title="No history yet" description="Vaccinations, records, prescriptions, lab results and weight entries will appear here." />;
  return (
    <ol className="relative space-y-4 border-l pl-6">
      {entries.map((e) => {
        const Icon = ICON[e.type] ?? FileText;
        const clinicVerified = e.source === 'CLINIC';
        return (
          <li key={`${e.type}-${e.id}`} className="relative">
            <span className={`absolute -left-[37px] top-1 flex h-7 w-7 items-center justify-center rounded-full border-2 border-background ${clinicVerified ? 'bg-primary text-white' : 'bg-secondary text-secondary-foreground'}`}><Icon className="h-3.5 w-3.5" /></span>
            <div className="rounded-lg border bg-surface p-3.5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <p className="text-sm font-medium">{e.title}</p>
                <div className="flex flex-wrap gap-1.5">
                  <Badge tone={clinicVerified ? 'primary' : 'neutral'}>{clinicVerified ? 'Clinic record' : e.source === 'OWNER' ? 'Owner-entered' : 'System'}</Badge>
                  {e.verificationStatus !== 'OWNER_REPORTED' && <StatusBadge status={e.verificationStatus} />}
                  {e.edited && <Badge tone="outline">Edited</Badge>}
                </div>
              </div>
              {e.detail && <p className="mt-1 text-sm text-muted-foreground">{e.detail}</p>}
              <p className="mt-2 text-xs text-muted-foreground">
                {fmtDateTime(e.occurredAt)}{e.author ? ` · ${e.author}` : ''}{e.clinic?.name ? ` · ${e.clinic.name}` : ''}
              </p>
              {e.attachments.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {e.attachments.map((a) => <button key={a.id} onClick={() => openDocument(a.id, { clinic: clinicView })} className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-1 text-xs hover:bg-secondary cursor-pointer"><Paperclip className="h-3 w-3" />{a.title}</button>)}
                </div>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
