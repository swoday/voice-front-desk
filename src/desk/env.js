// Flags and the owner-approval secret. This module never reads an API key.

export function killSwitchEnabled(env = process.env) {
  const v = String(env.RECEPTIONIST_KILL_SWITCH ?? '').trim().toLowerCase();
  return v === '1' || v === 'true' || v === 'on' || v === 'yes';
}

/**
 * One fail-closed check for tool dispatch and owner release.
 * A desk supplies blockedNow so both paths read the same env at call time.
 */
export function deskBlocked(ctx, env) {
  if (typeof ctx?.blockedNow === 'function') return ctx.blockedNow() === true;
  if (ctx?.killSwitch === true) return true;
  return killSwitchEnabled(env ?? ctx?.env ?? process.env);
}

/** Null when the secret is missing or too short. Callers must fail closed. */
export function readApprovalSecret(env = process.env) {
  const s = env.OWNER_APPROVAL_SECRET;
  if (typeof s !== 'string') return null;
  const trimmed = s.trim();
  if (trimmed.length < 16) return null;
  return trimmed;
}
