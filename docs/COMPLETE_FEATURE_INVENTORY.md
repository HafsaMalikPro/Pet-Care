# PetCare: Complete Feature Inventory

_Inspection date: 2026-11-25. Read-only inspection of the working tree (baseline commit `034ea38` plus 93 modified tracked files and 27 untracked files, all uncommitted). No application code was changed while producing this report._

## How to read this document

**Evidence used for every feature**
1. **Source code:** controllers, services, Prisma models and frontend pages, read directly. Feature names in older documentation were not taken on trust.
2. **Endpoint map:** a static scan of all 327 HTTP handlers (`@Get/@Post/...` decorators), cross-referenced against backend integration test files, Playwright E2E specs and frontend source. The scan is a heuristic. A "referenced by a test" mark means a test file calls that path, not that every response code was asserted. The frontend scan misses paths built dynamically (for example ``api.post(`/pets/${petId}/${path}`)``); those were checked by hand and corrected below.
3. **Tests executed during this inspection (2026-11-25, this machine):** backend type check, lint, 51 unit tests and 170 integration tests (169 passed, 1 failed). The failure is an unfinished helper file, not an app defect; see [TESTING_STATUS.md](TESTING_STATUS.md). Frontend results are in TESTING_STATUS.md.
4. **Earlier results (not re-run today):** the Playwright E2E run (9/9) and the 90-page role smoke test recorded in `IMPLEMENTATION_STATUS.md`. These are labelled **previous** wherever they are cited.

**Status definitions used here**
| Status | Meaning in this report |
|---|---|
| COMPLETE & VERIFIED | Backend integration tests **passed today**, the frontend is wired to the real API, and the flow is covered by a Playwright journey (previous run). Still not verified in a deployed environment. |
| IMPLEMENTED BUT NOT FULLY TESTED | Backend and frontend both exist and are wired to the real API, but test coverage is partial (some endpoints or the UI flow are not exercised). |
| PARTIALLY IMPLEMENTED | Part of the feature exists; a defined part is missing. |
| BACKEND ONLY | API exists; no frontend calls it. |
| FRONTEND ONLY | UI exists without a backend. (None found.) |
| MOCK DATA ONLY | UI renders fixed or fake data. (None found. The only fixed content is marketing copy.) |
| NOT IMPLEMENTED | No code. |
| CURRENTLY IN PROGRESS | Work started in the uncommitted tree but not finished. |
| BLOCKED | Cannot be finished or verified without something external (credentials, infrastructure). |

**Important general limits**
- Nothing has been deployed. No feature is verified against production infrastructure, real Cloudflare R2, real email/SMS/push providers, real Google OAuth, or the real Anthropic API. Locally the app runs with `STORAGE_DRIVER=local` and `EMAIL_DRIVER=log`, and no AI, Google, VAPID or SMS keys are set.
- No mock or fake data was found in any frontend page (searched for mock/fake/dummy/lorem/TODO/"coming soon"). Every app page calls the real API through `src/lib/api.ts` or `src/lib/server-api.ts`.

---

## Summary table

| # | Module | Overall status | Backend | Frontend |
|---|---|---|---|---|
| 1 | Authentication & user management | COMPLETE & VERIFIED (web); native/Google parts BACKEND ONLY or BLOCKED | ✅ 28 endpoints | ✅ |
| 2 | Pet owner dashboard | IMPLEMENTED BUT NOT FULLY TESTED | ✅ | ✅ |
| 3 | Pet profiles & management | COMPLETE & VERIFIED (core); health sub-records NOT FULLY TESTED | ✅ 26 endpoints | ✅ |
| 4 | Pet medical records & timeline | IMPLEMENTED BUT NOT FULLY TESTED | ✅ | ✅ |
| 5a | Vaccinations | IMPLEMENTED BUT NOT FULLY TESTED | ✅ | ✅ (clinic edit missing) |
| 5b | Deworming / parasite prevention | NOT IMPLEMENTED (no dedicated feature) | ❌ | ❌ |
| 6 | Appointments & scheduling | COMPLETE & VERIFIED (core booking); some actions NOT FULLY TESTED | ✅ 18 endpoints | ✅ |
| 7 | Veterinarian (doctor) directory & profiles | IMPLEMENTED BUT NOT FULLY TESTED | ✅ | ✅ |
| 8 | Clinic management & directory | IMPLEMENTED BUT NOT FULLY TESTED | ✅ 42 endpoints | ✅ |
| 9 | Doctor & staff management | IMPLEMENTED BUT NOT FULLY TESTED | ✅ | ✅ |
| 10 | Consultations & SOAP records | COMPLETE & VERIFIED (core); treatments NOT FULLY TESTED | ✅ 11 endpoints | ✅ |
| 11 | Diagnosis & treatment plans | IMPLEMENTED BUT NOT FULLY TESTED | ✅ | ✅ |
| 12 | Prescriptions & medication tracking | IMPLEMENTED BUT NOT FULLY TESTED; clinic edit/discontinue BACKEND ONLY | ✅ 12 endpoints | ⚠️ |
| 13 | Lab tests & reports | IMPLEMENTED BUT NOT FULLY TESTED | ✅ 9 endpoints | ✅ |
| 14 | Pharmacy & inventory | IMPLEMENTED BUT NOT FULLY TESTED | ✅ 11 endpoints | ✅ |
| 15 | Household, caregivers & ownership transfer | COMPLETE & VERIFIED | ✅ 23 endpoints | ✅ |
| 16 | Notifications & reminders | PARTIALLY IMPLEMENTED (in-app ✅, email via log driver only, web push BACKEND ONLY, SMS not configured) | ✅ | ⚠️ |
| 17 | Messaging (owner ↔ clinic) | IMPLEMENTED BUT NOT FULLY TESTED | ✅ 10 endpoints | ✅ |
| 18 | AI pet health assistant | IMPLEMENTED BUT NOT FULLY TESTED; real model BLOCKED (no API key) | ✅ | ✅ |
| 19 | Blog | PARTIALLY IMPLEMENTED (works, **0 blog posts** in the database) | ✅ | ✅ |
| 20 | Pet care guides, library & help centre | IMPLEMENTED BUT NOT FULLY TESTED; content thin (6 articles) | ✅ | ✅ |
| 21 | File & document management | IMPLEMENTED BUT NOT FULLY TESTED; R2 and ClamAV BLOCKED | ✅ | ✅ |
| 22 | Admin dashboard & console | IMPLEMENTED BUT NOT FULLY TESTED | ✅ 34 + 5 endpoints | ✅ (queue view BACKEND ONLY) |
| 23 | Roles & permissions | COMPLETE & VERIFIED (API level) | ✅ | ✅ |
| 24 | Analytics & reports | IMPLEMENTED BUT NOT FULLY TESTED | ✅ | ✅ |
| 25 | Support management | IMPLEMENTED BUT NOT FULLY TESTED | ✅ | ✅ |
| 26 | Security & audit logging | IMPLEMENTED; verified by security tests; BOLA sweep CURRENTLY IN PROGRESS | ✅ | ✅ |
| 27 | Background jobs & workers | IMPLEMENTED BUT NOT FULLY TESTED | ✅ | n/a |
| 28 | WebSockets & real-time | COMPLETE & VERIFIED (single instance); multi-instance NOT IMPLEMENTED | ✅ | ✅ |
| 29 | Invoices (no payments) | IMPLEMENTED BUT NOT FULLY TESTED | ✅ 11 endpoints | ✅ |
| 30 | Reviews & ratings | IMPLEMENTED BUT NOT FULLY TESTED; owner "report review" BACKEND ONLY | ✅ 7 endpoints | ⚠️ |
| 31 | Nutrition, weight, activity, grooming, dental | IMPLEMENTED BUT NOT FULLY TESTED | ✅ 21 endpoints | ✅ |
| 32 | Medical passport & data export | IMPLEMENTED BUT NOT FULLY TESTED | ✅ 5 endpoints | ✅ |
| 33 | Access tiers (former subscriptions) | IMPLEMENTED BUT NOT FULLY TESTED; self-service view BACKEND ONLY | ✅ | ⚠️ admin only |
| 34 | Reference catalogs (species, breeds, vaccines, medications, foods) | IMPLEMENTED; medication and food catalogs **empty** | ✅ | ✅ |
| 35 | Teleconsultation | PARTIALLY IMPLEMENTED (a video link field only; no video service) | ⚠️ | ⚠️ |
| 36 | Payments | Deliberately removed (out of scope) | — | — |
| 37 | Native mobile app | NOT IMPLEMENTED (web-only by decision; API ready) | ✅ token API | ❌ |

