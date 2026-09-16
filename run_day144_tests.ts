import 'dotenv/config';
import prisma from './src/lib/prisma';
import { workflowOrchestrator } from './src/services/workflowOrchestrator';
import { MockImageProvider } from './src/providers/MockImageProvider';
import { OpenAIImageProvider } from './src/providers/OpenAIImageProvider';
import { storageService } from './src/services/storageService';
import { ProviderError } from './src/lib/errors';

async function runTests() {
  process.env.DATABASE_URL = process.env.DIRECT_URL;
  console.log("=== STARTING DAY 144 TESTS ===");

  // Set dummy API key for controlled provider failure testing
  process.env.OPENAI_API_KEY = "dummy_test_key_sk_12345";

  // Setup: Create a temporary test user
  const testUserId = `test-user-${Date.now()}`;
  await prisma.user.create({
    data: {
      id: testUserId,
      email: `${testUserId}@test.com`,
      credits: 20
    }
  });

  const mockProvider = new MockImageProvider();
  const realProvider = new OpenAIImageProvider();

  // Mock storageService to avoid hitting real Supabase Storage in unit tests
  const originalUploadAsset = storageService.uploadAsset;
  storageService.uploadAsset = async (workflowRunId: string, imageBuffer: Buffer | ArrayBuffer) => {
    return `workflow-assets/${workflowRunId}_dummy.png`;
  };

  try {
    // 1. MOCK PROVIDER REGRESSION
    let result = await workflowOrchestrator.executeImageWorkflow(testUserId, "A beautiful sunset", mockProvider, 1);
    let user = await prisma.user.findUniqueOrThrow({ where: { id: testUserId } });
    let run = await prisma.workflowRun.findUniqueOrThrow({ where: { id: result.runId } });
    console.assert(user.credits === 19, `Expected 19 credits, got ${user.credits}`);
    console.assert(run.status === 'SUCCESS', `Expected SUCCESS, got ${run.status}`);
    console.log("✓ Test 1: Mock Provider Regression (Workflow Success)");

    // 2. IDEMPOTENCY REGRESSION
    const idempotencyKey = `idemp-${Date.now()}`;
    const duplicateResults = await Promise.allSettled([
      workflowOrchestrator.executeImageWorkflow(testUserId, "Concurrent test", mockProvider, 1, idempotencyKey),
      workflowOrchestrator.executeImageWorkflow(testUserId, "Concurrent test", mockProvider, 1, idempotencyKey)
    ]);
    const successes = duplicateResults.filter(r => r.status === 'fulfilled').map(r => (r as any).value);
    console.assert(successes.length === 2, "Both should return a result without throwing");
    console.assert(new Set(successes.map(s => s.runId)).size === 1, "Should be the same runId");
    user = await prisma.user.findUniqueOrThrow({ where: { id: testUserId } });
    console.assert(user.credits === 18, `Expected 18 credits (only 1 consumed), got ${user.credits}`);
    console.log("✓ Test 2: Idempotency Regression (Duplicate mocked requests safely serialized)");

    // 3. REAL PROVIDER GENERATION & FAIL-SAFE (401 Unauthorized expected)
    try {
      await workflowOrchestrator.executeImageWorkflow(testUserId, "A minimal illustration of a mountain landscape at sunrise.", realProvider, 2);
      console.error("✗ Test 3 Failed: Expected Workflow to throw error due to invalid API key");
    } catch (e: any) {
      user = await prisma.user.findUniqueOrThrow({ where: { id: testUserId } });
      const runs = await prisma.workflowRun.findMany({ where: { userId: testUserId }, orderBy: { createdAt: 'desc' } });
      const failedRun = runs[0];

      console.assert(user.credits === 18, `Expected 18 credits (refunded), got ${user.credits}`);
      console.assert(failedRun.status === 'FAILED', `Expected FAILED, got ${failedRun.status}`);
      console.assert(failedRun.isRefunded === true, `Expected isRefunded to be true`);
      console.assert(e instanceof ProviderError, `Expected ProviderError, got ${e.constructor.name}`);
      console.assert(e.providerDetails?.statusCode === 401, `Expected 401 status code from OpenAI, got ${e.providerDetails?.statusCode}`);
      console.log("✓ Test 3: Real Provider Controlled Failure (401 gracefully handled, credits refunded)");
    }

    // 4. REAL PROVIDER INSUFFICIENT CREDITS
    try {
      await workflowOrchestrator.executeImageWorkflow(testUserId, "Testing credits", realProvider, 100);
      console.error("✗ Test 4 Failed: Expected Workflow to throw error");
    } catch (e: any) {
      user = await prisma.user.findUniqueOrThrow({ where: { id: testUserId } });
      const runs = await prisma.workflowRun.findMany({ where: { userId: testUserId }, orderBy: { createdAt: 'desc' } });
      const failedRun = runs[0];

      console.assert(user.credits === 18, `Expected 18 credits (unchanged), got ${user.credits}`);
      console.assert(failedRun.status === 'FAILED', `Expected FAILED`);
      console.assert(failedRun.isRefunded === false, `Expected isRefunded to be false`);
      console.assert(e.name === 'InsufficientCreditsError', `Expected InsufficientCreditsError`);
      console.log("✓ Test 4: Real Provider Insufficient Credits (Provider NOT called, credits unchanged)");
    }

  } finally {
    // Cleanup
    storageService.uploadAsset = originalUploadAsset;
    await prisma.user.delete({ where: { id: testUserId } });
    console.log("=== TESTS COMPLETE AND CLEANED UP ===");
  }
}

runTests().catch(console.error);
