import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config as loadDotenv } from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import { assertStorageConfigured } from './src/services/storageService';

/**
 * Provider-free disposable Supabase Storage integration test.
 *
 * Scope & limitations:
 * - Exercises real Supabase Storage upload, private-bucket rejection, signed URL
 *   retrieval, and post-cleanup signed URL invalidation using a valid 1x1 PNG.
 * - Uses dedicated per-operation Supabase clients with injected AbortController
 *   fetch handlers (does not mutate global fetch).
 * - Does NOT call OpenAI, Gemini, /api/workflows/image, or Prisma/PostgreSQL.
 * - Does NOT test GET /api/workflows/[id]/asset or cross-user ownership
 *   (those require separate route-level auth and database tests).
 *
 * Explicit opt-in required:
 *   RUN_DAY169_STORAGE_TEST=true
 */

const EXPECTED_PROJECT_REF = 'rhndfflnuczcfbeootue';
const EXPECTED_BUCKET = 'workflow-assets';
const DISPOSABLE_PREFIX = 'staging-test-';
const NETWORK_TIMEOUT_MS = 15_000;
const SIGNED_URL_TTL_SECONDS = 600;
const LIST_PAGE_LIMIT = 100;
const RECOVERY_POLL_ATTEMPTS = 4;
const RECOVERY_POLL_DELAY_MS = 2_000;

// Valid 69-byte 1x1 RGB PNG (CRC-verified offline)
const VALID_1X1_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC',
  'base64'
);

function createAbortTimedFetch(
  timeoutMs: number,
  operationLabel: string,
  externalController?: AbortController
): { fetchImpl: typeof fetch; controller: AbortController; clear: () => void } {
  const controller = externalController ?? new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const baseFetch = globalThis.fetch.bind(globalThis);

  const timedFetch: typeof fetch = async (input, init) => {
    if (controller.signal.aborted) {
      throw new Error(`${operationLabel} aborted after ${timeoutMs}ms timeout.`);
    }

    const requestController = new AbortController();
    const parentSignal = init?.signal;

    const onTimeoutAbort = () => requestController.abort();
    const onParentAbort = () => requestController.abort();

    controller.signal.addEventListener('abort', onTimeoutAbort, { once: true });
    if (parentSignal) {
      if (parentSignal.aborted) {
        requestController.abort();
      } else {
        parentSignal.addEventListener('abort', onParentAbort, { once: true });
      }
    }

    try {
      return await baseFetch(input, { ...init, signal: requestController.signal });
    } catch (err) {
      if (controller.signal.aborted) {
        throw new Error(`${operationLabel} timed out after ${timeoutMs}ms.`);
      }
      throw err;
    } finally {
      controller.signal.removeEventListener('abort', onTimeoutAbort);
      if (parentSignal) {
        parentSignal.removeEventListener('abort', onParentAbort);
      }
    }
  };

  return {
    fetchImpl: timedFetch,
    controller,
    clear: () => clearTimeout(timer),
  };
}

function createTimedStorageClient(
  supabaseUrl: string,
  serviceRoleKey: string,
  fetchImpl: typeof fetch
) {
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
    global: {
      fetch: fetchImpl,
    },
  });
}

async function fetchWithTimeout(
  url: string,
  timeoutMs: number,
  operationLabel: string,
  init?: RequestInit
): Promise<Response> {
  const { fetchImpl, clear } = createAbortTimedFetch(timeoutMs, operationLabel);
  try {
    return await fetchImpl(url, init);
  } finally {
    clear();
  }
}

const SAFE_CACHE_DIAGNOSTIC_HEADERS = [
  'cache-control',
  'age',
  'cf-cache-status',
  'x-cache',
  'etag',
  'content-length',
] as const;

function formatSafeCacheDiagnostics(response: Response): string {
  const entries = SAFE_CACHE_DIAGNOSTIC_HEADERS.map((headerName) => {
    const val = response.headers.get(headerName);
    return `${headerName}=${val ?? '<absent>'}`;
  });
  return entries.join(', ');
}

