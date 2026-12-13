import { createHmac } from "node:crypto";

export interface ProviderSubjectMappingInput {
  sourceId: string;
  subjectReference: string;
  accountId: string;
}

export function validateProviderSubjectMappingInput(input: unknown): ProviderSubjectMappingInput {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("stdin must contain one JSON object");
  }
  const value = input as Record<string, unknown>;
  const { sourceId, subjectReference, accountId } = value;
  if (typeof sourceId !== "string" || !/^[A-Za-z0-9._:-]{1,128}$/.test(sourceId)) {
    throw new Error("Invalid sourceId");
  }
  if (
    typeof subjectReference !== "string" ||
    subjectReference.length < 1 ||
    subjectReference.length > 512 ||
    subjectReference.trim() !== subjectReference
  ) {
    throw new Error("Invalid subjectReference");
  }
  if (
    typeof accountId !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(accountId)
  ) {
    throw new Error("Invalid accountId (expected UUID)");
  }
  return { sourceId, subjectReference, accountId };
}

export function providerSubjectMappingDigest(mappingKey: string, sourceId: string, subjectReference: string): Buffer {
  if (typeof mappingKey !== "string" || Buffer.byteLength(mappingKey, "utf8") < 32) {
    throw new Error("PROVIDER_SUBJECT_MAPPING_KEY must contain at least 32 UTF-8 bytes");
  }
  if (typeof sourceId !== "string" || !/^[A-Za-z0-9._:-]{1,128}$/.test(sourceId)) {
    throw new Error("Invalid sourceId");
  }
  if (
    typeof subjectReference !== "string" ||
    subjectReference.length < 1 ||
    subjectReference.length > 512 ||
    subjectReference.trim() !== subjectReference
  ) {
    throw new Error("Invalid subjectReference");
  }
  return createHmac("sha256", mappingKey)
    .update(sourceId, "utf8")
    .update("\\n", "utf8")
    .update(subjectReference, "utf8")
    .digest();
}

export function validateProviderSubjectReferenceInput(input: unknown): { sourceId: string; subjectReference: string } {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("stdin must contain one JSON object");
  }
  const value = input as Record<string, unknown>;
  const { sourceId, subjectReference } = value;
  if (typeof sourceId !== "string" || !/^[A-Za-z0-9._:-]{1,128}$/.test(sourceId)) {
    throw new Error("Invalid sourceId");
  }
  if (
    typeof subjectReference !== "string" ||
    subjectReference.length < 1 ||
    subjectReference.length > 512 ||
    subjectReference.trim() !== subjectReference
  ) {
    throw new Error("Invalid subjectReference");
  }
  return { sourceId, subjectReference };
}
