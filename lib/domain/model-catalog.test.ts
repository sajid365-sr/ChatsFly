import { describe, expect, it } from "vitest";

import {
  countActiveModels,
  isActiveModel,
  isMerchantVisibleModel,
  isModelVisibleTo,
  validateModelCatalog,
} from "./model-catalog";

const merchantModel = { id: "openai/gpt-4o-mini", isMerchantActive: true };
const internalModel = {
  id: "openai/gpt-5-internal",
  isMerchantActive: true,
  isInternalOnly: true,
};
const disabledModel = { id: "openai/old", isMerchantActive: false };
const deprecatedModel = {
  id: "openai/gpt-3.5",
  isMerchantActive: true,
  isDeprecated: true,
};

describe("model visibility", () => {
  it("keeps the merchant-active baseline unchanged", () => {
    expect(isActiveModel(merchantModel)).toBe(true);
    expect(isActiveModel(internalModel)).toBe(true);
    expect(isActiveModel(disabledModel)).toBe(false);
    expect(isActiveModel(deprecatedModel)).toBe(false);
  });

  it("hides internal-only models from merchants", () => {
    expect(isMerchantVisibleModel(merchantModel)).toBe(true);
    expect(isMerchantVisibleModel(internalModel)).toBe(false);
  });

  it("shows internal-only models to internal callers only", () => {
    expect(isModelVisibleTo(internalModel, { internal: true })).toBe(true);
    expect(isModelVisibleTo(internalModel, { internal: false })).toBe(false);
    expect(isModelVisibleTo(merchantModel, { internal: false })).toBe(true);
    expect(isModelVisibleTo(deprecatedModel, { internal: true })).toBe(false);
  });

  it("does not count internal-only rows toward the minimum merchant catalogue", () => {
    expect(countActiveModels([merchantModel, internalModel, disabledModel])).toBe(1);
  });
});

describe("validateModelCatalog", () => {
  it("rejects a preset that points at an internal-only model", () => {
    const result = validateModelCatalog({
      models: [
        merchantModel,
        { id: "a", isMerchantActive: true },
        { id: "b", isMerchantActive: true },
        { id: "c", isMerchantActive: true },
        { id: "d", isMerchantActive: true },
        internalModel,
      ],
      quickSetup: { fastModel: internalModel.id },
    });

    expect(result).toEqual({
      code: "preset-inactive",
      presetLabel: "Fast",
      modelId: internalModel.id,
    });
  });

  it("counts only merchant-visible rows for the too-few-active rule", () => {
    const result = validateModelCatalog({
      models: [
        merchantModel,
        { id: "a", isMerchantActive: true },
        internalModel,
        { id: "b", isMerchantActive: true },
        { id: "c", isMerchantActive: true },
      ],
    });

    expect(result).toEqual({
      code: "too-few-active",
      activeCount: 4,
      required: 5,
    });
  });
});