function isStorageObjectNotFoundError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const candidate = error as {
    name?: unknown;
    status?: unknown;
    statusCode?: unknown;
    code?: unknown;
    message?: unknown;
  };
  if (candidate.name !== 'StorageApiError') {
    return false;
  }
  const status = typeof candidate.status === 'number' ? candidate.status : undefined;
  if (status !== 400 && status !== 404) {
    return false;
  }
  const statusCode =
    typeof candidate.statusCode === 'string' ? candidate.statusCode : '';
  const code = typeof candidate.code === 'string' ? candidate.code : '';
  const message = typeof candidate.message === 'string' ? candidate.message : '';

  return (
    status === 404 ||
    statusCode === '404' ||
    code === 'NoSuchKey' ||
    code === 'not_found' ||
    /object not found|no such key|not_found/i.test(message)
  );
}

function redactSensitive(text: string, sensitiveTokens: string[]): string {
  let sanitized = text.replace(/https?:\/\/[^\s"'`]+/gi, '[URL_REDACTED]');
  for (const token of sensitiveTokens) {
    if (token && token.length > 0) {
      sanitized = sanitized.split(token).join('[SECRET_REDACTED]');
      sanitized = sanitized.split(encodeURIComponent(token)).join('[SECRET_REDACTED]');
    }
  }
  return sanitized;
}

function validateTargetProjectUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Aborting: NEXT_PUBLIC_SUPABASE_URL is malformed.');
  }

  const expectedHostname = `${EXPECTED_PROJECT_REF}.supabase.co`;
  const isExactExpectedProject =
    parsed.protocol === 'https:' &&
    parsed.hostname === expectedHostname &&
    parsed.port === '' &&
    (parsed.pathname === '' || parsed.pathname === '/') &&
    parsed.search === '' &&
    parsed.hash === '' &&
    parsed.username === '' &&
    parsed.password === '';

  if (!isExactExpectedProject) {
    throw new Error(
      'Aborting: NEXT_PUBLIC_SUPABASE_URL does not match the expected project.'
    );
  }

  return parsed;
}

function reportManualCleanupInstructions(objectTarget: string, details: string): void {
  console.error(
    `CLEANUP ERROR for bucket "${EXPECTED_BUCKET}" object "${objectTarget}": ${details}`
  );
  console.error(
    `Manual cleanup steps: Open Supabase Dashboard (project ${EXPECTED_PROJECT_REF}) -> Storage -> "${EXPECTED_BUCKET}", search for and delete ONLY the exact object "${objectTarget}".`
  );
}

function delayMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function listExactRunAttempt(
  supabaseUrl: string,
  serviceRoleKey: string,
  disposableRunId: string,
  expectedObjectPath: string,
  uploadStartedAtMs: number,
  uploadEndedAtMs: number,
  sensitiveTokens: string[],
  operationLabel: string
): Promise<string[]> {
  const exactRunPrefix = `${disposableRunId}_`;
  const { fetchImpl, controller, clear } = createAbortTimedFetch(
    NETWORK_TIMEOUT_MS,
    operationLabel
  );

  try {
    const adminClient = createTimedStorageClient(
      supabaseUrl,
      serviceRoleKey,
      fetchImpl
    );

    const { data: candidates, error: listError } = await adminClient.storage
      .from(EXPECTED_BUCKET)
      .list(
        '',
        { limit: LIST_PAGE_LIMIT, offset: 0, search: exactRunPrefix },
        { signal: controller.signal }
      );

    if (controller.signal.aborted) {
      throw new Error(`${operationLabel} was aborted; object state remains unknown.`);
    }

    if (listError) {
      throw new Error(
        `${operationLabel} failed: ${redactSensitive(listError.message, sensitiveTokens)}`
      );
    }

    if (!Array.isArray(candidates)) {
      throw new Error(`${operationLabel} returned invalid non-array result.`);
    }

    if (candidates.length >= LIST_PAGE_LIMIT) {
      throw new Error(
        `${operationLabel} returned ${candidates.length} entries (page limit ${LIST_PAGE_LIMIT}); listing may be truncated.`
      );
    }

    const runRelatedEntries = candidates.filter((item) =>
      item.name.startsWith(disposableRunId)
    );

    const exactMatches = runRelatedEntries.filter((item) => {
      if (item.name !== expectedObjectPath) {
        return false;
      }
      if (!item.name.startsWith(exactRunPrefix) || !item.name.endsWith('.png')) {
        return false;
      }
      const tsPart = item.name.slice(exactRunPrefix.length, -'.png'.length);
      if (!/^\d+$/.test(tsPart)) {
        return false;
      }
      const objectTimestamp = Number(tsPart);
      return (
        objectTimestamp >= uploadStartedAtMs - 5_000 &&
        objectTimestamp <= uploadEndedAtMs + 5_000
      );
    });

    const ambiguousEntries = runRelatedEntries.filter(
      (item) => item.name !== expectedObjectPath
    );

    if (ambiguousEntries.length > 0 || exactMatches.length > 1) {
      throw new Error(
        `Ambiguous object identification for run (${exactMatches.length} exact matches, ${ambiguousEntries.length} unexpected run-related entries).`
      );
    }

    return exactMatches.map((item) => item.name);
  } finally {
    clear();
  }
}

async function removeExactDisposableObject(
  supabaseUrl: string,
  serviceRoleKey: string,
  exactObjectPath: string,
  expectedRunId: string,
  sensitiveTokens: string[]
): Promise<void> {
  if (
    !exactObjectPath.startsWith(DISPOSABLE_PREFIX) ||
    !exactObjectPath.startsWith(`${expectedRunId}_`) ||
    !exactObjectPath.endsWith('.png')
  ) {
    throw new Error(
      'Aborting cleanup: object path does not match this run disposable pattern.'
    );
  }

  const { fetchImpl, clear } = createAbortTimedFetch(
    NETWORK_TIMEOUT_MS,
    'Cleanup deletion'
  );

  try {
    const adminClient = createTimedStorageClient(
      supabaseUrl,
      serviceRoleKey,
      fetchImpl
    );

    const { data: removedObjects, error: removeError } = await adminClient.storage
      .from(EXPECTED_BUCKET)
      .remove([exactObjectPath]);

    if (removeError) {
      throw new Error(
        `Cleanup failed: ${redactSensitive(removeError.message, sensitiveTokens)}`
      );
    }

    assert.ok(
      Array.isArray(removedObjects) && removedObjects.length === 1,
      `Expected cleanup to remove exactly 1 object, got ${removedObjects?.length ?? 0}.`
    );
    assert.equal(
      removedObjects[0]?.name,
      exactObjectPath,
      'Removed object name must match the exact disposable object created by this run.'
    );
  } finally {
    clear();
  }
}

/**
 * Recovery strategy for an upload that failed/timed out with uncertain server
 * outcome: performs bounded timeout-protected polling scoped to this run's
 * unique UUID, stops on any failure/truncation/ambiguity, removes and verifies
 * cleanup if the exact object appears, and otherwise leaves outcome uncertain.
 */
