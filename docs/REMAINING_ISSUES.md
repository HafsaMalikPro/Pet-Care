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
| L1 | Lab comparison is a table with trend arrows; no chart; no Chrome test | Each seeded QA pet has one lab result; covered by unit tests |
| L2 | Uploads restart the file's bytes after a dropped connection (no byte-range resume for small files) | Files are at most 25 MB; multipart is used for large files |
| L3 | The "no reachable device" push path was verified by review and the push-unavailable test, not against a live push service in this round | Live push itself was verified earlier this phase |
| L4 | No first-hand evidence was found for duplicate notifications, lost messages or crashes in the three competitors | These were handled as risks; see `COMPETITOR_COMPLAINTS.md` |
| L5 | Capterra, G2 and Google Play reviews could not be read automatically | Read them in a browser to extend the evidence |
| L6 | 1,000-user latency on this laptop: p95 3.9 s (correct, but slow under contention) | Needs staging hardware for a capacity figure (`REMAINING_WORK.md` H2) |
| L7 | Chrome realtime test needs `E2E_API_URL` when the socket connects directly | Test-environment configuration, documented |

## Unchanged launch blockers
Infrastructure, real R2 and SMTP checks, error tracking and alerting, and a production restore drill: see `REMAINING_WORK.md` B1–B5. Nothing is deployed.
