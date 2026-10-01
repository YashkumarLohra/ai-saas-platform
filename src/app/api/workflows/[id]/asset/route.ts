import { NextResponse } from 'next/server';
import { getAuthenticatedUser } from '@/lib/auth-server';
import prisma from '@/lib/prisma';
import { storageService } from '@/services/storageService';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> } | { params: { id: string } }
) {
  const user = await getAuthenticatedUser();
  if (!user) {
    return new NextResponse("Unauthorized", { status: 401 });
  }

  try {
    const resolvedParams = await params;
    const run = await prisma.workflowRun.findUnique({
      where: { id: resolvedParams.id },
      select: { userId: true, assetUrl: true, status: true }
    });

    if (!run || run.userId !== user.id || !run.assetUrl || run.status !== 'SUCCESS') {
      return new NextResponse("Not Found", { status: 404 });
    }

    // Is it already a URL (e.g. from tests)?
    if (run.assetUrl.startsWith('http')) {
      return NextResponse.redirect(run.assetUrl);
    }

    // Generate signed URL
    const signedUrl = await storageService.getSignedUrl(run.assetUrl);
    
    // Redirect the image request to the signed URL
    return NextResponse.redirect(signedUrl);
  } catch (error) {
    console.error(`Error fetching asset for workflow:`, error);
    return new NextResponse("Internal Server Error", { status: 500 });
  }
}
