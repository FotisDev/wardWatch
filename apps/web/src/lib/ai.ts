// Server code only: imported from the handover server action, never from a client component.
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { handoverDraftSchema, handoverSystemPrompt, type HandoverDraft, type Locale } from "@wardwatch/shared";

export const HANDOVER_MODEL = "claude-opus-5-5";

export type AiErrorCode = "noKey" | "busy" | "apiError" | "refused" | "incomplete";

/** A failure the user should see; the code picks a translated message. */
export class AiUnavailableError extends Error {
  constructor(readonly code: AiErrorCode) {
    super(code);
  }
}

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
export async function draftHandover(input: unknown, locale: Locale = "en"): Promise<{ draft: HandoverDraft; model: string }> {
  let response;
  try {
    response = await anthropic().beta.messages.parse({
      model: HANDOVER_MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium", format: betaZodOutputFormat(handoverDraftSchema) },
      system: handoverSystemPrompt(locale),
      messages: [{ role: "user", content: JSON.stringify(input) }],
    });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) {
      throw new AiUnavailableError("noKey");
    }
    if (e instanceof Anthropic.RateLimitError) {
      throw new AiUnavailableError("busy");
    }
    if (e instanceof Anthropic.APIError) {
      throw new AiUnavailableError("apiError");
    }
    if (e instanceof Error && /credential|api key|apiKey|authToken/i.test(e.message)) {
      throw new AiUnavailableError("noKey");
    }
    throw e;
  }

  if (response.stop_reason === "refusal") {
    throw new AiUnavailableError("refused");
  }
  if (response.stop_reason === "max_tokens" || !response.parsed_output) {
    throw new AiUnavailableError("incomplete");
  }
  return { draft: response.parsed_output, model: response.model };
}
