import { BadgeCheck, ShieldAlert, Star } from 'lucide-react';
import { Badge } from '@/components/ui/badge';

export function VerifiedBadge({ verified }: { verified: boolean }) {
  return verified
    ? <Badge tone="success" title="Identity and registration verified by PetCare"><BadgeCheck className="h-3 w-3" /> Verified clinic</Badge>
    : <Badge tone="warning" title="This clinic has not completed PetCare verification"><ShieldAlert className="h-3 w-3" /> Unverified listing</Badge>;
}

export function Rating({ value, count }: { value: number; count: number }) {
  if (!count) return <span className="text-xs text-muted-foreground">No reviews yet</span>;
  return <span className="inline-flex items-center gap-1 text-sm"><Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" /><span className="font-medium">{value.toFixed(1)}</span><span className="text-muted-foreground">({count})</span></span>;
}
