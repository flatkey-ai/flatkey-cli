import type {
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { NodeConnectionTypes } from 'n8n-workflow';

import { accountProperties, getBalance } from './account';
import { asNodeError } from './api';
import { generateImage, imageProperties } from './image';
import { generateVideos, getVideo, videoProperties } from './video';

const OPERATIONS: Record<
	string,
	(this: IExecuteFunctions, itemIndex: number) => Promise<INodeExecutionData>
> = {
	'account:getBalance': getBalance,
	'image:generate': generateImage,
	'video:get': getVideo,
};

export class Flatkey implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Flatkey',
		name: 'flatkey',
		icon: { light: 'file:../../icons/flatkey.svg', dark: 'file:../../icons/flatkey.dark.svg' },
		group: ['transform'],
		version: 1,
		subtitle: '={{ $parameter["resource"] + ": " + $parameter["operation"] }}',
		description:
			'Generate images and videos with Seedream, Seedance, Kling, Gemini and other models',
		defaults: {
			name: 'Flatkey',
		},
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'flatkeyApi',
				required: true,
			},
		],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Account', value: 'account' },
					{ name: 'Image', value: 'image' },
					{ name: 'Video', value: 'video' },
				],
				default: 'image',
			},
			...accountProperties,
			...imageProperties,
			...videoProperties,
		],
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const resource = this.getNodeParameter('resource', 0) as string;
		const operation = this.getNodeParameter('operation', 0) as string;
		if (resource === 'video' && operation === 'generate') return [await generateVideos.call(this)];

		const run = OPERATIONS[`${resource}:${operation}`];
		const results: INodeExecutionData[] = [];
		for (let itemIndex = 0; itemIndex < this.getInputData().length; itemIndex++) {
			try {
				results.push({ ...(await run.call(this, itemIndex)), pairedItem: { item: itemIndex } });
			} catch (error) {
				const failure = asNodeError(this, error, itemIndex);
				if (!this.continueOnFail()) throw failure;
				results.push({
					json: { error: failure.message },
					error: failure,
					pairedItem: { item: itemIndex },
				});
			}
		}
		return [results];
	}
}
