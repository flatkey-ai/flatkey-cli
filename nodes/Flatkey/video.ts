import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeProperties,
	NodeApiError,
} from 'n8n-workflow';
import { NodeOperationError, sleep } from 'n8n-workflow';

import {
	asNodeError,
	downloadVideo,
	flatkeyRequest,
	isCancelled,
	isTemporary,
	reasonOf,
	videoUrl,
} from './api';
import { listOf } from './image';
import type { Media } from './media';
import { readMedia } from './media';

interface VideoModel {
	name: string;
	value: string;
	resolutions: string[];
	resolution: string;
	seconds: [number, number];
	/** The most reference images and reference videos. Kling takes neither. */
	images: number;
	videos: number;
}

const UP_TO_720P = { resolutions: ['480p', '720p'], resolution: '720p' };
const UP_TO_1080P = { resolutions: ['480p', '720p', '1080p'], resolution: '720p' };
const SEEDANCE_2: Pick<VideoModel, 'seconds' | 'images' | 'videos'> = {
	seconds: [4, 15],
	images: 9,
	videos: 3,
};
const SEEDANCE_2_5: Pick<VideoModel, 'seconds' | 'images' | 'videos'> = {
	seconds: [4, 30],
	images: 30,
	videos: 10,
};
const HAPPYWAN: Omit<VideoModel, 'name' | 'value'> = {
	...UP_TO_1080P,
	seconds: [2, 45],
	images: 50,
	videos: 10,
};
const WAN: Omit<VideoModel, 'name' | 'value'> = {
	...UP_TO_1080P,
	seconds: [2, 30],
	images: 10,
	videos: 5,
};
const KLING: Omit<VideoModel, 'name' | 'value'> = {
	resolutions: ['720p', '1080p'],
	resolution: '720p',
	seconds: [3, 30],
	images: 0,
	videos: 0,
};

// Limits: https://docs.flatkey.ai/guides/video-generation and the guide of each model there.
const VIDEO_MODELS: VideoModel[] = [
	{ name: 'HappyWan', value: 'happywan', ...HAPPYWAN },
	{ name: 'HappyWan Prime', value: 'happywan-prime', ...HAPPYWAN },
	{ name: 'Kling 4.0', value: 'kling-4.0', ...KLING },
	{ name: 'Kling 4.0 Flash', value: 'kling-4.0-flash', ...KLING },
	{
		name: 'MiniMax H3',
		value: 'MiniMax-H3',
		resolutions: ['768P', '2K'],
		resolution: '768P',
		...SEEDANCE_2,
	},
	{
		name: 'Seedance 2.0',
		value: 'seedance-2.0',
		resolutions: ['480p', '720p', '1080p', '4k'],
		resolution: '720p',
		...SEEDANCE_2,
	},
	{ name: 'Seedance 2.0 Fast', value: 'seedance-2.0-fast', ...UP_TO_720P, ...SEEDANCE_2 },
	{ name: 'Seedance 2.0 Mini', value: 'seedance-2.0-mini', ...UP_TO_720P, ...SEEDANCE_2 },
	{ name: 'Seedance 2.5', value: 'seedance-2.5', ...UP_TO_1080P, ...SEEDANCE_2_5 },
	{ name: 'Seedance 2.5 Flash', value: 'seedance-2.5-flash', ...UP_TO_720P, ...SEEDANCE_2_5 },
	{ name: 'Wan 3.0', value: 'wan3.0-video', ...WAN },
	{ name: 'Wan 3.0 Prime', value: 'wan3.0-video-prime', ...WAN },
];

/** Flatkey's guide asks for one look about every 15 seconds. */
const LOOK_EVERY_MS = 15_000;

const DEFAULT_MINUTES = 30;

const showForGenerate = { resource: ['video'], operation: ['generate'] };

/** Models with the same resolutions share one list, so the node offers only what the model makes. */
const resolutionProperties: INodeProperties[] = [
	...new Set(VIDEO_MODELS.map(({ resolutions }) => resolutions.join())),
].map((list) => {
	const models = VIDEO_MODELS.filter(({ resolutions }) => resolutions.join() === list);
	const [{ resolutions, resolution }] = models;
	return {
		displayName: 'Resolution',
		name: 'resolution',
		type: 'options',
		required: true,
		displayOptions: { show: { ...showForGenerate, model: models.map(({ value }) => value) } },
		options: resolutions.map((value) => ({ name: value, value })),
		default: resolution,
		description: 'The size of the video. A higher resolution costs more.',
	};
});

