# PetCare: API test matrix

_Generated from the running application by `backend/test/integration/api-matrix.int-spec.ts`; the integration suite fails if this file is out of date._
_Regenerate: `WRITE_API_MATRIX=1 pnpm --filter backend exec jest --selectProjects integration -t "API test matrix"`._

## How each column is tested
- **Denied (sweeps):** `route-authorization.int-spec.ts` calls every route. Without credentials and with a forged token every non-public route must answer 401; platform routes 403 for an ordinary user; clinic routes 403 for a non-member, 403 for another clinic's admin through the header, and 400 `CLINIC_CONTEXT_REQUIRED` without a clinic context. The public and step-up route lists are pinned.
- **Object-level (BOLA):** `resource-isolation.int-spec.ts` creates real resources for owner A and clinic A, then sends each route a *valid* request (body synthesized from the DTO) aimed at those resources as owner B or as clinic B's admin. Every answer must be 403 or 404; a database fingerprint must be unchanged afterwards; and the victims must get a non-denial answer on the same reads (control).
- **Functional test:** a functional integration test (outside the sweeps) calls this method on this path (static scan of `http().<method>(`/api/v1/…`)` calls; calls built from variables are not counted, so the figure is conservative). ❌ means only the sweeps exercise it.

## Summary
| Routes | Public | In an object-level sweep | With a functional test |
|---|---|---|---|
| 356 | 38 | 194 | 356 (100%) |

