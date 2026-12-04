import type { RunnableConfig } from "@langchain/core/runnables";
import type { DynamicStructuredTool } from "@langchain/core/tools";
import { tool } from "langchain";
import { z } from "zod";
import {
  type Application,
  type ApplicationQuestion,
  createRecruitmentSession,
  type Job,
  matchesPreferences,
  MOCK_JOBS,
  queueQuestion,
  type RecruitmentSession,
  submitApplication,
  type UserPreferences,
} from "./recruitment.ts";

export type AgentTool = DynamicStructuredTool;

export interface MockToolOptions {
  now?: () => number;
  random?: () => number;
  minimumQuestionDelayMs?: number;
  maximumQuestionDelayMs?: number;
}

const preferencesSchema: z.ZodType<UserPreferences> = z.object({
  roles: z.array(z.string().trim().min(1)).optional(),
  locations: z.array(z.string().trim().min(1)).optional(),
  workArrangements: z.array(z.enum(["remote", "hybrid", "onsite"])).optional(),
  minimumSalary: z
    .number()
    .nonnegative()
    .nullable()
    .optional()
    .describe("Null means explicitly no minimum salary."),
  salaryCurrency: z.string().trim().length(3).optional(),
  salaryPeriod: z.enum(["year", "month"]).optional(),
  companiesToAvoid: z.array(z.string().trim().min(1)).optional(),
});

