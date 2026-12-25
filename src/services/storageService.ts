import { createClient } from '@supabase/supabase-js';
import { StorageError } from '../lib/errors';

export interface StorageConfig {
  url: string;
  serviceRoleKey: string;
}

/**
 * Validates required server-side Supabase Storage credentials synchronously.
 * Throws StorageError when URL or service-role key is missing or blank.
 */
export function assertStorageConfigured(): StorageConfig {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').trim();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim();

  if (!url || !serviceRoleKey) {
    throw new StorageError("Storage service is not configured.");
  }

  return { url, serviceRoleKey };
}

// Initialize a separate service role client for backend admin tasks like storage upload.
// In tests, these variables can be mocked or the module can be mocked.
function getServiceClient() {
  const { url, serviceRoleKey } = assertStorageConfigured();

  return createClient(url, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false
    }
  });
}

export const storageService = {
  /**
   * Uploads an image buffer to the private 'workflow-assets' bucket.
   * Uses service-role credentials to bypass RLS, ensuring strict server-side only access.
   * @returns A string reference/path to the asset.
   */
  async uploadAsset(workflowRunId: string, imageBuffer: Buffer | ArrayBuffer, contentType: string = 'image/png'): Promise<string> {
    try {
      const supabase = getServiceClient();
      
      const fileName = `${workflowRunId}_${Date.now()}.png`;
      const bucketName = 'workflow-assets'; // Must be a private bucket in Supabase

      const { data, error } = await supabase
        .storage
        .from(bucketName)
        .upload(fileName, imageBuffer, {
          contentType: contentType,
          upsert: false
        });

      if (error) {
        throw new StorageError(`Failed to upload asset: ${error.message}`);
      }

      // We return the relative path (not a public URL) because the bucket is private.
      // Access to the image will be brokered via signed URLs or an authenticated API route later.
      return data.path;
    } catch (err) {
      if (err instanceof StorageError) throw err;
      throw new StorageError(`Unexpected error during upload: ${err instanceof Error ? err.message : String(err)}`);
    }
  },

  /**
   * Generates a temporary signed URL for a private asset.
   */
  async getSignedUrl(path: string, expiresIn: number = 3600): Promise<string> {
    try {
      const supabase = getServiceClient();
      const bucketName = 'workflow-assets';
      
      const { data, error } = await supabase
        .storage
        .from(bucketName)
        .createSignedUrl(path, expiresIn);
        
      if (error || !data) {
        throw new StorageError(`Failed to generate signed URL: ${error?.message || 'Unknown error'}`);
      }
      
      return data.signedUrl;
    } catch (err) {
      if (err instanceof StorageError) throw err;
      throw new StorageError(`Unexpected error during signed URL generation: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
};
