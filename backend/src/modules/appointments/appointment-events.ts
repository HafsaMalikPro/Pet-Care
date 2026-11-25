import { Injectable, OnModuleInit } from '@nestjs/common';
import { OutboxEvent } from '@prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { DomainEventHandlers } from '../../workers/domain-events';
import { NotificationService } from '../notifications/notification.service';
import { petRecipients } from '../pets/pet-utils';

const when = (d: Date, tz: string) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' }).format(d);

/** Appointment notifications for owners and clinic staff (Part 7.5). Deduplicated by event id. */
@Injectable()
export class AppointmentEventHandlers implements OnModuleInit {
  constructor(private readonly handlers: DomainEventHandlers, private readonly prisma: PrismaService, private readonly notifications: NotificationService) {}

  onModuleInit() {
    const types = ['booked', 'confirmed', 'reschedule_requested', 'rescheduled', 'cancelled_by_owner', 'cancelled_by_clinic', 'no_show', 'completed', 'check_in', 'start'];
    for (const t of types) this.handlers.register(`appointment.${t}`, (e) => this.handle(e, t));
    this.handlers.register('consultation.signed', (e) => this.consultationSigned(e));
  }

  private async consultationSigned(e: OutboxEvent) {
    const c = await this.prisma.consultation.findUnique({ where: { id: e.aggregateId }, include: { pet: { select: { id: true, name: true } }, clinic: { select: { name: true } }, doctor: { select: { displayName: true } } } });
    if (!c) return;
    const follow = c.followUpDate ? ` A follow-up is recommended on ${c.followUpDate.toISOString().slice(0, 10)}; we'll remind you.` : '';
    await this.notifications.notify({ userIds: await petRecipients(this.prisma, c.petId, 'APPOINTMENTS'), category: 'FOLLOW_UP', title: `${c.pet.name}'s visit record is ready`, body: `${c.doctor.displayName} at ${c.clinic.name} finalized the consultation record.${follow}`, link: `/pets/${c.petId}`, dedupeKey: `event:${e.id}` });
  }

  private async staff(clinicId: string, branchId: string) {
    const rows = await this.prisma.clinicMember.findMany({ where: { clinicId, status: 'ACTIVE', OR: [{ branchId: null }, { branchId }], roles: { hasSome: ['CLINIC_ADMIN', 'RECEPTIONIST'] } }, select: { userId: true } });
    return rows.map((r) => r.userId);
  }

  private async handle(e: OutboxEvent, type: string) {
    const a = await this.prisma.appointment.findUnique({ where: { id: e.aggregateId }, include: { pet: { select: { name: true } }, clinic: { select: { name: true } }, branch: { select: { timezone: true, name: true } }, doctor: { select: { displayName: true } }, service: { select: { name: true } } } });
    if (!a) return;
    const p = e.payload as { reason?: string; proposedStartAt?: string; previousStartAt?: string; late?: boolean; createdByClinic?: boolean; by?: string };
    const tz = a.branch.timezone;
    const what = `${a.service?.name ?? 'Appointment'} for ${a.pet.name} with ${a.doctor.displayName}, ${when(a.startAt, tz)}`;
    const owners = await petRecipients(this.prisma, a.petId, 'APPOINTMENTS');
    const ownerLink = `/appointments/${a.id}`, clinicLink = `/clinic/appointments/${a.id}`;
    const key = `event:${e.id}`;
    const toOwner = (title: string, body: string, urgent = false) => this.notifications.notify({ userIds: owners, category: 'APPOINTMENT', title, body, link: ownerLink, dedupeKey: `${key}:owner`, urgent });
    const toClinic = async (title: string, body: string) => this.notifications.notify({ userIds: await this.staff(a.clinicId, a.branchId), category: 'APPOINTMENT', title, body, link: clinicLink, dedupeKey: `${key}:clinic` });
    switch (type) {
      case 'booked':
        await toOwner(a.status === 'CONFIRMED' ? 'Appointment confirmed' : 'Booking received: awaiting clinic confirmation', `${what} at ${a.clinic.name}. Reference ${a.reference}.`);
        await toClinic('New online booking', `${what}. Reference ${a.reference}.${a.status === 'PENDING' ? ' Please confirm or request a new time.' : ''}`);
        break;
      case 'confirmed':
        await toOwner('Appointment confirmed', `${a.clinic.name} confirmed ${what}.`);
        break;
      case 'reschedule_requested':
        await toOwner('The clinic asked to reschedule', `${a.clinic.name} needs to move ${what}.${p.proposedStartAt ? ` Suggested time: ${when(new Date(p.proposedStartAt), tz)}.` : ''}${p.reason ? ` Reason: ${p.reason}` : ''} Open PetCare to accept or pick another time.`, true);
        break;
      case 'rescheduled':
        if (p.by === 'CLINIC') await toOwner('Appointment moved', `${a.clinic.name} moved your appointment to ${when(a.startAt, tz)}.${p.reason ? ` ${p.reason}` : ''}`, true);
        else await toClinic('Appointment rescheduled by owner', `${what}${p.previousStartAt ? ` (was ${when(new Date(p.previousStartAt), tz)})` : ''}.${a.status === 'PENDING' ? ' Please confirm the new time.' : ''}`);
        break;
      case 'cancelled_by_owner':
        await toClinic(p.late ? 'Late cancellation by owner' : 'Appointment cancelled by owner', `${what}.${a.cancellationReason ? ` Reason: ${a.cancellationReason}` : ''}`);
        break;
      case 'cancelled_by_clinic':
        await toOwner('Appointment cancelled by the clinic', `${a.clinic.name} cancelled ${what}. Reason: ${a.cancellationReason ?? 'not given'}. You can book another time in PetCare.`, true);
        break;
      case 'no_show':
        await toOwner('Missed appointment', `${a.pet.name}'s appointment at ${a.clinic.name} on ${when(a.startAt, tz)} was marked as missed. Book a new time if you still need a visit.`);
        break;
      case 'completed':
        await toOwner('Visit completed', `${a.pet.name}'s visit at ${a.clinic.name} is complete. Records, prescriptions and follow-up instructions appear in PetCare once the clinic finalizes them. You can now leave a verified review.`);
        break;
    }
  }
}
