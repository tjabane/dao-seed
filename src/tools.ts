import type { DynamicStructuredTool } from "@langchain/core/tools";
import { tool } from "langchain";
import { z } from "zod";

export interface CandidateProfile {
  name: string;
  headline: string;
  targetRoles: string[];
  skills: string[];
  locations: string[];
  remoteOnly: boolean;
  minSalaryUsd: number;
  notes: string[];
}

export interface MockJobListing {
  id: string;
  company: string;
  title: string;
  location: string;
  remote: boolean;
  salaryRangeUsd: [number, number];
  tags: string[];
  summary: string;
  url: string;
}

export type ApplicationStage =
  | "saved"
  | "applied"
  | "screening"
  | "interviewing"
  | "offer"
  | "rejected";

export interface TrackedApplication {
  jobId: string;
  company: string;
  title: string;
  stage: ApplicationStage;
  updatedAt: string;
  nextStep?: string;
  notes?: string;
}

export interface MockJobHuntStore {
  profile: CandidateProfile;
  jobs: MockJobListing[];
  applications: TrackedApplication[];
}

export type JobHuntTool = DynamicStructuredTool;

export function createMockStore(
  overrides?: Partial<MockJobHuntStore>
): MockJobHuntStore {
  return {
    profile: overrides?.profile ?? {
      name: "Alex",
      headline: "Senior Full-Stack / AI Engineer",
      targetRoles: ["Staff Software Engineer", "Senior AI Engineer", "Founding Engineer"],
      skills: ["TypeScript", "Bun", "Node.js", "React", "Postgres", "LLM Agents"],
      locations: ["Remote (US/EU)", "New York"],
      remoteOnly: true,
      minSalaryUsd: 180_000,
      notes: ["Prefers small, high-autonomy product teams", "Avoids heavy crypto/adtech"],
    },
    jobs: overrides?.jobs ?? [
      {
        id: "job-101",
        company: "Looma Labs",
        title: "Senior AI Engineer",
        location: "Remote (US/EU)",
        remote: true,
        salaryRangeUsd: [190_000, 230_000],
        tags: ["typescript", "agents", "llm", "startup", "ai"],
        summary: "Build production agent workflows, eval harnesses, and tool integrations for developer teams.",
        url: "https://example.com/jobs/looma-senior-ai",
      },
      {
        id: "job-102",
        company: "Northstar Health",
        title: "Staff Full-Stack Engineer",
        location: "Remote (US)",
        remote: true,
        salaryRangeUsd: [200_000, 245_000],
        tags: ["typescript", "react", "postgres", "healthtech", "staff"],
        summary: "Lead architecture for clinician workflow tools with a 25-person engineering org.",
        url: "https://example.com/jobs/northstar-staff-fs",
      },
      {
        id: "job-103",
        company: "Veloce AdCloud",
        title: "Principal Backend Engineer",
        location: "New York, NY (Hybrid)",
        remote: false,
        salaryRangeUsd: [220_000, 260_000],
        tags: ["node", "adtech", "backend", "hybrid"],
        summary: "Scale real-time bidding pipelines and campaign analytics.",
        url: "https://example.com/jobs/veloce-principal",
      },
      {
        id: "job-104",
        company: "Kestrel Dev",
        title: "Founding Engineer",
        location: "Remote (Global)",
        remote: true,
        salaryRangeUsd: [175_000, 210_000],
        tags: ["typescript", "bun", "founding", "devtools", "ai"],
        summary: "Zero-to-one founding role building an AI-native code review and CI platform.",
        url: "https://example.com/jobs/kestrel-founding",
      },
    ],
    applications: overrides?.applications ?? [
      {
        jobId: "job-101",
        company: "Looma Labs",
        title: "Senior AI Engineer",
        stage: "screening",
        updatedAt: "2026-11-28",
        nextStep: "Send availability for 30-min recruiter screen",
        notes: "Strong overlap on agent evals and TypeScript stack.",
      },
    ],
  };
}

