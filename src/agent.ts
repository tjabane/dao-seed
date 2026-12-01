import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { MemorySaver } from "@langchain/langgraph";
import { createAgent, type ReactAgent } from "langchain";
import { createModel } from "./model.ts";
import { buildSystemPrompt, type PromptContext } from "./prompt.ts";
import {
  createMockStore,
  createMockTools,
  type JobHuntTool,
  type MockJobHuntStore,
} from "./tools.ts";

export interface JobHuntAgentOptions {
  model?: BaseChatModel;
  store?: MockJobHuntStore;
  promptContext?: PromptContext;
}

export interface JobHuntAgentSetup {
  agent: ReactAgent;
  store: MockJobHuntStore;
  tools: JobHuntTool[];
}

export function createJobHuntAgent(
  options: JobHuntAgentOptions = {}
): JobHuntAgentSetup {
  const store: MockJobHuntStore = options.store ?? createMockStore();
  const model: BaseChatModel = options.model ?? createModel();
  const tools: JobHuntTool[] = createMockTools(store);
  const systemPrompt: string = buildSystemPrompt({
    candidateName: store.profile.name,
    ...options.promptContext,
  });

  // LangGraph owns the loop AND conversation memory per thread_id.
  // Swap MemorySaver for a SQLite/Postgres checkpointer when ready for persistence.
  const checkpointer: MemorySaver = new MemorySaver();

  const agent: ReactAgent = createAgent({
    model,
    tools,
    systemPrompt,
    checkpointer,
  });

  return { agent, store, tools };
}
