import { describe, expect, test } from "bun:test";
import type { RunnableConfig } from "@langchain/core/runnables";
import { type BaseMessage, FakeToolCallingModel } from "langchain";
import { type AgentSetup, createAppAgent } from "../src/agent.ts";
import type { Application, Job, UserPreferences } from "../src/recruitment.ts";
import { type AgentTool, createTools } from "../src/tools.ts";

interface QuestionDelivery {
  questions: { field: string; applications: { jobId: string }[] }[];
  queued?: number;
}

interface ProgressReport {
  matchedJobs: number;
  applications: { jobId: string }[];
  pendingApplications: number;
  alreadySent?: boolean;
}

async function callTool<Result>(
  tools: AgentTool[],
  name: string,
  input: Record<string, unknown> = {},
  threadId: string = "candidate-1",
): Promise<Result> {
  const selectedTool: AgentTool | undefined = tools.find(
    (agentTool: AgentTool): boolean => agentTool.name === name,
  );
  if (!selectedTool) throw new Error(`Missing tool ${name}`);
  const result: unknown = await selectedTool.invoke(input, {
    configurable: { thread_id: threadId },
  });
  return JSON.parse(String(result)) as Result;
}

async function startHunt(tools: AgentTool[]): Promise<void> {
  await callTool(tools, "read_cv", { documentReference: "mock-cv" });
  const result: { jobs: Job[] } = await callTool(tools, "get_available_jobs");
  for (const job of result.jobs) await callTool(tools, "apply_to_job", { jobId: job.id });
}

async function answerQuestions(tools: AgentTool[], count: number): Promise<void> {
  for (let questionIndex: number = 0; questionIndex < count; questionIndex++) {
    const delivery: QuestionDelivery = await callTool(tools, "get_due_questions");
    const question: { field: string } | undefined = delivery.questions[0];
    if (!question) throw new Error("Expected the next application question");
    await callTool(tools, "answer_application_question", { field: question.field, answer: "Candidate supplied answer" });
  }
}

describe("candidate tools", (): void => {
  test("reads only the supplied mock fixture and isolates candidates", async (): Promise<void> => {
    const tools: AgentTool[] = createTools();
    const unknownDocument: { error: string } = await callTool(tools, "read_cv", {
      documentReference: "my-real-cv.pdf",
    });
    expect(unknownDocument.error).toContain("Unknown mock document");
    const missingProfile: { error: string } = await callTool(tools, "get_available_jobs");
    expect(missingProfile.error).toContain("CV first");
    const fixture: { documentText: string; profile: { skills: string[]; experience: string } } = await callTool(tools, "read_cv", {
      documentReference: "junior-software-engineer-cv.md",
    });
    expect(fixture.documentText).toBe(await Bun.file(new URL("../junior-software-engineer-cv.md", import.meta.url)).text());
    expect(fixture.profile.skills).toContain("TypeScript");
    expect(fixture.profile.experience).toContain("Intern");
    expect(fixture.profile.experience).not.toContain("5 years");
    const otherCandidate: { error: string } = await callTool(
      tools,
      "get_available_jobs",
      {},
      "candidate-2",
    );
    expect(otherCandidate.error).toContain("CV first");
  });

  test("merges preferences, normalizes salary periods, and enforces company exclusions", async (): Promise<void> => {
    const tools: AgentTool[] = createTools();
    await callTool(tools, "read_cv", { documentReference: "mock-cv" });
    await callTool(tools, "save_user_preferences", {
      roles: ["backend"],
      locations: ["South Africa"],
      workArrangements: ["remote"],
      companiesToAvoid: ["ACACIA LABS"],
    });
    const saved: { preferences: UserPreferences } = await callTool(tools, "save_user_preferences", {
      minimumSalary: 80000,
      salaryCurrency: "zar",
      salaryPeriod: "month",
    });
    expect(saved.preferences.companiesToAvoid).toEqual(["ACACIA LABS"]);
    const search: { jobs: Job[] } = await callTool(tools, "get_available_jobs");
    expect(search.jobs.map((job: Job): string => job.id)).toEqual(["job-5"]);
    const excludedApplication: { error: string } = await callTool(tools, "apply_to_job", {
      jobId: "job-1",
    });
    expect(excludedApplication.error).toContain("outside");
    await callTool(tools, "save_user_preferences", { locations: ["London"] });
    const noMatches: { jobs: Job[] } = await callTool(tools, "get_available_jobs");
    expect(noMatches.jobs).toEqual([]);
  });

  test("does not save an ambiguous salary", async (): Promise<void> => {
    const tools: AgentTool[] = createTools();
    const result: { error: string } = await callTool(tools, "save_user_preferences", {
      minimumSalary: 50000,
    });
    expect(result.error).toContain("currency and pay period");
  });
});