---

## 1. Authentication & user management
- **What it does:** email/password registration with email verification; login; cookie sessions for the browser (CSRF protected); refresh-token rotation with reuse detection; forgot/reset password; TOTP MFA (setup, enable, disable); step-up re-authentication for sensitive actions; session list and revocation; login history; profile edit; password change; account deletion; Google sign-in; native-client token API; WebSocket tickets.
- **Backend:** `modules/auth` (auth.controller.ts: 28 endpoints, `auth.service.ts`, `token.service.ts`, `totp.ts`, Google OAuth service). Registration now always answers `202 { sent: true }` and creates no session (SEC-22, uncommitted).
- **Frontend:** `/login`, `/register`, `/verify-email`, `/forgot-password`, `/reset-password`, `/settings` (sessions, login history, MFA, password, delete account), the resend-verification banner in the owner layout, and the step-up dialog.
- **API:** `POST /auth/register|login|refresh|logout|logout-all|forgot-password|reset-password|verify-email|resend-verification|change-password|step-up|socket-ticket|delete-account|mfa/setup|mfa/enable|mfa/disable|token|token/refresh|token/revoke`, `GET /auth/me|step-up|sessions|login-history|providers|google|google/callback`, `PATCH /auth/me`, `DELETE /auth/sessions/:sessionId`.
- **Models:** User, UserProfile, UserSession, RefreshToken, LoginEvent, OAuthAccount, EmailVerification, PasswordReset.
- **Real backend:** yes (`lib/api.ts` with CSRF, refresh and step-up handling).
- **Tests:** `auth.int-spec`, `security.int-spec`, `hardening.int-spec` (SEC-04/05/06/13/14/22), `native-auth-realtime.int-spec`: **all passed today**. Frontend unit tests: `login.test.tsx`, `register.test.tsx`, `api.test.ts`, `step-up-dialog.test.tsx`. E2E journeys sign up and sign in (previous run).
- **Status:** **COMPLETE & VERIFIED** for the web email/password flow.
- **Known gaps:** Google sign-in has never been run against Google (no client ID configured). It is tested only for the account-linking security logic. Native token endpoints are **BACKEND ONLY** (no mobile client). Google sign-in for native apps (PKCE) is **NOT IMPLEMENTED**. Real email delivery is unverified (log driver). The static scan found no test reference for `GET /auth/login-history`, `GET /auth/providers`, `DELETE /auth/sessions/:id` or `POST /auth/resend-verification`.

## 2. Pet owner dashboard
- **What it does:** a summary of the owner's pets, today's medication doses, vaccinations due, upcoming appointments and recent activity.
- **Backend:** `GET /dashboard/owner` (pets.controller.ts), `GET /medications/doses`, `GET /vaccinations/upcoming`.
- **Frontend:** `/dashboard` (`app/(owner)/dashboard/page.tsx`), `/onboarding`.
- **Models:** Pet, MedicationSchedule, MedicationLog, Vaccination, Appointment.
- **Tests:** the static scan found **no integration test reference to `GET /dashboard/owner`**. The page loads in the previous E2E and smoke runs.
- **Status:** **IMPLEMENTED BUT NOT FULLY TESTED.**

