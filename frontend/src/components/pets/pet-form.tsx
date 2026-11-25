'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Input, Select, Textarea } from '@/components/ui/input';
import { InlineAlert } from '@/components/ui/states';
import { petKeys, useBreeds, useSpecies } from '@/features/pets/hooks';
import { useSession } from '@/hooks/use-session';
import { api, errorMessage } from '@/lib/api';
import { fromKg, toKg } from '@/lib/format';
import type { PetDetail } from '@/types/domain';

const optNum = z.string().optional().refine((v) => !v || (Number(v) > 0 && Number(v) <= 2000), 'Enter a positive number');
const num = (v?: string) => (v ? Number(v) : undefined);
const schema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(60),
  speciesCode: z.string().min(1, 'Choose a species'),
  breedId: z.string().optional(),
  breedText: z.string().max(80).optional(),
  gender: z.enum(['MALE', 'FEMALE', 'UNKNOWN']),
  ageMode: z.enum(['dob', 'estimate']),
  dateOfBirth: z.string().optional(),
  estimatedAgeYears: optNum,
  weight: optNum,
  heightCm: optNum,
  color: z.string().max(60).optional(),
  adoptionDate: z.string().optional(),
  neuterStatus: z.enum(['NEUTERED', 'INTACT', 'UNKNOWN']),
  microchipNumber: z.string().max(40).optional(),
  previousVeterinarian: z.string().max(160).optional(),
  specialCareInstructions: z.string().max(2000).optional(),
  foodPreferences: z.string().max(1000).optional(),
  dietaryRestrictions: z.string().max(1000).optional(),
}).refine((v) => !v.dateOfBirth || new Date(v.dateOfBirth) <= new Date(), { path: ['dateOfBirth'], message: 'Date of birth cannot be in the future' });
type Values = z.infer<typeof schema>;

