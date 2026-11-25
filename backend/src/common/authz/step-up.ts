/** Redis key marking that a session recently re-authenticated for sensitive actions. */
export const stepUpKey = (sessionId: string) => `stepup:${sessionId}`;
export const STEP_UP_TTL_SECONDS = 600;