## 3. Pet profiles & pet management
- **What it does:** create, edit, archive and restore pets; species/breed validation; computed life stage; photo upload; identifiers (microchip), allergies, conditions, insurance, emergency contacts; plan limit on active pets; clinic access consent (share and revoke).
- **Backend:** `modules/pets` (26 endpoints), `pet-summary.service`.
- **Frontend:** `/pets`, `/pets/new`, `/pets/[petId]`, `/pets/[petId]/edit`, `components/pets/*` (pet form, health profile, clinic sharing, transfer).
- **API:** `GET/POST /pets`, `GET/PATCH/DELETE /pets/:petId`, `POST /pets/:petId/restore`, `GET /pets/:petId/timeline`, `POST /pets/:petId/photo/upload-url|complete`, CRUD under `/pets/:petId/allergies|conditions|identifiers|insurance|emergency-contacts`, `GET/POST/DELETE /pets/:petId/clinic-access`.
- **Models:** Pet, PetPhoto, PetIdentifier, PetInsurance, PetEmergencyContact, PetAllergy, PetCondition, Species, Breed, LifeStageDefinition, MedicalRecordAccess.
- **Tests:** `owner-health.int-spec` (creation, validation, tier limit, 404 isolation, archive) passed today; E2E care journey and stranger-isolation journey (previous). The UI for sub-records is wired through the generic `health-profile.tsx` component.
- **Status:** core pet CRUD and isolation **COMPLETE & VERIFIED**. Allergies, conditions, identifiers, insurance and emergency contacts: **IMPLEMENTED BUT NOT FULLY TESTED** (13 owner-side endpoints have no integration test reference).
- **Known gaps:** `pets.service` line coverage was 49% in the last recorded coverage run; `pet-summary.service` 21%.

## 4. Pet medical records & timeline
- **What it does:** owner-entered and clinic-sourced records with versioning (`MedicalRecordVersion`), verification status, a unified timeline, and consent-based clinic access.
- **API:** `GET/POST /pets/:petId/medical-records`, `GET/PATCH/DELETE /medical-records/:recordId`, `GET /pets/:petId/timeline`.
- **Frontend:** `/medical-records`, `components/medical/timeline.tsx`.
- **Models:** MedicalRecord, MedicalRecordVersion, MedicalRecordAccess.
- **Tests:** create/read/update referenced in integration tests (passed today); **`DELETE /medical-records/:id` has no test reference and no frontend caller.**
- **Status:** **IMPLEMENTED BUT NOT FULLY TESTED.**

## 5a. Vaccinations
- **What it does:** owner and clinic vaccination records, a vaccine catalog per species (13 vaccines seeded), upcoming-due list, reminders, and a PDF certificate.
- **API:** `GET /vaccinations/upcoming`, `GET/POST /pets/:petId/vaccinations`, `PATCH/DELETE /vaccinations/:id`, `GET /pets/:petId/vaccinations/certificate`, `POST /clinic/patients/:petId/vaccinations`, `PATCH /clinic/vaccinations/:id`, `GET /vaccines`.
- **Frontend:** `/vaccinations` (list, add, certificate download), the clinic patient page (record a vaccination).
- **Models:** Vaccination, VaccineCatalog, Reminder.
- **Tests:** create/list/certificate referenced in integration tests and the E2E journey (previous).
- **Status:** **IMPLEMENTED BUT NOT FULLY TESTED.**
- **Known gaps:** `PATCH /clinic/vaccinations/:id` (clinic correction of a vaccination) is **BACKEND ONLY** with no test reference.

## 5b. Deworming / parasite prevention
- **Status:** **NOT IMPLEMENTED.** There is no deworming model, enum value, reminder type or page, and the requirements document (`PROJECT_DOCUMENTATION.md`) does not mention deworming. It can only be recorded generically (as a medication or a medical record). The home page markets "Parasite prevention" under puppy & kitten care, which the product does not specifically support.

## 6. Appointments & scheduling
- **What it does:** availability engine (doctor schedules, leave, opening hours, holidays, services, buffers); slot holds with expiry; idempotent, conflict-safe booking (database exclusion constraints); owner cancel, reschedule and accept-proposal flows; clinic lifecycle (confirm, check-in, start, complete, no-show, cancel, request reschedule); clinic calendar; notes; status history; reminders; live calendar updates.
- **Backend:** `modules/appointments` (18 endpoints), `modules/scheduling`.
- **Frontend:** owner `/appointments`, `/appointments/new` (slot picker), `/appointments/[id]`; clinic `/clinic/appointments`, `/clinic/calendar` (FullCalendar), the appointment drawer and the new-appointment dialog.
- **Models:** Appointment, AppointmentService, AppointmentStatusHistory, AppointmentNote, DoctorSchedule, DoctorLeave, ClinicOpeningHours, ClinicHoliday, ClinicService.
- **Tests:** `appointments.int-spec` and `workers.int-spec` (hold expiry, reminders) passed today; E2E care journey (previous); `slot-picker.test.tsx`.
- **Status:** core booking **COMPLETE & VERIFIED**.
- **Known gaps:** with no test reference: `PATCH /appointments/:id`, `POST /appointments/:id/complete` (owner side; **neither has a frontend caller**), `POST /clinic/appointments`, `GET /clinic/appointments/:id`, `POST /clinic/appointments/:id/reschedule|notes`, `PATCH /clinic/appointments/:id/video`. `POST /appointments/:id/check-in` (owner side) has no frontend caller (clinic check-in is used). `appointment-events` line coverage was 24% in the last coverage run.

## 7. Veterinarian (doctor) directory & profiles
- **What it does:** a public doctor list and profile pages, linked to clinics, specializations and verified credentials.
- **API:** `GET /doctors`, `GET /doctors/:doctorId`, `GET /clinics/:clinicId/doctors`.
- **Frontend:** `/doctors`, `/doctors/[doctorId]`.
- **Models:** Doctor, DoctorSpecialization, DoctorCredential.
- **Tests:** `GET /doctors/:id` referenced in tests; `GET /doctors` and `GET /clinics/:id/doctors` have no test reference. The development database has **2 doctors**.
- **Status:** **IMPLEMENTED BUT NOT FULLY TESTED.**

