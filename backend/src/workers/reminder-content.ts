import { NotificationCategory, Reminder } from '@prisma/client';
import { PrismaService } from '../infrastructure/database/prisma.service';
import { petRecipients } from '../modules/pets/pet-utils';

export interface ReminderMessage {
  valid: boolean;
  reason?: string;
  userIds?: string[];
  category?: NotificationCategory;
  title?: string;
  body?: string;
  link?: string;
}

const fmt = (d: Date, tz: string) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' }).format(d);
const fmtDay = (d: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }).format(d);

/**
 * Re-validates a reminder against the CURRENT state of its source event and builds the message.
 * A reminder whose source changed (rescheduled, cancelled, completed, discontinued, re-dated, logged)
 * is invalid and will be cancelled instead of sent (no stale reminders, Part 3.2).
 */
export async function buildReminderMessage(prisma: PrismaService, r: Reminder): Promise<ReminderMessage> {
  switch (r.sourceType) {
    case 'APPOINTMENT': {
      const a = await prisma.appointment.findUnique({ where: { id: r.sourceId }, include: { pet: { select: { name: true } }, clinic: { select: { name: true } }, branch: { select: { timezone: true, name: true } }, doctor: { select: { displayName: true } }, service: { select: { name: true } } } });
      if (!a || a.status !== 'CONFIRMED' || a.version !== r.sourceVersion) return { valid: false, reason: 'appointment changed' };
      return { valid: true, userIds: await petRecipients(prisma, a.petId, 'APPOINTMENTS'), category: 'APPOINTMENT', title: `Upcoming appointment for ${a.pet.name}`, body: `${a.service?.name ?? 'Appointment'} with ${a.doctor.displayName} at ${a.clinic.name} (${a.branch.name}), ${fmt(a.startAt, a.branch.timezone)}.${a.videoUrl ? ' This is a video consultation.' : ''}`, link: `/appointments/${a.id}` };
    }
    case 'VACCINATION': {
      const v = await prisma.vaccination.findUnique({ where: { id: r.sourceId }, include: { pet: { select: { name: true, status: true } } } });
      if (!v || !v.nextDueAt || v.pet.status !== 'ACTIVE' || Math.floor(v.updatedAt.getTime() / 1000) !== r.sourceVersion) return { valid: false, reason: 'vaccination changed' };
      const newer = await prisma.vaccination.count({ where: { petId: v.petId, administeredAt: { gt: v.administeredAt }, ...(v.vaccineId ? { vaccineId: v.vaccineId } : { vaccineName: v.vaccineName }) } });
      if (newer) return { valid: false, reason: 'superseded by a newer vaccination' };
      const when = fmtDay(v.nextDueAt);
      const title = r.kind === 'vaccination.overdue' ? `${v.pet.name}'s ${v.vaccineName} vaccination is overdue` : r.kind === 'vaccination.due_today' ? `${v.pet.name}'s ${v.vaccineName} vaccination is due today` : `${v.pet.name}'s ${v.vaccineName} vaccination is due soon`;
      return { valid: true, userIds: await petRecipients(prisma, v.petId, 'APPOINTMENTS'), category: 'VACCINATION', title, body: `Due date: ${when}. Contact your veterinarian to arrange the appointment.`, link: `/vaccinations?pet=${v.petId}` };
    }
    case 'MEDICATION': {
      const s = await prisma.medicationSchedule.findUnique({ where: { id: r.sourceId }, include: { item: { include: { prescription: { select: { status: true } } } }, pet: { select: { name: true, status: true } } } });
      if (!s || s.status !== 'ACTIVE' || s.version !== r.sourceVersion || s.item.prescription.status !== 'ACTIVE' || s.pet.status !== 'ACTIVE') return { valid: false, reason: 'schedule changed' };
      const logged = await prisma.medicationLog.count({ where: { scheduleId: s.id, scheduledFor: r.scheduledFor } });
      if (logged) return { valid: false, reason: 'dose already logged' };
      return { valid: true, userIds: await petRecipients(prisma, s.petId, 'MEDICATION'), category: 'MEDICATION', title: `Medication time for ${s.pet.name}`, body: `${s.item.medicationName}${s.item.strength ? ` ${s.item.strength}` : ''}: ${s.item.dosage} (${s.item.route.toLowerCase()}).${s.item.instructions ? ` ${s.item.instructions}` : ''}`, link: `/medications` };
    }
    case 'FOLLOW_UP': {
      const c = await prisma.consultation.findUnique({ where: { id: r.sourceId }, include: { pet: { select: { name: true, status: true } }, clinic: { select: { name: true } } } });
      if (!c || !c.followUpDate || c.version !== r.sourceVersion || c.pet.status !== 'ACTIVE') return { valid: false, reason: 'follow-up changed' };
      const booked = await prisma.appointment.count({ where: { petId: c.petId, clinicId: c.clinicId, createdAt: { gt: c.startedAt }, status: { in: ['PENDING', 'CONFIRMED', 'CHECKED_IN', 'IN_PROGRESS', 'COMPLETED'] }, startAt: { gt: c.startedAt } } });
      if (booked) return { valid: false, reason: 'follow-up appointment already booked' };
      return { valid: true, userIds: await petRecipients(prisma, c.petId, 'APPOINTMENTS'), category: 'FOLLOW_UP', title: r.kind === 'follow_up.today' ? `${c.pet.name}'s follow-up is due today` : `${c.pet.name}'s follow-up is due tomorrow`, body: `${c.clinic.name} recommended a follow-up on ${fmtDay(c.followUpDate)}.${c.followUpInstructions ? ` ${c.followUpInstructions}` : ''} Book a visit in PetCare.`, link: `/appointments/new?clinic=${c.clinicId}&pet=${c.petId}` };
    }
    case 'GROOMING':
    case 'DENTAL': {
      const row = r.sourceType === 'GROOMING' ? await prisma.groomingLog.findUnique({ where: { id: r.sourceId }, include: { pet: { select: { name: true, status: true } } } }) : await prisma.dentalLog.findUnique({ where: { id: r.sourceId }, include: { pet: { select: { name: true, status: true } } } });
      if (!row || !row.nextDueAt || row.pet.status !== 'ACTIVE') return { valid: false, reason: 'entry changed' };
      const label = row.type.replace(/_/g, ' ').toLowerCase();
      return { valid: true, userIds: await petRecipients(prisma, row.petId, 'GROOMING'), category: 'CARE', title: `${row.pet.name}: ${label} due today`, body: `You scheduled ${label} for today.`, link: `/grooming?pet=${row.petId}` };
    }
    case 'PREVENTIVE': {
      const p = await prisma.preventivePlan.findUnique({ where: { id: r.sourceId }, include: { pet: { select: { name: true, status: true } } } });
      if (!p || !p.active || !p.nextDueAt || p.version !== r.sourceVersion || p.pet.status !== 'ACTIVE') return { valid: false, reason: 'plan changed or dose recorded' };
      const what = { DEWORMING: 'Deworming', FLEA_TICK: 'Flea & tick treatment', HEARTWORM: 'Heartworm prevention', OTHER: p.productName }[p.kind];
      const day = fmtDay(p.nextDueAt);
      return { valid: true, userIds: await petRecipients(prisma, p.petId, 'MEDICATION'), category: 'MEDICATION', title: r.kind === 'preventive.due' ? `${p.pet.name}: ${what} due today` : `${p.pet.name}: ${what} due ${day}`, body: `${p.productName}. Record the dose in PetCare once it is given.`, link: `/preventive-care?pet=${p.petId}` };
    }
    case 'FEEDING': {
      const p = await prisma.feedingPlan.findUnique({ where: { id: r.sourceId }, include: { pet: { select: { name: true, status: true } } } });
      if (!p || !p.active || !p.remindersEnabled || Math.floor(p.updatedAt.getTime() / 1000) !== r.sourceVersion || p.pet.status !== 'ACTIVE') return { valid: false, reason: 'plan changed' };
      return { valid: true, userIds: await petRecipients(prisma, p.petId, 'FEEDING'), category: 'CARE', title: `Feeding time for ${p.pet.name}`, body: `${p.portionAmount.toString()} ${p.portionUnit} of ${p.foodName}.`, link: `/nutrition?pet=${p.petId}` };
    }
  }
}

export const REMINDER_QUEUE_FOR: Record<string, string> = {
  APPOINTMENT: 'appointment-reminders',
  VACCINATION: 'vaccination-reminders',
  MEDICATION: 'medication-reminders',
  FOLLOW_UP: 'follow-up-reminders',
  GROOMING: 'care-reminders',
  DENTAL: 'care-reminders',
  FEEDING: 'care-reminders',
  PREVENTIVE: 'medication-reminders',
};
