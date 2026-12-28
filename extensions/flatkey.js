// Flatkey as a model provider for Pi. https://github.com/flatkey-ai/pi-flatkey
//
// Prices are US dollars per million tokens, as of December 26, 2026. Pi only uses them to show
// what a session costs. The three DeepSeek models cost double at peak hours, which Pi cannot know.

const TEXT = ['text']
const TEXT_AND_PICTURES = ['text', 'image']

// The fields Flatkey's chat format takes, so that Pi does not have to guess them from the address.
const CHAT_FORMAT = {
  maxTokensField: 'max_tokens',
  supportsStore: false,
  supportsDeveloperRole: false,
  supportsStrictMode: false,
}

// Left: Pi's thinking levels. Right: the effort the model accepts for it. null hides the level.
const LEVELS = { minimal: null, low: 'low', medium: null, high: 'high', max: 'max' }

// DeepSeek refuses a request with tools when the thinking of an earlier reply is missing.
const DEEPSEEK = {
  reasoning: true,
  thinkingLevelMap: LEVELS,
  compat: { ...CHAT_FORMAT, thinkingFormat: 'deepseek', requiresReasoningContentOnAssistantMessages: true },
}

// GLM 5.4 and Kimi K3.1 Pro always think: switching it off is an error, so there is no "off".
const GLM = { reasoning: true, thinkingLevelMap: { off: null, ...LEVELS }, compat: CHAT_FORMAT }
const KIMI = { ...GLM, compat: { ...CHAT_FORMAT, requiresReasoningContentOnAssistantMessages: true } }

// Pi sends no thinking level to these models. Each of them uses its own setting.
const OWN_THINKING = { reasoning: false, compat: CHAT_FORMAT }

const chatModels = [
  {
    id: 'deepseek-v4-1-flash-1214',
    name: 'DeepSeek V4.1 Flash 1214',
    input: TEXT_AND_PICTURES,
    contextWindow: 1_000_000,
    maxTokens: 64_000,
    cost: { input: 0.12, output: 0.48, cacheRead: 0.0024, cacheWrite: 0 },
    ...DEEPSEEK,
  },
  {
    id: 'deepseek-v4-flash',
    name: 'DeepSeek V4 Flash',
    input: TEXT,
    contextWindow: 1_048_576,
    maxTokens: 64_000,
    cost: { input: 0.09, output: 0.36, cacheRead: 0.0018, cacheWrite: 0 },
    ...DEEPSEEK,
  },
  {
    id: 'deepseek-v4-pro',
    name: 'DeepSeek V4 Pro',
    input: TEXT,
    contextWindow: 1_048_576,
    maxTokens: 64_000,
    cost: { input: 0.528, output: 1.584, cacheRead: 0.0176, cacheWrite: 0 },
    ...DEEPSEEK,
  },
  {
    id: 'glm-5.4',
    name: 'GLM 5.4',
    input: TEXT_AND_PICTURES,
    contextWindow: 1_000_000,
    maxTokens: 32_000,
    cost: { input: 1.12, output: 3.52, cacheRead: 0.208, cacheWrite: 0 },
    ...GLM,
  },
  {
    id: 'glm-5.3-flashx',
    name: 'GLM 5.3 FlashX',
    input: TEXT_AND_PICTURES,
    contextWindow: 1_000_000,
    maxTokens: 64_000,
    cost: { input: 0.296, output: 1, cacheRead: 0.06, cacheWrite: 0 },
    ...OWN_THINKING,
  },
  {
    id: 'kimi-k3.1-pro',
    name: 'Kimi K3.1 Pro',
    input: TEXT_AND_PICTURES,
    contextWindow: 1_048_576,
    maxTokens: 32_000,
    cost: { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2 },
    ...KIMI,
  },
  {
    id: 'qwen4-max',
    name: 'Qwen4 Max',
    input: TEXT_AND_PICTURES,
    contextWindow: 991_808,
    maxTokens: 32_000,
    cost: { input: 1.2, output: 3.6, cacheRead: 0.06, cacheWrite: 0 },
    ...OWN_THINKING,
  },
  {
    id: 'qwen3.8-flash',
    name: 'Qwen3.8 Flash',
    input: TEXT_AND_PICTURES,
    contextWindow: 991_808,
    maxTokens: 64_000,
    cost: { input: 0.12, output: 0.376, cacheRead: 0.0128, cacheWrite: 0.16 },
    ...OWN_THINKING,
  },
  {
    id: 'MiniMax-M4',
    name: 'MiniMax M4',
    input: TEXT_AND_PICTURES,
    contextWindow: 1_000_000,
    maxTokens: 64_000,
    cost: { input: 0.64, output: 2.48, cacheRead: 0.04, cacheWrite: 0.64 },
    ...OWN_THINKING,
  },
  {
    id: 'gemini-4-hydrogen',
    name: 'Gemini 4 Hydrogen',
    input: TEXT_AND_PICTURES,
    contextWindow: 1_048_576,
    maxTokens: 32_000,
    cost: { input: 1.2, output: 6, cacheRead: 0.06, cacheWrite: 0 },
    ...OWN_THINKING,
  },
  {
    id: 'gemini-4-neon',
    name: 'Gemini 4 Neon',
    input: TEXT_AND_PICTURES,
    contextWindow: 1_048_576,
    maxTokens: 32_000,
    cost: { input: 2.4, output: 12, cacheRead: 0.12, cacheWrite: 0 },
    ...OWN_THINKING,
  },
]

// Answers typed questions about a text instead of chatting. For scripts and other extensions.
const decisionModel = {
  type: 'classifier',
  id: 'jev-1.13',
  name: 'Jev 1.13',
  api: 'typesafe-system-one',
  input: TEXT,
  contextWindow: 64_000,
  cost: { input: 0.042, output: 0, cacheRead: 0, cacheWrite: 0 },
}

/** @param {import('@earendil-works/pi-coding-agent').ExtensionAPI} pi */
export default function flatkey(pi) {
  pi.registerProvider('flatkey', {
    name: 'Flatkey',
    baseUrl: 'https://router.flatkey.ai/v1',
    apiKey: '$FLATKEY_API_KEY',
    api: 'openai-completions',
    getDefaultModelId: () => 'deepseek-v4-1-flash-1214',
    models: [...chatModels, decisionModel],
  })
}