export function PetForm({ pet }: { pet?: PetDetail }) {
  const router = useRouter();
  const qc = useQueryClient();
  const { me } = useSession();
  const units = me?.profile.unitSystem ?? 'METRIC';
  const species = useSpecies();
  const { register, handleSubmit, control, setValue, reset, formState: { errors, isDirty } } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { gender: 'UNKNOWN', neuterStatus: 'UNKNOWN', ageMode: 'dob', speciesCode: '' },
  });
  useEffect(() => {
    if (pet) reset({
      name: pet.name, speciesCode: pet.species.code, breedId: pet.breedId ?? '', breedText: pet.breedText ?? '', gender: pet.gender,
      ageMode: pet.dateOfBirth || pet.estimatedAgeMonths == null ? 'dob' : 'estimate', dateOfBirth: pet.dateOfBirth?.slice(0, 10) ?? '',
      estimatedAgeYears: pet.estimatedAgeMonths != null ? String(Math.round((pet.estimatedAgeMonths / 12) * 10) / 10) : '',
      weight: pet.weightKg != null ? String(Math.round(fromKg(pet.weightKg, units) * 100) / 100) : '', heightCm: pet.heightCm != null ? String(pet.heightCm) : '', color: pet.color ?? '',
      adoptionDate: pet.adoptionDate?.slice(0, 10) ?? '', neuterStatus: pet.neuterStatus, microchipNumber: pet.identifiers.find((i) => i.type === 'MICROCHIP')?.value ?? '',
      previousVeterinarian: pet.previousVeterinarian ?? '', specialCareInstructions: pet.specialCareInstructions ?? '', foodPreferences: pet.foodPreferences ?? '', dietaryRestrictions: pet.dietaryRestrictions ?? '',
    });
  }, [pet, reset, units]);
  const [speciesCode, ageMode, breedId] = useWatch({ control, name: ['speciesCode', 'ageMode', 'breedId'] });
  const breeds = useBreeds(speciesCode || undefined);

  const save = useMutation({
    mutationFn: (v: Values) => {
      const body = {
        name: v.name, speciesCode: v.speciesCode, breedId: v.breedId || undefined, breedText: v.breedId ? undefined : v.breedText || undefined, gender: v.gender,
        dateOfBirth: v.ageMode === 'dob' ? v.dateOfBirth || undefined : undefined,
        estimatedAgeMonths: v.ageMode === 'estimate' && v.estimatedAgeYears ? Math.round(Number(v.estimatedAgeYears) * 12) : undefined,
        weightKg: v.weight ? Math.round(toKg(Number(v.weight), units) * 1000) / 1000 : undefined, heightCm: num(v.heightCm), color: v.color || undefined,
        adoptionDate: v.adoptionDate || undefined, neuterStatus: v.neuterStatus, microchipNumber: v.microchipNumber ?? undefined,
        previousVeterinarian: v.previousVeterinarian || undefined, specialCareInstructions: v.specialCareInstructions || undefined,
        foodPreferences: v.foodPreferences || undefined, dietaryRestrictions: v.dietaryRestrictions || undefined,
      };
      return pet ? api.patch<PetDetail>(`/pets/${pet.id}`, body) : api.post<PetDetail>('/pets', body);
    },
    meta: { silent: true },
    onSuccess: (p) => {
      qc.invalidateQueries({ queryKey: petKeys.all });
      toast.success(pet ? 'Profile saved' : `${p.name} added`);
      router.push(`/pets/${p.id}`);
    },
  });

  return (
    <form onSubmit={handleSubmit((v) => save.mutate(v))} className="space-y-5" noValidate>
      {save.error && <InlineAlert tone="danger">{errorMessage(save.error)}</InlineAlert>}
      <Card>
        <CardHeader><CardTitle>Basics</CardTitle></CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" htmlFor="name" required error={errors.name?.message}><Input id="name" {...register('name')} /></Field>
          <Field label="Species" htmlFor="speciesCode" required error={errors.speciesCode?.message}>
            <Select id="speciesCode" {...register('speciesCode', { onChange: () => setValue('breedId', '') })}>
              <option value="">Select…</option>
              {species.data?.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
            </Select>
          </Field>
          <Field label="Breed" htmlFor="breedId" hint="Not listed? Choose “Other” and type it.">
            <Select id="breedId" disabled={!speciesCode} {...register('breedId')}>
              <option value="">{speciesCode ? 'Other / not listed' : 'Choose a species first'}</option>
              {breeds.data?.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </Select>
          </Field>
          {!breedId && <Field label="Breed (free text)" htmlFor="breedText"><Input id="breedText" {...register('breedText')} placeholder="e.g. Cockapoo" /></Field>}
          <Field label="Sex" htmlFor="gender"><Select id="gender" {...register('gender')}><option value="UNKNOWN">Unknown</option><option value="MALE">Male</option><option value="FEMALE">Female</option></Select></Field>
          <Field label="Neutering status" htmlFor="neuterStatus"><Select id="neuterStatus" {...register('neuterStatus')}><option value="UNKNOWN">Unknown</option><option value="NEUTERED">Neutered / spayed</option><option value="INTACT">Intact</option></Select></Field>
          <div className="space-y-1.5 sm:col-span-2">
            <span className="text-sm font-medium">Age</span>
            <div className="flex gap-4 text-sm">
              <label className="flex items-center gap-2"><input type="radio" value="dob" {...register('ageMode')} /> I know the date of birth</label>
              <label className="flex items-center gap-2"><input type="radio" value="estimate" {...register('ageMode')} /> Estimate age</label>
            </div>
          </div>
          {ageMode === 'dob'
            ? <Field label="Date of birth" htmlFor="dateOfBirth" error={errors.dateOfBirth?.message}><Input id="dateOfBirth" type="date" max={new Date().toISOString().slice(0, 10)} {...register('dateOfBirth')} /></Field>
            : <Field label="Estimated age (years)" htmlFor="estimatedAgeYears"><Input id="estimatedAgeYears" type="number" step="0.5" min="0" {...register('estimatedAgeYears')} /></Field>}
          <Field label="Adoption date" htmlFor="adoptionDate"><Input id="adoptionDate" type="date" {...register('adoptionDate')} /></Field>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Body & identification</CardTitle></CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-3">
          <Field label={`Weight (${units === 'IMPERIAL' ? 'lb' : 'kg'})`} htmlFor="weight" error={errors.weight?.message}><Input id="weight" type="number" step="0.01" min="0" {...register('weight')} /></Field>
          <Field label="Height (cm)" htmlFor="heightCm"><Input id="heightCm" type="number" step="0.1" min="0" {...register('heightCm')} /></Field>
          <Field label="Colour / markings" htmlFor="color"><Input id="color" {...register('color')} /></Field>
          <Field label="Microchip number" htmlFor="microchipNumber" className="sm:col-span-2"><Input id="microchipNumber" {...register('microchipNumber')} /></Field>
          <Field label="Previous veterinarian" htmlFor="previousVeterinarian"><Input id="previousVeterinarian" {...register('previousVeterinarian')} /></Field>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Care notes</CardTitle></CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Field label="Special care instructions" htmlFor="special" className="sm:col-span-2" hint="Shared with caregivers you authorize."><Textarea id="special" {...register('specialCareInstructions')} /></Field>
          <Field label="Food preferences" htmlFor="foodPreferences"><Textarea id="foodPreferences" {...register('foodPreferences')} /></Field>
          <Field label="Dietary restrictions" htmlFor="dietaryRestrictions"><Textarea id="dietaryRestrictions" {...register('dietaryRestrictions')} /></Field>
        </CardContent>
      </Card>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={() => router.back()}>Cancel</Button>
        <Button type="submit" loading={save.isPending} disabled={pet ? !isDirty : false}>{pet ? 'Save changes' : 'Add pet'}</Button>
      </div>
    </form>
  );
}