describe("missing application information", (): void => {
  test("asks one question at a time, deduplicates shared questions and spaces overflow randomly", async (): Promise<void> => {
    let currentTime: number = 1000;
    const tools: AgentTool[] = createTools({
      now: (): number => currentTime,
      random: (): number => 0.5,
      minimumQuestionDelayMs: 10,
      maximumQuestionDelayMs: 20,
    });
    await startHunt(tools);
    const firstDelivery: QuestionDelivery = await callTool(tools, "get_due_questions");
    expect(firstDelivery.questions).toHaveLength(1);
    expect(
      firstDelivery.questions[0]?.applications.map(
        (application: { jobId: string }): string => application.jobId,
      ),
    ).toEqual(["job-1", "job-5"]);
    expect(firstDelivery.queued).toBe(4);
    const immediateRetry: QuestionDelivery = await callTool(tools, "get_due_questions");
    expect(immediateRetry.questions).toEqual([]);
    await callTool(tools, "answer_application_question", { field: "noticePeriod", answer: "One month" });
    await answerQuestions(tools, 2);
    currentTime += 14;
    const beforeDue: QuestionDelivery = await callTool(tools, "get_due_questions");
    expect(beforeDue.questions).toEqual([]);
    currentTime += 1;
    const fourthDelivery: QuestionDelivery = await callTool(tools, "get_due_questions");
    expect(
      fourthDelivery.questions.map((question: { field: string }): string => question.field),
    ).toEqual(["earliestStartDate"]);
    await callTool(tools, "answer_application_question", { field: "earliestStartDate", answer: "2027-01-04" });
    currentTime += 15;
    const fifthDelivery: QuestionDelivery = await callTool(tools, "get_due_questions");
    expect(
      fifthDelivery.questions.map((question: { field: string }): string => question.field),
    ).toEqual(["interviewAvailability"]);
  });

  test("does not defer questions two and three if delivered in separate batches", async (): Promise<void> => {
    const tools: AgentTool[] = createTools();
    await callTool(tools, "read_cv", { documentReference: "mock-cv" });
    for (const jobId of ["job-1", "job-2", "job-3"]) {
      await callTool(tools, "apply_to_job", { jobId });
      const delivery: QuestionDelivery = await callTool(tools, "get_due_questions");
      expect(delivery.questions).toHaveLength(1);
      await callTool(tools, "answer_application_question", { field: delivery.questions[0]?.field, answer: "Candidate supplied answer" });
    }
  });

  test("a late timer still spaces overdue questions instead of dumping the queue", async (): Promise<void> => {
    let currentTime: number = 1000;
    const tools: AgentTool[] = createTools({
      now: (): number => currentTime,
      random: (): number => 0,
      minimumQuestionDelayMs: 10,
      maximumQuestionDelayMs: 20,
    });
    await startHunt(tools);
    currentTime += 1000;
    const initial: QuestionDelivery = await callTool(tools, "get_due_questions");
    expect(initial.questions).toHaveLength(1);
    await callTool(tools, "answer_application_question", { field: "noticePeriod", answer: "One month" });
    await answerQuestions(tools, 2);
    const retry: QuestionDelivery = await callTool(tools, "get_due_questions");
    expect(retry.questions).toEqual([]);
    currentTime += 10;
    const next: QuestionDelivery = await callTool(tools, "get_due_questions");
    expect(next.questions).toHaveLength(1);
    const secondRetry: QuestionDelivery = await callTool(tools, "get_due_questions");
    expect(secondRetry.questions).toEqual([]);
  });

  test("saves explicit answers, resumes all related applications and avoids duplicate submissions", async (): Promise<void> => {
    const tools: AgentTool[] = createTools();
    await startHunt(tools);
    await callTool(tools, "get_due_questions");
    const answered: { resumedApplications: Application[] } = await callTool(
      tools,
      "answer_application_question",
      { field: "noticePeriod", answer: "One month" },
    );
    expect(
      answered.resumedApplications.map((application: Application): string => application.status),
    ).toEqual(["submitted", "submitted"]);
    const duplicate: { alreadySubmitted: boolean } = await callTool(tools, "apply_to_job", {
      jobId: "job-1",
    });
    expect(duplicate.alreadySubmitted).toBe(true);
    const unsolicitedAnswer: { error: string } = await callTool(
      tools,
      "answer_application_question",
      { field: "earliestStartDate", answer: "Tomorrow" },
    );
    expect(unsolicitedAnswer.error).toContain("No delivered unanswered question");
    const report: ProgressReport = await callTool(tools, "send_daily_update");
    expect(report.applications).toHaveLength(2);
    expect(report.pendingApplications).toBe(4);
  });

  test("does not resume applications that now violate updated preferences", async (): Promise<void> => {
    const tools: AgentTool[] = createTools();
    await startHunt(tools);
    await callTool(tools, "get_due_questions");
    await callTool(tools, "save_user_preferences", { companiesToAvoid: ["Acacia Labs"] });
    const answered: { resumedApplications: Application[] } = await callTool(
      tools,
      "answer_application_question",
      { field: "noticePeriod", answer: "One month" },
    );
    expect(
      answered.resumedApplications.map((application: Application): string => application.jobId),
    ).toEqual(["job-5"]);
  });
});

