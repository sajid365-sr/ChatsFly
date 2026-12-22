import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

type WorkflowNode = {
  name: string;
  type: string;
  parameters: Record<string, unknown>;
  credentials?: Record<string, { name?: unknown }>;
};

type Workflow = { nodes: WorkflowNode[] };

const readWorkflow = (file: string): Workflow => JSON.parse(
  readFileSync(join(process.cwd(), "docs", "n8n-JSON", file), "utf8")
) as Workflow;

const getNode = (workflow: Workflow, name: string): WorkflowNode => {
  const node = workflow.nodes.find((candidate) => candidate.name === name);
  if (!node) throw new Error(`Missing workflow node: ${name}`);
  return node;
};

describe("n8n Wallet Gateway contract", () => {
  it("routes Core-AI-Brain model calls through the metered gateway", () => {
    const workflow = readWorkflow("Core-AI-Brain.json");
    const model = getNode(workflow, "Wallet Gateway Chat Model");
    const options = model.parameters.options as Record<string, unknown>;

    expect(model.type).toBe("@n8n/n8n-nodes-langchain.lmChatOpenAi");
    expect(options.baseURL).toBe("https://dev.chatsfly.com/api/internal/ai-gateway/v1");
    expect(String(options.extraBody)).toContain("chatbotId");
    expect(String(options.extraBody)).toContain("runId");
    expect(String(options.extraBody)).toContain("json.platform || 'web'");
    expect(model.credentials?.openAiApi?.name).toBe("ChatsFly Wallet Gateway");

    for (const name of ["Gemini Vision", "Gemini Transcribe", "Embed Query"]) {
      expect(String(getNode(workflow, name).parameters.url)).toContain(
        "https://dev.chatsfly.com/api/internal/ai-gateway/v1/"
      );
      if (name !== "Embed Query") {
        expect(String(getNode(workflow, name).parameters.jsonBody)).toContain(
          "json.platform || 'web'"
        );
      }
    }

    expect(String(getNode(workflow, "RAG Search").parameters.query)).toContain(
      "$json.data[0].embedding.join"
    );
    expect(String(getNode(workflow, "Automation Gate").parameters.jsonBody)).toContain(
      '"billingMode": "wallet_gateway"'
    );
    expect(String(getNode(workflow, "Billing API").parameters.jsonBody)).toContain(
      '"billingMode": "wallet_gateway"'
    );
  });

  it("keeps the channel adapters on Core-AI-Brain and typing keepalive outside billing", () => {
    for (const file of [
      "Facebook-Integration.json",
      "WhatsApp-Integration.json",
      "Instagram-Integration.json",
      "Web-Playground-Integration.json",
    ]) {
      const workflow = readWorkflow(file);
      const coreCall = getNode(workflow, "Execute Core AI Brain");
      const inputs = coreCall.parameters.workflowInputs as {
        value?: Record<string, unknown>;
      };

      expect(coreCall.type, file).toBe("n8n-nodes-base.executeWorkflow");
      expect(inputs.value).toHaveProperty("chatbotId");
      expect(inputs.value).toHaveProperty("sessionId");
      expect(inputs.value).toHaveProperty("platform");
      expect(JSON.stringify(workflow), file).not.toMatch(
        /openrouter\.ai|generativelanguage\.googleapis\.com|ai-gateway/
      );
    }

    const keepalive = readWorkflow("Typing-Keepalive.json");
    expect(keepalive.nodes.some((node) => node.name === "Execute Core AI Brain")).toBe(false);
    expect(JSON.stringify(keepalive)).not.toMatch(
      /openrouter\.ai|generativelanguage\.googleapis\.com|ai-gateway|ai-usage/
    );
  });
});