## 8. Clinic management & public directory
- **What it does:** clinic registration by an owner account; verification document upload and admin review; profile, settings (booking rules), branches, opening hours, holidays, departments and services; a public directory with text, geo and emergency filters; geocoding.
- **Backend:** `modules/clinics` (37 + 5 endpoints), `clinic-directory.service`, `clinic-admin.service`, `infrastructure/maps/geocoding.service`.
- **Frontend:** `/register-clinic`, `/clinic/settings` (verification uploads), `/clinic/branches`, public `/clinics` and `/clinics/[slug]`, `/for-clinics`.
- **Models:** Clinic, ClinicVerificationReview, ClinicBranch, ClinicDepartment, ClinicService, ClinicOpeningHours, ClinicHoliday.
- **Tests:** `clinics.int-spec`, `hardening.int-spec` (FUNC-01 directory filters, SEC-07 geocoding with a local fake provider) passed today. **21 of 42 clinic endpoints have no test reference**, including branches, opening hours, departments, clinic services, `PATCH /clinics/:id` and the verification document download.
- **Status:** **IMPLEMENTED BUT NOT FULLY TESTED.**
- **Known gaps:** `GET /geocode` has **no frontend caller** (BACKEND ONLY) and has never been run against a real geocoding provider. The development database has **1 clinic**, so the directory is effectively empty for demos.

## 9. Doctor & staff management (clinic side)
- **What it does:** invite and manage clinic staff with clinic roles (clinic admin, veterinarian, receptionist, nurse, lab technician, pharmacist); doctor profiles, weekly schedules, leave and credential submission; admin credential verification.
- **API:** `GET/POST/PATCH /clinic/staff`, `GET/POST/PATCH /clinic/doctors`, `PUT /clinic/doctors/:id/schedule`, `POST/DELETE /clinic/doctors/:id/leave`, `POST /clinic/doctors/:id/credentials`, `GET /admin/doctor-credentials`, `POST /admin/doctor-credentials/:id`.
- **Frontend:** `/clinic/staff`, `/clinic/doctors`, `/admin/doctors`.
- **Models:** ClinicMember, Doctor, DoctorCredential, DoctorSchedule, DoctorLeave, UserRole, Role.
- **Tests:** staff endpoints referenced; **`GET/POST/PATCH /clinic/doctors`, the leave delete, and both admin credential endpoints have no test reference.**
- **Status:** **IMPLEMENTED BUT NOT FULLY TESTED.**

## 10. Consultations & SOAP records
- **What it does:** clinical consultations with SOAP fields, physical exam, vitals (observations), diagnoses, treatments, signing (locks the record), amendments after signing, follow-ups, and drafts kept in `sessionStorage` (SEC-08).
- **API:** `GET/POST /clinic/consultations`, `GET/PATCH /clinic/consultations/:id`, `POST …/:id/observations|diagnoses|treatments|sign|amendments`, `DELETE …/:id/diagnoses/:diagnosisId`, `PATCH /clinic/consultations/treatments/:treatmentId`.
- **Frontend:** `/clinic/consultations`, `/clinic/consultations/new`, `/clinic/consultations/[consultationId]` (`lib/clinical-drafts.ts`, new and untracked).
- **Models:** Consultation, ClinicalObservation, ClinicalAmendment, Diagnosis, Treatment.
- **Tests:** `emr.int-spec` passed today; the E2E care journey covers consultation and signing (previous); `clinical-drafts.test.ts`.
- **Status:** core SOAP, vitals, diagnosis, sign and amend **COMPLETE & VERIFIED**.
- **Known gaps:** `POST …/treatments` and `PATCH …/treatments/:id` have **no backend test reference** (the UI does call the create endpoint). The diagnosis delete has no test reference.

## 11. Diagnosis & treatment plans
- **What it does:** diagnoses and treatments are recorded inside consultations; treatments carry a type and status. There is **no separate multi-step "treatment plan" entity**; follow-ups come from consultation follow-up reminders.
- **Models:** Diagnosis, Treatment, Reminder (follow-up).
- **Status:** **IMPLEMENTED BUT NOT FULLY TESTED** (see §10 gaps). A dedicated treatment-plan feature (goals, steps, schedule) is **NOT IMPLEMENTED**, and the requirements do not specify one.

## 12. Prescriptions & medication tracking
- **What it does:** clinic prescriptions with items and refill limits; owner-entered medications; dose schedules, today's doses and dose logging; discontinuation; medication change history; completion job.
- **API:** `POST /prescriptions`, `GET/PATCH /prescriptions/:id`, `POST /prescriptions/:id/discontinue`, `GET /pets/:petId/prescriptions`, `POST /pets/:petId/medications`, `GET /medications/doses`, `POST /medication-schedules/:scheduleId/logs`, `GET /pets/:petId/medication-logs`, `GET /clinic/prescriptions`, `GET/PATCH /clinic/prescriptions/:id`, `POST /clinic/prescriptions/:id/discontinue`.
- **Frontend:** owner `/medications`, `/prescriptions` (route protected), `components/medical/today-doses.tsx` and `medication-form.tsx`; clinic `/clinic/prescriptions` (list).
- **Models:** Prescription, PrescriptionItem, MedicationSchedule, MedicationLog, MedicationChange, MedicationCatalog.
- **Tests:** owner flows referenced in integration tests (passed today); E2E journey (previous).
- **Status:** owner side **IMPLEMENTED BUT NOT FULLY TESTED**. Clinic-side **view detail, edit and discontinue (3 endpoints) are BACKEND ONLY** and untested.
- **Known gaps:** **the medication catalog is empty** (0 rows in the development database; the seed does not populate it), so prescribing has no drug list to choose from.