const outputField: INodeProperties = {
	displayName: 'Put Output File in Field',
	name: 'outputField',
	type: 'string',
	default: 'data',
	placeholder: 'e.g. data',
	hint: 'The name of the output field to put the file in',
};

const download: INodeProperties = {
	displayName: 'Download the Video',
	name: 'download',
	type: 'boolean',
	default: true,
	description: 'Whether to return the MP4 file. The link to the video is always returned.',
};

export const videoProperties: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['video'] } },
		options: [
			{
				name: 'Generate',
				value: 'generate',
				description: 'Make a video from a prompt, images or other videos',
				action: 'Generate a video',
			},
			{
				name: 'Get',
				value: 'get',
				description: 'Get a video that was ordered earlier',
				action: 'Get a video',
			},
		],
		default: 'generate',
	},
	{
		displayName: 'Model',
		name: 'model',
		type: 'options',
		required: true,
		displayOptions: { show: showForGenerate },
		options: VIDEO_MODELS.map(({ name, value, seconds, resolutions }) => ({
			name,
			value,
			description: `${seconds[0]} to ${seconds[1]} seconds, ${listOf(resolutions)}`,
		})),
		default: 'seedance-2.0-mini',
		description: 'The model that makes the video',
	},
	{
		displayName: 'Prompt',
		name: 'prompt',
		type: 'string',
		typeOptions: { rows: 4 },
		required: true,
		displayOptions: { show: showForGenerate },
		default: '',
		placeholder: 'e.g. A paper boat drifts down a rainy street, the camera follows it, soft piano',
		description:
			'What happens in the video, what is said and what is heard. Call reference files "image 1", "image 2", "video 1" and so on.',
	},
	{
		displayName: 'Start From',
		name: 'startFrom',
		type: 'options',
		required: true,
		displayOptions: { show: showForGenerate },
		options: [
			{
				name: 'First and Last Frame',
				value: 'firstAndLastFrame',
				description: 'The video begins with one image and ends with another',
			},
			{
				name: 'First Frame',
				value: 'firstFrame',
				description: 'The video begins with your image',
			},
			{
				name: 'Prompt Only',
				value: 'prompt',
			},
			{
				name: 'References',
				value: 'references',
				description:
					'The video takes over a person, a product or a style from your files. Not for Kling.',
			},
		],
		default: 'prompt',
		description: 'What the model gets besides the prompt',
	},
	{
		displayName: 'First Frame',
		name: 'firstFrame',
		type: 'string',
		required: true,
		displayOptions: {
			show: { ...showForGenerate, startFrom: ['firstFrame', 'firstAndLastFrame'] },
		},
		default: 'data',
		placeholder: 'e.g. data',
		hint: 'The name of the input field with the image, or its HTTPS address',
	},
	{
		displayName: 'Last Frame',
		name: 'lastFrame',
		type: 'string',
		required: true,
		displayOptions: { show: { ...showForGenerate, startFrom: ['firstAndLastFrame'] } },
		default: '',
		placeholder: 'e.g. last_frame',
		hint: 'The name of the input field with the image, or its HTTPS address',
	},
	{
		displayName: 'References',
		name: 'references',
		type: 'string',
		required: true,
		displayOptions: { show: { ...showForGenerate, startFrom: ['references'] } },
		default: 'data',
		placeholder: 'e.g. data, https://example.com/clip.mp4',
		description:
			'Images and videos the model works from. Enter names of input fields that hold a file, or HTTPS addresses, and separate them with commas. An address counts as a video when it ends in .mp4 or .mov.',
	},
	{
		displayName: 'Duration (Seconds)',
		name: 'duration',
		type: 'number',
		required: true,
		displayOptions: { show: showForGenerate },
		typeOptions: { minValue: 2, maxValue: 45 },
		default: 5,
		description:
			'The length of the video. The list of models shows how long each of them can film.',
	},
	...resolutionProperties,
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		displayOptions: { show: showForGenerate },
		default: {},
		placeholder: 'Add option',
		options: [
			{
				displayName: 'Aspect Ratio',
				name: 'aspectRatio',
				type: 'options',
				options: ['1:1', '16:9', '21:9', '3:4', '4:3', '9:16'].map((ratio) => ({
					name: ratio,
					value: ratio,
				})),
				default: '9:16',
				description:
					'The shape of the video. Without this option it follows your files or the prompt. Not for Kling.',
			},
			download,
			{
				displayName: 'Generate Sound',
				name: 'sound',
				type: 'boolean',
				default: true,
				description: 'Whether the video has sound. Not for Kling.',
			},
			outputField,
			{
				displayName: 'Timeout (Minutes)',
				name: 'minutes',
				type: 'number',
				typeOptions: { minValue: 1 },
				default: DEFAULT_MINUTES,
				description:
					'How long to wait for the video. A video of five seconds usually takes two to four minutes.',
			},
			{
				displayName: 'Wait for Completion',
				name: 'wait',
				type: 'boolean',
				default: true,
				description:
					'Whether to wait until the video is finished. Turn it off to go on at once and get the video later with the operation "Get".',
			},
		],
	},
	{
		displayName: 'Video ID',
		name: 'videoId',
		type: 'string',
		required: true,
		displayOptions: { show: { resource: ['video'], operation: ['get'] } },
		default: '',
		placeholder: 'e.g. task_3f9a00e2',
		description: 'The ID that "Generate" returned',
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		displayOptions: { show: { resource: ['video'], operation: ['get'] } },
		default: {},
		placeholder: 'Add option',
		options: [download, outputField],
	},
];

