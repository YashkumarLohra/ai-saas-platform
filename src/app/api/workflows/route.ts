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
        creditsUsed: true,
        createdAt: true,
        updatedAt: true
      }
    });

    const STALE_THRESHOLD_MS = 10 * 60 * 1000; // 10 minutes
    const now = Date.now();

    // 3. Safe response returning only isolated workflows with proxy asset URLs
    const safeWorkflows = workflows.map(w => {
      let status = w.status;
      let errorDetails = status === 'FAILED' ? "Generation failed due to an internal error." : undefined;

      // MVP Stuck Workflow Recovery: Mark stale PENDING workflows as FAILED safely in the read path
      if (status === 'PENDING' && (now - w.createdAt.getTime() > STALE_THRESHOLD_MS)) {
        status = 'FAILED';
        errorDetails = "Generation timed out.";
      }

      return {
        ...w,
        status,
        errorDetails,
        assetUrl: w.assetUrl && status === 'SUCCESS' ? `/api/workflows/${w.id}/asset` : null,
      };
    });

    return NextResponse.json({
      success: true,
      data: safeWorkflows
    }, { status: 200 });

  } catch (error) {
    console.error("Internal API error in GET /api/workflows:", error);
    return NextResponse.json(
      { success: false, error: "An unexpected error occurred while fetching workflow history." },
      { status: 500 }
    );
  }
}