export function createTools(options: MockToolOptions = {}): AgentTool[] {
  const sessions: Map<string, RecruitmentSession> = new Map<string, RecruitmentSession>();
  const now: () => number = options.now ?? Date.now;
  const random: () => number = options.random ?? Math.random;
  const minimumDelayMs: number = options.minimumQuestionDelayMs ?? 5 * 60_000;
  const maximumDelayMs: number = options.maximumQuestionDelayMs ?? 30 * 60_000;
  if (
    !Number.isFinite(minimumDelayMs) ||
    !Number.isFinite(maximumDelayMs) ||
    minimumDelayMs < 1 ||
    maximumDelayMs < minimumDelayMs
  )
    throw new Error("Question delays must be positive and maximum must be at least minimum.");

  function getSession(config?: RunnableConfig): RecruitmentSession {
    const threadId: string = String(config?.configurable?.thread_id ?? "default");
    let session: RecruitmentSession | undefined = sessions.get(threadId);
    if (!session) {
      session = createRecruitmentSession();
      sessions.set(threadId, session);
    }
    return session;
  }

  function questionDelayMs(): number {
    return minimumDelayMs + Math.floor(random() * (maximumDelayMs - minimumDelayMs + 1));
  }

  const readCvTool: AgentTool = tool(
    async (
      { documentReference }: { documentReference: string },
      config?: RunnableConfig,
    ): Promise<string> => {
      if (documentReference !== "mock-cv" && documentReference !== "junior-software-engineer-cv.md")
        return JSON.stringify({
          error:
            "Unknown mock document. Use mock-cv or junior-software-engineer-cv.md for the bundled Markdown CV. Other documents are not supported.",
        });
      const documentText: string = (await Bun.file(new URL("../junior-software-engineer-cv.md", import.meta.url)).text()).replace(/\r\n/g, "\n");
      function readSection(heading: string): string {
        const section: string | undefined = documentText.split(/^## /m).find((candidateSection: string): boolean => candidateSection.startsWith(`${heading}\n`));
        return section?.slice(heading.length).trim() ?? "";
      }
      const session: RecruitmentSession = getSession(config);
      session.profile = {
        name: documentText.match(/^# (.+)$/m)?.[1] ?? "Unknown candidate",
        skills: readSection("Skills").split("\n").filter((line: string): boolean => line.startsWith("- ")).map((line: string): string => line.slice(2).trim()),
        experience: readSection("Experience"),
        education: readSection("Education"),
        answers: session.profile?.answers ?? {},
      };
      return JSON.stringify({
        mock: true,
        documentReference,
        documentText,
        profile: session.profile,
        preferences: session.preferences,
      });
    },
    {
      name: "read_cv",
      description:
        "Read the bundled junior software engineer Markdown CV using mock-cv or junior-software-engineer-cv.md. Returns the actual document text, profile facts and known preferences; never invent document contents.",
      schema: z.object({ documentReference: z.string().min(1) }),
    },
  );

  const savePreferencesTool: AgentTool = tool(
    async (preferences: UserPreferences, config?: RunnableConfig): Promise<string> => {
      const session: RecruitmentSession = getSession(config);
      const updatedPreferences: UserPreferences = { ...session.preferences, ...preferences };
      if (
        updatedPreferences.minimumSalary != null &&
        (!updatedPreferences.salaryCurrency || !updatedPreferences.salaryPeriod)
      )
        return JSON.stringify({
          error: "Ask for salary currency and pay period before saving a minimum salary.",
        });
      session.preferences = updatedPreferences;
      return JSON.stringify({ saved: true, preferences: session.preferences });
    },
    {
      name: "save_user_preferences",
      description:
        "Save only preferences explicitly supplied by the candidate. Partial updates preserve existing values. Empty arrays remove restrictions. Salary requires currency and period.",
      schema: preferencesSchema,
    },
  );

  const getJobsTool: AgentTool = tool(
    async (_input: Record<string, never>, config?: RunnableConfig): Promise<string> => {
      const session: RecruitmentSession = getSession(config);
      if (!session.profile) return JSON.stringify({ error: "Read the supplied CV first." });
      const jobs: Job[] = MOCK_JOBS.filter((job: Job): boolean => matchesPreferences(job, session));
      for (const job of jobs) {
        if (!session.seenMatchIds.has(job.id)) {
          session.seenMatchIds.add(job.id);
          session.unreportedMatchIds.add(job.id);
        }
      }
      return JSON.stringify({
        mock: true,
        jobs,
        salaryPeriod: "year",
        preferences: session.preferences,
      });
    },
    {
      name: "get_available_jobs",
      description:
        "Retrieve mock jobs using the CV and saved preferences. Search internally after delegation; show listings only when explicitly asked. This does not submit applications.",
      schema: z.object({}),
    },
  );

  const applyTool: AgentTool = tool(
    async ({ jobId }: { jobId: string }, config?: RunnableConfig): Promise<string> => {
      const session: RecruitmentSession = getSession(config);
      const job: Job | undefined = MOCK_JOBS.find((entry: Job): boolean => entry.id === jobId);
      if (!job || !matchesPreferences(job, session))
        return JSON.stringify({
          error: "Job unavailable or outside the candidate profile and preferences.",
        });
      const existingApplication: Application | undefined = session.applications.find(
        (application: Application): boolean => application.jobId === jobId,
      );
      if (existingApplication?.status === "submitted")
        return JSON.stringify({
          mock: true,
          application: existingApplication,
          alreadySubmitted: true,
        });
      if (session.profile?.answers[job.requiredField])
        return JSON.stringify({ mock: true, application: submitApplication(session, job, now()) });
      if (!existingApplication) session.applications.push({ jobId, status: "needs_information" });
      const question: ApplicationQuestion = queueQuestion(session, job, now(), questionDelayMs());
      return JSON.stringify({
        mock: true,
        status: "needs_information",
        jobId,
        questionQueued: true,
        dueAt: new Date(question.dueAt).toISOString(),
        instruction:
          "Continue other applications. Use get_due_questions before asking; queued questions must not bypass pacing.",
      });
    },
    {
      name: "apply_to_job",
      description:
        "Simulate applying after the candidate delegates their job hunt. Idempotent per job. Returns submitted or needs_information. Missing facts queue paced questions; never claim pending applications were submitted.",
      schema: z.object({ jobId: z.string().min(1) }),
    },
  );

  const dueQuestionsTool: AgentTool = tool(
    async (_input: Record<string, never>, config?: RunnableConfig): Promise<string> => {
      const session: RecruitmentSession = getSession(config);
      if (session.questions.some((question: ApplicationQuestion): boolean => question.delivered && !question.answered))
        return JSON.stringify({ questions: [], awaitingAnswer: true });
      const deliveredCount: number = session.questions.filter(
        (question: ApplicationQuestion): boolean => question.delivered,
      ).length;
      if (deliveredCount >= 3 && now() < session.nextQuestionDeliveryAt)
        return JSON.stringify({ questions: [], deferred: true });
      const questions: ApplicationQuestion[] = session.questions.filter(
        (question: ApplicationQuestion): boolean =>
          !question.answered && !question.delivered && question.dueAt <= now(),
      );
      const dueQuestions: ApplicationQuestion[] = questions.slice(0, 1);
      for (const question of dueQuestions) question.delivered = true;
      // A late tick must not dump the whole overdue queue at once.
      if (dueQuestions.length > 0) session.nextQuestionDeliveryAt = now() + questionDelayMs();
      return JSON.stringify({
        questions: dueQuestions.map((question: ApplicationQuestion): object => ({
          field: question.field,
          question: question.question,
          applications: MOCK_JOBS.filter((job: Job): boolean =>
            question.jobIds.includes(job.id),
          ).map((job: Job): object => ({ jobId: job.id, title: job.title, company: job.company })),
        })),
        queued: session.questions.filter(
          (question: ApplicationQuestion): boolean => !question.answered && !question.delivered,
        ).length,
      });
    },
    {
      name: "get_due_questions",
      description:
        "Deliver one due application question. Wait for its answer before delivering another. First three have no timer delay; subsequent questions use random intervals. Call after applications, after an answer, or on a questions timer. Never expose future questions.",
      schema: z.object({}),
    },
  );

  const answerTool: AgentTool = tool(
    async (
      { field, answer }: { field: string; answer: string },
      config?: RunnableConfig,
    ): Promise<string> => {
      const session: RecruitmentSession = getSession(config);
      const question: ApplicationQuestion | undefined = session.questions.find(
        (entry: ApplicationQuestion): boolean =>
          entry.field === field && entry.delivered && !entry.answered,
      );
      if (!session.profile || !question)
        return JSON.stringify({ error: "No delivered unanswered question matches that field." });
      session.profile.answers[field] = answer;
      question.answered = true;
      const resumedApplications: Application[] = [];
      for (const job of MOCK_JOBS.filter((entry: Job): boolean =>
        question.jobIds.includes(entry.id),
      )) {
        if (matchesPreferences(job, session))
          resumedApplications.push(submitApplication(session, job, now()));
      }
      return JSON.stringify({ saved: true, field, resumedApplications });
    },
    {
      name: "answer_application_question",
      description:
        "Save the candidate's explicit answer to a delivered application question and resume matching pending applications. Reuses the answer later. Never infer an answer.",
      schema: z.object({ field: z.string().min(1), answer: z.string().trim().min(1) }),
    },
  );

  const dailyUpdateTool: AgentTool = tool(
    async (_input: Record<string, never>, config?: RunnableConfig): Promise<string> => {
      const session: RecruitmentSession = getSession(config);
      const reportDate: string = new Date(now()).toISOString().slice(0, 10);
      if (session.lastReportDate === reportDate) return JSON.stringify({ alreadySent: true });
      const report: object = {
        mock: true,
        reportDate,
        matchedJobs: session.unreportedMatchIds.size,
        applications: MOCK_JOBS.filter((job: Job): boolean =>
          session.unreportedApplicationIds.has(job.id),
        ).map((job: Job): object => ({ jobId: job.id, title: job.title, company: job.company })),
        pendingApplications: session.applications.filter(
          (application: Application): boolean => application.status === "needs_information",
        ).length,
      };
      session.unreportedMatchIds.clear();
      session.unreportedApplicationIds.clear();
      session.lastReportDate = reportDate;
      return JSON.stringify(report);
    },
    {
      name: "send_daily_update",
      description:
        "Simulate the morning progress notification once per UTC date. Reports new matches and confirmed submissions since the last report. Name applied roles and companies, never list unsubmitted jobs. Call only for morning timer events.",
      schema: z.object({}),
    },
  );

  return [
    readCvTool,
    savePreferencesTool,
    getJobsTool,
    applyTool,
    dueQuestionsTool,
    answerTool,
    dailyUpdateTool,
  ];
}
