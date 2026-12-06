'use client';
import { AlertTriangle, Info } from 'lucide-react';
import { Textarea } from '@/components/ui/input';
import { cn } from '@/lib/utils';

export interface InteractionWarning {
  interactionId: string; severity: 'CONTRAINDICATED' | 'MAJOR' | 'MODERATE' | 'MINOR'; blocking: boolean;
  substances: [string, string]; between: { a: string; b: string; withExisting: boolean };
  summary: string; management: string | null; citation: string;
  source: { name: string; version: string; licenceReference: string };
  reviewedBy: { name: string | null; credentials: string | null; reviewedAt: string | null };
}
export interface InteractionCheck { checkedAt: string; dataLoaded: boolean; warnings: InteractionWarning[]; disclaimer: string }
const LABEL = { CONTRAINDICATED: 'Contraindicated', MAJOR: 'Major', MODERATE: 'Moderate', MINOR: 'Minor' } as const;

/**
 * Interaction warnings from licensed, veterinarian-reviewed data. Contraindicated and major warnings need the
 * prescriber's reason before the prescription can be issued; the server enforces the same rule.
 */
export function InteractionWarnings({ check, reason, onReason }: { check: InteractionCheck; reason: string; onReason: (v: string) => void }) {
  const blocking = check.warnings.some((w) => w.blocking);
  return (
    <section aria-label="Drug interaction warnings" className="space-y-2" data-testid="interaction-warnings">
      {check.warnings.map((w) => (
        <div key={w.interactionId} data-testid="interaction-warning" data-severity={w.severity} className={cn('rounded-md border p-3 text-sm', w.blocking ? 'border-danger/50 bg-danger-soft' : 'bg-muted/40')}>
          <p className="flex items-center gap-2 font-medium">{w.blocking ? <AlertTriangle className="h-4 w-4 text-danger" /> : <Info className="h-4 w-4" />}{LABEL[w.severity]}: {w.between.a} + {w.between.b}{w.between.withExisting ? ' (current medication)' : ''}</p>
          <p className="mt-1">{w.summary}</p>
          {w.management && <p className="mt-1"><span className="font-medium">Management: </span>{w.management}</p>}
          <p className="mt-1 text-xs text-muted-foreground">Source: {w.source.name} {w.source.version} · {w.citation} · Reviewed by {w.reviewedBy.name ?? 'unknown'}{w.reviewedBy.credentials ? `, ${w.reviewedBy.credentials}` : ''}</p>
        </div>
      ))}
      <p className="text-xs text-muted-foreground">{check.disclaimer}</p>
      {blocking && (
        <label className="block text-sm font-medium">Reason for prescribing despite the warnings (recorded on the prescription)
          <Textarea rows={2} value={reason} onChange={(e) => onReason(e.target.value)} aria-label="Reason for overriding interaction warnings" minLength={10} maxLength={2000} required />
        </label>
      )}
    </section>
  );
}
