import { describe, expect, test } from "bun:test";
import { type BaseMessage, FakeToolCallingModel } from "langchain";
import { createJobHuntAgent, type JobHuntAgentSetup } from "../src/agent.ts";
import { buildSystemPrompt } from "../src/prompt.ts";
import {
  createMockStore,
  createMockTools,
  type JobHuntTool,
  type MockJobHuntStore,
  type TrackedApplication,
} from "../src/tools.ts";

function findToolByName(tools: JobHuntTool[], toolName: string): JobHuntTool {
  const matchedTool: JobHuntTool | undefined = tools.find(
    (agentTool: JobHuntTool): boolean => agentTool.name === toolName
  );
  if (!matchedTool) {
    throw new Error(`Expected tool "${toolName}" to be registered`);
  }
  return matchedTool;
}

describe("prompt", () => {
  test("includes candidate name, date, and extra context", () => {
    const systemPrompt: string = buildSystemPrompt({
      candidateName: "Maya",
      now: new Date("2026-12-01T12:00:00Z"),
      extraContext: "Focusing on Series A startups.",
    });

    expect(systemPrompt).toContain("Maya");
    expect(systemPrompt).toContain("2026-12-01");
    expect(systemPrompt).toContain("Focusing on Series A startups.");
  });
});

describe("mock tools", () => {
  test("searches jobs, updates profile, and tracks applications", async () => {
    const store: MockJobHuntStore = createMockStore();
    const tools: JobHuntTool[] = createMockTools(store);

    const searchJobsTool: JobHuntTool = findToolByName(tools, "search_jobs");
    const updateProfileTool: JobHuntTool = findToolByName(
      tools,
      "update_candidate_profile"
    );
    const trackApplicationTool: JobHuntTool = findToolByName(
      tools,
      "track_application"
    );

    const searchResultJson: unknown = await searchJobsTool.invoke({
      query: "ai",
      remoteOnly: true,
    });
    const searchResult: { count: number } = JSON.parse(String(searchResultJson));
    expect(searchResult.count).toBe(2);

    await updateProfileTool.invoke({
      minSalaryUsd: 210_000,
      addNote: "Needs strong mentorship culture",
    });
    expect(store.profile.minSalaryUsd).toBe(210_000);
    expect(store.profile.notes).toContain("Needs strong mentorship culture");

    const trackedResultJson: unknown = await trackApplicationTool.invoke({
      jobId: "job-104",
      stage: "saved",
      nextStep: "Review founder blog",
    });
    const trackedResult: { action: string } = JSON.parse(
      String(trackedResultJson)
    );
    expect(trackedResult.action).toBe("created");
    expect(
      store.applications.some(
        (application: TrackedApplication): boolean =>
          application.jobId === "job-104"
      )
    ).toBe(true);
  });
});

describe("job-hunt agent (LangChain createAgent)", () => {
  test("runs tool loop and remembers conversation across turns via thread_id", async () => {
    const fakeModel: FakeToolCallingModel = new FakeToolCallingModel({
      toolCalls: [
        [
          {
            name: "search_jobs",
            args: { query: "looma", remoteOnly: true },
            id: "call-1",
            type: "tool_call",
          },
        ],
        [],
        [],
      ],
    });

    const jobHuntSetup: JobHuntAgentSetup = createJobHuntAgent({
      model: fakeModel,
    });
    const threadConfig: { configurable: { thread_id: string } } = {
      configurable: { thread_id: "test-thread-1" },
    };

    // Turn 1: calls search_jobs, gets tool result, then replies
    const firstTurnResponse: { messages: BaseMessage[] } =
      await jobHuntSetup.agent.invoke(
        { messages: [{ role: "user", content: "Any remote AI roles at Looma?" }] },
        threadConfig
      );
    const toolMessages: BaseMessage[] = firstTurnResponse.messages.filter(
      (message: BaseMessage): boolean => message.getType() === "tool"
    );
    expect(toolMessages).toHaveLength(1);
    expect(String(toolMessages[0]?.content)).toContain("Looma Labs");

    // Turn 2: same thread_id keeps prior messages automatically
    const secondTurnResponse: { messages: BaseMessage[] } =
      await jobHuntSetup.agent.invoke(
        { messages: [{ role: "user", content: "Save that role for me" }] },
        threadConfig
      );
    const humanMessages: BaseMessage[] = secondTurnResponse.messages.filter(
      (message: BaseMessage): boolean => message.getType() === "human"
    );
    expect(humanMessages).toHaveLength(2);
  });
});
