import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { OpenAIAdapter } from "@copilotkit/runtime";
import { BuiltInAgent } from "@copilotkit/runtime/v2";
import { getHermesManager } from "./manager";
import type { ManagedHermesSession } from "./process-manager";

export async function createHermesAgent(userId: string): Promise<BuiltInAgent> {
  const manager = getHermesManager();
  const session = await manager.getOrCreate(userId);
  const model = new HermesOpenAIAdapter(session).getLanguageModel();

  return new BuiltInAgent({
    model,
    forwardSystemMessages: true,
    forwardDeveloperMessages: true,
  });
}

export class HermesOpenAIAdapter extends OpenAIAdapter {
  constructor(private readonly session: ManagedHermesSession) {
    super({ model: session.modelName });
  }

  override getLanguageModel(): ReturnType<OpenAIAdapter["getLanguageModel"]> {
    return createOpenAICompatible({
      name: "hermes",
      baseURL: this.session.baseUrl,
      apiKey: this.session.apiKey,
      includeUsage: true,
    }).chatModel(this.session.modelName) as ReturnType<OpenAIAdapter["getLanguageModel"]>;
  }
}
