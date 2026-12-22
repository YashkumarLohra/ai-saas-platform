import ImageWorkspaceClient from "@/components/ImageWorkspaceClient";
import { canOfferImageGenerationInUi } from "@/lib/image-generation-config";

export const dynamic = "force-dynamic";

export default function ImageWorkspacePage() {
  const isGenerationAvailable = canOfferImageGenerationInUi();

  return (
    <ImageWorkspaceClient isGenerationAvailable={isGenerationAvailable} />
  );
}
