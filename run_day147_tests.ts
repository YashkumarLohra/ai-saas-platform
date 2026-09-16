import 'dotenv/config';
import prisma from './src/lib/prisma';
import crypto from 'crypto';
import path from 'path';

// --- MOCK AUTH SERVER ---
let currentMockUser: any = null;
const Module = require('module');
const originalRequire = Module.prototype.require;
Module.prototype.require = function(id: string) {
  if (id === '@/lib/auth-server' || id.includes('auth-server')) {
    return {
      getAuthenticatedUser: async () => currentMockUser
    };
  }
  return originalRequire.apply(this, arguments);
};

// Now dynamically require the route and dependencies
const { POST } = require('./src/app/api/workflows/image/route');
import { storageService } from './src/services/storageService';

// Test runner boilerplate
let passed = 0;
let failed = 0;
function assert(condition: boolean, message: string) {
  if (condition) {
    passed++;
  } else {
    failed++;
    console.error(`❌ Assertion failed: ${message}`);
  }
}

async function runTests() {
  process.env.DATABASE_URL = process.env.DIRECT_URL;
  console.log("=== STARTING DAY 147 TESTS ===");

  // Setup Test User
  const user = await prisma.user.upsert({
    where: { email: 'day147-test@startup.local' },
    update: { credits: 20 },
    create: {
      id: 'day147-user-1',
      email: 'day147-test@startup.local',
      credits: 20
    }
  });

  currentMockUser = user;

  // Track original storage upload to mock/unmock
  const originalUploadAsset = storageService.uploadAsset;
  storageService.uploadAsset = async (workflowRunId: string) => {
    return `workflow-assets/${workflowRunId}_dummy.png`;
  };

  try {
    // --- TASK 2: NORMAL SUCCESS ---
    console.log("--- Task 2: Normal Success ---");
    const userBeforeTask2 = await prisma.user.findUnique({ where: { id: user.id } });
    
    let key = crypto.randomUUID();
    let res = await POST(new Request('http://localhost/api/workflows/image', {
      method: 'POST',
      body: JSON.stringify({ prompt: "A beautiful mountain", idempotencyKey: key })
    }));
    
    let data = await res.json();
    assert(res.status === 201, `Expected 201, got ${res.status}`);
    assert(data.success === true, "Expected success: true");
    
    let run = await prisma.workflowRun.findUnique({ where: { id: data.data.runId } });
    assert(run?.status === 'SUCCESS', `Expected SUCCESS status, got ${run?.status}`);
    
    const userAfterTask2 = await prisma.user.findUnique({ where: { id: user.id } });
    assert(userAfterTask2!.credits === userBeforeTask2!.credits - 1, "Credits should decrease by 1");
    console.log("✓ Task 2 passed");

    // --- TASK 3: PROVIDER FAILURE ---
    console.log("--- Task 3: Provider Failure ---");
    const userBeforeTask3 = await prisma.user.findUnique({ where: { id: user.id } });
    
    key = crypto.randomUUID();
    res = await POST(new Request('http://localhost/api/workflows/image', {
      method: 'POST',
      body: JSON.stringify({ prompt: "FAIL_TEST", idempotencyKey: key })
    }));
    
    data = await res.json();
    assert(res.status === 502, `Expected 502 Bad Gateway for provider failure, got ${res.status}`);
    assert(data.success === false, "Expected success: false");
    
    // Check DB state
    const failedRun = await prisma.workflowRun.findFirst({
      where: { userId: user.id, idempotencyKey: key }
    });
    assert(failedRun?.status === 'FAILED', "WorkflowRun should be marked FAILED");
    assert(failedRun?.isRefunded === true, "WorkflowRun should be marked refunded");
    
    const userAfterTask3 = await prisma.user.findUnique({ where: { id: user.id } });
    assert(userAfterTask3!.credits === userBeforeTask3!.credits, "Credits should remain unchanged due to refund");
    console.log("✓ Task 3 passed");

    // --- TASK 4: STORAGE FAILURE ---
    console.log("--- Task 4: Storage Failure ---");
    // Mock storage to fail
    storageService.uploadAsset = async () => { throw new Error("Simulated storage failure"); };
    
    const userBeforeTask4 = await prisma.user.findUnique({ where: { id: user.id } });
    
    key = crypto.randomUUID();
    res = await POST(new Request('http://localhost/api/workflows/image', {
      method: 'POST',
      body: JSON.stringify({ prompt: "A beautiful river", idempotencyKey: key })
    }));
    
    data = await res.json();
    assert(res.status === 500, `Expected 500 for storage failure, got ${res.status}`);
    
    // Check DB state
    const storageFailedRun = await prisma.workflowRun.findFirst({
      where: { userId: user.id, idempotencyKey: key }
    });
    assert(storageFailedRun?.status === 'FAILED', "WorkflowRun should be marked FAILED");
    assert(storageFailedRun?.isRefunded === false, "WorkflowRun should NOT be refunded for storage failure");
    
    const userAfterTask4 = await prisma.user.findUnique({ where: { id: user.id } });
    assert(userAfterTask4!.credits === userBeforeTask4!.credits - 1, "Credits should decrease by 1 since provider executed");
    console.log("✓ Task 4 passed");

    // Restore storage mock
    storageService.uploadAsset = async (workflowRunId: string) => {
      return `workflow-assets/${workflowRunId}_dummy.png`;
    };

    // --- TASK 5: INSUFFICIENT CREDITS ---
    console.log("--- Task 5: Insufficient Credits ---");
    // Drain credits
    await prisma.user.update({ where: { id: user.id }, data: { credits: 0 } });
    
    key = crypto.randomUUID();
    res = await POST(new Request('http://localhost/api/workflows/image', {
      method: 'POST',
      body: JSON.stringify({ prompt: "A beautiful star", idempotencyKey: key })
    }));
    
    assert(res.status === 402, `Expected 402 for insufficient credits, got ${res.status}`);
    
    const userAfterTask5 = await prisma.user.findUnique({ where: { id: user.id } });
    assert(userAfterTask5!.credits === 0, "Credits should not drop below 0");
    
    const missingCreditRun = await prisma.workflowRun.findFirst({
      where: { userId: user.id, idempotencyKey: key }
    });
    assert(missingCreditRun === null || missingCreditRun.status === 'FAILED', "WorkflowRun should be either uncreated or FAILED");
    console.log("✓ Task 5 passed");

    // Give credits back for next test
    await prisma.user.update({ where: { id: user.id }, data: { credits: 10 } });

    // --- TASK 6 & 7: AMBIGUOUS/NETWORK FAILURE (RETRY) ---
    console.log("--- Task 6: Ambiguous/Network Failure Retry ---");
    const userBeforeTask6 = await prisma.user.findUnique({ where: { id: user.id } });
    
    key = crypto.randomUUID(); // Client generates key
    
    // 1st request (Success)
    let res1 = await POST(new Request('http://localhost/api/workflows/image', {
      method: 'POST',
      body: JSON.stringify({ prompt: "A beautiful galaxy", idempotencyKey: key })
    }));
    
    assert(res1.status === 201, "First request should succeed");
    const data1 = await res1.json();
    const runId1 = data1.data.runId;
    
    // Client didn't get response, so they retry with the exact same key
    let res2 = await POST(new Request('http://localhost/api/workflows/image', {
      method: 'POST',
      body: JSON.stringify({ prompt: "A beautiful galaxy", idempotencyKey: key })
    }));
    
    assert(res2.status === 200, "Second request should return 200 OK (duplicate)");
    const data2 = await res2.json();
    assert(data2.data.runId === runId1, "Should return the exact same runId");
    assert(data2.data.duplicate === true, "Should be flagged as duplicate");
    
    const userAfterTask6 = await prisma.user.findUnique({ where: { id: user.id } });
    assert(userAfterTask6!.credits === userBeforeTask6!.credits - 1, "Credits should only decrease by 1 total");
    
    const runsCount = await prisma.workflowRun.count({
      where: { idempotencyKey: key }
    });
    assert(runsCount === 1, "Only one WorkflowRun should exist in the database for this key");
    console.log("✓ Task 6 & 7 passed");

  } finally {
    // Restore
    storageService.uploadAsset = originalUploadAsset;
    await prisma.workflowRun.deleteMany({ where: { userId: 'day147-user-1' } });
    await prisma.user.delete({ where: { id: 'day147-user-1' } });
    await prisma.$disconnect();
  }

  console.log("=== TESTS COMPLETE ===");
  console.log(`Passed: ${passed}`);
  if (failed > 0) {
    console.error(`Failed: ${failed}`);
    process.exit(1);
  } else {
    process.exit(0);
  }
}

runTests().catch(e => {
  console.error("Test script crashed:", e);
  process.exit(1);
});