## Routes
| Method | Path | Access | Denied (sweeps) | Object-level (BOLA) | Functional test |
|---|---|---|---|---|---|
| POST | `/account/export` | signed-in user | 401 | — | ✅ |
| DELETE | `/activity-logs/:id` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| GET | `/admin/analytics` | platform: platform:analytics.view | 401 · 403 non-admin | — | ✅ |
| GET | `/admin/audit-logs` | platform: platform:audit.view | 401 · 403 non-admin | — | ✅ |
| GET | `/admin/catalogs/:kind` | platform: platform:catalog.manage | 401 · 403 non-admin | — | ✅ |
| POST | `/admin/catalogs/:kind` | platform: platform:catalog.manage | 401 · 403 non-admin | — | ✅ |
| PATCH | `/admin/catalogs/:kind/:id` | platform: platform:catalog.manage | 401 · 403 non-admin | — | ✅ |
| GET | `/admin/clinics` | platform: platform:clinics.manage | 401 · 403 non-admin | — | ✅ |
| GET | `/admin/clinics/:id` | platform: platform:clinics.manage | 401 · 403 non-admin | — | ✅ |
| POST | `/admin/clinics/:id/verification` | platform: platform:clinics.verify · step-up | 401 · 403 non-admin | — | ✅ |
| GET | `/admin/content` | platform: platform:content.manage | 401 · 403 non-admin | — | ✅ |
| POST | `/admin/content` | platform: platform:content.manage | 401 · 403 non-admin | — | ✅ |
| GET | `/admin/content/:id` | platform: platform:content.manage | 401 · 403 non-admin | — | ✅ |
| PUT | `/admin/content/:id` | platform: platform:content.manage | 401 · 403 non-admin | — | ✅ |
| POST | `/admin/content/:id/status` | platform: platform:content.manage | 401 · 403 non-admin | — | ✅ |
| GET | `/admin/doctor-credentials` | platform: platform:doctors.verify | 401 · 403 non-admin | — | ✅ |
| POST | `/admin/doctor-credentials/:id` | platform: platform:doctors.verify · step-up | 401 · 403 non-admin | — | ✅ |
| GET | `/admin/drug-interactions` | platform: platform:clinical.review | 401 · 403 non-admin | — | ✅ |
| POST | `/admin/drug-interactions/:id/review` | platform: platform:clinical.review · step-up | 401 · 403 non-admin | — | ✅ |
| GET | `/admin/drug-interactions/sources` | platform: platform:catalog.manage | 401 · 403 non-admin | — | ✅ |
| POST | `/admin/drug-interactions/sources` | platform: platform:catalog.manage · step-up | 401 · 403 non-admin | — | ✅ |
| POST | `/admin/drug-interactions/sources/:id/active` | platform: platform:catalog.manage · step-up | 401 · 403 non-admin | — | ✅ |
| GET | `/admin/feature-flags` | platform: platform:settings.manage | 401 · 403 non-admin | — | ✅ |
| PUT | `/admin/feature-flags/:key` | platform: platform:settings.manage · step-up | 401 · 403 non-admin | — | ✅ |
| GET | `/admin/plans` | platform: platform:subscriptions.manage | 401 · 403 non-admin | — | ✅ |
| PATCH | `/admin/plans/:id` | platform: platform:subscriptions.manage · step-up | 401 · 403 non-admin | — | ✅ |
| GET | `/admin/queues` | platform: platform:analytics.view | 401 · 403 non-admin | — | ✅ |
| GET | `/admin/reviews` | platform: platform:reviews.moderate | 401 · 403 non-admin | — | ✅ |
| POST | `/admin/reviews/:id/moderate` | platform: platform:reviews.moderate | 401 · 403 non-admin | — | ✅ |
| GET | `/admin/settings` | platform: platform:settings.manage | 401 · 403 non-admin | — | ✅ |
| PUT | `/admin/settings/:key` | platform: platform:settings.manage · step-up | 401 · 403 non-admin | — | ✅ |
| GET | `/admin/subscriptions` | platform: platform:subscriptions.manage | 401 · 403 non-admin | — | ✅ |
| POST | `/admin/subscriptions` | platform: platform:subscriptions.manage · step-up | 401 · 403 non-admin | — | ✅ |
| POST | `/admin/subscriptions/:id/revoke` | platform: platform:subscriptions.manage · step-up | 401 · 403 non-admin | — | ✅ |
| GET | `/admin/support` | platform: platform:support.manage | 401 · 403 non-admin | — | ✅ |
| GET | `/admin/support/:id` | platform: platform:support.manage | 401 · 403 non-admin | — | ✅ |
| PATCH | `/admin/support/:id` | platform: platform:support.manage | 401 · 403 non-admin | — | ✅ |
| POST | `/admin/support/:id/messages` | platform: platform:support.manage | 401 · 403 non-admin | — | ✅ |
| GET | `/admin/users` | platform: platform:users.manage | 401 · 403 non-admin | — | ✅ |
| GET | `/admin/users/:id` | platform: platform:users.manage | 401 · 403 non-admin | — | ✅ |
| POST | `/admin/users/:id/roles` | platform: platform:admins.manage · step-up | 401 · 403 non-admin | — | ✅ |
| POST | `/admin/users/:id/status` | platform: platform:users.manage · step-up | 401 · 403 non-admin | — | ✅ |
| GET | `/appointments` | signed-in user | 401 | — | ✅ |
| POST | `/appointments` | signed-in user · verified email | 401 | ✅ stranger → 403/404 | ✅ |
| GET | `/appointments/:appointmentId` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| PATCH | `/appointments/:appointmentId` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/appointments/:appointmentId/accept-proposal` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/appointments/:appointmentId/cancel` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/appointments/:appointmentId/check-in` | clinic: clinic:appointments.manage | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| POST | `/appointments/:appointmentId/complete` | clinic: clinic:appointments.manage | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| POST | `/appointments/:appointmentId/reschedule` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/appointments/:appointmentId/review` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/appointments/hold` | signed-in user · verified email | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/assistant/chat` | signed-in user | 401 | — | ✅ |
| DELETE | `/assistant/conversations` | signed-in user | 401 | — | ✅ |
| GET | `/assistant/conversations` | signed-in user | 401 | — | ✅ |
| DELETE | `/assistant/conversations/:id` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| GET | `/assistant/conversations/:id` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| GET | `/assistant/status` | signed-in user | 401 | — | ✅ |
| POST | `/auth/change-password` | signed-in user | 401 | — | ✅ |
| POST | `/auth/delete-account` | signed-in user | 401 | — | ✅ |
| POST | `/auth/forgot-password` | public | — | — | ✅ |
| GET | `/auth/google` | public | — | — | ✅ |
| GET | `/auth/google/callback` | public | — | — | ✅ |
| POST | `/auth/login` | public | — | — | ✅ |
| GET | `/auth/login-history` | signed-in user | 401 | — | ✅ |
| POST | `/auth/logout` | signed-in user | 401 | — | ✅ |
| POST | `/auth/logout-all` | signed-in user | 401 | — | ✅ |
| GET | `/auth/me` | signed-in user | 401 | — | ✅ |
| PATCH | `/auth/me` | signed-in user | 401 | — | ✅ |
| POST | `/auth/mfa/disable` | signed-in user · step-up | 401 | — | ✅ |
| POST | `/auth/mfa/enable` | signed-in user | 401 | — | ✅ |
| POST | `/auth/mfa/setup` | signed-in user · step-up | 401 | — | ✅ |
| GET | `/auth/providers` | public | — | — | ✅ |
| POST | `/auth/refresh` | public | — | — | ✅ |
| POST | `/auth/register` | public | — | — | ✅ |
| POST | `/auth/resend-verification` | signed-in user | 401 | — | ✅ |
| POST | `/auth/reset-password` | public | — | — | ✅ |
| GET | `/auth/sessions` | signed-in user | 401 | — | ✅ |
| DELETE | `/auth/sessions/:sessionId` | signed-in user | 401 | excluded: Session ids are per user; revoking another user's session is asserted in auth.int-spec. | ✅ |
| POST | `/auth/socket-ticket` | signed-in user | 401 | — | ✅ |
| GET | `/auth/step-up` | signed-in user | 401 | — | ✅ |
| POST | `/auth/step-up` | signed-in user | 401 | — | ✅ |
| POST | `/auth/token` | public | — | — | ✅ |
| POST | `/auth/token/refresh` | public | — | — | ✅ |
| POST | `/auth/token/revoke` | public | — | — | ✅ |
| POST | `/auth/verify-email` | public | — | — | ✅ |
| DELETE | `/care-assignments/:id` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| GET | `/clinic/appointments` | clinic: clinic:appointments.view | 401 · 403 non-member · 403 other clinic · 400 no context | — | ✅ |
| POST | `/clinic/appointments` | clinic: clinic:appointments.manage | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| GET | `/clinic/appointments/:appointmentId` | clinic: clinic:appointments.view | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| POST | `/clinic/appointments/:appointmentId/:action` | clinic: clinic:appointments.manage | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| POST | `/clinic/appointments/:appointmentId/notes` | clinic: clinic:appointments.manage or clinic:clinical.write | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| POST | `/clinic/appointments/:appointmentId/reschedule` | clinic: clinic:appointments.manage | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| PATCH | `/clinic/appointments/:appointmentId/video` | clinic: clinic:appointments.manage | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| POST | `/clinic/branches` | clinic: clinic:settings.manage | 401 · 403 non-member · 403 other clinic · 400 no context | — | ✅ |
| PATCH | `/clinic/branches/:id` | clinic: clinic:settings.manage | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| PUT | `/clinic/branches/:id/opening-hours` | clinic: clinic:settings.manage | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| GET | `/clinic/calendar` | clinic: clinic:appointments.view | 401 · 403 non-member · 403 other clinic · 400 no context | — | ✅ |
| GET | `/clinic/consultations` | clinic: clinic:clinical.read | 401 · 403 non-member · 403 other clinic · 400 no context | — | ✅ |
| POST | `/clinic/consultations` | clinic: clinic:clinical.write | 401 · 403 non-member · 403 other clinic · 400 no context | — | ✅ |
| GET | `/clinic/consultations/:id` | clinic: clinic:clinical.read | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| PATCH | `/clinic/consultations/:id` | clinic: clinic:clinical.write | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| POST | `/clinic/consultations/:id/amendments` | clinic: clinic:clinical.sign | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| POST | `/clinic/consultations/:id/diagnoses` | clinic: clinic:clinical.sign | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| DELETE | `/clinic/consultations/:id/diagnoses/:diagnosisId` | clinic: clinic:clinical.sign | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| POST | `/clinic/consultations/:id/observations` | clinic: clinic:clinical.write | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| POST | `/clinic/consultations/:id/sign` | clinic: clinic:clinical.sign | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| POST | `/clinic/consultations/:id/treatments` | clinic: clinic:clinical.write | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| PATCH | `/clinic/consultations/treatments/:treatmentId` | clinic: clinic:clinical.write | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| GET | `/clinic/conversations` | clinic: clinic:messages.manage | 401 · 403 non-member · 403 other clinic · 400 no context | — | ✅ |
| GET | `/clinic/conversations/:id` | clinic: clinic:messages.manage | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| POST | `/clinic/conversations/:id/attachments` | clinic: clinic:messages.manage | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| POST | `/clinic/conversations/:id/attachments/:attachmentId/complete` | clinic: clinic:messages.manage | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| GET | `/clinic/conversations/:id/attachments/:attachmentId/download` | clinic: clinic:messages.manage | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| POST | `/clinic/conversations/:id/messages` | clinic: clinic:messages.manage | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| POST | `/clinic/conversations/:id/status` | clinic: clinic:messages.manage | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| GET | `/clinic/dashboard` | clinic: any member | 401 · 403 non-member · 403 other clinic · 400 no context | — | ✅ |
| POST | `/clinic/departments` | clinic: clinic:settings.manage | 401 · 403 non-member · 403 other clinic · 400 no context | — | ✅ |
| DELETE | `/clinic/departments/:id` | clinic: clinic:settings.manage | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| GET | `/clinic/doctors` | clinic: any member | 401 · 403 non-member · 403 other clinic · 400 no context | — | ✅ |
| POST | `/clinic/doctors` | clinic: clinic:doctors.manage | 401 · 403 non-member · 403 other clinic · 400 no context | — | ✅ |
| PATCH | `/clinic/doctors/:id` | clinic: clinic:doctors.manage | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| POST | `/clinic/doctors/:id/credentials` | clinic: clinic:doctors.manage | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| POST | `/clinic/doctors/:id/leave` | clinic: clinic:doctors.manage | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| DELETE | `/clinic/doctors/:id/leave/:leaveId` | clinic: clinic:doctors.manage | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| PUT | `/clinic/doctors/:id/schedule` | clinic: clinic:doctors.manage | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| GET | `/clinic/documents/:documentId/download` | clinic: clinic:clinical.read or clinic:lab.process | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| POST | `/clinic/documents/:documentId/versions/:version/complete` | clinic: clinic:clinical.write or clinic:lab.process | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| POST | `/clinic/holidays` | clinic: clinic:settings.manage | 401 · 403 non-member · 403 other clinic · 400 no context | — | ✅ |
| DELETE | `/clinic/holidays/:id` | clinic: clinic:settings.manage | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| GET | `/clinic/inventory` | clinic: clinic:inventory.manage | 401 · 403 non-member · 403 other clinic · 400 no context | — | ✅ |
| POST | `/clinic/inventory` | clinic: clinic:inventory.manage | 401 · 403 non-member · 403 other clinic · 400 no context | — | ✅ |
| PATCH | `/clinic/inventory/:id` | clinic: clinic:inventory.manage | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| POST | `/clinic/inventory/:id/adjust` | clinic: clinic:inventory.manage | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| GET | `/clinic/inventory/:id/movements` | clinic: clinic:inventory.manage | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| POST | `/clinic/inventory/:id/receive` | clinic: clinic:inventory.manage | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| GET | `/clinic/invoices` | clinic: clinic:billing.view | 401 · 403 non-member · 403 other clinic · 400 no context | — | ✅ |
| POST | `/clinic/invoices` | clinic: clinic:billing.manage | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| GET | `/clinic/invoices/:invoiceId` | clinic: clinic:billing.view | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| PATCH | `/clinic/invoices/:invoiceId` | clinic: clinic:billing.manage | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| POST | `/clinic/invoices/:invoiceId/issue` | clinic: clinic:billing.manage | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| GET | `/clinic/invoices/:invoiceId/pdf` | clinic: clinic:billing.view | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| POST | `/clinic/invoices/:invoiceId/void` | clinic: clinic:billing.manage | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| GET | `/clinic/invoices/draft-from-appointment/:appointmentId` | clinic: clinic:billing.manage | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| GET | `/clinic/lab-orders` | clinic: clinic:lab.order or clinic:lab.process or clinic:lab.review | 401 · 403 non-member · 403 other clinic · 400 no context | — | ✅ |
| GET | `/clinic/lab-orders/:orderId` | clinic: clinic:lab.order or clinic:lab.process or clinic:lab.review | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| POST | `/clinic/lab-orders/:orderId/status` | clinic: clinic:lab.process or clinic:lab.order | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| POST | `/clinic/lab-results/:resultId/review` | clinic: clinic:lab.review | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| GET | `/clinic/patients` | clinic: clinic:patients.view | 401 · 403 non-member · 403 other clinic · 400 no context | — | ✅ |
| POST | `/clinic/patients` | clinic: clinic:appointments.manage or clinic:clinical.write | 401 · 403 non-member · 403 other clinic · 400 no context | — | ✅ |
| GET | `/clinic/patients/:petId` | clinic: clinic:patients.view | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| POST | `/clinic/patients/:petId/allergies` | clinic: clinic:clinical.write | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| POST | `/clinic/patients/:petId/conditions` | clinic: clinic:clinical.write | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| GET | `/clinic/patients/:petId/documents` | clinic: clinic:clinical.read | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| POST | `/clinic/patients/:petId/documents` | clinic: clinic:clinical.write or clinic:lab.process | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| POST | `/clinic/patients/:petId/vaccinations` | clinic: clinic:clinical.write | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| POST | `/clinic/pets/:petId/interaction-check` | clinic: clinic:prescriptions.write | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| GET | `/clinic/pharmacy/orders` | clinic: clinic:pharmacy.manage | 401 · 403 non-member · 403 other clinic · 400 no context | — | ✅ |
| POST | `/clinic/pharmacy/orders` | clinic: clinic:pharmacy.manage | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| POST | `/clinic/pharmacy/orders/:id/cancel` | clinic: clinic:pharmacy.manage | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| POST | `/clinic/pharmacy/orders/:id/dispense` | clinic: clinic:pharmacy.manage | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| GET | `/clinic/prescriptions` | clinic: clinic:prescriptions.read | 401 · 403 non-member · 403 other clinic · 400 no context | — | ✅ |
| GET | `/clinic/prescriptions/:prescriptionId` | clinic: clinic:prescriptions.read | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| PATCH | `/clinic/prescriptions/:prescriptionId` | clinic: clinic:prescriptions.write | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| POST | `/clinic/prescriptions/:prescriptionId/discontinue` | clinic: clinic:prescriptions.write | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| GET | `/clinic/profile` | clinic: any member | 401 · 403 non-member · 403 other clinic · 400 no context | — | ✅ |
| PATCH | `/clinic/profile` | clinic: clinic:settings.manage | 401 · 403 non-member · 403 other clinic · 400 no context | — | ✅ |
| GET | `/clinic/reports` | clinic: clinic:reports.view | 401 · 403 non-member · 403 other clinic · 400 no context | — | ✅ |
| GET | `/clinic/reviews` | clinic: clinic:reviews.respond | 401 · 403 non-member · 403 other clinic · 400 no context | — | ✅ |
| POST | `/clinic/reviews/:id/flag` | clinic: clinic:reviews.respond | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| POST | `/clinic/reviews/:id/respond` | clinic: clinic:reviews.respond | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| GET | `/clinic/services` | clinic: any member | 401 · 403 non-member · 403 other clinic · 400 no context | — | ✅ |
| POST | `/clinic/services` | clinic: clinic:services.manage or clinic:settings.manage | 401 · 403 non-member · 403 other clinic · 400 no context | — | ✅ |
| PATCH | `/clinic/services/:id` | clinic: clinic:services.manage or clinic:settings.manage | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| PUT | `/clinic/settings` | clinic: clinic:settings.manage | 401 · 403 non-member · 403 other clinic · 400 no context | — | ✅ |
| GET | `/clinic/staff` | clinic: clinic:staff.manage or clinic:appointments.manage | 401 · 403 non-member · 403 other clinic · 400 no context | — | ✅ |
| POST | `/clinic/staff` | clinic: clinic:staff.manage | 401 · 403 non-member · 403 other clinic · 400 no context | — | ✅ |
| PATCH | `/clinic/staff/:id` | clinic: clinic:staff.manage | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| GET | `/clinic/subscription` | clinic: clinic:settings.manage | 401 · 403 non-member · 403 other clinic · 400 no context | — | ✅ |
| PATCH | `/clinic/vaccinations/:id` | clinic: clinic:clinical.write | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| POST | `/clinic/verification/documents` | clinic: clinic:settings.manage | 401 · 403 non-member · 403 other clinic · 400 no context | — | ✅ |
| GET | `/clinic/verification/documents/:documentId/download` | clinic: clinic:settings.manage | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| POST | `/clinic/verification/documents/:documentId/versions/:version/complete` | clinic: clinic:settings.manage | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| POST | `/clinic/verification/submit` | clinic: clinic:settings.manage | 401 · 403 non-member · 403 other clinic · 400 no context | — | ✅ |
| GET | `/clinics` | public | — | — | ✅ |
| POST | `/clinics` | signed-in user | 401 | — | ✅ |
| GET | `/clinics/:clinicId` | public | — | — | ✅ |
| PATCH | `/clinics/:clinicId` | clinic: clinic:settings.manage | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| GET | `/clinics/:clinicId/availability` | public | — | — | ✅ |
| GET | `/clinics/:clinicId/doctors` | public | — | — | ✅ |
| GET | `/clinics/:clinicId/services` | public | — | — | ✅ |
| GET | `/content` | public | — | — | ✅ |
| GET | `/content/:slug` | public | — | — | ✅ |
| GET | `/conversations` | signed-in user | 401 | — | ✅ |
| POST | `/conversations` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| GET | `/conversations/:id` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/conversations/:id/attachments` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/conversations/:id/attachments/:attachmentId/complete` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| GET | `/conversations/:id/attachments/:attachmentId/download` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/conversations/:id/messages` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| GET | `/conversations/clinics` | signed-in user | 401 | — | ✅ |
| GET | `/conversations/unread` | signed-in user | 401 | — | ✅ |
| GET | `/dashboard/owner` | signed-in user | 401 | — | ✅ |
| DELETE | `/dental-logs/:id` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| GET | `/doctors` | public | — | — | ✅ |
| GET | `/doctors/:doctorId` | public | — | — | ✅ |
| DELETE | `/documents/:documentId` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| GET | `/documents/:documentId` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| GET | `/documents/:documentId/download` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/documents/:documentId/versions` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/documents/:documentId/versions/:version/complete` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| GET | `/exports` | signed-in user | 401 | — | ✅ |
| GET | `/exports/:id/download` | signed-in user | 401 | excluded: Signed, single-purpose link flow; the stranger case is asserted in owner-health.int-spec. | ✅ |
| DELETE | `/feeding-plans/:id` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| PATCH | `/feeding-plans/:id` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| GET | `/files/:token` | public | — | — | ✅ |
| PUT | `/files/:token` | public | — | — | ✅ |
| GET | `/foods` | public | — | — | ✅ |
| GET | `/geocode` | public | — | — | ✅ |
| DELETE | `/grooming-logs/:id` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| GET | `/health/live` | public | — | — | ✅ |
| GET | `/health/ready` | public | — | — | ✅ |
| GET | `/health/workers` | public | — | — | ✅ |
| DELETE | `/household-invitations/:id` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| GET | `/households` | signed-in user | 401 | — | ✅ |
| POST | `/households` | signed-in user | 401 | — | ✅ |
| PATCH | `/households/:id` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| GET | `/households/:id/activity` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| GET | `/households/:id/care-calendar` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/households/:id/invitations` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| DELETE | `/households/:id/members/:userId` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| PATCH | `/import-suggestions/:suggestionId` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/import-suggestions/:suggestionId/confirm` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/import-suggestions/:suggestionId/reject` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| GET | `/imports/:importId` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/invitations/accept` | signed-in user | 401 | — | ✅ |
| GET | `/invitations/preview` | public | — | — | ✅ |
| GET | `/invoices` | signed-in user | 401 | — | ✅ |
| GET | `/invoices/:invoiceId` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| GET | `/invoices/:invoiceId/pdf` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/lab-orders` | clinic: clinic:lab.order | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| POST | `/lab-orders/:orderId/results` | clinic: clinic:lab.process or clinic:lab.review | 401 · 403 non-member · 403 other clinic · 400 no context | ✅ other clinic → 403/404 | ✅ |
| GET | `/lab-results/:resultId` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| DELETE | `/medical-records/:recordId` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| GET | `/medical-records/:recordId` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| PATCH | `/medical-records/:recordId` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/medication-schedules/:scheduleId/logs` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| GET | `/medications/catalog` | public | — | — | ✅ |
| GET | `/medications/doses` | signed-in user | 401 | — | ✅ |
| GET | `/notification-preferences` | signed-in user | 401 | — | ✅ |
| PUT | `/notification-preferences` | signed-in user | 401 | — | ✅ |
| GET | `/notifications` | signed-in user | 401 | — | ✅ |
| POST | `/notifications/:id/read` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/notifications/read-all` | signed-in user | 401 | — | ✅ |
| GET | `/notifications/unread-count` | signed-in user | 401 | — | ✅ |
| DELETE | `/pet-transfers/:id` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/pet-transfers/:id/accept` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/pet-transfers/:id/decline` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/pet-transfers/accept` | signed-in user | 401 | — | ✅ |
| POST | `/pet-transfers/decline` | signed-in user | 401 | — | ✅ |
| GET | `/pet-transfers/incoming` | signed-in user | 401 | — | ✅ |
| GET | `/pet-transfers/preview` | public | — | — | ✅ |
| GET | `/pets` | signed-in user | 401 | — | ✅ |
| POST | `/pets` | signed-in user | 401 | — | ✅ |
| DELETE | `/pets/:petId` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| GET | `/pets/:petId` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| PATCH | `/pets/:petId` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| PUT | `/pets/:petId/access/:userId` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| GET | `/pets/:petId/activity` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/pets/:petId/activity` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| GET | `/pets/:petId/activity/summary` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/pets/:petId/allergies` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| DELETE | `/pets/:petId/allergies/:id` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| PATCH | `/pets/:petId/allergies/:id` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| GET | `/pets/:petId/care-assignments` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/pets/:petId/care-assignments` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| GET | `/pets/:petId/clinic-access` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/pets/:petId/clinic-access` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| DELETE | `/pets/:petId/clinic-access/:clinicId` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/pets/:petId/conditions` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| DELETE | `/pets/:petId/conditions/:id` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| PATCH | `/pets/:petId/conditions/:id` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| GET | `/pets/:petId/dental` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/pets/:petId/dental` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| GET | `/pets/:petId/documents` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/pets/:petId/documents` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/pets/:petId/emergency-contacts` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| DELETE | `/pets/:petId/emergency-contacts/:id` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| GET | `/pets/:petId/feeding-logs` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/pets/:petId/feeding-logs` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| GET | `/pets/:petId/feeding-plans` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/pets/:petId/feeding-plans` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| GET | `/pets/:petId/grooming` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/pets/:petId/grooming` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/pets/:petId/identifiers` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| DELETE | `/pets/:petId/identifiers/:id` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| GET | `/pets/:petId/imports` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/pets/:petId/imports` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/pets/:petId/insurance` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| DELETE | `/pets/:petId/insurance/:id` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| PATCH | `/pets/:petId/insurance/:id` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| GET | `/pets/:petId/lab-results` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/pets/:petId/lab-results` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| GET | `/pets/:petId/medical-passport` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/pets/:petId/medical-passport/export` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| GET | `/pets/:petId/medical-records` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/pets/:petId/medical-records` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| GET | `/pets/:petId/medication-logs` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/pets/:petId/medications` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| GET | `/pets/:petId/nutrition-logs` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/pets/:petId/nutrition-logs` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/pets/:petId/photo/complete` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/pets/:petId/photo/upload-url` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| GET | `/pets/:petId/prescriptions` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| GET | `/pets/:petId/preventive-care` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/pets/:petId/preventive-care` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/pets/:petId/restore` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| GET | `/pets/:petId/share-links` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/pets/:petId/share-links` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| GET | `/pets/:petId/timeline` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| GET | `/pets/:petId/transfers` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/pets/:petId/transfers` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| GET | `/pets/:petId/vaccinations` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/pets/:petId/vaccinations` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| GET | `/pets/:petId/vaccinations/certificate` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| GET | `/pets/:petId/weight` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/pets/:petId/weight` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/prescriptions` | clinic: clinic:prescriptions.write | 401 · 403 non-member · 403 other clinic · 400 no context | — | ✅ |
| GET | `/prescriptions/:prescriptionId` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| PATCH | `/prescriptions/:prescriptionId` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/prescriptions/:prescriptionId/discontinue` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| PATCH | `/preventive-care/:planId` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/preventive-care/:planId/doses` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| DELETE | `/preventive-doses/:doseId` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| DELETE | `/push-subscriptions` | signed-in user | 401 | — | ✅ |
| POST | `/push-subscriptions` | signed-in user | 401 | — | ✅ |
| POST | `/push/ack` | public | — | — | ✅ |
| GET | `/push/public-key` | signed-in user | 401 | — | ✅ |
| GET | `/reference/settings` | public | — | — | ✅ |
| POST | `/reviews/:id/report` | signed-in user | 401 | excluded: By design: published reviews are public and any signed-in user may report one (operations.int-spec). | ✅ |
| POST | `/share-links/:linkId/revoke` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| GET | `/shared/:token` | public | — | — | ✅ |
| GET | `/shared/:token/documents/:documentId` | public | — | — | ✅ |
| GET | `/species` | public | — | — | ✅ |
| GET | `/species/:code/breeds` | public | — | — | ✅ |
| GET | `/subscriptions/me` | signed-in user | 401 | — | ✅ |
| GET | `/support/tickets` | signed-in user | 401 | — | ✅ |
| POST | `/support/tickets` | signed-in user | 401 | — | ✅ |
| GET | `/support/tickets/:id` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| POST | `/support/tickets/:id/messages` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| DELETE | `/vaccinations/:id` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| PATCH | `/vaccinations/:id` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
| GET | `/vaccinations/upcoming` | signed-in user | 401 | — | ✅ |
| GET | `/vaccines` | public | — | — | ✅ |
| DELETE | `/weight-logs/:id` | signed-in user | 401 | ✅ stranger → 403/404 | ✅ |
