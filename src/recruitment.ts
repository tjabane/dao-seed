export interface CandidateProfile {
  name: string;
  skills: string[];
  experience: string;
  education: string;
  answers: Record<string, string>;
}

export interface UserPreferences {
  roles?: string[];
  locations?: string[];
  workArrangements?: string[];
  minimumSalary?: number | null;
  salaryCurrency?: string;
  salaryPeriod?: "year" | "month";
  companiesToAvoid?: string[];
}

export interface Job {
  id: string;
  title: string;
  company: string;
  location: string;
  workArrangement: string;
  salary: number;
  currency: string;
  skills: string[];
  requiredField: string;
  question: string;
}

export interface Application {
  jobId: string;
  status: "needs_information" | "submitted";
  submittedAt?: string;
}

export interface ApplicationQuestion {
  field: string;
  question: string;
  jobIds: string[];
  dueAt: number;
  delivered: boolean;
  answered: boolean;
}

export interface RecruitmentSession {
  profile?: CandidateProfile;
  preferences: UserPreferences;
  applications: Application[];
  questions: ApplicationQuestion[];
  seenMatchIds: Set<string>;
  unreportedMatchIds: Set<string>;
  unreportedApplicationIds: Set<string>;
  lastReportDate?: string;
  nextQuestionDeliveryAt: number;
}

// Fictional fixtures: salaries are annual ZAR amounts, not market claims.
export const MOCK_JOBS: Job[] = [
  {
    id: "job-1",
    title: "Backend Engineer",
    company: "Acacia Labs",
    location: "Johannesburg, South Africa",
    workArrangement: "remote",
    salary: 900000,
    currency: "ZAR",
    skills: ["TypeScript", "Bun"],
    requiredField: "noticePeriod",
    question: "What is your notice period?",
  },
  {
    id: "job-2",
    title: "Platform Engineer",
    company: "River Systems",
    location: "Cape Town, South Africa",
    workArrangement: "remote",
    salary: 1000000,
    currency: "ZAR",
    skills: ["TypeScript", "SQL"],
    requiredField: "workAuthorization",
    question: "Are you authorized to work in South Africa?",
  },
  {
    id: "job-3",
    title: "Software Engineer",
    company: "Kudu Software",
    location: "Johannesburg, South Africa",
    workArrangement: "hybrid",
    salary: 850000,
    currency: "ZAR",
    skills: ["TypeScript"],
    requiredField: "portfolioUrl",
    question: "Which portfolio or GitHub URL should I include?",
  },
  {
    id: "job-4",
    title: "Backend Engineer",
    company: "Baobab Tech",
    location: "Pretoria, South Africa",
    workArrangement: "remote",
    salary: 950000,
    currency: "ZAR",
    skills: ["TypeScript", "SQL"],
    requiredField: "earliestStartDate",
    question: "What is your earliest available start date?",
  },
  {
    id: "job-5",
    title: "Backend Engineer",
    company: "Fynbos Digital",
    location: "Cape Town, South Africa",
    workArrangement: "remote",
    salary: 1100000,
    currency: "ZAR",
    skills: ["TypeScript"],
    requiredField: "noticePeriod",
    question: "What is your notice period?",
  },
  {
    id: "job-6",
    title: "Accountant",
    company: "Ledger House",
    location: "Durban, South Africa",
    workArrangement: "onsite",
    salary: 450000,
    currency: "ZAR",
    skills: ["Accounting"],
    requiredField: "professionalRegistration",
    question: "What is your professional registration number?",
  },
  {
    id: "job-7",
    title: "Platform Engineer",
    company: "Marula Cloud",
    location: "Johannesburg, South Africa",
    workArrangement: "remote",
    salary: 1050000,
    currency: "ZAR",
    skills: ["TypeScript"],
    requiredField: "interviewAvailability",
    question: "When are you usually available for interviews?",
  },
];

export function createRecruitmentSession(): RecruitmentSession {
  return {
    preferences: {},
    applications: [],
    questions: [],
    seenMatchIds: new Set<string>(),
    unreportedMatchIds: new Set<string>(),
    unreportedApplicationIds: new Set<string>(),
    nextQuestionDeliveryAt: 0,
  };
}

function includesText(values: string[], target: string): boolean {
  return values.some((value: string): boolean =>
    target.toLowerCase().includes(value.toLowerCase()),
  );
}

export function matchesPreferences(job: Job, session: RecruitmentSession): boolean {
  const preferences: UserPreferences = session.preferences;
  if (!session.profile?.skills.some((skill: string): boolean => job.skills.includes(skill)))
    return false;
  if (
    preferences.companiesToAvoid?.some(
      (company: string): boolean => company.toLowerCase() === job.company.toLowerCase(),
    )
  )
    return false;
  if (preferences.roles?.length && !includesText(preferences.roles, job.title)) return false;
  if (preferences.locations?.length && !includesText(preferences.locations, job.location))
    return false;
  if (
    preferences.workArrangements?.length &&
    !preferences.workArrangements.includes(job.workArrangement)
  )
    return false;
  if (preferences.minimumSalary != null) {
    if (!preferences.salaryCurrency || !preferences.salaryPeriod) return false;
    if (preferences.salaryCurrency.toUpperCase() !== job.currency) return false;
    const minimumAnnualSalary: number =
      preferences.minimumSalary * (preferences.salaryPeriod === "month" ? 12 : 1);
    if (job.salary < minimumAnnualSalary) return false;
  }
  return true;
}

export function submitApplication(session: RecruitmentSession, job: Job, now: number): Application {
  let application: Application | undefined = session.applications.find(
    (entry: Application): boolean => entry.jobId === job.id,
  );
  if (!application) {
    application = { jobId: job.id, status: "submitted" };
    session.applications.push(application);
  }
  if (!application.submittedAt) {
    application.status = "submitted";
    application.submittedAt = new Date(now).toISOString();
    session.unreportedApplicationIds.add(job.id);
  }
  return application;
}

export function queueQuestion(
  session: RecruitmentSession,
  job: Job,
  now: number,
  delayMs: number,
): ApplicationQuestion {
  const existingQuestion: ApplicationQuestion | undefined = session.questions.find(
    (question: ApplicationQuestion): boolean =>
      question.field === job.requiredField && !question.answered,
  );
  if (existingQuestion) {
    if (!existingQuestion.jobIds.includes(job.id)) existingQuestion.jobIds.push(job.id);
    return existingQuestion;
  }
  const unansweredQuestions: ApplicationQuestion[] = session.questions.filter(
    (question: ApplicationQuestion): boolean => !question.answered,
  );
  const previousDueAt: number = Math.max(
    now,
    ...unansweredQuestions.map((question: ApplicationQuestion): number => question.dueAt),
  );
  const question: ApplicationQuestion = {
    field: job.requiredField,
    question: job.question,
    jobIds: [job.id],
    dueAt: previousDueAt + (unansweredQuestions.length < 3 ? 0 : delayMs),
    delivered: false,
    answered: false,
  };
  session.questions.push(question);
  return question;
}
