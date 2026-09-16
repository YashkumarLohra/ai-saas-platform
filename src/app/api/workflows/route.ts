import { NextResponse } from 'next/server';
import { getAuthenticatedUser } from '@/lib/auth-server';
import prisma from '@/lib/prisma';

export const dynamic = 'force-dynamic'; // Prevent caching of workflow history

export async function GET(request: Request) {
  // 1. Authentication Enforcement
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json(
      { success: false, error: "Unauthorized. Authentication is required." },
      { status: 401 }
    );
  }

  try {
    // 2. Strict Ownership Filtering & Newest-First Ordering
    const workflows = await prisma.workflowRun.findMany({
      where: {
        userId: user.id
      },
      orderBy: {
        createdAt: 'desc'
      },
      select: {
        id: true,
        prompt: true,
        status: true,
        assetUrl: true,
        errorDetails: true,
        createdAt: true
      }
    });

    // 3. Safe response returning only isolated workflows
    return NextResponse.json({
      success: true,
      data: workflows
    }, { status: 200 });

  } catch (error) {
    console.error("Internal API error in GET /api/workflows:", error);
    return NextResponse.json(
      { success: false, error: "An unexpected error occurred while fetching workflow history." },
      { status: 500 }
    );
  }
}
