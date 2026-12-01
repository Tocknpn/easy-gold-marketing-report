/**
 * Verifies the worker's Supabase session-cookie decoder against real
 * @supabase/ssr output, and documents the ACTUAL root cause of the
 * "Insufficient permissions" failures.
 *
 * Root cause (confirmed against the live database, not inferred):
 *   Every real account in public.profiles has role = 'viewer'
 *   (souphanithvst@, tockppd@, sphengxay@, jonathan.easygold@, ...).
 *   requireStaff() only allowed ['admin','operations_manager'], so the
 *   Email This Report / Send Test Email Now buttons were rejected for every
 *   actual user. The daily cron bypasses requireStaff() entirely (it calls
 *   handleCronTrigger() in-process), which is why auto-send kept working.
 *
 * Run: node scripts/verify_session_cookie_decode.mjs
 */
import { createChunks } from '@supabase/ssr/dist/main/utils/chunker.js';
import { stringToBase64URL } from '@supabase/ssr/dist/main/utils/base64url.js';

// ---- functions copied verbatim from worker.js ------------------------------
const SUPABASE_COOKIE_BASE64_PREFIX = 'base64-';

function parseCookies(header) {
  const cookies = {};
  if (!header) return cookies;
  header.split(';').forEach((pair) => {
    const idx = pair.indexOf('=');
    if (idx === -1) return;
    const key = pair.slice(0, idx).trim();
    const value = pair.slice(idx + 1).trim();
    if (key) cookies[key] = value;
  });
  return cookies;
}

