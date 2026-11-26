# Veterinary portal improvements

_26 November 2026. **The evidence for clinic-side complaints is secondary only** (Capterra blocked automated access; see S-01 to S-03 in `REVIEW_EVIDENCE_DATABASE.md`). No veterinary features were changed in this round. This document records what exists and what is proposed._

## What exists (implemented and tested)
| Area | Status |
|---|---|
| Patient search and registration | ✅ patient list with search; register a patient from the clinic |
| History at a glance | ✅ patient page with allergies, conditions, vaccinations and documents; owner consent decides basic vs full history |
| Consultations | ✅ SOAP with autosaved drafts, vitals, diagnoses, treatments with status, signing (locks the record), audited amendments, follow-ups with reminders |
| Prescriptions | ✅ prescribe, change and discontinue, with owner reminders updated automatically; pharmacy dispensing with refill limits |
| Laboratory | ✅ orders → status workflow → results with reference ranges → vet review before release to the owner |
| AI | The owner-facing assistant only, with a safety layer (no diagnosis or dosing). **No AI in clinical records**, by design |

## Proposals (not implemented), ranked
| # | Proposal | Evidence | Frontend | Backend | Database | Security | Tests | Acceptance | Metric |
|---|---|---|---|---|---|---|---|---|---|
| VP-1 | **Consultation templates** (per clinic: SOAP text blocks, default treatments) | S-01/S-02 speed and ease (unverified) | Template picker in the consultation editor | CRUD under the clinic scope (`clinic:consultations.manage`) | `consultation_templates` (clinic RLS policy) | Clinic-tenant RLS like other clinic tables | Clinic isolation sweep, template apply | Applying a template fills a draft without overwriting typed text | Median time from start to signed consultation |
| VP-2 | **Clinical task queue**: labs awaiting review, unsigned consultations older than 24 h, follow-ups due | brief | Queue page and dashboard counts | Read-only aggregation over existing tables | none | Existing clinic permissions | Counts match the data; other clinics' items never appear | Every pending item is reachable in one click | Lab results released within 24 h of arrival |
| VP-3 | **Patient summary card** on the consultation screen (allergies, active meds, last visit) | brief | Side panel | Existing endpoints | none | Respects owner consent scope | UI test | Allergies visible without leaving the consultation | — |
| VP-4 | **Medication interaction warnings** | brief | Warnings at prescribing | Needs a **validated professional drug-interaction source** with a licence | Reference tables | Clinical safety review | — | — | — |

VP-4 needs a clinical and licensing decision (which database, and who validates it). It is not started, and no ad-hoc interaction data will be invented.
