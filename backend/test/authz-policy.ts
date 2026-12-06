import { RouteInfo, routeKey } from './route-inventory';
import { synthesizeBody } from './request-bodies';

/**
 * Reviewed authorization policy, shared by the route sweeps and the generated docs/API_TEST_MATRIX.md.
 * Every change to these lists is a security review decision.
 */

/** Routes reachable without authentication. */
export const PUBLIC_ROUTES = [
  'GET /auth/google', 'GET /auth/google/callback', 'GET /auth/providers',
  'POST /auth/forgot-password', 'POST /auth/login', 'POST /auth/refresh', 'POST /auth/register', 'POST /auth/reset-password',
  'POST /auth/token', 'POST /auth/token/refresh', 'POST /auth/token/revoke', 'POST /auth/verify-email',
  'GET /clinics', 'GET /clinics/:clinicId', 'GET /clinics/:clinicId/availability', 'GET /clinics/:clinicId/doctors', 'GET /clinics/:clinicId/services',
  'GET /content', 'GET /content/:slug', 'GET /doctors', 'GET /doctors/:doctorId', 'GET /geocode',
  'GET /files/:token', 'PUT /files/:token',
  'GET /foods', 'GET /medications/catalog', 'GET /reference/settings', 'GET /species', 'GET /species/:code/breeds', 'GET /vaccines',
  'GET /health/live', 'GET /health/ready', 'GET /health/workers', 'POST /push/ack',
  'GET /invitations/preview', 'GET /pet-transfers/preview', 'GET /shared/:token', 'GET /shared/:token/documents/:documentId',
].sort();

/**
 * Routes guarded by @RequireStepUp (re-authentication within 10 minutes).
 * (Account deletion re-checks the password itself, or step-up for password-less accounts, inside AuthService.)
 */
export const STEP_UP_REQUIRED = [
  'POST /auth/mfa/setup', 'POST /auth/mfa/disable',
  'POST /admin/users/:id/status', 'POST /admin/users/:id/roles', 'PATCH /admin/plans/:id', 'POST /admin/subscriptions', 'POST /admin/subscriptions/:id/revoke',
  'PUT /admin/settings/:key', 'PUT /admin/feature-flags/:key', 'POST /admin/clinics/:id/verification', 'POST /admin/doctor-credentials/:id',
  // Licensed drug-interaction data: import, (de)activation and veterinary review.
  'POST /admin/drug-interactions/sources', 'POST /admin/drug-interactions/sources/:id/active', 'POST /admin/drug-interactions/:id/review',
].sort();

/** Routes that address a resource but are not part of the object-level sweep, with the reviewed reason. */
export const NOT_SWEPT: Record<string, string> = {
  'GET /exports/:id/download': 'Signed, single-purpose link flow; the stranger case is asserted in owner-health.int-spec.',
  'POST /reviews/:id/report': 'By design: published reviews are public and any signed-in user may report one (operations.int-spec).',
  'DELETE /auth/sessions/:sessionId': 'Session ids are per user; revoking another user\'s session is asserted in auth.int-spec.',
};

/** Body fields that point at another resource; requests carrying them are part of the object-level sweep. */
export const ID_BODY_FIELDS = ['petId', 'appointmentId', 'consultationId', 'prescriptionId', 'invoiceId', 'documentId', 'clinicId'];

export const addressesResource = (r: RouteInfo) => /:[A-Za-z]/.test(r.path) || ID_BODY_FIELDS.some((f) => f in synthesizeBody(r.bodyType));

/** Routes in each object-level sweep: owner routes are swept with a stranger, clinic routes with another clinic's admin. */
export function bolaScope(r: RouteInfo): 'owner' | 'clinic' | null {
  if (r.public || r.platform?.length || NOT_SWEPT[routeKey(r)] || !addressesResource(r)) return null;
  return r.clinic !== null ? 'clinic' : 'owner';
}
