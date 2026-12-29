import { decisionBody, isJev } from "./decisions.js";

const TEXT_PROTOCOLS = new Set(["auto", "openai", "anthropic", "gemini"]);
const ANTHROPIC_ONLY_MODELS = new Set(["glm-5.4", "glm-5.3-flashx"]);
const GEMINI_ONLY_MODELS = new Set(["gemini-3.8-flash"]);

export class TextResponseError extends Error {
  constructor(message, code, details = {}) {
    super(message);
    this.name = "TextResponseError";
    this.code = code;
    Object.assign(this, details);
  }
}

export function resolveTextProtocol(model, protocol = "auto") {
  const selected = String(protocol ?? "auto").trim().toLowerCase();
  if (isJev(model)) {
    if (selected === "auto" || selected === "decisions") return "decisions";
    throw new TextResponseError("Jev requires the decisions protocol. Use flatkey text decide.", "invalid_text_protocol");
  }
  if (!TEXT_PROTOCOLS.has(selected)) {
    throw new TextResponseError(
      `Invalid text protocol: ${protocol}. Use auto, openai, anthropic or gemini.`,
      "invalid_text_protocol",
    );
  }
  if (selected !== "auto") return selected;
  const id = String(model ?? "").trim().toLowerCase();
  if (ANTHROPIC_ONLY_MODELS.has(id)) return "anthropic";
  if (GEMINI_ONLY_MODELS.has(id)) return "gemini";
  return "openai";
}

export function buildTextRequest(options = {}) {
  const model = nonEmpty(options.model ?? "gpt-5.5", "model");
  const protocol = resolveTextProtocol(model, options.protocol);
  if (protocol === "decisions") {
    return { protocol, path: "/api/alpha/decisions", headers: {}, body: decisionBody(options) };
  }
  const prompt = nonEmpty(options.prompt, "prompt");
  const maxTokens = positiveInteger(options.max_tokens ?? options.maxTokens, "max tokens");

  if (protocol === "anthropic") {
    return {
      protocol,
      path: "/v1/messages",
      headers: { "anthropic-version": "2023-06-01" },
      body: {
        model,
        max_tokens: maxTokens ?? 1024,
        messages: [{ role: "user", content: prompt }],
      },
    };
  }
  if (protocol === "gemini") {
    return {
      protocol,
      path: `/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      headers: {},
      body: {
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        ...(maxTokens === undefined ? {} : { generationConfig: { maxOutputTokens: maxTokens } }),
      },
    };
  }
  return {
    protocol,
    path: "/v1/chat/completions",
    headers: {},
    body: {
      model,
      messages: [{ role: "user", content: prompt }],
      ...(maxTokens === undefined ? {} : { max_tokens: maxTokens }),
    },
  };
}

export function extractTextResponse(response, protocol = "auto") {
  if (!response || typeof response !== "object") {
    throw new TextResponseError("The text model returned an invalid response.", "invalid_text_response");
  }
  if (response.error) {
    const error = response.error;
    throw new TextResponseError(
      error.message ?? response.message ?? "The text model returned an error.",
      error.code ?? response.code ?? "text_generation_failed",
      { status: error.status ?? response.status },
    );
  }
  const selected = protocol === "auto" ? inferResponseProtocol(response) : resolveTextProtocol("", protocol);
  const text = selected === "anthropic"
    ? anthropicText(response)
    : selected === "gemini"
      ? geminiText(response)
      : openAiText(response);
  if (!text) {
    throw new TextResponseError("The text model returned no visible text.", "text_no_output");
  }
  return text;
}

function inferResponseProtocol(response) {
  if (Array.isArray(response.candidates)) return "gemini";
  if (response.type === "message" || Array.isArray(response.content)) return "anthropic";
  return "openai";
}

function openAiText(response) {
  const choice = response.choices?.[0];
  return visibleText(choice?.message?.content)
    || visibleText(choice?.delta?.content)
    || visibleText(response.output_text)
    || visibleText(response.text);
}

function anthropicText(response) {
  return visibleText(response.content, new Set(["text"]))
    || visibleText(response.delta?.text)
    || visibleText(response.text);
}

function geminiText(response) {
  const parts = response.candidates?.[0]?.content?.parts;
  if (Array.isArray(parts)) {
    return parts
      .filter((part) => part?.thought !== true && part?.type !== "thinking")
      .map((part) => visibleText(part?.text))
      .filter(Boolean)
      .join("");
  }
  return visibleText(response.text);
}

function visibleText(value, allowedTypes) {
  if (typeof value === "string") return value;
  if (!Array.isArray(value)) return "";
  return value
    .filter((part) => {
      if (!part || typeof part !== "object") return typeof part === "string";
      if (part.thought === true
        || ["thinking", "redacted_thinking", "reasoning", "reasoning_content"].includes(part.type)) return false;
      return !allowedTypes || allowedTypes.has(part.type);
    })
    .map((part) => {
      if (typeof part === "string") return part;
      if (typeof part.text === "string") return part.text;
      if (typeof part.text?.value === "string") return part.text.value;
      return "";
    })
    .filter(Boolean)
    .join("");
}

function nonEmpty(value, name) {
  if (typeof value !== "string" || !value.trim()) {
    throw new TextResponseError(`Missing ${name}.`, `missing_text_${name}`);
  }
  return value;
}

function positiveInteger(value, name) {
  if (value === undefined) return undefined;
  const number = Number(value);
  if (!/^\d+$/.test(String(value)) || !Number.isSafeInteger(number) || number < 1) {
    throw new TextResponseError(`Invalid ${name}: expected a positive integer.`, "invalid_max_tokens");
  }
  return number;
}
