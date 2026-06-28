import rawManifest from "./manifest.json";
import {
  assertFrontendToolDefinition,
  type FrontendToolDefinition,
} from "./types";

type FrontendToolManifest = {
  tools?: FrontendToolDefinition[];
};

export function getManifestFrontendTools(): FrontendToolDefinition[] {
  const manifest = rawManifest as FrontendToolManifest;
  return normalizeFrontendTools(manifest.tools ?? []);
}

export function getManifestFrontendToolsVersion(): string {
  return JSON.stringify(getManifestFrontendTools());
}

export function mergeFrontendTools(
  baseTools: FrontendToolDefinition[],
  overrideTools: FrontendToolDefinition[],
): FrontendToolDefinition[] {
  const tools = new Map<string, FrontendToolDefinition>();
  for (const tool of [...baseTools, ...overrideTools]) {
    tools.set(tool.name, tool);
  }
  return [...tools.values()];
}

function normalizeFrontendTools(tools: FrontendToolDefinition[]): FrontendToolDefinition[] {
  return tools.map((tool) => {
    assertFrontendToolDefinition(tool);
    return {
      name: tool.name,
      title: tool.title,
      description: tool.description,
      inputSchema: tool.inputSchema,
    };
  });
}
