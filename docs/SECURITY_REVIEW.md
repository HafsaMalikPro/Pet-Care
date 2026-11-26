# Security review: complaint-resolution round (26 November 2026)

Existing findings were re-read before this work (`SECURITY_AUDIT.md`: no open critical, high or medium items). This round's changes and their review follow.

## Changes with security impact
| Change | Risk considered | Decision and control | Verification |
|---|---|---|---|
| **CSRF exemption for `PUT /api/v1/files/:token`** | Weakening CSRF protection | The route is `@Public` and authorized only by an HMAC-signed, size-bound, short-lived token in the URL; it never reads the session cookie. So a cross-site request gains nothing from the cookie it carries. The exemption regex matches exactly `/api/v1/files/<token>` with an optional query. | `auth.int-spec.ts`: cookie upload without the header succeeds; a forged token is refused; look-alike paths (`/files/x/../../pets`, `/pets?next=/api/v1/files/x`) still need CSRF. The existing CSRF tests still pass |
| Idempotent message sends (`clientMessageId`) | Replaying another user's id; message spoofing | Uniqueness is scoped to (conversation, **sender**, id): another user's id can't collide with or fetch your message. A reused id with different text → 409. Conversation access checks are unchanged (owner, or clinic tenant) | `messaging.int-spec.ts` (both DB roles); the tenant isolation tests in the same file |
| Delivery and read receipts | Leaking activity across tenants | Status is computed only for messages from the viewer's own side, from members of that conversation; no other conversation's data is involved | Integration test: status only on your own side's messages |
| Vaccination-proof share scope | Oversharing | The server builds a separate minimal payload (identity, identifiers, vaccinations, and contact details only if opted in); the scope is enum-validated and CHECK-constrained in the database | `share-links.int-spec.ts` asserts every other section is absent |
| Notification visibility (`inAppVisible`) | Hiding security notices | Security and account notices go through the same path, and users can disable in-app only per category. Any failed channel makes the notification visible again | `notification-delivery.int-spec.ts` |
| Abandoned-upload expiry job | Deleting medical data | Only uploads that never completed (no stored bytes) older than 24 h are marked `REJECTED`; rows are kept; available documents are untouched | `upload-reliability.int-spec.ts` |
| Upload retries | Duplicate documents, integrity | Retries reuse the same init (one document); server-side checksum and size binding unchanged; same-size tampering rejected | Same spec, plus `file-upload.test.tsx` |

## Brief checklist
| Requirement | Status |
|---|---|
| Owner, vet, clinic and admin authorization; IDOR and cross-tenant | Route sweep plus object-level sweep against real resources with a DB fingerprint; full suite as the NOBYPASSRLS role (`TESTING_REPORT.md`) |
| Medical attachments and downloads | Signed short-lived URLs; download authorization per pet and clinic consent; byte-identical round-trip test |
| Upload type, size and content validation | Allow-listed MIME types, size limit, magic-byte signature check, SHA-256, quarantine, optional ClamAV |
| Rate limiting | Global per-user and per-IP, sensitive-route limits, 30/min on public share views; the 10-conversations-per-day cap is unchanged |
| Background jobs | Jobs carry ids only; workers re-load and re-validate state; dedupe keys; failures recorded per delivery |
| Transactions for critical medical operations | Writes and their reminders and outbox events commit together; static guard against shared-client queries inside transactions |
| Sensitive data in logs | Tokens, cookies, bodies and signed paths (`/files/`, `/shared/`) redacted; slow-query log carries SQL shape only |

No new public routes this round. **No external penetration test** has been done.
