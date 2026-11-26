import { PrismaService, Tx } from '../../infrastructure/database/prisma.service';

export function differenceInMonthsUtc(a: Date, b: Date) {
  let m = (a.getUTCFullYear() - b.getUTCFullYear()) * 12 + (a.getUTCMonth() - b.getUTCMonth());
  if (a.getUTCDate() < b.getUTCDate()) m -= 1;
  return Math.max(0, m);
}

export const asDate = (s?: string | null) => (s ? new Date(s.length === 10 ? `${s}T00:00:00.000Z` : s) : undefined);

/** Timezone used for a pet's reminders: its primary owner's timezone. */
/** Pass `tx` when calling inside a transaction: a shared-client query there needs a second pooled connection. */
export async function petTimezone(prisma: Pick<Tx, 'pet'>, petId: string): Promise<string> {
  const p = await prisma.pet.findUnique({ where: { id: petId }, select: { primaryOwner: { select: { profile: { select: { timezone: true } } } } } });
  return p?.primaryOwner.profile?.timezone ?? 'UTC';
}

/** Users who should receive a pet's care reminders: owners, co-owners and caregivers assigned to the task. */
export async function petRecipients(prisma: PrismaService, petId: string, task?: 'FEEDING' | 'MEDICATION' | 'WALKING' | 'APPOINTMENTS' | 'GROOMING') {
  const pet = await prisma.pet.findUnique({
    where: { id: petId },
    select: { primaryOwnerId: true, household: { select: { members: { where: { status: 'ACTIVE', role: 'PET_OWNER' }, select: { userId: true } } } }, careAssignments: { where: { active: true, ...(task ? { taskType: task } : {}) }, select: { userId: true } } },
  });
  if (!pet) return [];
  const assigned = task ? pet.careAssignments.map((c) => c.userId) : [];
  if (assigned.length) {
    const grants = await prisma.petAccessPermission.findMany({ where: { petId, userId: { in: assigned }, revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] }, select: { userId: true } });
    assigned.splice(0, assigned.length, ...grants.map((g) => g.userId));
  }
  return [...new Set([pet.primaryOwnerId, ...pet.household.members.map((m) => m.userId), ...assigned])];
}
