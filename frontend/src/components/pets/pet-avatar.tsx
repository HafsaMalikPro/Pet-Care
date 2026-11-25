import { Bird, Cat, Dog, Fish, PawPrint, Rabbit, Turtle } from 'lucide-react';
import { cn } from '@/lib/utils';

const ICONS: Record<string, typeof Dog> = { DOG: Dog, CAT: Cat, BIRD: Bird, FISH: Fish, RABBIT: Rabbit, REPTILE: Turtle };

export function PetAvatar({ pet, className }: { pet: { name: string; photoUrl?: string | null; species?: { code: string } }; className?: string }) {
  const Icon = ICONS[pet.species?.code ?? ''] ?? PawPrint;
  return (
    <span className={cn('relative inline-flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-gradient-to-br from-[#f3f0ff] to-[#ddd6fe] text-primary', className)}>
      {pet.photoUrl ? <img src={pet.photoUrl} alt={`${pet.name}`} className="h-full w-full object-cover" /> : <Icon className="h-1/2 w-1/2" aria-hidden />}
    </span>
  );
}
