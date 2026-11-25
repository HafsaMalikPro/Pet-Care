# PetCare: Project overview

_As of 26 November 2026. Branch `hardening/phase-4-onward` (local only, not pushed, not deployed). Status labels are based on executed tests (backend integration, unit, and Google Chrome browser tests), not on the presence of code. Detailed evidence: `docs/FINAL_APPLICATION_TEST_REPORT.md` and the reports it links._

## 1. What PetCare is
PetCare is a web platform with three connected parts:
- **Pet owners** keep a portable health record for each pet, book vet visits, track medications, vaccinations and daily care, and share access with family or carers.
- **Veterinary clinics** run their practice: appointments, clinical records (SOAP notes), prescriptions, laboratory, pharmacy, stock, invoices and patient messaging.
- **Platform administrators** verify clinics and vets, moderate content and reviews, manage catalogs and access tiers, and monitor the system.

**Technology:** NestJS API with a separate background worker, PostgreSQL (row-level security), Redis (queues, caching, rate limits, realtime), Next.js web app, Socket.IO realtime, and S3/R2-compatible storage. Payments are **out of scope by decision**: invoices are documents, settled outside PetCare.

**Size:** 327 API endpoints, 109 database tables, 14 migrations, 88 web pages, 26 backend modules.

## 2. Status legend
| Label | Meaning |
|---|---|
| ✅ **Implemented** | Built, wired end to end, and verified by passing backend tests and in Chrome |
| 🟡 **Partial** | Works, but part of it is missing, or it is verified only with a local stand-in instead of the real external service |
| 🔒 **Blocked** | The code exists, but it cannot be verified without credentials or infrastructure that are not available |
| ❌ **Not implemented** | Not built |

## 3. User roles and what they can do
| Role | Who | Capabilities |
|---|---|---|
| **Pet owner** | Anyone who registers | Manage their pets and full health records; book, reschedule and cancel appointments; track medications, vaccinations, weight, activity, feeding, grooming and dental care; upload documents; message clinics; share records with clinics (consent); invite household members and carers; transfer a pet to a new owner; export a medical passport and all their data; review clinics; open support tickets; use the AI care assistant |
| **Household member** | Invited by an owner | Co-manage the household’s pets with the permissions the owner grants |
| **Caregiver / pet sitter / groomer** | Invited by an owner | Per-pet, optionally time-limited access: view profile or records, log care (walks, feeding, medication doses), assigned care tasks. Cannot see other pets. |
| **Clinic administrator** | Registers a clinic | Clinic profile, branches, opening hours, holidays, services and prices, staff and roles, doctors and schedules, verification documents, billing, stock, reports, reviews, messages |
| **Veterinarian** | Added by the clinic | Appointments, patients, consultations (SOAP, vitals, diagnoses, treatments, signing, amendments), prescriptions, lab orders and result review, messages |
| **Receptionist** | Added by the clinic | Bookings and the appointment lifecycle, calendar, patient registration, invoices. No clinical records. |
| **Veterinary nurse** | Added by the clinic | Supports clinical work within the permissions of the role |
| **Lab technician** | Added by the clinic | Processes lab orders and enters results |
| **Pharmacist** | Added by the clinic | Dispenses prescriptions against stock and manages the pharmacy |
| **Platform admin / super admin** | PetCare staff | Users (status, roles), clinic verification, vet credential review, catalogs, access tiers, review moderation, content (blog, library, help), support desk, analytics, audit log, settings and feature flags, system health. Sensitive actions require re-authentication; MFA is required in production. |

Every area is enforced on the server: role permissions, clinic membership, per-pet grants, and database row-level security for clinic data. A user who opens a page outside their role sees “You don’t have access to this page”.

## 4. Features
### 4.1 Accounts and security
| Feature | What it does | Status |
|---|---|---|
| Registration and email verification | Sign up, then verify by an emailed link; never reveals whether an email is already registered | ✅ |
| Sign-in, sessions, sign-out | Cookie sessions with CSRF protection, rotating refresh tokens, session list and revocation, sign-in history | ✅ |
| Password reset and change | Single-use reset links; changing the password signs out other sessions | ✅ |
| Two-factor authentication (TOTP) and step-up | MFA setup and disable, re-authentication for sensitive actions, account lockout under attack | ✅ |
| Account deletion and data export | Delete the account (with re-authentication); export all data | ✅ |
| Google sign-in | The authorization request is built and tested locally (PKCE, state); the real Google sign-in needs a Google OAuth client | 🔒 |
| Native mobile token API | Token sign-in and refresh for a future mobile app (no app exists) | ✅ API only |

