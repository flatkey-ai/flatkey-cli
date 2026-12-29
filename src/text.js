import { decisionBody, isJev } from "./decisions.js";

const TEXT_PROTOCOLS = new Set(["auto", "openai", "anthropic", "gemini"]);
const ANTHROPIC_ONLY_MODELS = new Set(["glm-5.4", "glm-5.3-flashx"]);
const GEMINI_ONLY_MODELS = new Set(["gemini-3.8-flash"]);
const REASONING_EFFORTS = ["none", "minimal", "low", "medium", "high", "xhigh"];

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
  const nativeControls = protocolControls(options, protocol);
  if (protocol === "decisions") {
    return { protocol, path: "/api/alpha/decisions", headers: {}, body: decisionBody(options) };
  }
  const prompt = nonEmpty(options.prompt, "prompt");
  const maxTokens = positiveInteger(options.max_tokens ?? options.maxTokens, "max_tokens");
  const system = options.system === undefined ? undefined : nonEmpty(options.system, "system");
  const controls = { ...nativeControls, ...samplingControls(options, protocol) };

  if (protocol === "anthropic") {
    return {
      protocol,
      path: "/v1/messages",
      headers: { "anthropic-version": "2023-06-01" },
      body: {
        model,
        max_tokens: maxTokens ?? 1024,
        ...(system ? { system } : {}),
        messages: [{ role: "user", content: prompt }],
        ...controls,
      },
    };
  }
  if (protocol === "gemini") {
    if (maxTokens !== undefined) controls.maxOutputTokens = maxTokens;
    return {
      protocol,
      path: `/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      headers: {},
      body: {
        ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        ...(Object.keys(controls).length ? { generationConfig: controls } : {}),
      },
    };
  }
  return {
    protocol,
    path: "/v1/chat/completions",
    headers: {},
    body: {
      model,
      messages: [
        ...(system ? [{ role: "system", content: system }] : []),
        { role: "user", content: prompt },
      ],
      ...(maxTokens === undefined ? {} : { max_tokens: maxTokens }),
      ...controls,
    },
  };
}

function protocolControls(options, protocol) {
  const {
    seed,
    reasoning_effort: effort = options.reasoningEffort,
    max_completion_tokens: completion = options.maxCompletionTokens,
  } = options;
  const controls = {};
  const unsupported = (flag) => new TextResponseError(`--${flag} is unsupported for ${protocol}.`, "unsupported_text_option");
  if (seed !== undefined) {
    if (protocol !== "openai" && protocol !== "gemini") throw unsupported("seed");
    const value = integerValue(seed);
    if (!Number.isSafeInteger(value)) {
      throw new TextResponseError("Use a safe integer for --seed.", "invalid_seed");
    }
    controls.seed = value;
  }
  if (effort !== undefined) {
    if (protocol !== "openai") throw unsupported("reasoning-effort");
    if (!REASONING_EFFORTS.includes(effort)) {
      throw new TextResponseError(`Use one of ${REASONING_EFFORTS.join(", ")} for --reasoning-effort.`, "invalid_reasoning_effort");
    }
    controls.reasoning_effort = effort;
  }
  if (completion !== undefined) {
    if (protocol !== "openai") throw unsupported("max-completion-tokens");
    if (options.max_tokens !== undefined || options.maxTokens !== undefined) {
      throw new TextResponseError("Use either --max-tokens or --max-completion-tokens.", "conflicting_token_limits");
    }
    controls.max_completion_tokens = positiveInteger(completion, "max_completion_tokens");
  }
  return controls;
}

function samplingControls(options, protocol) {
  const { temperature, top_p: topP = options.topP, stop } = options;
  const controls = {};
  if (protocol === "anthropic" && temperature !== undefined && topP !== undefined) {
    throw new TextResponseError("Use either --temperature or --top-p with Anthropic.", "conflicting_sampling_options");
  }
  if (temperature !== undefined) {
    controls.temperature = samplingValue(temperature, "temperature", protocol === "anthropic" ? 1 : 2);
  }
  if (topP !== undefined) {
    controls[protocol === "gemini" ? "topP" : "top_p"] = samplingValue(topP, "top-p", 1);
  }
  if (stop !== undefined) {
    const sequences = Array.isArray(stop) ? stop : [stop];
    // Whitespace and line breaks can be intentional delimiters.
    if (!sequences.length || sequences.some((item) => typeof item !== "string" || !item.length)) {
      throw new TextResponseError("Use a non-empty string for each --stop.", "invalid_stop");
    }
    const limit = { openai: 4, gemini: 5 }[protocol];
    if (limit && sequences.length > limit) {
      throw new TextResponseError(`Repeat --stop at most ${limit} times for ${protocol}.`, "invalid_stop");
    }
    const field = { openai: "stop", anthropic: "stop_sequences", gemini: "stopSequences" }[protocol];
    // The Messages bridge converts a single stop sequence to a scalar.
    // GLM requires an array. Repeating the same boundary preserves its meaning.
    const glm = protocol === "anthropic" && ANTHROPIC_ONLY_MODELS.has(String(options.model).trim().toLowerCase());
    controls[field] = glm && sequences.length === 1 ? [sequences[0], sequences[0]] : sequences;
  }
  return controls;
}

function samplingValue(value, flag, max) {
  const number = typeof value === "string" && /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value)
    ? Number(value) : value;
  if (!Number.isFinite(number) || number < 0 || number > max) {
    throw new TextResponseError(`Use a number from 0 to ${max} for --${flag}.`, `invalid_${flag.replace("-", "_")}`);
  }
  return number;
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

function integerValue(value) {
  return typeof value === "string" && /^-?\d+$/.test(value) ? Number(value) : value;
}

function positiveInteger(value, name) {
  if (value === undefined) return undefined;
  const number = integerValue(value);
  if (!Number.isSafeInteger(number) || number < 1) {
    throw new TextResponseError(`Use a positive integer for --${name.replaceAll("_", "-")}.`, `invalid_${name}`);
  }
  return number;
}
