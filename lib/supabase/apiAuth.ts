import { createServerSupabaseClient } from './server';
import type { AppRole } from '@/lib/types/auth.types';

type RoleCheckResult =
  | { ok: true; userId: string; role: AppRole }
  | { ok: false; status: 401 | 403; error: string };

/**
 * Roles allowed to trigger outbound email / change delivery settings.
 * Mirrors REPORT_DISPATCH_ROLES in worker.js - keep the two in sync.
 * `viewer` is included: viewers can already read the whole dashboard and the
 * recipient list is server-controlled, so dispatching a report is not an
 * escalation. Excluding them caused the "Insufficient permissions" failures.
 */
export const REPORT_DISPATCH_ROLES: AppRole[] = ['admin', 'operations_manager', 'viewer'];

/**
 * Server-side only. Verifies the caller's Supabase session (from cookies) and
 * checks their role in public.profiles - never trust a role sent by the client.
 */
export async function requireRole(allowedRoles: AppRole[]): Promise<RoleCheckResult> {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: userError } = await supabase.auth.getUser();

  if (!user) {
    return {
      ok: false,
      status: 401,
      error: userError?.message
        ? `Authentication required: ${userError.message}`
        : 'Authentication required. Please sign in again.',
    };
  }

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('role, status')
    .eq('id', user.id)
    .single();

  if (profileError || !profile) {
    return {
      ok: false,
      status: 403,
      error: `Could not load your profile${profileError ? `: ${profileError.message}` : ''}.`,
    };
  }

  if (profile.status !== 'active') {
    return { ok: false, status: 403, error: `Account is not active (status: ${profile.status}).` };
  }

  if (!allowedRoles.includes(profile.role as AppRole)) {
    return {
      ok: false,
      status: 403,
      error:
        `Insufficient permissions: role "${profile.role}" cannot dispatch reports. ` +
        `Allowed roles: ${allowedRoles.join(', ')}.`,
    };
  }

  return { ok: true, userId: user.id, role: profile.role as AppRole };
}
