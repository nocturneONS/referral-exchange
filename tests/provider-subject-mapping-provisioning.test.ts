import { describe, expect, it } from "vitest";
import {
  providerSubjectMappingDigest,
  validateProviderSubjectMappingInput,
  validateProviderSubjectReferenceInput,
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

describe("provider subject mapping revocation input", () => {
  it("accepts source and subject without requiring a target account", () => {
    expect(validateProviderSubjectReferenceInput({
      sourceId: "provider-a",
      subjectReference: "external-subject-123",
    })).toEqual({ sourceId: "provider-a", subjectReference: "external-subject-123" });
  });

  it("rejects malformed revocation input", () => {
    expect(() => validateProviderSubjectReferenceInput({
      sourceId: "bad source",
      subjectReference: "external-subject-123",
    })).toThrow(/sourceId/);
    expect(() => validateProviderSubjectReferenceInput({
      sourceId: "provider-a",
      subjectReference: " padded ",
    })).toThrow(/subjectReference/);
  });
});