### 4.2 Pet owner features
| Feature | What it does | Status |
|---|---|---|
| Owner dashboard | Pets, upcoming visits, vaccinations due and overdue, today’s medication doses, reminders, weight trends, health timeline | ✅ |
| Pet profiles | Create, edit, archive and restore; species, breed, age or life stage, photo, microchip, special care notes | ✅ |
| Health profile | Allergies, conditions, identifiers, insurance, emergency contacts (add, edit, delete; clinic-verified entries are locked) | ✅ |
| Medical records and timeline | Owner notes and clinic records with version history; clinic records can never be deleted | ✅ |
| Documents | Upload PDFs and images with integrity checks, new versions, download by signed link | ✅ (local storage; see R2 in 4.6) |
| Vaccinations | History, due and overdue tracking, reminders, PDF certificate | ✅ |
| Medications | Owner-entered and clinic prescriptions, daily dose checklist (given or missed), schedule changes with history. Doses stay at the prescribed time in the schedule’s time zone and show the local time when the viewer is elsewhere. | ✅ |
| Lab results | Released clinic results with reference ranges and flags; owner-entered results | ✅ |
| Weight and activity | Weight log and trend chart with goal line, activity log, daily goal tracking | ✅ |
| Nutrition, grooming, dental | Feeding plans with reminders, meal and diet logs, grooming and dental logs with next-due reminders | ✅ |
| Appointments | Find a clinic, choose a service and slot, book (conflict-safe), reschedule, cancel, accept proposed times, review after the visit | ✅ |
| Clinic sharing (consent) | Give a clinic basic or full access to a pet’s history, time-limited, revocable | ✅ |
| Household and carers | Invitations by email, per-pet permissions, expiry, care assignments, shared care calendar, activity feed | ✅ |
| Pet ownership transfer | Transfer a pet with its full history to a new owner by email invitation | ✅ |
| Messaging | Conversations with clinics, live updates | ✅ (no attachments) |
| Notifications | In-app notifications with live delivery, preferences per category and channel, quiet hours | ✅ |
| Browser push notifications | Turn on per device; verified live in Chrome through Google’s push service with QA keys | ✅ (production VAPID keys needed) |
| Email notifications | Verified over SMTP to a local mail server; never sent through a real mail provider | 🟡 |
| SMS notifications | Twilio integration written; no account configured | 🔒 |
| AI care assistant | Answers grounded in the pet’s records and the PetCare library, with a safety layer (no diagnosis or dosing) and emergency warnings. Tested with a stand-in model; needs an Anthropic API key. | 🔒 |
| Medical passport and data export | PDF/JSON passport per pet; full account export | ✅ |
| Invoices (owner view) | View and download invoices from clinics | ✅ |
| Support requests | Open a ticket and reply | ✅ |
| Access tier view | Shows the owner’s plan limits and usage | ✅ |
| Deworming / parasite prevention tracking | No dedicated feature (it can only be recorded as a medication or a note); the home page mentions it | ❌ |
| Teleconsultation | Clinics can attach an https video link to a virtual appointment; there is no built-in video | 🟡 |

### 4.3 Clinic features
| Feature | What it does | Status |
|---|---|---|
| Clinic registration and verification | Register, upload verification documents, admin review and approval | ✅ |
| Clinic dashboard | Today’s appointments by status, doctor availability, invoicing this month, stock alerts, follow-ups, recent patients | ✅ |
| Appointments and calendar | Desk bookings, confirm, check in, start, complete, no-show, cancel, reschedule, notes, live calendar | ✅ |
| Patients | Patient list and detail, allergies and conditions, vaccinations (record and correct), documents | ✅ |
| Consultations (EMR) | SOAP notes with autosaved drafts, vitals, diagnoses, treatments with status, signing (locks the record), audited amendments, follow-ups | ✅ |
| Prescriptions | Prescribe; view, change and discontinue (the owner’s reminders update automatically) | ✅ |
| Laboratory | Orders, status workflow, results with reference ranges, vet review before release to the owner | ✅ |
| Pharmacy | Dispense against prescriptions with refill limits; stock decremented | ✅ |
| Inventory | Items, batches with expiry, receive and adjust stock, full movement ledger, low-stock and expiring alerts | ✅ |
| Billing | Invoice drafts from appointments, issue, void, PDF | ✅ (no payments, by decision) |
| Reports | Appointments, invoiced amounts, services, cancellations over a date range | ✅ |
| Staff, doctors, schedules | Staff roles, doctor profiles, weekly schedules, leave, credentials | ✅ |
| Branches and settings | Branches, opening hours, holidays, departments, services and prices, booking rules, access tier | ✅ |
| Reviews and messages | Respond to or flag reviews; clinic inbox | ✅ |

