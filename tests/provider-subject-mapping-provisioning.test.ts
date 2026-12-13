import { describe, expect, it } from "vitest";
import {
  providerSubjectMappingDigest,
  validateProviderSubjectMappingInput,
} from "../packages/simulation-engine/src/provider-subject-mapping-provisioning.js";

const valid = {
  sourceId: "provider-a",
  subjectReference: "external-subject-123",
  accountId: "123e4567-e89b-42d3-a456-426614174000",
};
const key = "test-only-mapping-key".padEnd(40, "x");

describe("provider subject mapping provisioning primitives", () => {
  it("accepts a well-formed mapping input", () => {
    expect(validateProviderSubjectMappingInput(valid)).toEqual(valid);
  });

  it.each([
    null,
    [],
    { ...valid, sourceId: "provider id" },
    { ...valid, sourceId: "" },
    { ...valid, subjectReference: "" },
    { ...valid, subjectReference: " padded " },
    { ...valid, subjectReference: "x".repeat(513) },
    { ...valid, accountId: "not-a-uuid" },
  ])("rejects malformed mapping input", (input) => {
    expect(() => validateProviderSubjectMappingInput(input)).toThrow();
  });

  it("produces a stable 32-byte digest scoped to provider source", () => {
    const first = providerSubjectMappingDigest(key, valid.sourceId, valid.subjectReference);
    expect(first).toHaveLength(32);
    expect(providerSubjectMappingDigest(key, valid.sourceId, valid.subjectReference)).toEqual(first);
    expect(providerSubjectMappingDigest(key, "provider-b", valid.subjectReference)).not.toEqual(first);
  });

  it("rejects weak keys and malformed references", () => {
    expect(() => providerSubjectMappingDigest("weak", valid.sourceId, valid.subjectReference)).toThrow(/32 UTF-8 bytes/);
    expect(() => providerSubjectMappingDigest(key, "bad source", valid.subjectReference)).toThrow(/sourceId/);
    expect(() => providerSubjectMappingDigest(key, valid.sourceId, " padded ")).toThrow(/subjectReference/);
  });
});