interface DownloadOptions {
	download?: boolean;
	outputField?: string;
}

interface VideoOptions extends DownloadOptions {
	aspectRatio?: string;
	sound?: boolean;
	minutes?: number;
	wait?: boolean;
}

interface VideoState {
	status: string;
	reason?: string;
}

interface OrderedVideo extends VideoState {
	itemIndex: number;
	id: string;
	/** What was ordered, for the output. */
	order: IDataObject;
	options: VideoOptions;
	deadline: number;
	failure?: NodeApiError | NodeOperationError;
}

/** All videos are ordered before the first one is waited for, so the videos of a run are made side by side. */
export async function generateVideos(this: IExecuteFunctions): Promise<INodeExecutionData[]> {
	const results: INodeExecutionData[] = [];
	const videos: OrderedVideo[] = [];
	const settle = (itemIndex: number, error: unknown) => {
		const failure = withOrderedVideos(this, error, itemIndex, videos);
		if (!this.continueOnFail()) throw failure;
		const id = videos.find((video) => video.itemIndex === itemIndex)?.id;
		results[itemIndex] = {
			json: { error: failure.message, ...(id && { id }) },
			error: failure,
			pairedItem: { item: itemIndex },
		};
	};

	for (let itemIndex = 0; itemIndex < this.getInputData().length; itemIndex++) {
		try {
			videos.push(await orderVideo.call(this, itemIndex));
		} catch (error) {
			settle(itemIndex, error);
		}
	}
	await waitForVideos.call(this, videos);
	for (const video of videos) {
		try {
			results[video.itemIndex] = await deliverVideo.call(this, video);
		} catch (error) {
			settle(video.itemIndex, error);
		}
	}
	return results;
}

/** Names the videos that this run ordered and does not return, so that nobody pays for a video twice. */
function withOrderedVideos(
	context: IExecuteFunctions,
	error: unknown,
	itemIndex: number,
	videos: OrderedVideo[],
): NodeApiError | NodeOperationError {
	const failure = asNodeError(context, error, itemIndex);
	const ids = videos
		.filter((video) => video.itemIndex === itemIndex || !context.continueOnFail())
		.filter(({ status }) => status !== 'failed')
		.map(({ id }) => id);
	if (ids.length > 0) {
		const what = ids.length > 1 ? 'videos' : 'video';
		failure.description = `${failure.description ?? ''}<br /><br />Get the ${what} that this run ordered with the operation "Get". Video ID: ${ids.join(', ')}`;
	}
	return failure;
}

