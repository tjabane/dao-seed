import { describe, expect, test } from "bun:test";
import { type BaseMessage, FakeToolCallingModel } from "langchain";
import { type AgentSetup, createAppAgent } from "../src/agent.ts";
import { buildSystemPrompt } from "../src/prompt.ts";
import {
  type AgentTool,
  createTools,
  type WeatherReport,
} from "../src/tools.ts";

function findToolByName(tools: AgentTool[], toolName: string): AgentTool {
  const matchedTool: AgentTool | undefined = tools.find(
    (agentTool: AgentTool): boolean => agentTool.name === toolName
  );
  if (!matchedTool) {
    throw new Error(`Expected tool "${toolName}" to be registered`);
  }
  return matchedTool;
}

describe("prompt", () => {
  test("includes Meng Hao persona, date, and optional extra context", () => {
    const systemPrompt: string = buildSystemPrompt({
      now: new Date("2026-12-02T12:00:00Z"),
      extraContext: "Always answer in one sentence.",
    });

    expect(systemPrompt).toContain("Meng Hao");
    expect(systemPrompt).toContain("2026-12-02");
    expect(systemPrompt).toContain("Always answer in one sentence.");
  });
});

describe("tools", () => {
  test("returns weather for known and unknown cities", async () => {
    const tools: AgentTool[] = createTools();
    const weatherTool: AgentTool = findToolByName(tools, "get_weather");

    const tokyoResultJson: unknown = await weatherTool.invoke({
      city: "Tokyo",
    });
    const tokyoWeather: WeatherReport = JSON.parse(String(tokyoResultJson));
    expect(tokyoWeather.city).toBe("Tokyo");
    expect(tokyoWeather.condition).toBe("Clear");

    const fallbackResultJson: unknown = await weatherTool.invoke({
      city: "Reykjavik",
    });
    const fallbackWeather: WeatherReport = JSON.parse(
      String(fallbackResultJson)
    );
    expect(fallbackWeather.city).toBe("Reykjavik");
    expect(typeof fallbackWeather.temperatureCelsius).toBe("number");
  });
});

describe("agent (LangChain createAgent)", () => {
  test("runs tool loop and remembers conversation across turns via thread_id", async () => {
    const fakeModel: FakeToolCallingModel = new FakeToolCallingModel({
      toolCalls: [
        [
          {
            name: "get_weather",
            args: { city: "London" },
            id: "call-1",
            type: "tool_call",
          },
        ],
        [],
        [],
      ],
    });

    const agentSetup: AgentSetup = createAppAgent({ model: fakeModel });
    const threadConfig: { configurable: { thread_id: string } } = {
      configurable: { thread_id: "test-thread-1" },
    };

    // Turn 1: calls get_weather, gets tool result, then replies
    const firstTurnResponse: { messages: BaseMessage[] } =
      await agentSetup.agent.invoke(
        { messages: [{ role: "user", content: "What's the weather in London?" }] },
        threadConfig
      );
    const toolMessages: BaseMessage[] = firstTurnResponse.messages.filter(
      (message: BaseMessage): boolean => message.getType() === "tool"
    );
    expect(toolMessages).toHaveLength(1);
    expect(String(toolMessages[0]?.content)).toContain("London");

    // Turn 2: same thread_id keeps prior messages automatically
    const secondTurnResponse: { messages: BaseMessage[] } =
      await agentSetup.agent.invoke(
        { messages: [{ role: "user", content: "Should I bring an umbrella?" }] },
        threadConfig
      );
    const humanMessages: BaseMessage[] = secondTurnResponse.messages.filter(
      (message: BaseMessage): boolean => message.getType() === "human"
    );
    expect(humanMessages).toHaveLength(2);
  });
});
