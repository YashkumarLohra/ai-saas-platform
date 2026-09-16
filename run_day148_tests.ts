import 'dotenv/config';
import prisma from './src/lib/prisma';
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

// Dynamically require the route
const { GET } = require('./src/app/api/credits/route');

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
  console.log("=== STARTING DAY 148 TESTS ===");

  // Setup Test Users
  const user1 = await prisma.user.upsert({
    where: { email: 'day148-test1@startup.local' },
    update: { credits: 42 },
    create: {
      id: 'day148-user-1',
      email: 'day148-test1@startup.local',
      credits: 42
    }
  });

  const user2 = await prisma.user.upsert({
    where: { email: 'day148-test2@startup.local' },
    update: { credits: 99 },
    create: {
      id: 'day148-user-2',
      email: 'day148-test2@startup.local',
      credits: 99
    }
  });

  try {
    // --- TASK 7: UNAUTHENTICATED FETCH ---
    console.log("--- Test 1: Unauthenticated Request ---");
    currentMockUser = null;
    let res = await GET(new Request('http://localhost/api/credits'));
    assert(res.status === 401, `Expected 401, got ${res.status}`);
    let data = await res.json();
    assert(data.success === false, "Expected success: false");

    // --- TASK 2: AUTHENTICATED FETCH (User 1) ---
    console.log("--- Test 2: Authenticated Fetch User 1 ---");
    currentMockUser = user1;
    res = await GET(new Request('http://localhost/api/credits'));
    assert(res.status === 200, `Expected 200, got ${res.status}`);
    data = await res.json();
    assert(data.success === true, "Expected success: true");
    assert(data.data.credits === 42, `Expected 42 credits, got ${data.data.credits}`);

    // --- TASK 4: USER ISOLATION (User 2) ---
    console.log("--- Test 3: Authenticated Fetch User 2 (Isolation) ---");
    currentMockUser = user2;
    res = await GET(new Request('http://localhost/api/credits'));
    assert(res.status === 200, `Expected 200, got ${res.status}`);
    data = await res.json();
    assert(data.success === true, "Expected success: true");
    assert(data.data.credits === 99, `Expected 99 credits, got ${data.data.credits}`);

  } finally {
    // Cleanup
    await prisma.user.delete({ where: { id: 'day148-user-1' } });
    await prisma.user.delete({ where: { id: 'day148-user-2' } });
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