async function orderVideo(this: IExecuteFunctions, itemIndex: number): Promise<OrderedVideo> {
	const id = this.getNodeParameter('model', itemIndex) as string;
	const duration = this.getNodeParameter('duration', itemIndex) as number;
	const resolution = this.getNodeParameter('resolution', itemIndex) as string;
	const options = this.getNodeParameter('options', itemIndex, {}) as VideoOptions;
	const refuse = (message: string, description: string) =>
		new NodeOperationError(this.getNode(), message, { itemIndex, description });

	const model = VIDEO_MODELS.find(({ value }) => value === id);
	if (!model)
		throw refuse(`This node has no video model "${id}"`, 'Choose a model from the list "Model".');
	const [shortest, longest] = model.seconds;
	if (!Number.isInteger(duration) || duration < shortest || duration > longest) {
		throw refuse(
			`${model.name} does not make videos of ${duration} seconds`,
			`Set "Duration (Seconds)" to a whole number from ${shortest} to ${longest}.`,
		);
	}
	if (!model.resolutions.includes(resolution)) {
		throw refuse(
			`${model.name} does not make videos in ${resolution}`,
			`Set "Resolution" to ${listOf(model.resolutions)}.`,
		);
	}

	const order = { model: id, duration, resolution };
	const prompt = this.getNodeParameter('prompt', itemIndex) as string;
	const media = await readVideoMedia.call(this, itemIndex, model);
	const body = id.startsWith('kling')
		? { ...order, prompt, ...klingFields(options, media, refuse) }
		: { ...order, ...contentFields(id, prompt, options, media) };
	const answer = await flatkeyRequest.call(this, itemIndex, '/v1/videos', {
		method: 'POST',
		order: id,
		body,
	});
	if (typeof answer.id !== 'string') {
		throw refuse(
			'Flatkey did not take the order',
			reasonOf(answer) ?? 'Run the node again in a few minutes.',
		);
	}
	return {
		itemIndex,
		id: answer.id,
		status: String(answer.status ?? 'queued'),
		order,
		options,
		deadline: Date.now() + (options.minutes ?? DEFAULT_MINUTES) * 60_000,
	};
}

type MediaRole = 'first_frame' | 'last_frame' | 'reference_image' | 'reference_video';
type VideoMedia = Media & { role: MediaRole };

async function readVideoMedia(
	this: IExecuteFunctions,
	itemIndex: number,
	model: VideoModel,
): Promise<VideoMedia[]> {
	const startFrom = this.getNodeParameter('startFrom', itemIndex) as string;
	const refuse = (message: string, description: string) =>
		new NodeOperationError(this.getNode(), message, { itemIndex, description });
	const read = async (parameter: string, name: string) => {
		const media = await readMedia.call(
			this,
			itemIndex,
			parameter,
			this.getNodeParameter(name, itemIndex),
		);
		if (media.length === 0) {
			throw refuse(
				`"${parameter}" is empty`,
				'Enter the name of an input field with a file, or an HTTPS address.',
			);
		}
		return media;
	};
	const readFrame = async (parameter: string, name: string, role: MediaRole) => {
		const frames = await read(parameter, name);
		if (frames.length > 1 || frames[0].mimeType.startsWith('video/')) {
			throw refuse(
				`"${parameter}" takes one image`,
				'Use "Start From: References" for several files or a video.',
			);
		}
		return { ...frames[0], role };
	};

	if (startFrom === 'prompt') return [];
	if (startFrom !== 'references') {
		const media = [await readFrame('First Frame', 'firstFrame', 'first_frame')];
		if (startFrom === 'firstAndLastFrame') {
			media.push(await readFrame('Last Frame', 'lastFrame', 'last_frame'));
		}
		return media;
	}

	if (model.images === 0) {
		throw refuse(
			`${model.name} does not take references`,
			'Choose "First Frame", or a Seedance or Wan model.',
		);
	}
	const references = (await read('References', 'references')).map(
		(file): VideoMedia => ({
			...file,
			role: file.mimeType.startsWith('video/') ? 'reference_video' : 'reference_image',
		}),
	);
	const videos = references.filter(({ role }) => role === 'reference_video').length;
	if (videos > model.videos || references.length - videos > model.images) {
		throw refuse(
			`${model.name} takes at most ${model.images} reference images and ${model.videos} reference videos`,
			`"References" holds ${references.length - videos} images and ${videos} videos.`,
		);
	}
	return references;
}

/** Seedance, MiniMax H3, Wan and HappyWan take a list with the prompt and every file. */
function contentFields(
	model: string,
	prompt: string,
	{ aspectRatio, sound }: VideoOptions,
	media: VideoMedia[],
): IDataObject {
	let ratio = aspectRatio;
	// Seedance 2.5 gives a video that begins with an image the shape of that image and refuses any other.
	if (model.startsWith('seedance-2.5') && media[0]?.role === 'first_frame') ratio = 'adaptive';
	// MiniMax H3 needs a shape when there is no file to take one from.
	if (model === 'MiniMax-H3' && media.length === 0) ratio ??= '16:9';
	return {
		content: [
			{ type: 'text', text: prompt },
			...media.map(({ url, role }) =>
				role === 'reference_video'
					? { type: 'video_url', video_url: { url }, role }
					: { type: 'image_url', image_url: { url }, role },
			),
		],
		generate_audio: sound ?? true,
		...(ratio && { ratio }),
	};
}

