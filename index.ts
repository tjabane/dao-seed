import { createInterface, type Interface as ReadlineInterface } from "node:readline/promises";
import { stdin as standardInput, stdout as standardOutput } from "node:process";
import { AIMessage, type BaseMessage } from "langchain";
import { type AgentSetup, createAppAgent } from "./src/agent.ts";

let simulatedTime: number = Date.now();
const agentSetup: AgentSetup = createAppAgent({
  mockToolOptions: { now: (): number => simulatedTime },
});
let threadId: string = `chat-${Date.now()}`;

console.log("dao-seed recruitment prototype (mock CV, jobs, applications and notifications)");
if (process.env.DEBUG_TOOLS === "true")
  console.log(`tools: ${agentSetup.tools.map((agentTool): string => agentTool.name).join(", ")}`);
console.log("commands: /cv, /work, /morning, /tick, /advance <minutes>, /reset, /exit");
console.log(
  "Timers are manual. /cv shares the bundled fictional CV; /advance changes the mock clock.\n",
);

const readlineInterface: ReadlineInterface = createInterface({
  input: standardInput,
  output: standardOutput,
});

let isInputClosed: boolean = false;
readlineInterface.on("close", (): void => {
  isInputClosed = true;
});

try {
  while (!isInputClosed) {
    let rawInput: string;
    try {
      rawInput = await readlineInterface.question("you> ");
    } catch {
      break;
    }

    let userMessage: string = rawInput.trim();
    if (!userMessage) continue;
    if (userMessage === "/exit" || userMessage === "/quit") break;

    if (userMessage === "/reset") {
      threadId = `chat-${Date.now()}`;
      console.log("Started a fresh conversation thread.\n");
      continue;
    }

    if (userMessage.startsWith("/advance")) {
      const minutes: number = Number(userMessage.split(/\s+/)[1]);
      const advancedTime: number = simulatedTime + minutes * 60_000;
      if (
        !Number.isFinite(minutes) ||
        minutes <= 0 ||
        !Number.isFinite(new Date(advancedTime).getTime())
      ) {
        console.log("Use /advance followed by a positive number of minutes.\n");
      } else {
        simulatedTime = advancedTime;
        console.log(
          `Mock clock: ${new Date(simulatedTime).toISOString()}. Use /tick or /morning to trigger delivery.\n`,
        );
      }
      continue;
    }

    if (userMessage === "/cv") userMessage = "Here is my CV: mock-cv.";
    if (userMessage === "/morning")
      userMessage = `[Mock timer: morning] Time: ${new Date(simulatedTime).toISOString()}`;
    if (userMessage === "/work")
      userMessage = `[Mock timer: work] Time: ${new Date(simulatedTime).toISOString()}`;
    if (userMessage === "/tick")
      userMessage = `[Mock timer: questions] Time: ${new Date(simulatedTime).toISOString()}`;

    try {
      const agentResponse: { messages: BaseMessage[] } = await agentSetup.agent.invoke(
        { messages: [{ role: "user", content: userMessage }] },
        { configurable: { thread_id: threadId } },
      );

      const lastHumanMessageIndex: number = agentResponse.messages.findLastIndex(
        (message: BaseMessage): boolean => message.getType() === "human",
      );
      const latestTurnMessages: BaseMessage[] = agentResponse.messages.slice(
        lastHumanMessageIndex + 1,
      );

      for (const turnMessage of latestTurnMessages) {
        if (process.env.DEBUG_TOOLS !== "true") break;
        if (AIMessage.isInstance(turnMessage) && turnMessage.tool_calls?.length) {
          for (const toolCall of turnMessage.tool_calls) {
            console.log(`  [tool] ${toolCall.name}(${JSON.stringify(toolCall.args)})`);
          }
        }
      }

      const finalMessage: BaseMessage | undefined = agentResponse.messages.at(-1);
      if (finalMessage?.text.trim() !== "[no notification]")
        console.log(`\nagent> ${finalMessage?.text ?? ""}\n`);
    } catch (error) {
      const errorMessage: string = error instanceof Error ? error.message : String(error);
      console.error(`\nerror> ${errorMessage}\n`);
    }
  }
} finally {
  readlineInterface.close();
}
