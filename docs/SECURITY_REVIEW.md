# Security review: complaint-resolution round (26 November 2026)

## Approved features (26 November 2026, latest)
Design and as-built notes: `APPROVED_FEATURES_DESIGN.md`. No new third-party dependencies.

| Change | Risk considered | Control | Verification |
|---|---|---|---|
| `POST /push/ack` (public) | Forged "delivered" statuses; probing delivery ids | HMAC token bound to one delivery id and minted only by the server (`PUSH_ACK_SECRET`), checked in constant time. It moves only push deliveries from `ACCEPTED` to `DELIVERED`, and always answers 202. Rate-limited to 120 a minute | `notification-delivery.int-spec.ts` (wrong token, other id, email delivery, idempotent); unit test |
| Push acceptance ≠ delivery | Overclaiming delivery | Push-service success records `ACCEPTED`. Only a device acknowledgement records `DELIVERED`, and only that marks a message delivered | Same spec: a clinic message stays Sent until the ack |
| Message attachments | IDOR; attaching someone else's file; malware; oversized or disguised files; link leakage | (1) Every route checks that the conversation is the requester's (owner, or that clinic's staff). (2) Unsent uploads are visible only to their uploader. (3) Linking requires same sender, same conversation, `AVAILABLE`, not yet sent, inside the message transaction. (4) Quarantine key, then a snapshot to a fresh final key; size, magic-byte, SHA-256 and ClamAV checks (when enabled). (5) Allow-list without SVG or HTML; 16 MB cap; at most 5 per message and 20 pending per user. (6) 5-minute signed links whose tokens are redacted from logs; every download is audited. (7) RLS on `clinicId` | `message-attachments.int-spec.ts` (stranger, other clinic, other sender, tampering, mislabelled type, idempotent send, expiry); BOLA sweep; RLS-role run |
| Drug-interaction data | Unverified clinical data; AI-generated interactions; self-approval; silent false negatives | (1) Ships empty; no AI anywhere in this path. (2) Rows come only from an imported source carrying licence metadata, under catalog rights plus step-up. (3) Rows are unusable until a `CLINICAL_REVIEWER` (a separate role that platform admins don't have) approves them under step-up. The importer can't approve their own rows, and a DB CHECK enforces it. (4) Only approved rows of active sources are used, with exact normalized matching. (5) Contraindicated or major warnings block prescribing until the vet gives a reason; the reason is stored on the prescription and audited. (6) Every warning shows its source, citation and reviewer, plus a disclaimer that no warnings ≠ safe | `drug-interactions.int-spec.ts` (synthetic substances only); component test |
| AI record import | Prompt injection in documents; hallucinated medical data entering records; oversharing to the model; cost abuse | (1) Owner only. (2) The document must belong to the pet. (3) Schema-constrained output, validated again server-side; unknown kinds, missing fields and invalid dates are dropped. (4) The system prompt treats the document as data and forbids inference, diagnosis and dose calculation. (5) **Nothing is written until the owner confirms each item.** Confirming validates with the manual-entry DTOs (unknown fields refused), goes through the normal owner services as `OWNER_REPORTED` with provenance, and is claimed atomically. (6) 10 imports an hour per user. (7) 503 when no key is configured. (8) Only the selected file is sent, with the pet's name and species | `record-import.int-spec.ts` (no records before confirm, double confirm → one record, carer and stranger refused, other owner's document refused, failure and no-key paths); unit tests |
| New role `CLINICAL_REVIEWER` | Privilege creep | Holds only `platform:clinical.review`. Only a super admin can grant it, through the existing step-up role endpoint | Route sweep (step-up list updated and reviewed) |

**Data sent to third parties:** only AI import sends document bytes to Anthropic, and only when an owner starts an import on a deployment that has configured `ANTHROPIC_API_KEY`. This should be covered in the privacy notice before it is enabled in production.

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
