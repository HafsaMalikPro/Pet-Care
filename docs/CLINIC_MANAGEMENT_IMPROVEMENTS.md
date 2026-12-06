# Clinic management improvements

_26 November 2026. The clinic-side evidence is secondary (S-01, S-03, S-04 in `REVIEW_EVIDENCE_DATABASE.md`)._

## Verified in this and earlier rounds
| Brief item | Status | Evidence of verification |
|---|---|---|
| Double bookings prevented at database level | ✅ exclusion constraints per doctor and per pet. **Hardened this round:** concurrent bookings no longer deadlock (ordered advisory locks plus retry), and every contender gets 201 or 409 | `appointments.int-spec.ts`: 12-way contention (BUG-08/09) |
| Day, week and month calendar; doctor availability; branch and service scheduling | ✅ | Chrome clinic workflows |
| Requests, confirmations, rescheduling, cancellations, check-in, no-show | ✅ state machine with history; **new test:** completing a visit leaves no reminders | `appointments.int-spec.ts` |
| Staff roles, permissions, schedules, leave, branch assignment, audit log | ✅ | `clinic-setup`, `route-authorization` |
| Laboratory workflow with vet review and owner notification | ✅ | `emr.int-spec.ts`, Chrome |
| Pharmacy and inventory: batches, expiry, low stock, dispensing against prescriptions, movement ledger | ✅ | `clinic-operations`, Chrome inventory workflow |
| Invoices: services, medication lines, discounts, tax, status (issued/void) | ✅. Payments and refunds out of scope by decision | `billing` tests |
| Dashboards and reports on large data | ✅ p95 ≤ 125 ms at 40 users on 20k invoices and 5k stock items, after an invoice index was added | `LOAD_TEST_RESULTS.md` |

## Proposals (not implemented)
| # | Proposal | Lead | Notes |
|---|---|---|---|
| CM-1 | Merge duplicate client accounts (clinic-initiated, with owner approval) | S-04 (unverified) | Owner accounts are self-owned in PetCare. A merge needs owner consent and careful history handling, so it needs a product decision first |
| CM-2 | Phone-first front-desk view (today's arrivals, check-in in one tap) | S-03 (unverified) | Layouts are responsive already; this would be a dedicated compact view |
| CM-3 | Payment status and refund tracking | brief | **Out of scope by the existing decision** (no payments). Not started |