async function recoverUncertainUpload(
  supabaseUrl: string,
  serviceRoleKey: string,
  disposableRunId: string,
  expectedObjectPath: string,
  uploadStartedAtMs: number,
  uploadEndedAtMs: number,
  sensitiveTokens: string[]
): Promise<'uncertain' | 'removed'> {
  for (let attempt = 1; attempt <= RECOVERY_POLL_ATTEMPTS; attempt++) {
    const matchedPaths = await listExactRunAttempt(
      supabaseUrl,
      serviceRoleKey,
      disposableRunId,
      expectedObjectPath,
      uploadStartedAtMs,
      uploadEndedAtMs,
      sensitiveTokens,
      `Uncertain upload recovery lookup (attempt ${attempt}/${RECOVERY_POLL_ATTEMPTS})`
    );

    if (matchedPaths.length === 1) {
      await removeExactDisposableObject(
        supabaseUrl,
        serviceRoleKey,
        matchedPaths[0],
        disposableRunId,
        sensitiveTokens
      );

      const postDeleteMatches = await listExactRunAttempt(
        supabaseUrl,
        serviceRoleKey,
        disposableRunId,
        expectedObjectPath,
        uploadStartedAtMs,
        uploadEndedAtMs,
        sensitiveTokens,
        'Post-recovery cleanup verification'
      );

      if (postDeleteMatches.length !== 0) {
        throw new Error(
          `Cleanup verification failed: object "${matchedPaths[0]}" still listed after deletion.`
        );
      }

      return 'removed';
    }

    if (attempt < RECOVERY_POLL_ATTEMPTS) {
      await delayMs(RECOVERY_POLL_DELAY_MS);
    }
  }

  return 'uncertain';
}