export function createMockTools(store: MockJobHuntStore): JobHuntTool[] {
  const getCandidateProfile: JobHuntTool = tool(
    async (): Promise<string> => JSON.stringify(store.profile),
    {
      name: "get_candidate_profile",
      description:
        "Fetch the candidate's current job-hunting profile, target roles, skills, compensation floor, and preferences.",
      schema: z.object({}),
    }
  );

  const updateCandidateProfile: JobHuntTool = tool(
    async (profileUpdates): Promise<string> => {
      if (profileUpdates.targetRoles) {
        store.profile.targetRoles = profileUpdates.targetRoles;
      }
      if (profileUpdates.remoteOnly !== undefined) {
        store.profile.remoteOnly = profileUpdates.remoteOnly;
      }
      if (profileUpdates.minSalaryUsd !== undefined) {
        store.profile.minSalaryUsd = profileUpdates.minSalaryUsd;
      }
      if (profileUpdates.addNote) {
        store.profile.notes.push(profileUpdates.addNote);
      }
      return JSON.stringify({ updated: true, profile: store.profile });
    },
    {
      name: "update_candidate_profile",
      description:
        "Update the candidate's preferences (target roles, remote preference, minimum salary, or preference notes).",
      schema: z.object({
        targetRoles: z.array(z.string()).optional(),
        remoteOnly: z.boolean().optional(),
        minSalaryUsd: z.number().int().positive().optional(),
        addNote: z.string().optional(),
      }),
    }
  );

  const searchJobs: JobHuntTool = tool(
    async ({ query, remoteOnly, minSalaryUsd }): Promise<string> => {
      const normalizedQuery: string | undefined = query?.trim().toLowerCase();
      const matchingJobs: MockJobListing[] = store.jobs.filter(
        (jobListing: MockJobListing): boolean => {
          if (remoteOnly && !jobListing.remote) return false;
          if (
            minSalaryUsd !== undefined &&
            jobListing.salaryRangeUsd[1] < minSalaryUsd
          ) {
            return false;
          }
          if (!normalizedQuery) return true;
          const searchableText: string = [
            jobListing.company,
            jobListing.title,
            jobListing.location,
            jobListing.summary,
            ...jobListing.tags,
          ]
            .join(" ")
            .toLowerCase();
          return searchableText.includes(normalizedQuery);
        }
      );
      return JSON.stringify({ count: matchingJobs.length, jobs: matchingJobs });
    },
    {
      name: "search_jobs",
      description:
        "Search available mock job listings by keyword, remote requirement, or minimum salary.",
      schema: z.object({
        query: z
          .string()
          .optional()
          .describe("Keyword to match against title, company, tags, or summary."),
        remoteOnly: z.boolean().optional(),
        minSalaryUsd: z.number().int().nonnegative().optional(),
      }),
    }
  );

  const listApplications: JobHuntTool = tool(
    async ({ stage }): Promise<string> => {
      const matchingApplications: TrackedApplication[] = stage
        ? store.applications.filter(
            (application: TrackedApplication): boolean =>
              application.stage === stage
          )
        : store.applications;
      return JSON.stringify({
        count: matchingApplications.length,
        applications: matchingApplications,
      });
    },
    {
      name: "list_applications",
      description: "List tracked job applications, optionally filtered by stage.",
      schema: z.object({
        stage: z
          .enum(["saved", "applied", "screening", "interviewing", "offer", "rejected"])
          .optional(),
      }),
    }
  );

  const trackApplication: JobHuntTool = tool(
    async ({ jobId, stage, nextStep, notes }): Promise<string> => {
      const matchedJob: MockJobListing | undefined = store.jobs.find(
        (jobListing: MockJobListing): boolean => jobListing.id === jobId
      );
      const existingApplication: TrackedApplication | undefined =
        store.applications.find(
          (application: TrackedApplication): boolean =>
            application.jobId === jobId
        );
      const currentDateIso: string = new Date().toISOString().slice(0, 10);

      if (existingApplication) {
        existingApplication.stage = stage;
        existingApplication.updatedAt = currentDateIso;
        if (nextStep !== undefined) existingApplication.nextStep = nextStep;
        if (notes !== undefined) existingApplication.notes = notes;
        return JSON.stringify({ action: "updated", application: existingApplication });
      }

      const createdApplication: TrackedApplication = {
        jobId,
        company: matchedJob?.company ?? "Unknown Company",
        title: matchedJob?.title ?? "Unknown Role",
        stage,
        updatedAt: currentDateIso,
        nextStep,
        notes,
      };
      store.applications.push(createdApplication);
      return JSON.stringify({ action: "created", application: createdApplication });
    },
    {
      name: "track_application",
      description:
        "Save a job to the application tracker or update an existing application's stage, next step, or notes.",
      schema: z.object({
        jobId: z.string().describe("The job ID (e.g. job-104)."),
        stage: z.enum([
          "saved",
          "applied",
          "screening",
          "interviewing",
          "offer",
          "rejected",
        ]),
        nextStep: z.string().optional(),
        notes: z.string().optional(),
      }),
    }
  );

  return [
    getCandidateProfile,
    updateCandidateProfile,
    searchJobs,
    listApplications,
    trackApplication,
  ];
}
