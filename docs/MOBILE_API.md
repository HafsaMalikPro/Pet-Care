# API contract for future native clients (React Native)

PetCare is **web-only** today (PRD §1). These contracts let a future React Native app use the same NestJS API and business rules **without backend changes**. All of them are implemented and covered by integration tests (`test/integration/native-auth-realtime.int-spec.ts`).

## Base
- `https://api.<domain>/api/v1`, JSON, envelope `{ data }` / `{ data, meta }`, errors `{ error: { code, message, details, requestId } }`.
- Versioning: breaking changes ship under a new prefix (`/api/v2`) with the previous version kept for at least two app release cycles. Additive changes (new fields or endpoints) are non-breaking, so clients must ignore unknown fields.
- OpenAPI: `GET /api/docs-json` (non-production, or `SWAGGER_IN_PRODUCTION=true`). Generate a typed client from it rather than duplicating types.

## Authentication (no cookies)
| Step | Request | Response |
|---|---|---|
| Sign in | `POST /auth/token` `{ email, password, mfaCode?, deviceName? }` | `{ user, accessToken, expiresIn, refreshToken, refreshExpiresAt, tokenType: "Bearer" }` |
| Call the API | `Authorization: Bearer <accessToken>` | Access tokens last 15 min. No CSRF header is needed for Bearer requests. |
| Refresh | `POST /auth/token/refresh` `{ refreshToken }` | A new access token **and a new refresh token**. Each refresh token is single-use; reuse revokes the whole session (`REFRESH_REUSED`). |
| Sign out | `POST /auth/token/revoke` `{ refreshToken }` | `{ revoked: true }` (always 200) |
| Sessions | `GET /auth/sessions`, `DELETE /auth/sessions/:id` | Native sessions show `clientType: "NATIVE"` and `deviceName` |
| Step-up | `POST /auth/step-up` `{ password, mfaCode? }` | Needed when an endpoint returns `403 STEP_UP_REQUIRED` |

Client requirements:
- Store the refresh token only in the platform keystore (iOS Keychain / Android Keystore, e.g. `expo-secure-store` or `react-native-keychain`). Keep the access token in memory.
- Serialize refreshes (single-flight). On `REFRESH_REUSED` or `REFRESH_INVALID`, clear credentials and sign in again.
- Native refresh tokens are rejected by the browser cookie endpoint and vice versa. A token presented on the wrong channel revokes its session.
- Google sign-in for native apps (PKCE with a native redirect plus a token-exchange endpoint) is **not implemented**. It needs an additional endpoint when mobile development starts.

## Realtime
1. `POST /auth/socket-ticket` with the Bearer token returns `{ ticket, expiresIn: 60 }`.
2. `io('https://api.<domain>', { path: '/socket.io', transports: ['websocket'], auth: (cb) => getTicket().then((t) => cb({ ticket: t })) })`. Fetch a new ticket for every (re)connect, because tickets are single-use.
3. Events: `notification`, `message`, `appointment.*`. Sockets are dropped within 60 s of session revocation.

## Files
- Uploads: request an upload (e.g. `POST /pets/:id/documents`) and receive a signed URL plus required headers. `PUT` the bytes directly to storage (R2), then call the completion endpoint. The server verifies size, MIME and checksum.
- Downloads: ask the API for a short-lived signed URL (authorized per request). Never cache signed URLs beyond their expiry.
- Storage credentials never ship in the app.

## Rate limits and errors
- `429` with `RATE_LIMITED` or `ACCOUNT_TEMPORARILY_LOCKED`: back off.
- `401 TOKEN_INVALID`: refresh once, then retry.
- `403 ADMIN_MFA_REQUIRED` applies to admin endpoints only. Admin tooling stays web-only.