## 13. Lab tests & reports
- **What it does:** clinic lab orders with a status workflow, result entry with values and reference ranges, vet review, attachments; owner-uploaded lab results; result notifications.
- **API:** `POST /lab-orders`, `POST /lab-orders/:orderId/results`, `GET /clinic/lab-orders`, `GET /clinic/lab-orders/:orderId`, `POST /clinic/lab-orders/:orderId/status`, `POST /clinic/lab-results/:resultId/review`, `GET/POST /pets/:petId/lab-results`, `GET /lab-results/:resultId`.
- **Frontend:** `/clinic/laboratory`, owner `/laboratory`, `components/medical/lab-values.tsx`.
- **Models:** LabOrder, LabOrderStatusHistory, LabOrderItem, LabResult, LabResultValue, LabAttachment.
- **Tests:** `operations.int-spec` (passed today). With no test reference: `GET /clinic/lab-orders`, `POST /pets/:petId/lab-results`, `GET /lab-results/:id` (the last has no frontend caller either). There are **no lab orders** in the development database.
- **Status:** **IMPLEMENTED BUT NOT FULLY TESTED.** There is no integration with external laboratories (results are entered by hand); this was not required.

## 14. Pharmacy & inventory
- **What it does:** inventory items with batches and expiry, earliest-expiry-first consumption, a movement ledger, low-stock paging; pharmacy orders that dispense prescriptions against stock, with refill limits.
- **API:** `GET/POST /clinic/inventory`, `PATCH /clinic/inventory/:id`, `POST /clinic/inventory/:id/receive|adjust`, `GET /clinic/inventory/:id/movements`, `GET/POST /clinic/pharmacy/orders`, `POST /clinic/pharmacy/orders/:id/dispense|cancel`, `GET /clinic/prescriptions`.
- **Frontend:** `/clinic/inventory`, `/clinic/pharmacy`.
- **Models:** InventoryItem, InventoryBatch, InventoryMovement, PharmacyOrder.
- **Tests:** `operations.int-spec` passed today. **No E2E coverage.** With no test reference: `PATCH /clinic/inventory/:id` (no frontend caller either), adjust, movements, the pharmacy cancel.
- **Status:** **IMPLEMENTED BUT NOT FULLY TESTED.**

## 15. Household, caregivers & ownership transfer
- **What it does:** households; email invitations with roles (household member, caregiver, groomer, pet sitter); per-pet, time-limited, revocable permissions; care assignments; a shared care calendar; household activity; pet ownership transfer by email invitation (accept/decline/cancel).
- **API:** 23 endpoints in `households.module.ts` (`/households`, `/household-invitations`, `/invitations/preview|accept`, `/pets/:petId/access/:userId`, `/pets/:petId/care-assignments`, `/care-assignments/:id`, `/households/:id/care-calendar|activity`, `/pets/:petId/transfers`, `/pet-transfers/*`).
- **Frontend:** `/caregivers`, `/invitations/accept`, `/transfers/accept`, `components/pets/pet-transfer.tsx`.
- **Models:** Household, HouseholdMember, HouseholdInvitation, PetAccessPermission, PetTransfer, CareAssignment.
- **Tests:** `households.int-spec`, `transfers-security.int-spec` passed today; E2E caregiver invitation/revocation and ownership-transfer journeys (previous); `pet-transfer.test.tsx`.
- **Status:** **COMPLETE & VERIFIED.**
- **Known gaps:** `PATCH /households/:id` (rename) has no test reference and no frontend caller. `POST /households` has no frontend caller (a household is created automatically). `POST /pet-transfers/:id/accept|decline` (in-app accept by ID) has no frontend caller; the UI uses the token variants.

## 16. Notifications & reminders
- **What it does:** in-app notifications (list, unread count, mark read), per-category channel preferences and quiet hours, delivery records per channel, reminder engine (appointment, vaccination, medication, follow-up, care), email via an encrypted outbox, optional browser push (VAPID) and SMS (Twilio).
- **API:** `GET /notifications`, `GET /notifications/unread-count`, `POST /notifications/:id/read`, `POST /notifications/read-all`, `GET/PUT /notification-preferences`, `GET /push/public-key`, `POST/DELETE /push-subscriptions`.
- **Frontend:** `/notifications`, the bell and live updates in the app shell, the preferences table in `/settings`.
- **Models:** Notification, NotificationPreference, NotificationDelivery, PushSubscription, Reminder, OutboundEmail, OutboxEvent.
- **Tests:** `workers.int-spec` and `email-outbox.int-spec` (passed today) cover reminders, outbox relay and email retries. **The static scan found only 1 of the 9 notification endpoints referenced by an integration test** (the list). Unread count, mark read, read-all and preferences have no test reference.
- **Status:** **PARTIALLY IMPLEMENTED.** In-app: implemented. Email: implemented, verified only with the `log` driver (never against an SMTP provider). **Web push: BACKEND ONLY.** The frontend has no service worker and never calls `PushManager.subscribe` or `/push-subscriptions`, so push cannot be enabled by any user. **SMS:** implemented behind `SMS_DRIVER=twilio`, not configured, never tested against Twilio.

## 17. Messaging (owner ↔ clinic)
- **What it does:** conversations between owners and clinics they have a relationship with, clinic inbox with status (open/closed), live delivery over WebSocket.
- **API:** `GET/POST /conversations`, `GET /conversations/unread`, `GET /conversations/clinics`, `GET /conversations/:id`, `POST /conversations/:id/messages`, `GET /clinic/conversations`, `GET /clinic/conversations/:id`, `POST /clinic/conversations/:id/messages|status`.
- **Frontend:** `/messages`, `/clinic/messages`, `components/messaging/chat.tsx`.
- **Models:** Conversation, ConversationMember, Message.
- **Tests:** `messaging.int-spec` passed today (all 10 endpoints referenced). The previous E2E realtime test covers live delivery.
- **Status:** **IMPLEMENTED BUT NOT FULLY TESTED** (no E2E journey for a full conversation). `GET /conversations/unread` has no frontend caller. Attachments in messages: not implemented.

