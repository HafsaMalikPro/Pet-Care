# Medication schedules and time zones

_Decision, 2026-11-26 (resolves OPEN-01)._

## Behaviour
1. **Schedules are anchored to a time zone.** When a medication is prescribed or entered, its schedule stores the prescribed wall-clock times (for example `08:00`) **and** the time zone they belong to: the pet owner’s profile zone at that moment (`medication_schedules.timezone`). Dose instants are computed in that zone, including daylight-saving changes (08:00 stays 08:00 on the local clock).
2. **Viewing never moves a dose.** Whoever views the schedule, from wherever, sees the same instants. The UI shows the **prescribed time in the schedule’s zone**. When the viewer’s browser is in another zone, it also shows the local equivalent, for example `08:00` with `London · 13:00 here`.
3. **Travelling does not shift dosing.** An owner travelling from London to Karachi keeps giving doses at the same moments (13:00 Karachi = 08:00 London), so the interval between doses stays correct. This is the safe default for time-critical medication (insulin, anti-epileptics, thyroid).
4. **Moving the anchor is a deliberate act.** Changing the owner’s profile zone does not touch existing schedules. New prescriptions use the new zone. To move an existing schedule (for example after relocating), the owner or the prescribing clinic changes the schedule, which supersedes it with one in the current zone. A vet should advise on how to transition time-critical medication.
5. **“Today” is the viewer’s day.** The dose checklist lists doses falling on the viewer’s calendar day (the `date` and `timezone` query parameters of `GET /medications/doses`). Each dose carries its schedule’s `timezone`.
6. **Reminders** are scheduled from the same anchored instants (see `MedicationReminder` in the reminder engine), so notifications match the checklist.

## Why not use the viewer’s zone
Re-interpreting `08:00` in whatever zone the viewer is in would silently move doses by hours when an owner or a carer in another zone opens the app. Two people in different zones would also see different times for the same dose, which risks double or missed doses.

## Tests
- `backend/test/integration/medication-timezones.int-spec.ts`: the same instant whatever zone it is viewed from; DST in the schedule’s zone (GMT → BST); a profile zone change keeps existing schedules and anchors new ones in the new zone; logging is accepted only at the anchored instant.
- `frontend/src/lib/format.test.ts` (`doseTimeLabel`): the prescribed time plus the local equivalent (winter, summer, US zones), no duplicate label when the clocks agree, and a fallback for legacy data without a zone.
- Chrome: `e2e/qa-workflows.spec.ts`, “dose times stay at the prescribed time for a viewer in another time zone”.
