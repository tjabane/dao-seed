import { ChatOpenAI } from "@langchain/openai";

export interface ModelConfig {
  model?: string;
  apiKey?: string;
  baseURL?: string;
  temperature?: number;
}

export function createModel(config: ModelConfig = {}): ChatOpenAI {
  const apiKey: string | undefined =
    config.apiKey ?? process.env.LLM_API_KEY ?? process.env.OPENAI_API_KEY;
  const baseURL: string | undefined =
    config.baseURL ?? process.env.LLM_BASE_URL ?? process.env.OPENAI_BASE_URL;
  const modelName: string =
    config.model ??
    process.env.LLM_MODEL ??
    process.env.OPENAI_MODEL ??
    "gpt-4o-mini";

  if (!apiKey) {
    throw new Error(
      "Missing API key. Set LLM_API_KEY or OPENAI_API_KEY in .env (see .env.example)."
    );
  }

  return new ChatOpenAI({
    model: modelName,
    apiKey,
    temperature: config.temperature,
    configuration: baseURL ? { baseURL } : undefined,
  });
}