describe("morning progress", (): void => {
  test("reports confirmed submissions only and never recounts old matches", async (): Promise<void> => {
    let currentTime: number = Date.parse("2026-12-04T06:00:00Z");
    const tools: AgentTool[] = createTools({ now: (): number => currentTime });
    await startHunt(tools);
    const firstReport: ProgressReport = await callTool(tools, "send_daily_update");
    expect(firstReport.matchedJobs).toBe(6);
    expect(firstReport.applications).toEqual([]);
    expect(firstReport.pendingApplications).toBe(6);
    const duplicateReport: ProgressReport = await callTool(tools, "send_daily_update");
    expect(duplicateReport.alreadySent).toBe(true);
    await callTool(tools, "get_due_questions");
    await callTool(tools, "answer_application_question", {
      field: "noticePeriod",
      answer: "One month",
    });
    await callTool(tools, "get_available_jobs");
    currentTime += 24 * 60 * 60_000;
    const secondReport: ProgressReport = await callTool(tools, "send_daily_update");
    expect(secondReport.matchedJobs).toBe(0);
    expect(secondReport.applications).toHaveLength(2);
    currentTime += 24 * 60 * 60_000;
    const quietReport: ProgressReport = await callTool(tools, "send_daily_update");
    expect(quietReport.matchedJobs).toBe(0);
    expect(quietReport.applications).toEqual([]);
  });
});

describe("LangChain agent integration", (): void => {
  test("runs the tool loop, remembers turns, and scopes tool state by thread", async (): Promise<void> => {
    const fakeModel: FakeToolCallingModel = new FakeToolCallingModel({
      toolCalls: [
        [
          {
            name: "read_cv",
            args: { documentReference: "mock-cv" },
            id: "cv-1",
            type: "tool_call",
          },
        ],
        [],
        [{ name: "get_available_jobs", args: {}, id: "jobs-1", type: "tool_call" }],
        [],
        [{ name: "get_available_jobs", args: {}, id: "jobs-2", type: "tool_call" }],
        [],
      ],
    });
    const agentSetup: AgentSetup = createAppAgent({ model: fakeModel });
    const threadConfig: RunnableConfig = { configurable: { thread_id: "thread-1" } };
    await agentSetup.agent.invoke(
      { messages: [{ role: "user", content: "Here is my CV: mock-cv" }] },
      threadConfig,
    );
    const secondTurn: { messages: BaseMessage[] } = await agentSetup.agent.invoke(
      { messages: [{ role: "user", content: "Help me find jobs." }] },
      threadConfig,
    );
    expect(
      secondTurn.messages.filter((message: BaseMessage): boolean => message.getType() === "human"),
    ).toHaveLength(2);
    expect(
      String(
        secondTurn.messages
          .filter((message: BaseMessage): boolean => message.getType() === "tool")
          .at(-1)?.content,
      ),
    ).toContain("Acacia Labs");
    const otherThread: { messages: BaseMessage[] } = await agentSetup.agent.invoke(
      { messages: [{ role: "user", content: "Which jobs are available?" }] },
      { configurable: { thread_id: "thread-2" } },
    );
    expect(
      String(
        otherThread.messages
          .filter((message: BaseMessage): boolean => message.getType() === "tool")
          .at(-1)?.content,
      ),
    ).toContain("CV first");
  });
});