async function runStorageIntegrationTest(): Promise<void> {
  if (process.env.RUN_DAY169_STORAGE_TEST !== 'true') {
    console.error(
      'Aborted: Set RUN_DAY169_STORAGE_TEST=true to run this disposable Storage integration test.'
    );
    process.exit(1);
  }

  assert.ok(
    NETWORK_TIMEOUT_MS * 6 < SIGNED_URL_TTL_SECONDS * 1000,
    'Network timeouts must remain comfortably below signed URL lifetime.'
  );

  const envLocalPath = path.resolve(process.cwd(), '.env.local');
  if (!fs.existsSync(envLocalPath)) {
    throw new Error('Aborting: .env.local file not found.');
  }

  loadDotenv({ path: envLocalPath, override: true });

  const { url: supabaseUrl, serviceRoleKey } = assertStorageConfigured();
  const parsedUrl = validateTargetProjectUrl(supabaseUrl);
  const sensitiveTokens: string[] = [
    supabaseUrl,
    parsedUrl.hostname,
    serviceRoleKey,
  ];
  const emittedLogs: string[] = [];

  const safeLog = (message: string) => {
    const clean = redactSensitive(message, sensitiveTokens);
    emittedLogs.push(clean);
    console.log(clean);
  };

  const disposableRunId = `${DISPOSABLE_PREFIX}${crypto.randomUUID()}`;
  const expectedObjectPath = `${disposableRunId}_${Date.now()}.png`;
  let uploadAttempted = false;
  let uploadStartedAtMs = 0;
  let uploadEndedAtMs = 0;
  let uploadedPath: string | null = null;
  let signedUrl: string | null = null;
  let signedUrlCreatedAtMs = 0;
  let preCleanupFetchSucceeded = false;
  let cleanupSucceeded = false;
  let primaryError: unknown = null;
  let cleanupError: unknown = null;

  try {
    try {
      // 1. Upload valid 1x1 PNG to private workflow-assets bucket using injected AbortController fetch
      uploadAttempted = true;
      uploadStartedAtMs = Date.now();
      const uploadTimer = createAbortTimedFetch(NETWORK_TIMEOUT_MS, 'Storage upload');
      try {
        const uploadClient = createTimedStorageClient(
          supabaseUrl,
          serviceRoleKey,
          uploadTimer.fetchImpl
        );
        const { data: uploadData, error: uploadError } = await uploadClient.storage
          .from(EXPECTED_BUCKET)
          .upload(expectedObjectPath, VALID_1X1_PNG, {
            cacheControl: '0',
            contentType: 'image/png',
            upsert: false,
          });

        if (uploadError || !uploadData) {
          throw new Error(
            `Upload failed: ${redactSensitive(uploadError?.message ?? 'Unknown upload error', sensitiveTokens)}`
          );
        }
        uploadedPath = uploadData.path;
      } finally {
        uploadTimer.clear();
        uploadEndedAtMs = Date.now();
      }

      assert.equal(
        uploadedPath,
        expectedObjectPath,
        'Uploaded path must match expected disposable object path.'
      );
      assert.equal(
        uploadedPath.includes(serviceRoleKey),
        false,
        'Uploaded path must not contain credentials.'
      );
      safeLog(`PASS 1: Uploaded 1x1 PNG to disposable object "${uploadedPath}".`);

      // 2. Generate a signed URL with 600s lifetime using injected AbortController fetch
      signedUrlCreatedAtMs = Date.now();
      const signTimer = createAbortTimedFetch(
        NETWORK_TIMEOUT_MS,
        'Signed URL generation'
      );
      try {
        const signClient = createTimedStorageClient(
          supabaseUrl,
          serviceRoleKey,
          signTimer.fetchImpl
        );
        const { data: signData, error: signError } = await signClient.storage
          .from(EXPECTED_BUCKET)
          .createSignedUrl(uploadedPath, SIGNED_URL_TTL_SECONDS);

        if (signError || !signData) {
          throw new Error(
            `Signed URL generation failed: ${redactSensitive(signError?.message ?? 'Unknown error', sensitiveTokens)}`
          );
        }
        signedUrl = signData.signedUrl;
      } finally {
        signTimer.clear();
      }
      sensitiveTokens.push(signedUrl);

      let parsedSignedUrl: URL;
      try {
        parsedSignedUrl = new URL(signedUrl);
      } catch {
        throw new Error('Generated signed URL is malformed.');
      }
      assert.equal(
        parsedSignedUrl.origin,
        parsedUrl.origin,
        'Signed URL origin must match target Supabase project.'
      );
      assert.ok(
        parsedSignedUrl.pathname.includes(`/storage/v1/object/sign/${EXPECTED_BUCKET}/`),
        'Signed URL must target the private workflow-assets signing path.'
      );
      assert.equal(
        signedUrl.includes(serviceRoleKey),
        false,
        'Signed URL must never contain service-role key.'
      );
      safeLog(
        `PASS 2: Generated ${SIGNED_URL_TTL_SECONDS}s temporary signed URL without credential leakage.`
      );

      // 3. Fetch signed URL BEFORE cleanup and verify HTTP 200, image/png, and exact bytes
      const signedResponse = await fetchWithTimeout(
        signedUrl,
        NETWORK_TIMEOUT_MS,
        'Signed URL download'
      );
      assert.equal(
        signedResponse.status,
        200,
        `Expected HTTP 200 from signed URL, got ${signedResponse.status}.`
      );
      const responseContentType = (
        signedResponse.headers.get('content-type') ?? ''
      ).toLowerCase();
      assert.ok(
        responseContentType.startsWith('image/png'),
        `Expected image/png content-type, got "${responseContentType}".`
      );
      const downloadedBytes = Buffer.from(await signedResponse.arrayBuffer());
      assert.equal(
        Buffer.compare(downloadedBytes, VALID_1X1_PNG),
        0,
        'Downloaded PNG bytes must match uploaded 1x1 PNG bytes exactly.'
      );
      preCleanupFetchSucceeded = true;
      safeLog(
        `PASS 3: Signed URL returned HTTP 200, image/png, and matching bytes (${formatSafeCacheDiagnostics(signedResponse)}).`
      );

      // 4. Verify unauthenticated public access is unsuccessful
      const encodedPath = uploadedPath
        .split('/')
        .map((segment) => encodeURIComponent(segment))
        .join('/');
      const publicCandidateUrls = [
        `${parsedUrl.origin}/storage/v1/object/public/${EXPECTED_BUCKET}/${encodedPath}`,
        `${parsedUrl.origin}/storage/v1/object/${EXPECTED_BUCKET}/${encodedPath}`,
      ];
      for (const candidateUrl of publicCandidateUrls) {
        sensitiveTokens.push(candidateUrl);
        const unauthRes = await fetchWithTimeout(
          candidateUrl,
          NETWORK_TIMEOUT_MS,
          'Unauthenticated access check'
        );
        assert.notEqual(
          unauthRes.status,
          200,
          `Unauthenticated object access unexpectedly returned HTTP 200 (got ${unauthRes.status}).`
        );
        assert.equal(
          unauthRes.ok,
          false,
          `Unauthenticated object access must fail, got HTTP ${unauthRes.status}.`
        );
        const unauthBody = await unauthRes.text();
        assert.equal(
          unauthBody.includes(serviceRoleKey),
          false,
          'Unauthenticated error response must not expose secrets.'
        );
      }
      safeLog('PASS 4: Unauthenticated public and direct object access rejected.');
    } catch (err) {
      primaryError = err;
    } finally {
      // 5. Cleanup ONLY the exact disposable object (including uncertain upload outcome)
      if (uploadedPath !== null) {
        try {
          await removeExactDisposableObject(
            supabaseUrl,
            serviceRoleKey,
            uploadedPath,
            disposableRunId,
            sensitiveTokens
          );
          const postDeleteMatches = await listExactRunAttempt(
            supabaseUrl,
            serviceRoleKey,
            disposableRunId,
            uploadedPath,
            uploadStartedAtMs,
            uploadEndedAtMs,
            sensitiveTokens,
            'Post-delete metadata verification'
          );
          if (postDeleteMatches.length !== 0) {
            throw new Error(
              `Post-delete metadata verification failed: object "${uploadedPath}" still listed after deletion.`
            );
          }
          cleanupSucceeded = true;
          safeLog(
            `PASS 5: Cleaned up exact disposable object "${uploadedPath}" and verified absence via metadata listing.`
          );
        } catch (err) {
          cleanupError = err;
          reportManualCleanupInstructions(
            uploadedPath,
            redactSensitive(err instanceof Error ? err.message : String(err), sensitiveTokens)
          );
        }
      } else if (uploadAttempted) {
        try {
          const outcome = await recoverUncertainUpload(
            supabaseUrl,
            serviceRoleKey,
            disposableRunId,
            expectedObjectPath,
            uploadStartedAtMs,
            uploadEndedAtMs,
            sensitiveTokens
          );
          if (outcome === 'removed') {
            cleanupSucceeded = true;
            safeLog(
              `PASS 5 (Recovery): Located, deleted, and verified cleanup of exact timed-out/failed upload "${expectedObjectPath}".`
            );
          } else {
            reportManualCleanupInstructions(
              expectedObjectPath,
              `Upload outcome remains uncertain after ${RECOVERY_POLL_ATTEMPTS} bounded checks (${RECOVERY_POLL_DELAY_MS}ms spacing); server-side completion after client timeout cannot be ruled out.`
            );
          }
        } catch (err) {
          cleanupError = err;
          reportManualCleanupInstructions(
            expectedObjectPath,
            redactSensitive(err instanceof Error ? err.message : String(err), sensitiveTokens)
          );
        }
      }
    }

    // 6. Verify fresh signed URL fails after deletion & metadata verification
    if (!primaryError && !cleanupError && cleanupSucceeded && uploadedPath !== null) {
      assert.equal(
        preCleanupFetchSucceeded,
        true,
        'Signed URL must have succeeded prior to cleanup.'
      );
      const elapsedSinceSignMs = Date.now() - signedUrlCreatedAtMs;
      const halfTtlMs = (SIGNED_URL_TTL_SECONDS * 1000) / 2;
      assert.ok(
        elapsedSinceSignMs < halfTtlMs,
        `Post-cleanup check took ${elapsedSinceSignMs}ms, too close to ${SIGNED_URL_TTL_SECONDS}s TTL to rule out expiration.`
      );

      const freshSignTimer = createAbortTimedFetch(
        NETWORK_TIMEOUT_MS,
        'Post-cleanup fresh signed URL generation'
      );
      let freshSignedUrl: string | null = null;
      let freshSignError: unknown = null;
      try {
        const freshSignClient = createTimedStorageClient(
          supabaseUrl,
          serviceRoleKey,
          freshSignTimer.fetchImpl
        );
        const { data: freshSignData, error } = await freshSignClient.storage
          .from(EXPECTED_BUCKET)
          .createSignedUrl(uploadedPath, 60);
        if (error) {
          freshSignError = error;
        } else if (!freshSignData?.signedUrl) {
          throw new Error(
            'Post-cleanup fresh signed URL generation returned empty payload without error.'
          );
        } else {
          freshSignedUrl = freshSignData.signedUrl;
          sensitiveTokens.push(freshSignedUrl);
        }
      } finally {
        freshSignTimer.clear();
      }

      if (freshSignError) {
        if (!isStorageObjectNotFoundError(freshSignError)) {
          const errObj = freshSignError as {
            name?: string;
            status?: number;
            statusCode?: string;
            message?: string;
          };
          const safeErrMsg = redactSensitive(
            errObj.message ?? String(freshSignError),
            sensitiveTokens
          );
          throw new Error(
            `Expected object-not-found StorageApiError when signing deleted object, got ${errObj.name ?? 'Error'} (status=${errObj.status ?? 'none'}, statusCode=${errObj.statusCode ?? 'none'}): ${safeErrMsg}`
          );
        }
        const errObj = freshSignError as { status?: number; statusCode?: string };
        safeLog(
          `PASS 6: Fresh signed URL creation rejected for deleted object (status=${errObj.status ?? 'none'}, statusCode=${errObj.statusCode ?? 'none'}).`
        );
      } else if (freshSignedUrl) {
        const freshRes = await fetchWithTimeout(
          freshSignedUrl,
          NETWORK_TIMEOUT_MS,
          'Post-cleanup fresh signed URL fetch',
          {
            cache: 'no-store',
            headers: { 'Cache-Control': 'no-cache' },
          }
        );
        const freshCacheInfo = formatSafeCacheDiagnostics(freshRes);
        assert.ok(
          freshRes.status === 400 || freshRes.status === 404,
          `Expected HTTP 400 or 404 from fresh signed URL after deletion, got ${freshRes.status} (${freshCacheInfo}).`
        );
        const postCleanupBody = await postCleanupBodyTextSafe(freshRes);
        assert.equal(
          postCleanupBody.includes(serviceRoleKey),
          false,
          'Post-cleanup error body must not expose secrets.'
        );
        safeLog(
          `PASS 6: Fresh signed URL fetch rejected after deletion (HTTP ${freshRes.status}; ${freshCacheInfo}).`
        );
      }
    }

    // 7. Verify no secret or full URL appeared in emitted output
    for (const line of emittedLogs) {
      assert.equal(
        line.includes(serviceRoleKey),
        false,
        'Service-role key appeared in emitted output.'
      );
      assert.equal(
        line.includes(supabaseUrl),
        false,
        'Full Supabase URL appeared in emitted output.'
      );
      assert.equal(
        /https?:\/\//i.test(line),
        false,
        'A full HTTP(S) URL appeared in emitted output.'
      );
    }
    safeLog('PASS 7: Verified zero secrets or full URLs in output.');

    if (primaryError) throw primaryError;
    if (cleanupError) throw cleanupError;
    safeLog('DAY 169 STORAGE INTEGRATION TEST PASSED.');
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const safeMessage = redactSensitive(rawMsg, sensitiveTokens);
    assert.equal(
      safeMessage.includes(serviceRoleKey),
      false,
      'Secret detected after redaction.'
    );
    console.error(`DAY 169 STORAGE INTEGRATION TEST FAILED: ${safeMessage}`);
    process.exit(1);
  }
}

async function postCleanupBodyTextSafe(response: Response): Promise<string> {
  try {
    return await response.text();
  } catch {
    return '';
  }
}

runStorageIntegrationTest();
