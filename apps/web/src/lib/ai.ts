// Server code only: imported from the handover server action, never from a client component.
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { HANDOVER_SYSTEM_PROMPT, handoverDraftSchema, type HandoverDraft } from "@wardwatch/shared";

export const HANDOVER_MODEL = "claude-opus-5-5";

export class AiUnavailableError extends Error {}

let client: Anthropic | null = null;
function anthropic() {
  // Reads ANTHROPIC_API_KEY (or another configured credential) from the server environment only.
  client ??= new Anthropic();
  return client;
}

/**
 * Asks Claude for an SBAR handover from pseudonymised ward data (beds, vitals, alerts; no names).
 * Uses structured output so the page can render it, and the server-side fallback so a declined
 * request is retried on a fallback model in the same call.
 */
export async function draftHandover(input: unknown): Promise<{ draft: HandoverDraft; model: string }> {
  let response;
  try {
    response = await anthropic().beta.messages.parse({
      model: HANDOVER_MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium", format: betaZodOutputFormat(handoverDraftSchema) },
      system: HANDOVER_SYSTEM_PROMPT,
      messages: [{ role: "user", content: JSON.stringify(input) }],
    });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) {
      throw new AiUnavailableError("The Anthropic API key is missing or invalid. Set ANTHROPIC_API_KEY on the server.");
    }
    if (e instanceof Anthropic.RateLimitError) {
      throw new AiUnavailableError("The AI service is busy. Try again in a minute.");
    }
    if (e instanceof Anthropic.APIError) {
      throw new AiUnavailableError(`The AI service returned an error (${e.status ?? "network"}). Try again.`);
    }
    if (e instanceof Error && /credential|api key|apiKey|authToken/i.test(e.message)) {
      throw new AiUnavailableError("AI drafting is not set up. Set ANTHROPIC_API_KEY on the server.");
    }
    throw e;
  }

  if (response.stop_reason === "refusal") {
    throw new AiUnavailableError("The AI declined to draft this handover. Write it from the summary below.");
  }
  if (response.stop_reason === "max_tokens" || !response.parsed_output) {
    throw new AiUnavailableError("The AI draft came back incomplete. Try again.");
  }
  return { draft: response.parsed_output, model: response.model };
}
