import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { MemorySaver } from "@langchain/langgraph";
import { createAgent, type ReactAgent } from "langchain";
import { createModel } from "./model.ts";
import { buildSystemPrompt, type PromptContext } from "./prompt.ts";
import { type AgentTool, createTools, type MockToolOptions } from "./tools.ts";

export interface AgentOptions {
  model?: BaseChatModel;
  tools?: AgentTool[];
  systemPrompt?: string;
  promptContext?: PromptContext;
  mockToolOptions?: MockToolOptions;
}

export interface AgentSetup {
  agent: ReactAgent;
  tools: AgentTool[];
}

export function createAppAgent(options: AgentOptions = {}): AgentSetup {
  const model: BaseChatModel = options.model ?? createModel();
  const tools: AgentTool[] = options.tools ?? createTools(options.mockToolOptions);
  const systemPrompt: string = options.systemPrompt ?? buildSystemPrompt(options.promptContext);

  const checkpointer: MemorySaver = new MemorySaver();

  const agent: ReactAgent = createAgent({
    model,
    tools,
    systemPrompt,
    checkpointer,
  });

  return { agent, tools };
}
