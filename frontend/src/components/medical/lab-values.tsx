import { Badge } from '@/components/ui/badge';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import type { LabValue } from '@/types/ops';

const TONE = { NORMAL: 'neutral', LOW: 'warning', HIGH: 'warning', ABNORMAL: 'warning', CRITICAL: 'danger' } as const;

/** Structured lab values with units, reference ranges and source. Flags are comparisons, not diagnoses. */
export function LabValuesTable({ values }: { values: LabValue[] }) {
  if (!values.length) return <p className="text-sm text-muted-foreground">No structured values; see the attached report.</p>;
  return (
    <>
      <Table>
        <THead><TR><TH>Test</TH><TH>Result</TH><TH>Reference range</TH><TH>Flag</TH></TR></THead>
        <TBody>{values.map((v) => (
          <TR key={v.id}><TD className="font-medium">{v.analyte}</TD><TD className={v.flag !== 'NORMAL' ? 'font-semibold' : ''}>{v.value} {v.unit}</TD>
            <TD className="text-muted-foreground">{v.referenceText ?? (v.referenceLow != null || v.referenceHigh != null ? `${v.referenceLow ?? '—'} – ${v.referenceHigh ?? '—'} ${v.unit ?? ''}` : '—')}{v.referenceSource ? <span className="block text-[11px]">Source: {v.referenceSource}</span> : null}</TD>
            <TD>{v.flag === 'NORMAL' ? <span className="text-xs text-muted-foreground">Within range</span> : <Badge tone={TONE[v.flag]}>{v.flag === 'LOW' ? 'Below range' : v.flag === 'HIGH' ? 'Above range' : v.flag.toLowerCase()}</Badge>}</TD></TR>
        ))}</TBody>
      </Table>
      <p className="mt-2 text-xs text-muted-foreground">A value outside the laboratory’s reference range is not a diagnosis on its own. Your veterinarian interprets results in the context of your pet’s health.</p>
    </>
  );
}
