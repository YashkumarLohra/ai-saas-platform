import 'dotenv/config';
import prisma from './src/lib/prisma';
import path from 'path';

// 1. Mock getAuthenticatedUser via require.cache hack
let currentMockUser: any = null;

const authServerPath = path.resolve(__dirname, './src/lib/auth-server.ts');
// In TS node (tsx), we might need to intercept the module. Let's try native require.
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

// Now import the route (dynamically to ensure it uses the overridden require)
const { POST } = require('./src/app/api/workflows/image/route');
import { storageService } from './src/services/storageService';

// Mock storageService to avoid hitting real Supabase Storage in unit tests
const originalUploadAsset = storageService.uploadAsset;
storageService.uploadAsset = async (workflowRunId: string, imageBuffer: Buffer | ArrayBuffer) => {
  return `workflow-assets/${workflowRunId}_dummy.png`;
};

async function runTests() {
  process.env.DATABASE_URL = process.env.DIRECT_URL;
  console.log("=== STARTING DAY 145 TESTS ===");

  const testUserId = `test-user-${Date.now()}`;
  await prisma.user.create({
    data: { id: testUserId, email: `${testUserId}@test.com`, credits: 5 }
  });

  try {
    // 1. AUTHENTICATION ENFORCEMENT
    currentMockUser = null; // Unauthenticated
    let req = new Request('http://localhost/api/workflows/image', {
      method: 'POST',
      body: JSON.stringify({ prompt: "test", idempotencyKey: "123" })
    });
    let res = await POST(req);
    console.assert(res.status === 401, `Expected 401 Unauthorized, got ${res.status}`);
    console.log("✓ Test 1: Unauthenticated request rejected (401)");

    // 2. VALIDATION: Missing prompt
    currentMockUser = { id: testUserId, email: "test@test.com" }; // Authenticated
    req = new Request('http://localhost/api/workflows/image', {
      method: 'POST',
      body: JSON.stringify({ idempotencyKey: "123" }) // Missing prompt
    });
    res = await POST(req);
    console.assert(res.status === 400, `Expected 400 Bad Request, got ${res.status}`);
    const data2 = await res.json();
    console.assert(data2.error === "Validation failed", "Expected Validation failed");
    console.log("✓ Test 2: Missing prompt rejected (400)");

    // 3. VALIDATION: Missing Idempotency Key
    req = new Request('http://localhost/api/workflows/image', {
      method: 'POST',
      body: JSON.stringify({ prompt: "A cool image" }) // Missing idempotencyKey
    });
    res = await POST(req);
    console.assert(res.status === 400, `Expected 400 Bad Request, got ${res.status}`);
    console.log("✓ Test 3: Missing idempotencyKey rejected (400)");

    // 4. MOCK END-TO-END & IDEMPOTENCY
    const idempotencyKey = `idemp-${Date.now()}`;
    const validBody = JSON.stringify({ prompt: "A beautiful landscape", idempotencyKey });
    
    // First request
    req = new Request('http://localhost/api/workflows/image', { method: 'POST', body: validBody });
    res = await POST(req);
    console.assert(res.status === 201, `Expected 201 Created, got ${res.status}`);
    const data4 = await res.json();
    console.assert(data4.success === true, "Expected success");
    const originalRunId = data4.data.runId;
    
    let user = await prisma.user.findUniqueOrThrow({ where: { id: testUserId } });
    console.assert(user.credits === 4, `Expected 4 credits (1 used), got ${user.credits}`);
    console.log("✓ Test 4: Valid request executes workflow end-to-end (201, credits used)");

    // 5. CONCURRENT DUPLICATE TEST (3 identical requests)
    const duplicateRequests = [
      POST(new Request('http://localhost/api/workflows/image', { method: 'POST', body: validBody })),
      POST(new Request('http://localhost/api/workflows/image', { method: 'POST', body: validBody })),
      POST(new Request('http://localhost/api/workflows/image', { method: 'POST', body: validBody }))
    ];
    
    const duplicateResponses = await Promise.all(duplicateRequests);
    for (const r of duplicateResponses) {
      console.assert(r.status === 200, `Expected 200 OK for duplicate, got ${r.status}`);
      const d = await r.json();
      console.assert(d.data.runId === originalRunId, "Duplicate response should return original runId");
      console.assert(d.data.duplicate === true, "Should be flagged as duplicate");
    }

    user = await prisma.user.findUniqueOrThrow({ where: { id: testUserId } });
    console.assert(user.credits === 4, `Expected 4 credits (No extra deduction), got ${user.credits}`);
    
    const allRuns = await prisma.workflowRun.findMany({ where: { idempotencyKey } });
    console.assert(allRuns.length === 1, `Expected exactly 1 WorkflowRun, got ${allRuns.length}`);
    console.log("✓ Test 5: Concurrent Duplicate Protection (3 identical requests yielded 1 run, 1 charge)");

    // 6. INDEPENDENT REQUESTS (2 different keys)
    const key1 = `idemp-A-${Date.now()}`;
    const key2 = `idemp-B-${Date.now()}`;
    const indepRequests = [
      POST(new Request('http://localhost/api/workflows/image', { method: 'POST', body: JSON.stringify({ prompt: "Image A", idempotencyKey: key1 }) })),
      POST(new Request('http://localhost/api/workflows/image', { method: 'POST', body: JSON.stringify({ prompt: "Image B", idempotencyKey: key2 }) }))
    ];
    
    const indepResponses = await Promise.all(indepRequests);
    console.assert(indepResponses[0].status === 201 && indepResponses[1].status === 201, "Both independent requests should succeed");
    
    user = await prisma.user.findUniqueOrThrow({ where: { id: testUserId } });
    console.assert(user.credits === 2, `Expected 2 credits (2 more used), got ${user.credits}`);
    console.log("✓ Test 6: Independent concurrent requests processed independently");

    // 7. INSUFFICIENT CREDITS HANDLING (API boundary mapping)
    const poorUserId = `poor-user-${Date.now()}`;
    await prisma.user.create({ data: { id: poorUserId, email: "poor@test.com", credits: 0 } });
    currentMockUser = { id: poorUserId, email: "poor@test.com" };
    
    req = new Request('http://localhost/api/workflows/image', {
      method: 'POST',
      body: JSON.stringify({ prompt: "Need an image", idempotencyKey: `idemp-poor-${Date.now()}` })
    });
    res = await POST(req);
    console.assert(res.status === 402, `Expected 402 Payment Required, got ${res.status}`);
    const data7 = await res.json();
    console.assert(data7.error.includes("Insufficient credits"), "Expected insufficient credits error");
    console.log("✓ Test 7: Insufficient Credits correctly returns HTTP 402");

    await prisma.user.delete({ where: { id: poorUserId } });

  } finally {
    // Cleanup
    await prisma.user.delete({ where: { id: testUserId } });
    // Restore require
    Module.prototype.require = originalRequire;
    console.log("=== TESTS COMPLETE AND CLEANED UP ===");
  }
}

runTests().catch(console.error);