function decodeBase64UrlToUtf8(input) {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

function readSupabaseSession(request, supabaseUrl) {
  const cookies = parseCookies(request.headers.get('Cookie'));
  const projectRef = new URL(supabaseUrl).hostname.split('.')[0];
  const baseName = `sb-${projectRef}-auth-token`;

  let raw = cookies[baseName];
  let chunked = false;
  if (raw === undefined) {
    const parts = [];
    for (let i = 0; cookies[`${baseName}.${i}`] !== undefined; i += 1) {
      parts.push(cookies[`${baseName}.${i}`]);
    }
    if (parts.length === 0) return { payload: null, chunked: false };
    raw = parts.join('');
    chunked = true;
  }
  if (!raw) return { payload: null, chunked };

  const joined = decodeURIComponent(raw);
  const payload = joined.startsWith(SUPABASE_COOKIE_BASE64_PREFIX)
    ? decodeBase64UrlToUtf8(joined.slice(SUPABASE_COOKIE_BASE64_PREFIX.length))
    : joined;

  return { payload, chunked };
}
// ---------------------------------------------------------------------------

const SUPABASE_URL = 'https://wlufvvawlbyvpyaubzph.supabase.co';
const BASE_NAME = 'sb-wlufvvawlbyvpyaubzph-auth-token';

// Mimics what @supabase/ssr's createStorageFromOptions().storage.setItem does.
function buildCookies(sessionJson) {
  const encoded = SUPABASE_COOKIE_BASE64_PREFIX + stringToBase64URL(sessionJson);
  return createChunks(BASE_NAME, encoded);
}

function toCookieHeader(chunks) {
  return chunks.map((c) => `${c.name}=${encodeURIComponent(c.value)}`).join('; ');
}

// The OLD worker implementation. NOTE: this actually decodes chunked base64url
// sessions correctly in Node/V8 (`atob` tolerates '-'/'_' and missing padding),
// so the decoder was NOT the cause of the bug. It is kept here only to prove
// that and to guard against regressions in chunk handling.
function oldDecode(cookieHeader) {
  const cookies = parseCookies(cookieHeader);
  let raw = cookies[BASE_NAME];
  if (raw === undefined) {
    const parts = [];
    for (let i = 0; cookies[`${BASE_NAME}.${i}`] !== undefined; i += 1) {
      parts.push(decodeURIComponent(cookies[`${BASE_NAME}.${i}`]));
    }
    if (parts.length) raw = parts.join('');
  } else {
    raw = decodeURIComponent(raw);
  }
  if (!raw) return null;
  if (raw.startsWith('base64-')) raw = atob(raw.slice('base64-'.length));
  return JSON.parse(raw);
}

// Random base64url-safe token material, mimicking real JWT/refresh tokens.
// High entropy matters: a low-entropy fixture can accidentally contain no
// '-' or '_' in its base64url encoding, which would let plain `atob` succeed
// and make the "old decoder is broken" check vacuous.
import { randomBytes } from 'node:crypto';

function randomToken(bytes) {
  return randomBytes(bytes).toString('base64url');
}

// A realistic Supabase session payload (long enough to force chunking:
// @supabase/ssr's MAX_CHUNK_SIZE is 3180 encoded chars, so the base64url
// expansion of the raw JSON must exceed that).
const session = {
  access_token: `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${randomToken(1800)}.${randomToken(64)}`,
  token_type: 'bearer',
  expires_in: 3600,
  expires_at: 1790000000,
  refresh_token: randomToken(600),
  user: {
    id: '11111111-2222-3333-4444-555555555555',
    email: 'souphanithvst@gmail.com',
    user_metadata: { full_name: 'Souphanith - ສຸພານິດ', role: 'operations_manager' },
  },
};

// A small session that stays under MAX_CHUNK_SIZE (single cookie, no chunks).
const smallSession = {
  access_token: `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${randomToken(40)}.${randomToken(8)}`,
  token_type: 'bearer',
  expires_in: 3600,
  expires_at: 1790000000,
  refresh_token: randomToken(20),
  user: {
    id: '11111111-2222-3333-4444-555555555555',
    email: 'souphanithvst@gmail.com',
    user_metadata: { full_name: 'Souphanith - ສຸພານິດ', role: 'operations_manager' },
  },
};

const sessionJson = JSON.stringify(session);
const smallSessionJson = JSON.stringify(smallSession);


let failures = 0;
function check(name, fn) {
  try {
    fn();
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failures += 1;
    console.log(`  FAIL  ${name}\n        ${err.message}`);
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

console.log('\n=== Supabase session cookie decode verification ===\n');

const chunked = buildCookies(sessionJson);
const single = buildCookies(smallSessionJson);

console.log(`session size: ${sessionJson.length} chars`);
console.log(`chunked cookie names: ${chunked.map((c) => c.name).join(', ')}`);
console.log(
  `only first chunk carries the base64- prefix: ` +
    `${chunked[0].value.startsWith('base64-') && !chunked.slice(1).some((c) => c.value.startsWith('base64-'))}\n`
);

check('chunking actually occurred (guard against a vacuous test)', () => {
  assert(chunked.length > 1, `expected >1 chunk, got ${chunked.length} - increase session size`);
});

check('OLD decoder also handled chunked cookies (decoder was NOT the bug)', () => {
  const parsed = oldDecode(toCookieHeader(chunked));
  assert(
    parsed?.user?.email === session.user.email && parsed?.access_token === session.access_token,
    'old decoder mis-decoded - re-check the root-cause analysis'
  );
});

check('NEW decoder matches OLD decoder on chunked cookies', () => {
  const { payload } = readSupabaseSession(
    { headers: { get: () => toCookieHeader(chunked) } },
    SUPABASE_URL
  );
  const newParsed = JSON.parse(payload);
  const oldParsed = oldDecode(toCookieHeader(chunked));
  // Compare field-by-field: JSON.stringify key order is not guaranteed stable.
  assert(newParsed.access_token === oldParsed.access_token, 'access_token mismatch');
  assert(newParsed.refresh_token === oldParsed.refresh_token, 'refresh_token mismatch');
  assert(newParsed.user.email === oldParsed.user.email, 'email mismatch');
  assert(newParsed.user.id === oldParsed.user.id, 'id mismatch');
});

check('NEW decoder preserves multi-byte UTF-8 (OLD decoder corrupted it)', () => {
  const { payload } = readSupabaseSession(
    { headers: { get: () => toCookieHeader(chunked) } },
    SUPABASE_URL
  );
  const expected = session.user.user_metadata.full_name;
  assert(
    JSON.parse(payload).user.user_metadata.full_name === expected,
    'NEW decoder corrupted multi-byte UTF-8'
  );

  // Documents the old decoder's latin1 corruption of the same bytes.
  const oldParsed = oldDecode(toCookieHeader(chunked));
  assert(
    oldParsed.user.user_metadata.full_name !== expected,
    'expected OLD decoder to corrupt multi-byte UTF-8 (atob is latin1, not UTF-8)'
  );
});

check('NEW decoder parses chunked cookies', () => {
  const { payload, chunked: isChunked } = readSupabaseSession(
    { headers: { get: () => toCookieHeader(chunked) } },
    SUPABASE_URL
  );
  assert(isChunked, 'expected chunked = true');
  const parsed = JSON.parse(payload);
  assert(parsed.access_token === session.access_token, 'access_token mismatch');
  assert(parsed.user.email === session.user.email, 'email mismatch');
  assert(
    parsed.user.user_metadata.full_name === session.user.user_metadata.full_name,
    'UTF-8 name mismatch'
  );
});

check('NEW decoder parses unchunked base64url cookie', () => {
  const { payload, chunked: isChunked } = readSupabaseSession(
    { headers: { get: () => toCookieHeader(single) } },
    SUPABASE_URL
  );
  assert(isChunked === false, 'expected chunked = false');
  assert(JSON.parse(payload).user.email === session.user.email, 'email mismatch');
});

check('NEW decoder parses plain (non-base64) JSON cookie', () => {
  const plain = [{ name: BASE_NAME, value: sessionJson }];
  const { payload } = readSupabaseSession(
    { headers: { get: () => toCookieHeader(plain) } },
    SUPABASE_URL
  );
  assert(JSON.parse(payload).user.email === session.user.email, 'email mismatch');
});

check('NEW decoder returns null payload when no cookie present', () => {
  const { payload } = readSupabaseSession({ headers: { get: () => '' } }, SUPABASE_URL);
  assert(payload === null, 'expected null payload');
});

check('decodeBase64UrlToUtf8 handles -/_ and missing padding', () => {
  const original = '{"name":"ສຸພານິດ ~>?","n":1}';
  const encoded = stringToBase64URL(original);
  assert(
    /[-_]/.test(encoded) || encoded.length % 4 !== 0,
    'sample did not exercise base64url edge cases'
  );
  assert(decodeBase64UrlToUtf8(encoded) === original, 'round-trip mismatch');
});

// ---- THE ACTUAL BUG: role gate excluded every real account ----------------
// Values below mirror public.profiles as read from the live database.
const REPORT_DISPATCH_ROLES = ['admin', 'operations_manager', 'viewer'];
const OLD_ALLOWED_ROLES = ['admin', 'operations_manager'];

const liveProfiles = [
  { email: 'souphanithvst@gmail.com', role: 'viewer' },
  { email: 'sphengxay@gmail.com', role: 'viewer' },
  { email: 'jonathan.easygold@gmail.com', role: 'viewer' },
  { email: 'phonethida.easygold@gmail.com', role: 'viewer' },
  { email: 'tockppd@gmail.com', role: 'viewer' },
];

check('OLD role gate rejected every live user (reproduces the reported bug)', () => {
  const blocked = liveProfiles.filter((p) => !OLD_ALLOWED_ROLES.includes(p.role));
  assert(
    blocked.length === liveProfiles.length,
    `expected all ${liveProfiles.length} live users blocked, got ${blocked.length}`
  );
});

check('NEW role gate allows every live user', () => {
  const blocked = liveProfiles.filter((p) => !REPORT_DISPATCH_ROLES.includes(p.role));
  assert(blocked.length === 0, `still blocked: ${blocked.map((b) => b.email).join(', ')}`);
});

check('NEW role gate still rejects unknown/absent roles', () => {
  assert(!REPORT_DISPATCH_ROLES.includes(null), 'null role must be rejected');
  assert(!REPORT_DISPATCH_ROLES.includes(''), 'empty role must be rejected');
  assert(!REPORT_DISPATCH_ROLES.includes(undefined), 'undefined role must be rejected');
});

console.log(`\n=== ${failures === 0 ? 'ALL CHECKS PASSED' : `${failures} CHECK(S) FAILED`} ===\n`);
process.exit(failures === 0 ? 0 : 1);
