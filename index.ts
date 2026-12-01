import { createInterface, type Interface as ReadlineInterface } from "node:readline/promises";
import { stdin as standardInput, stdout as standardOutput } from "node:process";
import { AIMessage, type BaseMessage } from "langchain";
import { createJobHuntAgent, type JobHuntAgentSetup } from "./src/agent.ts";

const jobHuntSetup: JobHuntAgentSetup = createJobHuntAgent();
let threadId: string = `chat-${Date.now()}`;

console.log("dao-seed job-hunt agent (LangChain JS + mock tools)");
console.log(
  `tools: ${jobHuntSetup.tools.map((agentTool): string => agentTool.name).join(", ")}`
);
console.log("commands: /reset, /exit\n");

const readlineInterface: ReadlineInterface = createInterface({
  input: standardInput,
  output: standardOutput,
});

try {
  while (true) {
    const userMessage: string = (await readlineInterface.question("you> ")).trim();
    if (!userMessage) continue;
    if (userMessage === "/exit" || userMessage === "/quit") break;

    if (userMessage === "/reset") {
      threadId = `chat-${Date.now()}`;
      console.log("Started a fresh conversation thread.\n");
      continue;
    }

    try {
      const agentResponse: { messages: BaseMessage[] } =
        await jobHuntSetup.agent.invoke(
          { messages: [{ role: "user", content: userMessage }] },
          { configurable: { thread_id: threadId } }
        );

      const lastHumanMessageIndex: number = agentResponse.messages.findLastIndex(
        (message: BaseMessage): boolean => message.getType() === "human"
      );
      const latestTurnMessages: BaseMessage[] = agentResponse.messages.slice(
        lastHumanMessageIndex + 1
      );

      for (const turnMessage of latestTurnMessages) {
        if (AIMessage.isInstance(turnMessage) && turnMessage.tool_calls?.length) {
          for (const toolCall of turnMessage.tool_calls) {
            console.log(`  [tool] ${toolCall.name}(${JSON.stringify(toolCall.args)})`);
          }
        }
      }

      const finalMessage: BaseMessage | undefined = agentResponse.messages.at(-1);
      console.log(`\nagent> ${finalMessage?.text ?? ""}\n`);
    } catch (error) {
      const errorMessage: string =
        error instanceof Error ? error.message : String(error);
      console.error(`\nerror> ${errorMessage}\n`);
    }
  }
} finally {
  readlineInterface.close();
}
