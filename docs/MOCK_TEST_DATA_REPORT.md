# PetCare: QA test data report

_Created 2026-11-26. All QA data lives in an **isolated environment**. No development, test, E2E or production data was read, changed or deleted._

## Isolated environment
| Item | Value |
|---|---|
| Database | `petcare_qa` (new, local PostgreSQL 15), migrated with the 13 committed migrations and seeded with reference data and the demo accounts (`prisma/seed.ts`, `SEED_DEMO=true`) |
| Runtime database role | `petcare_app` (NOSUPERUSER, **NOBYPASSRLS**), so row-level security is enforced during all QA testing |
| Redis | DB index 3, queue prefix `petcare-qa` (dev uses 0, tests 1, E2E 2) |
| API / worker | `node dist/main.js` / `node dist/worker.js`, `NODE_ENV=development`, port 4000 |
| Web | `next dev -p 3000` (development configuration); the browser calls `/api/v1` on the same origin and Next rewrites it to the API |
| Email | `log` driver (`~/.petcare/mail`), so verification and invitation links are real and readable by the seeder |
| Reset | drop and recreate `petcare_qa` + `redis-cli -n 3 flushdb` + migrate + seed + `scripts/qa-seed.ts` |

## How the data was created
`backend/scripts/qa-seed.ts` creates everything **through the public API**, like a real client. It registers users, verifies them through the emailed link, signs in, registers clinics, uploads verification documents, gets them approved by a platform admin (with step-up), and runs the real clinical workflows. It refuses to run against anything but `localhost` and waits for `Retry-After` when rate-limited instead of loosening limits. No frontend mock responses exist anywhere. The UI shows only what the API returns.

```bash
cd backend
QA_API=http://localhost:4000 QA_OUT=/path/qa-accounts.json npx tsx scripts/qa-seed.ts
```

## Test accounts
All QA passwords: `Harbour-Lantern-57`. Demo accounts (from the seed): password `DemoPassword123`.

| Account | Role | Data |
|---|---|---|
| qa.amelia@qa.petcare.test | Pet owner | Bella (dog, allergy, insurance, emergency contact, 8 weight points, 14 days of activity, feeding plan, grooming/dental with reminders, document, owner note), Max (puppy, pending booking), Luna (senior cat, kidney disease, owner medication, completed visit); household "The Hart household" with a pet sitter |
| qa.rahul@qa.petcare.test | Pet owner | Milo (cat; completed visit, released lab results with an out-of-range ALT, message thread with the clinic), Rocky (pending booking, urgent urinalysis order, draft invoice) |
| qa.sofia@qa.petcare.test | Pet owner | Coco (cat; completed visit, review, support ticket about an invoice) |
| qa.daniel@qa.petcare.test | Pet owner | Thumper (rabbit; **large history**: 60 weight logs and 30 activity sessions), support ticket |
| qa.zoe@qa.petcare.test | Pet owner | Biscuit (dog) shared with Northern Paws; confirmed booking there |
| qa.hannah@qa.petcare.test | Pet owner | **No pets** (empty states), support ticket |
| qa.liam@qa.petcare.test | Pet sitter | Time-limited (14 days) access to Bella and Max: view profile and records, edit care logs; walking assignment |
| qa.grace@qa.petcare.test | Clinic admin + vet | Riverside Veterinary Hospital (London), verified |
| qa.priya@qa.petcare.test | Veterinarian | Riverside; own doctor profile, schedule and pending licence credential |
| qa.tom@qa.petcare.test | Receptionist | Riverside |
| qa.ana@qa.petcare.test | Lab technician | Riverside; processed Milo’s lab order |
| qa.marcus@qa.petcare.test | Pharmacist | Riverside; dispensed Bella’s meloxicam |
| qa.ewan@qa.petcare.test | Clinic admin + vet | Northern Paws Clinic (Manchester), verified |
| admin@demo.petcare.local | Platform admin | Approved the QA clinics, published the QA articles |
| vet@ / reception@ / owner@demo.petcare.local | Demo | Demo clinic and demo pets from the seed |

Names deliberately include non-ASCII and punctuation (`Sofía`, `Zoë`, `Daniel O'Connor`) to catch encoding and escaping problems.

## Data per module (rows in `petcare_qa` after seeding, before the browser workflows)
| Module | Records |
|---|---|
| Users / households / members | 17 / 17 / 18 (one pet-sitter grant on 2 pets, one care assignment) |
| Clinics / branches / staff / doctors / services | 3 (2 QA + demo) / 3 / 8 / 6 / 11 |
| Pets | 10 (dogs, cats, a rabbit; breeds from the catalog and free text; one with estimated age) |
| Health profile | 2 allergies, 1 chronic condition, 1 insurance policy, 1 emergency contact |
| Vaccinations | 3: one **due in 10 days**, one **overdue** (2025-10-01), one current |
| Medical records / documents | 5 (owner note, signed clinic records) / 3 (verification certificates, owner history PDF) |
| Appointments | 8: **4 completed today** (book → confirm → check-in → consultation → sign), 3 pending, 1 confirmed |
| Consultations / diagnoses / treatments | 4 signed SOAP records with vitals, diagnosis, plan and follow-up / 4 / 4 |
| Prescriptions / pharmacy | 2 (clinic meloxicam with a refill; owner-entered benazepril) / 1 dispensed order (stock decremented) |
| Laboratory | 2 orders (one released with 3 values incl. an out-of-range ALT, one urgent pending) / 1 result |
| Invoices | 3 (2 issued from appointment drafts with VAT, 1 draft) |
| Inventory | **30 items** (paging), 28 batches; every 5th item **below its reorder level**, every 7th **expiring within 20 days** |
| Reviews | 3 verified (5, 4 and 5 stars), one with a clinic response |
| Content | **5 blog posts**, 5 library and 4 help articles published (the seed adds 3 library + 3 help; QA adds the rest) |
| Messaging / support | 1 conversation with 3 messages / 3 tickets |
| Lifestyle | 82 weight logs, 45 activity sessions, feeding plan + log, nutrition note, grooming + dental with next-due reminders |
| Notifications / reminders / audit | 41 / 25 / 183 |

The browser workflows (CHROME_E2E_TEST_REPORT.md) add more records: pets with XSS payloads (removed afterwards), vaccinations (deleted), weight entries, support tickets, messages, a stock receipt, a published blog post and a confirmed booking.

## Valid, invalid and edge cases covered by this data
- **Empty states:** Hannah (no pets, no appointments, no invoices, no messages).
- **Large lists and paging:** 30 inventory items (page size 25), 60 weight logs, 30 activity sessions.
- **Due, overdue and future:** vaccinations, grooming/dental next-due dates, a holiday in 40 days.
- **Thresholds:** low stock and expiring batches; an out-of-range lab value flagged HIGH.
- **Permissions:** six clinic roles, a time-limited pet sitter, a platform admin, and an owner with no relationship to the others' pets.
- **Invalid input** is exercised by the tests, not stored: the backend suites send invalid bodies to every route, and the browser workflows submit empty forms and XSS payloads.
