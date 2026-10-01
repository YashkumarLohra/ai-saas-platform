import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getAuthenticatedUser } from '@/lib/auth-server';
import { workflowOrchestrator } from '@/services/workflowOrchestrator';
import { MockImageProvider } from '@/providers/MockImageProvider';
import { OpenAIImageProvider } from '@/providers/OpenAIImageProvider';
import { InsufficientCreditsError } from '@/services/creditService';
import { 
  ProviderError, 
  StorageError, 
  WorkflowError 
} from '@/lib/errors';

// 1. Zod Validation Schema
const imageWorkflowSchema = z.object({
  prompt: z.string().min(1, "Prompt cannot be empty").max(1000, "Prompt exceeds 1000 characters limit"),
  idempotencyKey: z.string().min(1, "idempotencyKey is required")
});

export async function POST(request: Request) {
  // 2. Authentication Enforcement
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json(
      { success: false, error: "Unauthorized. Authentication is required to execute workflows." },
      { status: 401 }
    );
  }

  try {
    // Parse JSON body securely
    let body;
    try {
      body = await request.json();
    } catch (e) {
      return NextResponse.json({ success: false, error: "Invalid JSON body" }, { status: 400 });
    }

    // 3. Validation Enforcement
    const validationResult = imageWorkflowSchema.safeParse(body);
    if (!validationResult.success) {
      return NextResponse.json(
        { 
          success: false, 
          error: "Validation failed", 
          details: validationResult.error.format() 
        },
        { status: 400 }
      );
    }

    const { prompt, idempotencyKey } = validationResult.data;

    // 4. Provider Selection Architecture (Safe Default to Mock)
    const providerType = process.env.IMAGE_PROVIDER;
    const provider = providerType === 'openai' 
      ? new OpenAIImageProvider() 
      : new MockImageProvider();
    
    // 5. Configurable Credit Cost (Provisional)
    const creditCost = parseInt(process.env.PROVISIONAL_CREDIT_COST || '1', 10);

    const result = await workflowOrchestrator.executeImageWorkflow(
      user.id, 
      prompt, 
      provider, 
      creditCost, 
      idempotencyKey
    );

    const safeAssetUrl = result.assetUrl ? `/api/workflows/${result.runId}/asset` : null;

    return NextResponse.json({
      success: true,
      data: {
        ...result,
        assetUrl: safeAssetUrl
      }
    }, { 
      status: result.duplicate ? 200 : 201 // Distinguish exact duplicates vs new creation gracefully
    });

  } catch (error: any) {
    // 5. Standardized Safe Errors
    
    if (error.name === 'InsufficientCreditsError') {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: 402 } // Payment Required
      );
    }

    if (error instanceof ProviderError) {
      return NextResponse.json(
        { success: false, error: "Image generation provider failed. Credits have been refunded." },
        { status: 502 } // Bad Gateway
      );
    }

    if (error instanceof StorageError) {
      return NextResponse.json(
        { success: false, error: "Failed to store the generated image." },
        { status: 500 }
      );
    }

    if (error instanceof WorkflowError) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: 400 }
      );
    }

    // Fallback for unknown internal errors (do not leak stack traces)
    console.error("Internal API error in POST /api/workflows/image:", error);
    return NextResponse.json(
      { success: false, error: "An unexpected error occurred during workflow execution." },
      { status: 500 }
    );
  }
}
