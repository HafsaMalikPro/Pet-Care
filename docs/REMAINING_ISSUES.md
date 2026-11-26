# Remaining issues

_26 November 2026. Complements `REMAINING_WORK.md` (infrastructure and launch blockers, B1–B6), which is unchanged except where noted._

## Needs your decision
| # | Decision | Why |
|---|---|---|
| D1 | Should "Delivered" also be triggered by push receipt (service-worker acknowledgement)? | Today, Delivered means the other side's app fetched the conversation list or unread count. Push acknowledgements would make it more precise, but add a public acknowledgement endpoint |
| D2 | Message attachments (photos of symptoms, documents) | Frequently useful; needs storage scope, virus scanning and clinic retention rules |
| D3 | Livestock species; a drug-interaction data source; AI-assisted import | Carried over from the previous round |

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
