"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.LmChatFlatkey = void 0;
const n8n_workflow_1 = require("n8n-workflow");
const api_1 = require("../Flatkey/api");
const LISTED = /^(deepseek|gemini|glm|grok|kimi|minimax|qwen)/i;
const NOT_LISTED = /multi-agent|uncensored/;
class LmChatFlatkey {
    constructor() {
        this.description = {
            displayName: 'Flatkey Chat Model',
            name: 'lmChatFlatkey',
            icon: { light: 'file:../../icons/flatkey.svg', dark: 'file:../../icons/flatkey.dark.svg' },
            group: ['transform'],
            version: 1,
            subtitle: '={{ $parameter["model"]["value"] }}',
            description: 'Use DeepSeek, GLM, Qwen, Kimi, Gemini and other chat models in an AI Agent or a chain',
            defaults: {
                name: 'Flatkey Chat Model',
            },
            inputs: [],
            outputs: [n8n_workflow_1.NodeConnectionTypes.AiLanguageModel],
            outputNames: ['Model'],
            credentials: [
                {
                    name: 'flatkeyApi',
                    required: true,
                },
            ],
            properties: [
                {
                    displayName: 'Model',
                    name: 'model',
                    type: 'resourceLocator',
                    required: true,
                    default: { mode: 'list', value: 'deepseek-v4-1-flash-1214' },
                    description: 'The model that answers. All models with their prices are at <a href="https://flatkey.ai/models" target="_blank">flatkey.ai/models</a>.',
                    modes: [
                        {
                            displayName: 'From List',
                            name: 'list',
                            type: 'list',
                            placeholder: 'Select a model...',
                            typeOptions: {
                                searchListMethod: 'searchModels',
                                searchable: true,
                            },
                        },
                        {
                            displayName: 'ID',
                            name: 'id',
                            type: 'string',
                            placeholder: 'e.g. deepseek-v4-1-flash-1214',
                        },
                    ],
                },
                {
                    displayName: 'Options',
                    name: 'options',
                    type: 'collection',
                    default: {},
                    placeholder: 'Add option',
                    options: [
                        {
                            displayName: 'Frequency Penalty',
                            name: 'frequencyPenalty',
                            type: 'number',
                            typeOptions: { minValue: -2, maxValue: 2, numberPrecision: 1 },
                            default: 0,
                            description: 'Positive values make the model repeat the same words less often',
                        },
                        {
                            displayName: 'Max Retries',
                            name: 'maxRetries',
                            type: 'number',
                            typeOptions: { minValue: 0 },
                            default: 2,
                            description: 'How often a request that failed is sent again',
                        },
                        {
                            displayName: 'Maximum Number of Tokens',
                            name: 'maxTokens',
                            type: 'number',
                            typeOptions: { minValue: 1 },
                            default: 4096,
                            description: 'The longest answer the model may write. Without this option the limit of the model applies.',
                        },
                        {
                            displayName: 'Presence Penalty',
                            name: 'presencePenalty',
                            type: 'number',
                            typeOptions: { minValue: -2, maxValue: 2, numberPrecision: 1 },
                            default: 0,
                            description: 'Positive values make the model more likely to change the subject',
                        },
                        {
                            displayName: 'Response Format',
                            name: 'responseFormat',
                            type: 'options',
                            options: [
                                { name: 'JSON', value: 'json_object' },
                                { name: 'Text', value: 'text' },
                            ],
                            default: 'text',
                            description: 'The form of the answer. For JSON, ask for JSON in the prompt as well.',
                        },
                        {
                            displayName: 'Sampling Temperature',
                            name: 'temperature',
                            type: 'number',
                            typeOptions: { minValue: 0, maxValue: 2, numberPrecision: 1 },
                            default: 1,
                            description: 'How much the answers vary. Low values give similar answers each time. Some models take only their own default.',
                        },
                        {
                            displayName: 'Thinking',
                            name: 'thinking',
                            type: 'boolean',
                            default: false,
                            description: 'Whether DeepSeek models think before they answer. Leave it off in an AI Agent with tools: DeepSeek wants its thoughts back after each tool, and n8n does not send them.',
                        },
                        {
                            displayName: 'Timeout (Milliseconds)',
                            name: 'timeout',
                            type: 'number',
                            typeOptions: { minValue: 1000 },
                            default: 360000,
                            description: 'How long one request may take, in milliseconds',
                        },
                        {
                            displayName: 'Top P',
                            name: 'topP',
                            type: 'number',
                            typeOptions: { minValue: 0, maxValue: 1, numberPrecision: 2 },
                            default: 1,
                            description: 'Limits the choice of words to the most likely ones. Change this or the temperature, not both.',
                        },
                    ],
                },
            ],
        };
        this.methods = {
            listSearch: {
                async searchModels(filter = '') {
                    const { data } = (await this.helpers.httpRequestWithAuthentication.call(this, 'flatkeyApi', {
                        url: `${api_1.BASE_URL}/v1/models`,
                        headers: api_1.CLIENT_HEADERS,
                        json: true,
                    }));
                    return {
                        results: data
                            .filter(({ id, type }) => type === 'text' && LISTED.test(id) && !NOT_LISTED.test(id))
                            .filter(({ id }) => id.toLowerCase().includes(filter.toLowerCase()))
                            .map(({ id }) => ({ name: id, value: id }))
                            .sort((a, b) => a.name.localeCompare(b.name)),
                    };
                },
            },
        };
    }
    async supplyData(itemIndex) {
        const { supplyModel } = await loadAiNodeSdk(this, itemIndex);
        const { apiKey } = await this.getCredentials('flatkeyApi');
        const model = this.getNodeParameter('model', itemIndex, '', { extractValue: true });
        const { responseFormat, thinking, ...options } = this.getNodeParameter('options', itemIndex, {});
        return supplyModel(this, {
            type: 'openai',
            baseUrl: `${api_1.BASE_URL}/v1`,
            apiKey,
            defaultHeaders: api_1.CLIENT_HEADERS,
            model,
            maxRetries: 2,
            timeout: 360000,
            ...options,
            additionalParams: {
                ...(responseFormat && { response_format: { type: responseFormat } }),
                ...(model.startsWith('deepseek') && !thinking && { thinking: { type: 'disabled' } }),
            },
        });
    }
}
exports.LmChatFlatkey = LmChatFlatkey;
async function loadAiNodeSdk(context, itemIndex) {
    try {
        return await Promise.resolve().then(() => __importStar(require('@n8n/ai-node-sdk')));
    }
    catch (error) {
        throw new n8n_workflow_1.NodeOperationError(context.getNode(), error, {
            itemIndex,
            message: 'This node needs n8n 2 or later',
            description: `Update n8n, or use the node "OpenAI Chat Model" with a credential that has your Flatkey key and the base URL ${api_1.BASE_URL}/v1.`,
        });
    }
}
//# sourceMappingURL=LmChatFlatkey.node.js.map