import { describe, expect, it } from "vitest";

import { chatbotIdFromPath } from "./use-live-widget";

describe("chatbotIdFromPath", () => {
  it("extracts the id from the current AI Agents route", () => {
    expect(chatbotIdFromPath("/dashboard/aiagents/agent-123/playground")).toBe("agent-123");
  });

  it("continues to extract the id from the legacy chatbot route", () => {
    expect(chatbotIdFromPath("/dashboard/chatbots/agent-456/playground")).toBe("agent-456");
  });

  it("returns null when the path is not an agent route", () => {
    expect(chatbotIdFromPath("/dashboard/aiagents")).toBeNull();
    expect(chatbotIdFromPath("/dashboard/settings")).toBeNull();
    expect(chatbotIdFromPath(null)).toBeNull();
  });
});
