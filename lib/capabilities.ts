import { correctPhoto, openPhoto, type OpenPhoto, type CorrectionStage } from "./photo-correction";
import type { CapabilityContract, CapabilityRunner } from "./capability-runtime";


export const capabilityContracts: CapabilityContract[] = [];

export const photoOperation = "correct-photo";
export async function runPhotoOperation(photo: OpenPhoto, signal: AbortSignal, progress: (stage: CorrectionStage) => void) {
  return correctPhoto(photo, signal, progress);
}

export const capabilityRunners: Record<string, CapabilityRunner> = {
  async [photoOperation](values) {
    if (!(values.photo instanceof File)) return { status: "empty" };
    const photo = await openPhoto(values.photo);
    try {
      const blob = await runPhotoOperation(photo, new AbortController().signal, () => {});
      return { status: "success", file: { url: URL.createObjectURL(blob), name: "corrected-photo.jpg", bytes: blob.size, mimeType: blob.type } };
    } finally { URL.revokeObjectURL(photo.url); }
  },
};

export function capabilityById(id?: string): CapabilityContract | undefined {
  return id ? capabilityContracts.find((contract) => contract.id === id) : undefined;
}
