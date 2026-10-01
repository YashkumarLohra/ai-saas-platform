import { ImageGenerationRequest, ImageGenerationResult, ImageProvider } from '../interfaces/ImageProvider';

/**
 * Real Image Provider connecting to OpenAI's API.
 * Uses the latest recommended model by default: gpt-image-2.5-sunburst
 */
export class OpenAIImageProvider implements ImageProvider {
  private apiKey: string;
  private endpoint: string;

  constructor() {
    this.apiKey = process.env.OPENAI_API_KEY || '';
    this.endpoint = 'https://api.openai.com/v1/images/generations';
  }

  async generate(request: ImageGenerationRequest): Promise<ImageGenerationResult> {
    if (!this.apiKey) {
      return {
        success: false,
        error: 'Missing OPENAI_API_KEY environment variable. Provider cannot authenticate.',
        providerMetadata: { provider: 'openai', model: request.options?.model || 'gpt-image-2.5-sunburst' }
      };
    }

    const defaultModel = process.env.OPENAI_IMAGE_MODEL || 'gpt-image-2.5-sunburst';
    const model = request.options?.model || defaultModel;
    const resolution = request.options?.aspectRatio || '1024x1024';

    const timeoutMs = parseInt(process.env.OPENAI_TIMEOUT_MS || '25000', 10);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(this.endpoint, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.apiKey}`
        },
        body: JSON.stringify({
          model: model,
          prompt: request.prompt,
          n: 1,
          size: resolution,
          response_format: 'b64_json' // Get base64 encoded image directly
        })
      });

      clearTimeout(timeoutId);

      const data = await response.json();

      if (!response.ok) {
        // Handle documented provider failure behavior
        return {
          success: false,
          error: data.error?.message || `Provider API Error: ${response.status} ${response.statusText}`,
          providerMetadata: { 
            provider: 'openai', 
            model: model,
            statusCode: response.status 
          }
        };
      }

      if (data.data && data.data.length > 0 && data.data[0].b64_json) {
        // Convert base64 to Buffer
        const imageBuffer = Buffer.from(data.data[0].b64_json, 'base64');
        return {
          success: true,
          data: imageBuffer,
          providerMetadata: {
            provider: 'openai',
            model: model,
            resolution: resolution
          }
        };
      } else {
        return {
          success: false,
          error: 'Provider succeeded but returned unexpected data format.',
          providerMetadata: { provider: 'openai', model: model }
        };
      }

    } catch (err: any) {
      if (err.name === 'AbortError') {
        return {
          success: false,
          error: `Provider request timed out after ${timeoutMs}ms.`,
          providerMetadata: { provider: 'openai', model: model, timeout: true }
        };
      }
      return {
        success: false,
        error: `Network or internal failure connecting to provider: ${err instanceof Error ? err.message : String(err)}`,
        providerMetadata: { provider: 'openai', model: model }
      };
    }
  }
}
