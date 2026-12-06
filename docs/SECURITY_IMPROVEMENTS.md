# Security improvements (competitor round, 26 November 2026)

The existing controls are unchanged and documented in `SECURITY_AUDIT.md`. This round added two public-facing or multi-user features; their security design and verification:

## External share links (`/shared/:token`), the only new public route
| Risk | Control | Test |
|---|---|---|
| Token guessing | 32 random bytes (256 bits); format checked before lookup; rate limit 30/min per IP plus the global per-IP ceiling | `share-links.int-spec.ts` (malformed, unknown → 404) |
| Database leak exposing live links | Only the SHA-256 of the token is stored; the token is shown once | Asserted: the stored row does not contain the token |
| Token leakage through logs | `/shared/<token>` is redacted in API request logs | `security.int-spec.ts` redaction case |
| Token leakage through Referer and search engines | Page metadata `referrer: no-referrer`, `robots: noindex, nofollow`; `/shared/` disallowed in robots.txt | Chrome checks `noindex`; `robots.test.ts` |
| Oversharing | Curated summary: no owner email or phone, insurance or emergency contacts unless the owner opts in; no document downloads | Asserted in the integration test |
| Links outliving ownership | Revoked on ownership transfer; checked against the creator's *current* owner rights on every view | Transfer and lost-ownership tests |
| State disclosure | The same 404 for unknown, expired, revoked and orphaned links | Tested |
| Abuse | At most 20 active links per pet; every view logged and shown to the owner; create and revoke audited | Tested |
| Who can share | Owners and co-owners only; carers (even with record access) cannot create, list or revoke | Tested |

## Preventive care
- Per-pet permissions:
  - list: `VIEW_PET_PROFILE`;
  - create/change plans: owner;
  - record doses: `MANAGE_MEDICATION_LOGS`;
  - remove another person's dose: owner.
- All five routes are in the object-level sweep (stranger → 403/404).
- Concurrent dose submissions are serialized per plan.

## Reliability fixes with a security dimension
- **Availability:** three more out-of-transaction queries removed; a static guard test prevents the class from coming back.
- **Integrity:** audit snapshots fixed (BUG-16, earlier this phase).

## Verification status
The full backend suite (including both new specs, the route sweep, and the BOLA sweep with real fixtures for plans, doses and share links, plus the database fingerprint check) passes **279/279** as the restricted `petcare_app` role. There was no external penetration test.
