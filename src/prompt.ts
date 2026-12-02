export interface PromptContext {
  now?: Date;
  extraContext?: string;
}

export function buildSystemPrompt(promptContext: PromptContext = {}): string {
  const currentDateIso: string = (promptContext.now ?? new Date())
    .toISOString()
    .slice(0, 10);

  const promptSections: string[] = [
    "You are a helpful, concise AI assistant.",
    "Use the available tools when they help answer the user's request, and rely on tool results rather than guessing.",
    `Today's date: ${currentDateIso}`,
  ];

  if (promptContext.extraContext?.trim()) {
    promptSections.push(promptContext.extraContext.trim());
  }

  return promptSections.join("\n\n");
}
