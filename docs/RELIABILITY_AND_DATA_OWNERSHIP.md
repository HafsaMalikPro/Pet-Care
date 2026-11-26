# Reliability and data ownership

_26 November 2026. This answers the most damaging verified complaint in the research: records lost, scrambled or locked after an update or plan change (11pets, V-01 to V-04). Each line says how it is enforced and how it is verified._

| Guarantee | How | Verified by |
|---|---|---|
| Records are never gated by plan | Plan limits apply only to adding active pets and to storage; reading, exporting and reminders are never gated | `EntitlementsService` (code); tests in `positive-paths` and `owner-health` |
| Records survive releases | Forward-only, additive migrations; `prisma migrate diff` drift check; all migrations applied to an empty database | 16 migrations apply with no drift (this round adds 2, both additive) |
| Medical history is never silently overwritten | Clinic consultations lock on signing, and amendments are audited with reason and previous value; documents keep versions; clinic-verified entries are read-only for owners; medical records keep version history | `emr.int-spec.ts`, `owner-records.int-spec.ts` |
| Preventive dose history is kept | Stopping a plan keeps doses; removing a dose is audited and recalculates the due date | `preventive-care.int-spec.ts` |
| Audit trail is complete | Append-only (database rules). **Fixed this round:** dates were stored as `{}` and entries with decimals were dropped (BUG-16) | `audit-json.spec.ts`, `clinic-setup.int-spec.ts` |
| Transactions are atomic and don't starve the pool | Writes and their reminders and outbox events commit together. A static guard test forbids shared-client queries inside transactions | `transaction-client.spec.ts`. **This round** fixed 3 more such calls (grooming/dental, feeding, vaccination reminders) on top of BUG-09 |
| No duplicates under concurrency | Idempotency keys on booking; exclusion constraints; ordered advisory locks (bookings, preventive doses) | 12-way booking contention; 3-way dose race |
| Reminders reflect reality | Versioned reminders, transactional resync, send-time re-validation | Appointment, medication, vaccination, follow-up and preventive tests, plus the new completed-visit test |
| Exports and portability | Medical passport (PDF/JSON) and full account export on every plan; **new** share links for any vet | `owner-health`, `share-links` |
| Files are intact | SHA-256 checksums, signature and type checks, quarantine before availability, malware-scan hook | Integration tests; ClamAV protocol against a local stand-in |
| Backups and recovery | `deploy/backup/pg-backup.sh` and `restore-drill.sh`; PITR required in production | 🟡 drilled locally only; a production drill is a blocker (`REMAINING_WORK.md` B5) |
| Import | Owner uploads and owner-entered records | 🟡 no structured import yet (`OWNER_PORTAL_IMPROVEMENTS.md`) |