## 18. AI pet health assistant
- **What it does:** a chat grounded in the pet's records and published, source-cited library articles; deterministic red-flag escalation; a binding safety layer (no diagnosis or dosing); data-sharing disclosure; fails closed when disabled; conversation purge.
- **Backend:** `modules/assistant` (6 endpoints; `assistant-llm.ts` uses `@anthropic-ai/sdk`, default model `claude-opus-5-5`, overridable with `AI_MODEL`).
- **Frontend:** `/assistant`.
- **Models:** AiConversation, AiMessage, ContentArticle.
- **Tests:** `assistant.int-spec` passed today **with the model replaced by a test double** (`overrideProvider(AssistantLlm)`). `DELETE /assistant/conversations` (delete all) has no test reference and no frontend caller.
- **Status:** **IMPLEMENTED BUT NOT FULLY TESTED.** A real model call is **BLOCKED**: no Anthropic API key is configured, so real answers, latency and cost have never been observed. Grounding quality is limited by the 3 published library articles.

## 19. Blog
- **What it does:** public blog list (category, search, paging) and article pages, served from the CMS (`ContentArticle` with `type = BLOG`).
- **API:** `GET /content`, `GET /content/:slug`; admin CMS `GET/POST /admin/content`, `GET/PUT /admin/content/:id`, `POST /admin/content/:id/status`.
- **Frontend:** `/blog`, `/blog/[slug]`, `/admin/content`.
- **Tests:** the admin content endpoints are referenced in `admin.int-spec` (passed today); `article-body.test.tsx` covers safe rendering.
- **Status:** **PARTIALLY IMPLEMENTED.** The software works, but **there are 0 blog posts** in the development database and the seed creates none (`SEED_ARTICLES` contains 3 library and 3 help articles), so `/blog` is empty.

## 20. Pet care guides, library & help centre
- **What it does:** a source-cited pet-care library and a help centre (both from the CMS), plus static educational pages (`/pet-health`, `/how-it-works`, `/features`).
- **Frontend:** `/library`, `/library/[slug]`, `/help`, `/help/[slug]`, `/pet-health`.
- **Status:** **IMPLEMENTED BUT NOT FULLY TESTED.** **Content is thin: 3 library and 3 help articles.** The static pages are fixed marketing copy (expected; not mock data).

## 21. File & document management
- **What it does:** presigned uploads to a quarantine prefix, a server-side copy to an immutable final key, SHA-256 verification, an optional ClamAV scan (fails closed on errors), document versions, signed downloads, clinic document uploads, clinic verification documents, pet photos (8 MB cap), multipart uploads, streaming processing, a quarantine purge job.
- **Backend:** `modules/medical-documents` (11 endpoints), `modules/files` (`GET/PUT /files/:token`, local driver only), `infrastructure/storage` (local and S3/R2 drivers; R2 checksum fix R-1), `malware-scanner.service`, `workers/document.worker`.
- **Frontend:** `components/forms/file-upload.tsx`, `components/medical/documents-panel.tsx`, pet photo upload, clinic patient documents tab, clinic verification uploads.
- **Models:** MedicalDocument, DocumentVersion, PetPhoto, LabAttachment.
- **Tests:** `owner-health.int-spec`, `hardening.int-spec` (SEC-01 quarantine and overwrite), `storage-r2.spec` (unit; proves presigned URLs carry no checksum parameters) passed today; `file-upload.test.tsx`.
- **Status:** **IMPLEMENTED BUT NOT FULLY TESTED** with the local driver. **Cloudflare R2: BLOCKED.** `pnpm --filter backend test:r2` exists but has never run (no credentials). **ClamAV: BLOCKED.** It has never run against a real `clamd` (Docker not running). With no test reference: clinic patient document upload and complete, `DELETE /documents/:id`.

## 22. Admin dashboard & console
- **What it does:** platform analytics; user management (status, roles); clinic verification; doctor credential review; catalogs (species, breeds, vaccines, medications, foods); access tiers; review moderation; CMS; support desk; audit log viewer; system settings and feature flags; queue health.
- **API:** 34 endpoints in `admin.module.ts` (`/admin/*`, `/content`, `/support/tickets`) and 5 in `clinic-verification.controller.ts`.
- **Frontend:** 14 pages under `/admin` (dashboard, users, clinics, verification, doctors, catalogs, subscriptions, reviews, content, support, audit-logs, reports, settings).
- **Models:** AuditLog, SystemSetting, FeatureFlag, SubscriptionPlan, Subscription, SupportTicket, ContentArticle, Review, ReviewReport.
- **Tests:** `admin.int-spec` passed today (33 of 34 admin endpoints referenced). Admin requires MFA in production (`ADMIN_MFA_REQUIRED`).
- **Status:** **IMPLEMENTED BUT NOT FULLY TESTED.** `GET /admin/queues` is **BACKEND ONLY** (no admin page shows queue health). There is no E2E journey for the admin console.

## 23. Roles & permissions
- **What it does:** 13 roles (`SUPER_ADMIN`, `PLATFORM_ADMIN`, `PET_OWNER`, 4 household roles, 6 clinic roles) and 35 permissions in a code catalog (`common/authz/permissions.ts`), synchronised to the database by the seed. Platform permissions (all-of), clinic permissions (any-of, `X-Clinic-Id`), resource checks in `AccessService`, a Redis authorization cache with versioned invalidation (PERF-01), role-filtered navigation.
- **Status:** **COMPLETE & VERIFIED (API level).** Covered by `security.int-spec`, `hardening.int-spec`, `transfers-security.int-spec` and `nav.test.ts` today; role smoke test (previous). The test and development databases each hold 35 permissions, matching the catalog.
- **Known gaps:** there is no admin UI to edit role definitions (roles are code-defined; admins assign them). The per-route BOLA sweep is **CURRENTLY IN PROGRESS** (§26).

