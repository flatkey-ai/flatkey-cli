import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeProperties,
} from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { flatkeyRequest } from './api';
import type { Media } from './media';
import { mimeTypeOfFile, readMedia } from './media';

interface ImageModel {
	name: string;
	value: string;
	resolutions: string[];
	/** Asked for when no resolution is chosen, so that the price doesn't depend on the prompt. */
	resolution: string;
	references: number;
}

// Limits: https://docs.flatkey.ai/guides/image-generation
const SEEDREAM_MODELS: ImageModel[] = [
	{
		name: 'Seedream 4.5',
		value: 'seedream-4-5',
		resolutions: ['2K', '4K'],
		resolution: '2K',
		references: 14,
	},
	{
		name: 'Seedream 5.0',
		value: 'seedream-5-0',
		resolutions: ['2K', '3K', '4K'],
		resolution: '2K',
		references: 14,
	},
	{
		name: 'Seedream 5.0 Pro',
		value: 'seedream-5-0-pro',
		resolutions: ['1K', '1.5K', '2K'],
		resolution: '1.5K',
		references: 10,
	},
];
const GEMINI = { resolutions: ['1K', '2K', '4K'], resolution: '1K', references: 5 };
const GEMINI_MODELS: ImageModel[] = [
	{ name: 'Gemini 3 Pro Image', value: 'gemini-3-pro-image', ...GEMINI },
	{ name: 'Gemini 3.1 Flash Image', value: 'gemini-3.1-flash-image', ...GEMINI },
	{ name: 'Nano Banana 3', value: 'gemini-nano-banana-3', ...GEMINI },
];

/** The side of a square Seedream image in pixels. */
const SEEDREAM_SIDES: Record<string, number> = {
	'1K': 1024,
	'1.5K': 1536,
	'2K': 2048,
	'3K': 3072,
	'4K': 4096,
};

const ASPECT_RATIOS = ['1:1', '16:9', '2:3', '21:9', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16'];

const showForGenerate = { show: { resource: ['image'], operation: ['generate'] } };

export const imageProperties: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['image'] } },
		options: [
			{
				name: 'Generate',
				value: 'generate',
				description: 'Make an image from a prompt, or change images you already have',
				action: 'Generate an image',
			},
		],
		default: 'generate',
	},
	{
		displayName: 'Model',
		name: 'model',
		type: 'options',
		required: true,
		displayOptions: showForGenerate,
		options: [...GEMINI_MODELS, ...SEEDREAM_MODELS].map(
			({ name, value, resolutions, references }) => ({
				name,
				value,
				description: `${listOf(resolutions)}, up to ${references} reference images`,
			}),
		),
		default: 'seedream-5-0',
		description: 'The model that makes the image',
	},
	{
		displayName: 'Prompt',
		name: 'prompt',
		type: 'string',
		typeOptions: { rows: 4 },
		required: true,
		displayOptions: showForGenerate,
		default: '',
		placeholder: 'e.g. A red sneaker on wet asphalt at night, neon light, product photo',
		description: 'What the image shows. Call reference images "image 1", "image 2" and so on.',
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		displayOptions: showForGenerate,
		default: {},
		placeholder: 'Add option',
		options: [
			{
				displayName: 'Aspect Ratio',
				name: 'aspectRatio',
				type: 'options',
				options: ASPECT_RATIOS.map((ratio) => ({ name: ratio, value: ratio })),
				default: '1:1',
				description:
					'The shape of the image. Without this option the model chooses one that suits the prompt.',
			},
			{
				displayName: 'File Format',
				name: 'fileFormat',
				type: 'options',
				options: [
					{ name: 'JPEG', value: 'jpeg' },
					{ name: 'PNG', value: 'png' },
				],
				default: 'png',
				description: 'The type of the file. Works with Seedream 5.0 and Seedream 5.0 Pro.',
			},
			{
				displayName: 'Put Output File in Field',
				name: 'outputField',
				type: 'string',
				default: 'data',
				placeholder: 'e.g. data',
				hint: 'The name of the output field to put the file in',
			},
			{
				displayName: 'Reference Images',
				name: 'references',
				type: 'string',
				default: 'data',
				placeholder: 'e.g. data, https://example.com/photo.jpg',
				description:
					'Images the model works from. Enter names of input fields that hold a file, or HTTPS addresses, and separate them with commas.',
			},
			{
				displayName: 'Resolution',
				name: 'resolution',
				type: 'options',
				options: Object.keys(SEEDREAM_SIDES).map((value) => ({ name: value, value })),
				default: '2K',
				description:
					'The size of the image. The list of models shows which sizes each of them makes.',
			},
			{
				displayName: 'Return a Link',
				name: 'returnLink',
				type: 'boolean',
				default: false,
				description:
					'Whether to return a link that works for 24 hours instead of a file. Turn it on when an AI Agent uses this node. Works with the Seedream models.',
			},
		],
	},
];

interface ImageOptions {
	aspectRatio?: string;
	fileFormat?: 'jpeg' | 'png';
	outputField?: string;
	references?: string;
	resolution?: string;
	returnLink?: boolean;
}

