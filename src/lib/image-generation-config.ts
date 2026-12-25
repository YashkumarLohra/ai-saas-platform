import { ImageProvider } from "../interfaces/ImageProvider";
import { MockImageProvider } from "../providers/MockImageProvider";
import { OpenAIImageProvider } from "../providers/OpenAIImageProvider";
import { assertStorageConfigured } from "../services/storageService";

/**
 * Typed error raised when image generation configuration is disabled or invalid.
 * Messages intentionally avoid exposing environment variable values or secrets.
 */
export class ImageGenerationConfigError extends Error {
  constructor(message: string = "Image generation is currently unavailable.") {
    super(message);
    this.name = "ImageGenerationConfigError";
  }
}

/**
 * Feature kill switch. Strictly opt-in: returns true only when
 * IMAGE_GENERATION_ENABLED equals exact "true".
 */
export function isImageGenerationEnabled(): boolean {
  return process.env.IMAGE_GENERATION_ENABLED === "true";
}

/**
 * Identifies whether the current process is executing in a production runtime.
 */
export function isProductionRuntime(): boolean {
  return (
    process.env.NODE_ENV === "production" ||
    process.env.VERCEL_ENV === "production"
  );
}

/**
 * Strictly resolves the configured ImageProvider. Fails closed on missing,
 * empty, unknown, or disallowed configurations without any implicit fallback.
 */
export function resolveImageProvider(): ImageProvider {
  const providerType = process.env.IMAGE_PROVIDER;

  if (providerType === "openai") {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey || apiKey.trim().length === 0) {
      throw new ImageGenerationConfigError(
        "OpenAI image provider cannot run without credentials."
      );
    }
    return new OpenAIImageProvider();
  }

  if (providerType === "mock") {
    if (isProductionRuntime()) {
      throw new ImageGenerationConfigError(
        "Mock image provider is disallowed in production."
      );
    }
    return new MockImageProvider();
  }

  throw new ImageGenerationConfigError(
    "Image provider is missing or unrecognized."
  );
}

/**
 * Shared pre-flight readiness path for image generation: resolves the provider
 * fail-closed and validates Storage credentials before workflow execution.
 */
export function resolveImageGenerationProvider(): ImageProvider {
  const provider = resolveImageProvider();
  assertStorageConfigured();
  return provider;
}

/**
 * Determines whether image generation can safely be offered in the UI
 * using the exact same server-side validation rules as the API route.
 */
export function canOfferImageGenerationInUi(): boolean {
  if (!isImageGenerationEnabled()) {
    return false;
  }

  try {
    resolveImageGenerationProvider();
    return true;
  } catch {
    return false;
  }
}
