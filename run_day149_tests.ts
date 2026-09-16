import 'dotenv/config';
import prisma from './src/lib/prisma';
import { WorkflowRunStatus } from '@prisma/client';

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

// Dynamically require the route
const { GET } = require('./src/app/api/workflows/route');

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
  console.log("=== STARTING DAY 149 TESTS ===");

  // Setup Test Users
  const userA = await prisma.user.upsert({
    where: { email: 'day149-testA@startup.local' },
    update: { credits: 50 },
    create: { id: 'day149-user-A', email: 'day149-testA@startup.local', credits: 50 }
  });

  const userB = await prisma.user.upsert({
    where: { email: 'day149-testB@startup.local' },
    update: { credits: 50 },
    create: { id: 'day149-user-B', email: 'day149-testB@startup.local', credits: 50 }
  });

  // Setup Test Workflows
  // User A has 2 runs, newest one created 1 minute ago, older created 1 hour ago
  const now = new Date();
  const olderDate = new Date(now.getTime() - 60 * 60 * 1000);
  const newerDate = new Date(now.getTime() - 60 * 1000);

  // Clean up any old runs just in case
  await prisma.workflowRun.deleteMany({ where: { userId: { in: [userA.id, userB.id] } } });

  await prisma.workflowRun.create({
    data: {
      id: 'day149-run-A1',
      userId: userA.id,
      prompt: 'Older Prompt User A',
      status: WorkflowRunStatus.SUCCESS,
      creditsUsed: 1,
      assetUrl: 'https://mock.storage/a1.png',
      createdAt: olderDate,
      updatedAt: olderDate
    }
  });

  await prisma.workflowRun.create({
    data: {
      id: 'day149-run-A2',
      userId: userA.id,
      prompt: 'Newer Prompt User A',
      status: WorkflowRunStatus.SUCCESS,
      creditsUsed: 1,
      assetUrl: 'https://mock.storage/a2.png',
      createdAt: newerDate,
      updatedAt: newerDate
    }
  });

  // User B has 1 run
  await prisma.workflowRun.create({
    data: {
      id: 'day149-run-B1',
      userId: userB.id,
      prompt: 'User B Prompt',
      status: WorkflowRunStatus.FAILED,
      creditsUsed: 0,
      createdAt: now,
      updatedAt: now
    }
  });

  try {
    // --- TASK 1: UNAUTHENTICATED FETCH ---
    console.log("--- Test 1: Unauthenticated Request ---");
    currentMockUser = null;
    let res = await GET(new Request('http://localhost/api/workflows'));
    assert(res.status === 401, `Expected 401, got ${res.status}`);
    let data = await res.json();
    assert(data.success === false, "Expected success: false");

    // --- TASK 2: USER A FETCH (Isolation & Ordering) ---
    console.log("--- Test 2: Authenticated Fetch User A ---");
    currentMockUser = userA;
    res = await GET(new Request('http://localhost/api/workflows'));
    assert(res.status === 200, `Expected 200, got ${res.status}`);
    data = await res.json();
    assert(data.success === true, "Expected success: true");
    assert(data.data.length === 2, `Expected 2 workflows for User A, got ${data.data.length}`);
    
    // Check ordering (Newer first)
    assert(data.data[0].id === 'day149-run-A2', "Expected newer run first");
    assert(data.data[1].id === 'day149-run-A1', "Expected older run second");
    
    // Check isolation (User B's run should NOT be here)
    assert(!data.data.find((w: any) => w.id === 'day149-run-B1'), "User B's workflow leaked to User A");

    // --- TASK 3: USER B FETCH (Isolation) ---
    console.log("--- Test 3: Authenticated Fetch User B ---");
    currentMockUser = userB;
    res = await GET(new Request('http://localhost/api/workflows'));
    assert(res.status === 200, `Expected 200, got ${res.status}`);
    data = await res.json();
    assert(data.success === true, "Expected success: true");
    assert(data.data.length === 1, `Expected 1 workflow for User B, got ${data.data.length}`);
    assert(data.data[0].id === 'day149-run-B1', "Expected User B's run");

  } finally {
    // Cleanup
    await prisma.workflowRun.deleteMany({ where: { userId: { in: [userA.id, userB.id] } } });
    await prisma.user.delete({ where: { id: userA.id } });
    await prisma.user.delete({ where: { id: userB.id } });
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