## 24. Analytics & reports
- **What it does:** admin analytics (new users, appointments, cancellations, no-shows, failed notifications); a clinic dashboard and clinic reports (invoiced amounts, not revenue).
- **API:** `GET /admin/analytics`, `GET /clinic/dashboard`, `GET /clinic/reports`.
- **Frontend:** `/admin/dashboard`, `/admin/reports`, `/clinic/dashboard`, `/clinic/reports`, owner `/reports` (exports).
- **Tests:** `GET /clinic/dashboard` and `GET /admin/analytics` are referenced; **`GET /clinic/reports` has no integration test reference** (E2E touches it, previous).
- **Status:** **IMPLEMENTED BUT NOT FULLY TESTED.**

## 25. Support management
- **What it does:** owners open support tickets and reply; admins triage, reply and change status.
- **API:** `GET/POST /support/tickets`, `GET /support/tickets/:id`, `POST /support/tickets/:id/messages`, `GET /admin/support`, `GET/PATCH /admin/support/:id`, `POST /admin/support/:id/messages`.
- **Frontend:** `/support`, `/admin/support`, `components/support/ticket-thread.tsx`.
- **Models:** SupportTicket, SupportTicketMessage.
- **Status:** **IMPLEMENTED BUT NOT FULLY TESTED.** The development database has 0 tickets.

## 26. Security & audit logging
- **Implemented:** append-only audit log (database trigger) with keyset paging; PostgreSQL row-level security stage 1 + 2a–2c (12 `CREATE POLICY` statements in 2 migrations; the tenant is set automatically for clinic requests by `tenant-scope.interceptor.ts`, untracked); Redis-backed rate limits (per user and per IP); CSP with per-request nonce and `'strict-dynamic'`; HKDF-derived v2 encryption with key rotation; email outbox encryption; lockout; TOTP replay protection; safe redirects; error sanitisation; production startup guards (cookies, CORS, secrets, `TRUST_PROXY`).
- **Tests:** `security.int-spec`, `hardening.int-spec` (34 tests), `database.int-spec`, `security.spec`, `hardening.spec`, `data-crypto.spec` passed today; frontend `dom-sinks.test.ts`, `proxy.test.ts`, Playwright `csp.spec.ts` (previous).
- **Status:** **IMPLEMENTED; verified by automated security tests.**
- **CURRENTLY IN PROGRESS:** the dynamic BOLA sweep / API test matrix ("Phase 4"). The only artifact is the untracked `backend/test/integration/zz-inventory.int-spec.ts` (17:21, the newest file in the tree), a route-metadata dump that **fails when run as part of the suite** because it needs an `OUT` environment variable. `docs/API_TEST_MATRIX.md` and `docs/API_TEST_RESULTS.md` do not exist yet.
- **Not done:** RLS stage 2d (deny-by-default for owner, platform and worker paths); security test as the NOBYPASSRLS role was not re-run today; no external penetration test.

## 27. Background jobs & workers
- **What it does:** a separate worker process (`dist/worker.js`) with BullMQ processors for domain events, 5 reminder queues, email, SMS, document processing and report exports, plus a maintenance scheduler (outbox relay every 2 s, reminder dispatch 30 s, hold expiry 60 s, care reminders 30 min, prescription completion 1 h, tier expiry 1 h, AI purge 1 h, email outbox purge 6 h, upload quarantine purge 6 h); worker heartbeat (`GET /health/workers`).
- **Tests:** `workers.int-spec` and `email-outbox.int-spec` passed today.
- **Status:** **IMPLEMENTED BUT NOT FULLY TESTED.** The `pdf-generation` queue is declared but **has no processor and no producer** (dead configuration). In the last coverage run, `notification.worker` had 44% and `reminder-content` 27% line coverage.

## 28. WebSockets & real-time
- **What it does:** a Socket.IO gateway (`/socket.io`) authenticated by single-use 60 s tickets (hashed in Redis); events fanned out over Redis pub/sub to `user:` and `clinic:` rooms (notifications, `appointment.changed`, `message`); origin check; per-user socket cap; re-validation of sessions and memberships every 60 s.
- **Frontend:** `hooks/use-realtime.ts`, used by the app shell (notifications), owner and clinic messages, the clinic calendar, appointments and dashboard.
- **Tests:** `native-auth-realtime.int-spec` passed today; `use-realtime.test.ts`; the previous E2E realtime delivery test in a real browser.
- **Status:** **COMPLETE & VERIFIED for one API instance.** Multiple API instances would need the Socket.IO Redis adapter and sticky sessions: **NOT IMPLEMENTED**.

## 29. Invoices (payments removed)
- **What it does:** clinic invoices (draft → issued → void), drafts generated from an appointment, a PDF, an owner invoice list. Settlement happens outside PetCare.
- **API:** `GET/POST /clinic/invoices`, `GET /clinic/invoices/draft-from-appointment/:id`, `GET/PATCH /clinic/invoices/:id`, `POST …/issue|void`, `GET …/pdf`, `GET /invoices`, `GET /invoices/:id`, `GET /invoices/:id/pdf`.
- **Frontend:** `/clinic/billing`, `/billing`, `/billing/invoices/[invoiceId]`, `components/clinic/invoice-editor.tsx`.
- **Tests:** `billing.spec` (unit), operations integration tests; `invoice-editor.test.tsx`; E2E references (previous). The draft-from-appointment and clinic PDF endpoints have no test reference.
- **Status:** **IMPLEMENTED BUT NOT FULLY TESTED.** Payments are **deliberately removed** (tables dropped by 2 uncommitted migrations).

## 30. Reviews & ratings
- **What it does:** a verified review after a completed appointment, clinic responses, clinic flagging, user reports, admin moderation.
- **API:** `POST /appointments/:id/review`, `POST /reviews/:id/report`, `GET /clinic/reviews`, `POST /clinic/reviews/:id/respond|flag`, `GET /admin/reviews`, `POST /admin/reviews/:id/moderate`.
- **Frontend:** `/appointments/[id]/review`, `/clinic/reviews`, `/admin/reviews`.
- **Status:** **IMPLEMENTED BUT NOT FULLY TESTED.** **`POST /reviews/:id/report` is BACKEND ONLY** (owners cannot report a review from the UI). 4 of 7 endpoints have no test reference. 0 reviews in the development database.

