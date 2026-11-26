# Admin portal improvements

_26 November 2026. No competitor evidence was collected for platform administration (competitors don't expose it). This round made no admin feature changes; the review below is against the brief._

| Brief item | Status |
|---|---|
| User, clinic, vet and clinic verification management | ✅ (verification documents downloadable; vet credential review) |
| Role and permission management | ✅ platform roles; sensitive changes need re-authentication (step-up) and are audited |
| Content and medical catalogs | ✅ CRUD. 🟡 the medication and food catalogs are empty (content work, `REMAINING_WORK.md` H5) |
| Support tickets | ✅ |
| Audit logs | ✅ append-only. **Fixed this round:** snapshots no longer lose dates or drop decimal values (BUG-16). Keyset paging at any depth |
| Security monitoring and system health | ✅ worker heartbeat, queue depth and failures. 🟡 no external alerting connected (`REMAINING_WORK.md` B4) |
| Analytics | ✅ figures verified against the database |

## Proposals (not implemented)
| # | Proposal | Notes |
|---|---|---|
| AD-1 | Security events view: failed sign-in bursts, lockouts, step-up failures, share links created and revoked | The data is in the audit log already; needs a filtered view and thresholds |
| AD-2 | Share-link oversight: count of active external links per pet, with abuse flags | Owners control their links; admins should see aggregates only, not tokens |
