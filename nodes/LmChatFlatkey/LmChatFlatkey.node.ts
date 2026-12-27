import type {
	ILoadOptionsFunctions,
	INodeListSearchResult,
	INodeType,
	INodeTypeDescription,
	ISupplyDataFunctions,
	SupplyData,
} from 'n8n-workflow';
import { NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

import { BASE_URL, CLIENT_HEADERS } from '../Flatkey/api';

/** The families in the list. Every other chat model can be entered by its ID. */
const LISTED = /^(deepseek|gemini|glm|grok|kimi|minimax|qwen)/i;
const NOT_LISTED = /multi-agent|uncensored/;

interface ChatOptions {
	frequencyPenalty?: number;
	maxRetries?: number;
	maxTokens?: number;
	presencePenalty?: number;
	responseFormat?: 'text' | 'json_object';
	temperature?: number;
	thinking?: boolean;
	timeout?: number;
	topP?: number;
}

export class LmChatFlatkey implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Flatkey Chat Model',
		name: 'lmChatFlatkey',
		icon: { light: 'file:../../icons/flatkey.svg', dark: 'file:../../icons/flatkey.dark.svg' },
		group: ['transform'],
		version: 1,
		subtitle: '={{ $parameter["model"]["value"] }}',
		description:
			'Use DeepSeek, GLM, Qwen, Kimi, Gemini and other chat models in an AI Agent or a chain',
		defaults: {
			name: 'Flatkey Chat Model',
		},
		inputs: [],
		outputs: [NodeConnectionTypes.AiLanguageModel],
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
				description:
					'The model that answers. All models with their prices are at <a href="https://flatkey.ai/models" target="_blank">flatkey.ai/models</a>.',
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
						description:
							'The longest answer the model may write. Without this option the limit of the model applies.',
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
						description:
							'How much the answers vary. Low values give similar answers each time. Some models take only their own default.',
					},
					{
						displayName: 'Thinking',
						name: 'thinking',
						type: 'boolean',
						default: false,
						description:
							'Whether DeepSeek models think before they answer. Leave it off in an AI Agent with tools: DeepSeek wants its thoughts back after each tool, and n8n does not send them.',
					},
					{
						displayName: 'Timeout (Milliseconds)',
						name: 'timeout',
						type: 'number',
						typeOptions: { minValue: 1000 },
						default: 360_000,
						description: 'How long one request may take, in milliseconds',
					},
					{
						displayName: 'Top P',
						name: 'topP',
						type: 'number',
						typeOptions: { minValue: 0, maxValue: 1, numberPrecision: 2 },
						default: 1,
						description:
							'Limits the choice of words to the most likely ones. Change this or the temperature, not both.',
					},
				],
			},
		],
	};

	methods = {
		listSearch: {
			async searchModels(this: ILoadOptionsFunctions, filter = ''): Promise<INodeListSearchResult> {
				const { data } = (await this.helpers.httpRequestWithAuthentication.call(
					this,
					'flatkeyApi',
					{
						url: `${BASE_URL}/v1/models`,
						headers: CLIENT_HEADERS,
						json: true,
					},
				)) as { data: Array<{ id: string; type: string }> };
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

	async supplyData(this: ISupplyDataFunctions, itemIndex: number): Promise<SupplyData> {
		const { supplyModel } = await loadAiNodeSdk(this, itemIndex);
		const { apiKey } = await this.getCredentials<{ apiKey: string }>('flatkeyApi');
		const model = this.getNodeParameter('model', itemIndex, '', { extractValue: true }) as string;
		const { responseFormat, thinking, ...options } = this.getNodeParameter(
			'options',
			itemIndex,
			{},
		) as ChatOptions;
		return supplyModel(this, {
			type: 'openai',
			baseUrl: `${BASE_URL}/v1`,
			apiKey,
			defaultHeaders: CLIENT_HEADERS,
			model,
			maxRetries: 2,
			timeout: 360_000,
			...options,
			additionalParams: {
				...(responseFormat && { response_format: { type: responseFormat } }),
				...(model.startsWith('deepseek') && !thinking && { thinking: { type: 'disabled' } }),
			},
		});
	}
}

/** n8n 1 comes without this package. There the node still loads and says what to use instead. */
async function loadAiNodeSdk(context: ISupplyDataFunctions, itemIndex: number) {
	try {
		return await import('@n8n/ai-node-sdk');
	} catch (error) {
		throw new NodeOperationError(context.getNode(), error as Error, {
			itemIndex,
			message: 'This node needs n8n 2 or later',
			description: `Update n8n, or use the node "OpenAI Chat Model" with a credential that has your Flatkey key and the base URL ${BASE_URL}/v1.`,
		});
	}
}
