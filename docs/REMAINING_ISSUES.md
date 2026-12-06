# Remaining issues

_26 November 2026. Complements `REMAINING_WORK.md` (infrastructure and launch blockers, B1–B6), which is unchanged except where noted._

## Decisions (26 Nov, resolved)
| # | Decision | Outcome |
|---|---|---|
| D1 | Push "Delivered" from device acknowledgement | **Done.** Push-service acceptance is `ACCEPTED`; only a device ack is `DELIVERED` |
| D2 | Message attachments | **Done.** Photos and PDFs, verified and scanned (when ClamAV is enabled), private, with expiring links |
| D3a | Farm animals | **Deferred** (companion pets only) |
| D3b | Drug-interaction data | **Framework done; ships empty.** Needs a licensed veterinary source (see E2) |
| D3c | AI-assisted import | **Done.** Owner review is required for every item. Needs an Anthropic key in production (see E1) |

## Needs external credentials, data or infrastructure
| # | Item | What is needed |
|---|---|---|
| E1 | AI import in production | `ANTHROPIC_API_KEY`, and a privacy-notice update: document bytes are sent to Anthropic when an owner starts an import. Extraction quality on real veterinary documents has **not** been evaluated (the tests use a test double of the model) |
| E2 | Interaction warnings | A licensed veterinary interaction dataset, a contract for it, and at least one veterinarian given the `CLINICAL_REVIEWER` role to review it. Until then the check reports "no interaction data loaded" |
| E3 | Malware scanning of attachments | ClamAV in production (`MALWARE_SCANNER=clamav`, `CLAMAV_HOST`). Without it, attachments are recorded as `scanStatus: SKIPPED` |
| E4 | Push delivery acknowledgement in production | `PUSH_ACK_SECRET` (it falls back to the JWT secret) and production VAPID keys. Browsers that don't run the service worker on receipt (e.g. some iOS states) never acknowledge, so those deliveries stay "accepted, not confirmed" |
| E5 | Attachments on R2/S3 | Verified only on local storage. The live R2 test covers the shared storage code but not this feature |

## Known limitations of the new features
| # | Item |
|---|---|
| N1 | Interaction checks run when a clinic prescribes. They don't run for owner-reported medications or later schedule edits |
| N2 | Imported medications are history entries (`TREATMENT` records). Owners who want reminders must add the prescription themselves |
| N3 | HEIC photos can be attached to messages but can't be imported (the model doesn't accept HEIC) |
| N4 | The admin interaction page imports JSON pasted in a text box. A file import for large licensed datasets (over 5,000 rows) is not built |

## Known limitations (no decision needed)
| # | Item | Notes |
|---|---|---|
| L1 | ~~Lab comparison has no chart and no Chrome test~~ **Resolved 26 Nov**: trend chart with a shaded reference range per test; Chrome test adds two visits and checks the table, highlighting, trend and chart | — |
| L2 | Small uploads (16 MB or less, and all local-storage uploads) restart that file's bytes after a dropped connection | **Updated 26 Nov:** files over 16 MB on S3/R2 now upload in parts, and Retry re-sends only the missing parts (until then, the web client did not support multipart at all; see BUG-23). The server side of multipart is covered by the live R2 test, which needs credentials |
| L3 | ~~"No reachable device" push path not verified live~~ **Resolved 26 Nov**: `test/live/push.live-spec.ts` against Google FCM with QA VAPID keys; the push service refused the dead subscription, PetCare deleted it, recorded SKIPPED "No reachable device" and kept the notification in-app | — |
| L4 | No first-hand evidence was found for duplicate notifications, lost messages or crashes in the three competitors | These were handled as risks; see `COMPETITOR_COMPLAINTS.md` |
| L5 | Capterra and G2 cannot be read automatically (403). **Google Play is now read** by rendering in Chrome (16 verified reviews, G-01 to G-16); PetDesk's owner app is not in the US Play Store | Read Capterra and G2 in a browser to extend the evidence |
| L6 | 1,000-user latency on this laptop: p95 3.9 s (correct, but slow under contention) | Needs staging hardware for a capacity figure (`REMAINING_WORK.md` H2) |
| L7 | Chrome realtime test needs `E2E_API_URL` when the socket connects directly | Test-environment configuration, documented |

## Unchanged launch blockers
Infrastructure, real R2 and SMTP checks, error tracking and alerting, and a production restore drill: see `REMAINING_WORK.md` B1–B5. Nothing is deployed.
