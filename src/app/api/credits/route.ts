import { NextResponse } from 'next/server';
import { getAuthenticatedUser } from '@/lib/auth-server';
import prisma from '@/lib/prisma';

export const dynamic = 'force-dynamic'; // Prevent caching of credits

export async function GET(request: Request) {
  // 1. Authentication Enforcement (Server-derived identity)
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json(
      { success: false, error: "Unauthorized. Authentication is required to view credits." },
      { status: 401 }
    );
  }

  try {
    // 2. Authoritative Database Fetch (User isolation guaranteed by auth identity)
    const dbUser = await prisma.user.findUnique({
      where: { id: user.id },
      select: { credits: true }
    });

    if (!dbUser) {
      return NextResponse.json(
        { success: false, error: "User record not found." },
        { status: 404 }
      );
    }

    // 3. Safe response, hiding all other DB fields
    return NextResponse.json({
      success: true,
      data: {
        credits: dbUser.credits
      }
    }, { status: 200 });

  } catch (error) {
    console.error("Internal API error in GET /api/credits:", error);
    return NextResponse.json(
      { success: false, error: "An unexpected error occurred while fetching credits." },
      { status: 500 }
    );
  }
}