### 4.4 Platform administration
| Feature | Status |
|---|---|
| Analytics dashboard (figures verified against the database) | ✅ |
| User management, roles, suspension | ✅ |
| Clinic verification and vet credential review | ✅ |
| Catalogs: species, breeds, vaccines, medications, foods | ✅ (the medication and food catalogs have no data seeded) |
| Access tiers (admin-assigned limits) | ✅ |
| Review moderation | ✅ |
| Content management: blog, pet-care library, help centre | ✅ (production content still to be written) |
| Support desk | ✅ |
| Audit log (append-only) | ✅ |
| Settings and feature flags | ✅ |
| System health: worker heartbeat, queues, failures | ✅ |

### 4.5 Public website
Home, features, how it works, for clinics, pet health, about, contact, privacy, terms, a clinic and vet directory with search and map distance, clinic and vet profiles with reviews, blog, library and help articles. ✅

### 4.6 Platform and infrastructure
| Item | Status |
|---|---|
| Background worker: reminders, emails, document processing, exports, maintenance jobs | ✅ |
| Realtime (WebSocket) on one server | ✅. Running several API servers needs the Socket.IO Redis adapter: ❌ |
| Row-level security; runtime database role enforced at production start-up | ✅ |
| Rate limiting, CSP, CSRF, input validation, upload checks, SSRF protection | ✅ |
| Virus scanning (ClamAV) | 🟡 Protocol verified with a local stand-in; no real `clamd` available |
| Cloudflare R2 storage | 🔒 Needs bucket credentials (a live test exists) |
| Docker / CI / backup scripts | 🟡 Present; CI has never run (no remote repository); backup restore drilled only locally |
| Staging and production environments, monitoring and alerting | ❌ Not provisioned |

## 5. Quality status
| Check | Latest result |
|---|---|
| Backend integration tests | 249 / 249 passing, also as the restricted (row-level-security) database role. Additional suites added this phase also pass. |
| Backend unit tests | 58 / 58 |
| Frontend unit and component tests | 107 / 107 |
| API endpoints executed by tests | 327 / 327 (2 Google routes only through refusal paths) |
| Chrome browser tests | 194 page visits across 7 kinds of user plus 18 workflows: pass (the CSP check passes on the production build) |
| Type checks, lint, production builds | Pass |
| Security review | No open critical or high issues (`docs/SECURITY_TEST_REPORT.md`) |

## 6. Work completed recently
1. Hardening and QA: authorization sweeps across every route, functional tests for every endpoint, Chrome testing on realistic data, 6 UI and API defects fixed.
2. **Medication time zones resolved:** doses are anchored to the time zone they were prescribed in and show the local time for travellers (`docs/MEDICATION_TIME_ZONES.md`).
3. **Framework start-up warning removed** (logger route syntax), with a regression test.
4. **Integrations checked over their real protocols:** live browser push through Google’s push service (QA keys); SMTP email, ClamAV scanning and the Google authorization request against local stand-ins.

## 7. In progress (stopped part-way, at your request)
**Production-readiness phase: performance testing.**
- **Done:** large datasets (20k invoices, 200k notifications, 200k audit-log rows, 5k stock items). Two performance fixes, tested but **not yet committed**:
  - a new database index for the clinic invoice list (migration `20261126090000_invoice_clinic_created_index`);
  - “next page” cursors on notification and audit-log lists.
  - Effect: heavy dashboard, report and paging requests went from p95 up to ~500 ms to under ~125 ms, with no slow queries.
- **Read workload at 100/250/500 users:** results were distorted by this laptop running out of memory (load average 13, about 4 GB of swap). A clean re-run was in progress when stopped.
- **Prepared but not run:** a sign-in load test (`loadtest/auth.k6.js`), Redis and background-job throughput tests.
- **One load-test API instance is still running on port 4100.** The QA web/API stack was stopped to free memory.

## 8. Still pending
| Priority | Item |
|---|---|
| Next | Commit the performance fixes; finish the load, auth, Redis and job tests on a quieter machine or on staging; final security re-check; write the six production-readiness documents (readiness report, performance report, final security audit, external integrations status, remaining issues, deployment checklist) |
| Before production | Staging environment (server, database with backups and point-in-time recovery, Redis, web hosting, DNS/TLS); real credentials and live checks for Cloudflare R2, email provider, Google sign-in, Anthropic, ClamAV and optionally Twilio; production VAPID keys; monitoring and alerting; a backup-restore drill; a git remote and a CI run; capacity testing on staging |
| Product gaps | Deworming / parasite-prevention tracking; real content (blog, medication and food catalogs); message attachments; teleconsultation beyond a link; multi-server realtime (Redis adapter); native mobile app (out of scope for now) |
| Low | 12 cosmetic frontend lint warnings; payments remain out of scope |

## 9. Overall assessment
PetCare is **feature-complete for its core owner, clinic and admin workflows**, and verified end to end on realistic data with strong security controls. It is **not yet production-ready**. What remains is mainly infrastructure (staging, monitoring, backups), real credentials for external services, a final capacity test, and a few product gaps (deworming, content).
