import { describe, expect, it } from "vitest";

import { buildOpenRouterRequestBody } from "./openrouter-request";

describe("buildOpenRouterRequestBody", () => {
  it("requests provider cost for chat completions", () => {
    expect(
      buildOpenRouterRequestBody(
        "chat/completions",
        { model: "chatsfly-model", usage: { include: false, other: true }, messages: [] },
        "google/gemini-2.5-flash",
      ),
    ).toEqual({
      model: "google/gemini-2.5-flash",
      usage: { include: true, other: true },
      messages: [],
    });
  });

  it("does not send chat-only usage controls to the embeddings endpoint", () => {
    expect(
      buildOpenRouterRequestBody(
        "embeddings",
        { model: "chatsfly/model", input: "question", usage: { include: true } },
        "google/gemini-embedding-001",
      ),
    ).toEqual({
      model: "google/gemini-embedding-001",
      input: "question",
    });
  });
});
