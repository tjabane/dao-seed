# dao-seed

A conversation prototype for an always on recruitment agent working for a candidate. Give it a CV and preferences, delegate the hunt, and let it handle matching and applications. Job listings stay out of the conversation unless requested. Morning reports name submitted applications; missing application information triggers targeted questions.

Recruitment actions are mocked. The chat model is real and needs an API key. The bundled Markdown CV is read from disk. No real applications, PDF or Word parsing, external notifications, or background scheduler are connected. State is in memory, isolated by conversation thread, and disappears when the process exits.

## Run

```sh
bun install
```

Copy `.env.example` to `.env` and configure an OpenAI-compatible provider, then:

```sh
bun run chat
```

LangChain `createAgent` owns the tool loop and conversation history through a LangGraph `MemorySaver`. Tools hold separate mock recruitment state per thread. The existing light Meng Hao personality remains in the recruitment prompt.

## Try the scenarios

### 1 Greeting CV and delegation

Start with a greeting, then use `/cv` to share the fictional Alex Molefe CV in [junior-software-engineer-cv.md](junior-software-engineer-cv.md). Alex is a recent graduate with a six-month internship, TypeScript skills, and personal projects. The tool reads the actual Markdown file, so edits to it appear the next time the CV is read. Both `mock-cv` and `junior-software-engineer-cv.md` are accepted references; arbitrary file paths are not supported.

For example:

```text
you> Hey!
you> /cv
you> Help me find junior software engineering jobs. Remote roles in South Africa would be good.
```

The agent should save the preferences, retrieve matching fixtures internally, and assess suitable applications against the junior CV. The job catalogue is still generic; junior searches may return no matches. It should not offer a shortlist for approval. It asks one question per turn and waits for the answer, without combining preference questions. Viewing available jobs alone does not authorize applications.

### 2 Morning progress notification

```text
you> /morning
you> /advance 1440
you> /work
you> /morning
```

`/morning` simulates a morning timer event. The agent uses a mock notification tool to report new matches and confirmed simulated submissions since the previous report, including applied roles and companies. Pending applications are never counted as submitted. Duplicate morning events on the same UTC date are suppressed. Searches never recount old matches. Quiet days report zero activity.

`/work` simulates a background work event on the same conversation thread; it continues a previously delegated hunt. The fixed job catalogue does not generate new jobs each day.

### 3 Missing application information

Mock applications can request notice period, work authorization, portfolio URL, earliest start date, or interview availability. Shared questions are combined across applications. Answer in normal chat; the agent saves the answer and resumes the relevant applications without another approval step. Other applications continue while one waits.

To exercise the question queue, use a fresh thread and broad preferences:

```text
you> /reset
you> /cv
you> Find jobs and apply for me. Any engineering role in South Africa, remote or hybrid, no salary minimum and no companies excluded.
you> /tick
you> /advance 30
you> /tick
you> /advance 30
you> /tick
```

Only one application question can be outstanding at a time. The first three distinct questions are eligible without a timer delay, each after the previous answer. Further questions arrive at random intervals, defaulting to **5–30 minutes**, and still wait for the previous answer. Late ticks do not dump the overdue queue. Repeated questions for the same fact are combined. `createTools` accepts injected clock, random source, and delay bounds for testing or tuning.

## Prototype commands

| Command | Effect |
| --- | --- |
| `/cv` | Share the bundled fictional CV |
| `/work` | Simulate a background job-hunt timer |
| `/morning` | Simulate a daily progress notification |
| `/tick` | Deliver any due application questions |
| `/advance <minutes>` | Move the mock clock forward without waiting |
| `/reset` | Start a fresh conversation and recruitment state |
| `/exit` | Exit |

Timers are manual so conversation trials do not require waiting overnight. Advancing time does not itself send an event. Set `DEBUG_TOOLS=true` to print tool calls; they are hidden by default to preserve the candidate experience.

## Tools

| Tool | Purpose |
| --- | --- |
| `read_cv` | Read the mock profile and known preferences |
| `save_user_preferences` | Merge explicit preferences; salary amounts include currency and period |
| `get_available_jobs` | Filter fictional jobs using profile and saved preferences |
| `apply_to_job` | Simulate submission or queue missing information; prevent duplicates |
| `get_due_questions` | Deliver application questions according to pacing |
| `answer_application_question` | Save an explicit answer and resume related pending applications |
| `send_daily_update` | Simulate the morning notification and advance the reporting period |

The morning boundary uses UTC for now. A deployed version still needs durable state, a scheduler, notification delivery with retries, general document parsing, and real application integrations. Each timer should invoke the same LangChain agent with the candidate's thread ID; no custom agent loop is needed.

## Verification

```sh
bun run lint
bun check
bun test
```

Tests use deterministic clocks, injected random values, and `FakeToolCallingModel`, with no live API calls. They verify filtering, salary conversion, state isolation, pending applications, answer reuse, question pacing, reports, and the LangChain tool loop. Scripted model tests verify wiring; conversation tone and judgment should be tried interactively with the configured model.