export async function generateImage(
	this: IExecuteFunctions,
	itemIndex: number,
): Promise<INodeExecutionData> {
	const id = this.getNodeParameter('model', itemIndex) as string;
	const prompt = this.getNodeParameter('prompt', itemIndex) as string;
	const options = this.getNodeParameter('options', itemIndex, {}) as ImageOptions;
	const refuse = (message: string, description: string) =>
		new NodeOperationError(this.getNode(), message, { itemIndex, description });

	const seedream = SEEDREAM_MODELS.find(({ value }) => value === id);
	const model = seedream ?? GEMINI_MODELS.find(({ value }) => value === id);
	if (!model)
		throw refuse(`This node has no image model "${id}"`, 'Choose a model from the list "Model".');
	const resolution = options.resolution ?? model.resolution;
	if (!model.resolutions.includes(resolution)) {
		throw refuse(
			`${model.name} does not make images in ${resolution}`,
			`Set "Resolution" to ${listOf(model.resolutions)}.`,
		);
	}
	if (options.fileFormat && (!seedream || id === 'seedream-4-5')) {
		throw refuse(
			`${model.name} does not let you choose the file format`,
			'Remove the option "File Format".',
		);
	}
	if (options.returnLink && !seedream) {
		throw refuse(
			`${model.name} returns files only`,
			'Turn off "Return a Link", or choose a Seedream model.',
		);
	}
	const references = await readMedia.call(this, itemIndex, 'Reference Images', options.references);
	if (references.some(({ mimeType }) => mimeType.startsWith('video/'))) {
		throw refuse('Image models take images only', 'Remove the video from "Reference Images".');
	}
	if (references.length > model.references) {
		throw refuse(
			`${model.name} takes at most ${model.references} reference images`,
			`"Reference Images" holds ${references.length}.`,
		);
	}

	const json: IDataObject = { model: id, resolution };
	if (options.aspectRatio) json.aspectRatio = options.aspectRatio;
	const image = seedream
		? await orderSeedream.call(this, itemIndex, id, prompt, resolution, options, references)
		: await orderGemini.call(this, itemIndex, id, prompt, resolution, options, references);
	if (options.returnLink) return { json: { ...json, url: image } };

	const file = Buffer.from(image, 'base64');
	const mimeType = mimeTypeOfFile(file) ?? 'image/png';
	const binary = await this.helpers.prepareBinaryData(
		file,
		`image.${mimeType.split('/')[1]}`,
		mimeType,
	);
	return { json: { ...json, mimeType }, binary: { [options.outputField || 'data']: binary } };
}

/** Returns the image as Base64, or as a link when one was asked for. */
async function orderSeedream(
	this: IExecuteFunctions,
	itemIndex: number,
	model: string,
	prompt: string,
	resolution: string,
	{ aspectRatio, fileFormat, returnLink }: ImageOptions,
	references: Media[],
): Promise<string> {
	const format = returnLink ? 'url' : 'b64_json';
	const { data } = await flatkeyRequest.call(this, itemIndex, '/v1/images/generations', {
		method: 'POST',
		order: model,
		body: {
			model,
			prompt,
			size: aspectRatio ? seedreamSize(resolution, aspectRatio) : resolution,
			...(references.length > 0 && { image: references.map(({ url }) => url) }),
			...(fileFormat && { output_format: fileFormat }),
			response_format: format,
			// Seedream prints "AI-generated" into the image unless it is told not to.
			watermark: false,
		},
	});
	const image = (data as IDataObject[] | undefined)?.[0]?.[format];
	if (typeof image !== 'string') throw noImage(this, itemIndex);
	return image;
}

/** Seedream takes a resolution or a width and height, and with a resolution alone it chooses the shape. */
function seedreamSize(resolution: string, aspectRatio: string): string {
	const [width, height] = aspectRatio.split(':').map(Number);
	const side = (ratio: number) =>
		Math.floor((SEEDREAM_SIDES[resolution] * Math.sqrt(ratio)) / 16) * 16;
	return `${side(width / height)}x${side(height / width)}`;
}

async function orderGemini(
	this: IExecuteFunctions,
	itemIndex: number,
	model: string,
	prompt: string,
	resolution: string,
	{ aspectRatio }: ImageOptions,
	references: Media[],
): Promise<string> {
	const { candidates } = await flatkeyRequest.call(
		this,
		itemIndex,
		`/v1beta/models/${model}:generateContent`,
		{
			method: 'POST',
			order: model,
			body: {
				contents: [
					{
						role: 'user',
						parts: [
							{ text: prompt },
							...references.map(({ url, mimeType }) => ({ fileData: { mimeType, fileUri: url } })),
						],
					},
				],
				generationConfig: {
					responseModalities: ['TEXT', 'IMAGE'],
					imageConfig: { imageSize: resolution, ...(aspectRatio && { aspectRatio }) },
				},
			},
		},
	);
	const content = (candidates as IDataObject[] | undefined)?.[0]?.content as
		| IDataObject
		| undefined;
	const parts = (content?.parts ?? []) as Array<{ text?: string; inlineData?: { data?: string } }>;
	const image = parts.find(({ inlineData }) => inlineData?.data)?.inlineData?.data;
	if (!image) throw noImage(this, itemIndex, parts.find(({ text }) => text)?.text);
	return image;
}

function noImage(context: IExecuteFunctions, itemIndex: number, said?: string): NodeOperationError {
	return new NodeOperationError(context.getNode(), 'The model returned no image', {
		itemIndex,
		description: said ? `The model says: ${said}` : 'Change the prompt and run the node again.',
	});
}

export function listOf(values: string[]): string {
	return values.length > 1
		? `${values.slice(0, -1).join(', ')} or ${values[values.length - 1]}`
		: values[0];
}