## 31. Nutrition, weight, activity, grooming & dental
- **What it does:** feeding plans with reminders, feeding and nutrition logs, weight logs with a trend chart, activity logs with a summary, grooming and dental logs with next-due reminders.
- **API:** 21 endpoints in `lifestyle.controller.ts`.
- **Frontend:** `/nutrition`, `/activity`, `/grooming`.
- **Models:** FeedingPlan, FeedingLog, NutritionLog, WeightLog, ActivityLog, GroomingLog, DentalLog, FoodCatalog.
- **Tests:** **only 7 of 21 endpoints have an integration test reference.** `lifestyle.service` line coverage was 36% in the last coverage run. No E2E coverage.
- **Status:** **IMPLEMENTED BUT NOT FULLY TESTED.** `DELETE /feeding-plans/:id` has no frontend caller. **The food catalog is empty** (0 rows).
- **UI issue:** `/grooming`, `/nutrition` and `/activity` do not render an error state when their queries fail. A failed load looks like an empty list.

## 32. Medical passport & data export
- **What it does:** a per-pet medical passport (PDF/JSON) and a full account export (data portability), generated by the worker and downloaded by signed link.
- **API:** `GET /pets/:petId/medical-passport`, `POST /pets/:petId/medical-passport/export`, `POST /account/export`, `GET /exports`, `GET /exports/:id/download`.
- **Frontend:** `/reports`.
- **Models:** DataExport.
- **Tests:** all 5 endpoints referenced in integration tests (passed today); E2E (previous).
- **Status:** **IMPLEMENTED BUT NOT FULLY TESTED** (the inline `GET …/medical-passport` has no frontend caller).

## 33. Access tiers (former subscriptions)
- **What it does:** admin-assigned access tiers with entitlements (for example the free tier's 2-pet limit), standard default tiers, an expiry job. No pricing or payment.
- **API:** `GET /subscriptions/me`, `GET /clinic/subscription`, `GET/PATCH /admin/plans`, `GET/POST /admin/subscriptions`, `POST /admin/subscriptions/:id/revoke`.
- **Frontend:** `/admin/subscriptions` only.
- **Status:** **IMPLEMENTED BUT NOT FULLY TESTED.** `GET /subscriptions/me` and `GET /clinic/subscription` are **BACKEND ONLY**: owners and clinics cannot see their tier or limits until they hit one (the API returns `402 PLAN_LIMIT_*`).

## 34. Reference catalogs
- **Data:** 8 species, 87 breeds, 13 vaccines (all source-cited in `seed-data.ts`). **0 medications, 0 foods.**
- **API:** `GET /species`, `GET /species/:code/breeds`, `GET /vaccines`, `GET /medications/catalog`, `GET /foods`, `GET /reference/settings` (cached, PERF-08), with admin CRUD.
- **Status:** species, breeds and vaccines implemented and used. **`GET /medications/catalog`, `GET /foods` and `GET /reference/settings` have no frontend caller** (BACKEND ONLY) and the first two return empty lists.

## 35. Teleconsultation
- **Status:** **PARTIALLY IMPLEMENTED.** A clinic can attach a video link to an appointment (`PATCH /clinic/appointments/:id/video`, untested), and the owner sees it. There is no built-in video service, scheduling of rooms, or recording; the requirements list teleconsultation as having no phase.

## 36. Payments
- **Status:** **Deliberately removed (out of scope).** Stripe code, routes, pricing pages and payment tables are gone (2 uncommitted migrations). A contract test asserts no payment paths exist.

## 37. Native mobile app
- **Status:** **NOT IMPLEMENTED by decision** (web-only product). The API supports a future native client: `POST /auth/token*` and socket tickets (see `docs/MOBILE_API.md`).

---

## Frontend page inventory (87 pages)
| Area | Pages |
|---|---|
| Marketing & public (21) | `/`, `/about`, `/features`, `/how-it-works`, `/for-clinics`, `/pet-health`, `/contact`, `/privacy`, `/terms`, `/blog`, `/blog/[slug]`, `/library`, `/library/[slug]`, `/help`, `/help/[slug]`, `/clinics`, `/clinics/[slug]`, `/doctors`, `/doctors/[doctorId]`, `/invitations/accept`, `/transfers/accept` |
| Auth (5) | `/login`, `/register`, `/verify-email`, `/forgot-password`, `/reset-password` |
| Pet owner (27) | `/dashboard`, `/onboarding`, `/pets`, `/pets/new`, `/pets/[petId]`, `/pets/[petId]/edit`, `/medical-records`, `/vaccinations`, `/medications`, `/laboratory`, `/appointments`, `/appointments/new`, `/appointments/[id]`, `/appointments/[id]/review`, `/nutrition`, `/activity`, `/grooming`, `/caregivers`, `/messages`, `/notifications`, `/assistant`, `/reports`, `/billing`, `/billing/invoices/[invoiceId]`, `/support`, `/settings`, `/register-clinic` |
| Clinic (20) | `/clinic/dashboard`, `appointments`, `calendar`, `patients`, `patients/[petId]`, `consultations`, `consultations/new`, `consultations/[consultationId]`, `prescriptions`, `pharmacy`, `inventory`, `laboratory`, `billing`, `messages`, `reviews`, `reports`, `staff`, `doctors`, `branches`, `settings` |
| Admin (14) | `/admin`, `dashboard`, `users`, `clinics`, `verification`, `doctors`, `catalogs`, `subscriptions`, `reviews`, `content`, `support`, `audit-logs`, `reports`, `settings` |

## Database inventory
109 Prisma models, 13 migrations (8 committed in the baseline; **5 untracked**: `20261125090000_audit_log_created_index`, `20261125120000_remove_payment_leftovers`, `20261125120100_remove_subscription_billing`, `20261125130000_email_verification_pending_password`, `20261125140000_tenant_rls_stage2`). The schema is valid (`prisma validate`), and `prisma migrate status` reports the test and development databases up to date with all 13 migrations.