/** Kling refuses every field it doesn't know, so an option it has no field for is refused here. */
function klingFields(
	{ aspectRatio, sound }: VideoOptions,
	[first, last]: VideoMedia[],
	refuse: (message: string, description: string) => NodeOperationError,
): IDataObject {
	if (aspectRatio) {
		throw refuse('Kling does not let you choose the shape', 'Remove the option "Aspect Ratio".');
	}
	if (sound !== undefined) {
		throw refuse('Kling has no switch for the sound', 'Remove the option "Generate Sound".');
	}
	return {
		...(first && { image: first.url }),
		...(last && { metadata: { image_tail: last.url } }),
	};
}

async function waitForVideos(this: IExecuteFunctions, videos: OrderedVideo[]): Promise<void> {
	let open = videos.filter(({ options }) => options.wait !== false);
	while (open.length > 0) {
		await sleep(LOOK_EVERY_MS);
		for (const video of open) {
			if (isCancelled(this)) return;
			try {
				Object.assign(video, await readState.call(this, video.itemIndex, video.id));
			} catch (error) {
				// The video is being made whether or not this look worked, so only a lasting refusal ends the wait.
				const failure = error as NodeApiError;
				if (failure.httpCode && !isTemporary(Number(failure.httpCode))) video.failure = failure;
			}
		}
		open = open.filter(
			({ status, failure, deadline }) => !isFinal(status) && !failure && Date.now() < deadline,
		);
	}
}

async function readState(
	this: IExecuteFunctions,
	itemIndex: number,
	id: string,
): Promise<VideoState> {
	const answer = await flatkeyRequest.call(this, itemIndex, `/v1/videos/${encodeURIComponent(id)}`);
	return { status: String(answer.status), reason: reasonOf(answer) };
}

function isFinal(status: string): boolean {
	return status === 'completed' || status === 'failed';
}

async function deliverVideo(
	this: IExecuteFunctions,
	video: OrderedVideo,
): Promise<INodeExecutionData> {
	const { itemIndex, id, status, reason, order, options, failure } = video;
	if (failure) throw failure;
	if (status === 'failed') {
		throw new NodeOperationError(this.getNode(), reason ?? 'The model could not make this video', {
			itemIndex,
			description: `Flatkey refunds a failed video automatically. Change the prompt or the files and run the node again. Video ID: ${id}`,
		});
	}
	if (status !== 'completed' && options.wait !== false) {
		throw new NodeOperationError(this.getNode(), 'The video is not finished yet', {
			itemIndex,
			description: 'It is still being made. Raise "Timeout (Minutes)" if your videos need longer.',
		});
	}
	try {
		return await toItem.call(this, itemIndex, id, status, order, options);
	} catch (error) {
		throw new NodeOperationError(this.getNode(), 'The video is finished, but not downloaded', {
			itemIndex,
			description: (error as Error).message,
		});
	}
}

export async function getVideo(
	this: IExecuteFunctions,
	itemIndex: number,
): Promise<INodeExecutionData> {
	const id = (this.getNodeParameter('videoId', itemIndex) as string).trim();
	const options = this.getNodeParameter('options', itemIndex, {}) as DownloadOptions;
	const { status, reason } = await readState.call(this, itemIndex, id);
	return await toItem.call(this, itemIndex, id, status, { ...(reason && { reason }) }, options);
}

async function toItem(
	this: IExecuteFunctions,
	itemIndex: number,
	id: string,
	status: string,
	details: IDataObject,
	options: DownloadOptions,
): Promise<INodeExecutionData> {
	const item: INodeExecutionData = {
		json: { id, status, ...details },
		pairedItem: { item: itemIndex },
	};
	if (status !== 'completed') return item;
	item.json.url = videoUrl(id);
	if (options.download !== false) {
		item.binary = {
			[options.outputField || 'data']: await downloadVideo.call(this, itemIndex, id),
		};
	}
	return item;
}
