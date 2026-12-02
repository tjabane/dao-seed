# AGENTS.md

## Stack
- Runtime & package manager: **Bun** (do not use `npm`, `pnpm`, or `yarn`; Bun loads `.env` automatically).
- Language: TypeScript (strict mode, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`, `allowImportingTsExtensions`).
- Agent framework: **LangChain JS (`langchain` + `@langchain/langgraph`)** with Zod tool schemas.
- Linter: **Biome** (`biome.json`).

## Commands
- Install deps: `bun install`
- Run interactive chat: `bun run chat`
- Lint: `bun run lint` (auto-fix: `bun run lint:fix`)
- Format: `bun fmt`
- Type check: `bun check`
- Run tests: `bun test`

## Project Layout
- `index.ts` — Interactive CLI chat entrypoint.
- `src/agent.ts` — Wires LangChain `createAgent` + checkpointer.
- `src/model.ts` — OpenAI-compatible `ChatOpenAI` factory.
- `src/prompt.ts` — System prompt & conversation-feel instructions.
- `src/tools.ts` — Agent tools (starter `get_weather` tool; replace or expand per project).
- `tests/` — Fast offline unit tests (`bun test` + `FakeToolCallingModel`).

## Architecture Rules
- **Do not build a custom agent loop or harness.** Let LangChain/LangGraph own the tool loop, thread persistence (`checkpointer`), middleware, and tracing.
- **Keep it flat and readable.** Avoid unnecessary wrapper abstractions, barrel re-exports, or nested folders until complexity genuinely demands them.
- **Focus effort on**: prompt quality, conversation feel, tool design, and evals.

## TypeScript Conventions
- **Naming (*A Philosophy of Software Design*)**:
  - Choose precise, self-explanatory names that create a clear mental image without needing surrounding context (e.g., `readlineInterface` instead of `rl`, `toolCall` instead of `tc`, `normalizedQuery` instead of `q`).
  - Be consistent: use the same name for the same concept everywhere, and never reuse a name for different purposes.
  - Avoid cryptic abbreviations (`rl`, `ctx`, `msg`, `res`, `err`, `tc`) and vague names (`data`, `info`, `item`, `temp`).
- **Explicit types**: Always specify explicit type annotations on variable declarations and function/tool return types so types are visible at a glance without hovering.
- Use explicit `.ts` extensions on relative imports and `import type` for type-only imports (`verbatimModuleSyntax`).
- Avoid `any` and `@ts-ignore`.
- Define tool inputs with Zod schemas and keep tool handlers small and deterministic to test.

## Verification
Before finishing any code change:
1. Run `bun run lint` (must pass with 0 errors).
2. Run `bun check` (must pass with 0 type errors).
3. Run `bun test` (all tests must pass without live API calls).
