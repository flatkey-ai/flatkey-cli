"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.videoProperties = void 0;
exports.generateVideos = generateVideos;
exports.getVideo = getVideo;
const n8n_workflow_1 = require("n8n-workflow");
const api_1 = require("./api");
const image_1 = require("./image");
const media_1 = require("./media");
const UP_TO_720P = { resolutions: ['480p', '720p'], resolution: '720p' };
const UP_TO_1080P = { resolutions: ['480p', '720p', '1080p'], resolution: '720p' };
const SEEDANCE_2 = {
    seconds: [4, 15],
    images: 9,
    videos: 3,
};
const SEEDANCE_2_5 = {
    seconds: [4, 30],
    images: 30,
    videos: 10,
};
const HAPPYWAN = {
    ...UP_TO_1080P,
    seconds: [2, 45],
    images: 50,
    videos: 10,
};
const WAN = {
    ...UP_TO_1080P,
    seconds: [2, 30],
    images: 10,
    videos: 5,
};
const KLING = {
    resolutions: ['720p', '1080p'],
    resolution: '720p',
    seconds: [3, 30],
    images: 0,
    videos: 0,
};
const VIDEO_MODELS = [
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
const LOOK_EVERY_MS = 15000;
const DEFAULT_MINUTES = 30;
const showForGenerate = { resource: ['video'], operation: ['generate'] };
const resolutionProperties = [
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
const outputField = {
    displayName: 'Put Output File in Field',
    name: 'outputField',
    type: 'string',
    default: 'data',
    placeholder: 'e.g. data',
    hint: 'The name of the output field to put the file in',
};
const download = {
    displayName: 'Download the Video',
    name: 'download',
    type: 'boolean',
    default: true,
    description: 'Whether to return the MP4 file. The link to the video is always returned.',
};
exports.videoProperties = [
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
            description: `${seconds[0]} to ${seconds[1]} seconds, ${(0, image_1.listOf)(resolutions)}`,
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
        description: 'What happens in the video, what is said and what is heard. Call reference files "image 1", "image 2", "video 1" and so on.',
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
                description: 'The video takes over a person, a product or a style from your files. Not for Kling.',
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
        description: 'Images and videos the model works from. Enter names of input fields that hold a file, or HTTPS addresses, and separate them with commas. An address counts as a video when it ends in .mp4 or .mov.',
    },
    {
        displayName: 'Duration (Seconds)',
        name: 'duration',
        type: 'number',
        required: true,
        displayOptions: { show: showForGenerate },
        typeOptions: { minValue: 2, maxValue: 45 },
        default: 5,
        description: 'The length of the video. The list of models shows how long each of them can film.',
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
                description: 'The shape of the video. Without this option it follows your files or the prompt. Not for Kling.',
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
                description: 'How long to wait for the video. A video of five seconds usually takes two to four minutes.',
            },
            {
                displayName: 'Wait for Completion',
                name: 'wait',
                type: 'boolean',
                default: true,
                description: 'Whether to wait until the video is finished. Turn it off to go on at once and get the video later with the operation "Get".',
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
async function generateVideos() {
    const results = [];
    const videos = [];
    const settle = (itemIndex, error) => {
        var _a;
        const failure = withOrderedVideos(this, error, itemIndex, videos);
        if (!this.continueOnFail())
            throw failure;
        const id = (_a = videos.find((video) => video.itemIndex === itemIndex)) === null || _a === void 0 ? void 0 : _a.id;
        results[itemIndex] = {
            json: { error: failure.message, ...(id && { id }) },
            error: failure,
            pairedItem: { item: itemIndex },
        };
    };
    for (let itemIndex = 0; itemIndex < this.getInputData().length; itemIndex++) {
        try {
            videos.push(await orderVideo.call(this, itemIndex));
        }
        catch (error) {
            settle(itemIndex, error);
        }
    }
    await waitForVideos.call(this, videos);
    for (const video of videos) {
        try {
            results[video.itemIndex] = await deliverVideo.call(this, video);
        }
        catch (error) {
            settle(video.itemIndex, error);
        }
    }
    return results;
}
function withOrderedVideos(context, error, itemIndex, videos) {
    var _a;
    const failure = (0, api_1.asNodeError)(context, error, itemIndex);
    const ids = videos
        .filter((video) => video.itemIndex === itemIndex || !context.continueOnFail())
        .filter(({ status }) => status !== 'failed')
        .map(({ id }) => id);
    if (ids.length > 0) {
        const what = ids.length > 1 ? 'videos' : 'video';
        failure.description = `${(_a = failure.description) !== null && _a !== void 0 ? _a : ''}<br /><br />Get the ${what} that this run ordered with the operation "Get". Video ID: ${ids.join(', ')}`;
    }
    return failure;
}
async function orderVideo(itemIndex) {
    var _a, _b, _c;
    const id = this.getNodeParameter('model', itemIndex);
    const duration = this.getNodeParameter('duration', itemIndex);
    const resolution = this.getNodeParameter('resolution', itemIndex);
    const options = this.getNodeParameter('options', itemIndex, {});
    const refuse = (message, description) => new n8n_workflow_1.NodeOperationError(this.getNode(), message, { itemIndex, description });
    const model = VIDEO_MODELS.find(({ value }) => value === id);
    if (!model)
        throw refuse(`This node has no video model "${id}"`, 'Choose a model from the list "Model".');
    const [shortest, longest] = model.seconds;
    if (!Number.isInteger(duration) || duration < shortest || duration > longest) {
        throw refuse(`${model.name} does not make videos of ${duration} seconds`, `Set "Duration (Seconds)" to a whole number from ${shortest} to ${longest}.`);
    }
    if (!model.resolutions.includes(resolution)) {
        throw refuse(`${model.name} does not make videos in ${resolution}`, `Set "Resolution" to ${(0, image_1.listOf)(model.resolutions)}.`);
    }
    const order = { model: id, duration, resolution };
    const prompt = this.getNodeParameter('prompt', itemIndex);
    const media = await readVideoMedia.call(this, itemIndex, model);
    const body = id.startsWith('kling')
        ? { ...order, prompt, ...klingFields(options, media, refuse) }
        : { ...order, ...contentFields(id, prompt, options, media) };
    const answer = await api_1.flatkeyRequest.call(this, itemIndex, '/v1/videos', {
        method: 'POST',
        order: id,
        body,
    });
    if (typeof answer.id !== 'string') {
        throw refuse('Flatkey did not take the order', (_a = (0, api_1.reasonOf)(answer)) !== null && _a !== void 0 ? _a : 'Run the node again in a few minutes.');
    }
    return {
        itemIndex,
        id: answer.id,
        status: String((_b = answer.status) !== null && _b !== void 0 ? _b : 'queued'),
        order,
        options,
        deadline: Date.now() + ((_c = options.minutes) !== null && _c !== void 0 ? _c : DEFAULT_MINUTES) * 60000,
    };
}
async function readVideoMedia(itemIndex, model) {
    const startFrom = this.getNodeParameter('startFrom', itemIndex);
    const refuse = (message, description) => new n8n_workflow_1.NodeOperationError(this.getNode(), message, { itemIndex, description });
    const read = async (parameter, name) => {
        const media = await media_1.readMedia.call(this, itemIndex, parameter, this.getNodeParameter(name, itemIndex));
        if (media.length === 0) {
            throw refuse(`"${parameter}" is empty`, 'Enter the name of an input field with a file, or an HTTPS address.');
        }
        return media;
    };
    const readFrame = async (parameter, name, role) => {
        const frames = await read(parameter, name);
        if (frames.length > 1 || frames[0].mimeType.startsWith('video/')) {
            throw refuse(`"${parameter}" takes one image`, 'Use "Start From: References" for several files or a video.');
        }
        return { ...frames[0], role };
    };
    if (startFrom === 'prompt')
        return [];
    if (startFrom !== 'references') {
        const media = [await readFrame('First Frame', 'firstFrame', 'first_frame')];
        if (startFrom === 'firstAndLastFrame') {
            media.push(await readFrame('Last Frame', 'lastFrame', 'last_frame'));
        }
        return media;
    }
    if (model.images === 0) {
        throw refuse(`${model.name} does not take references`, 'Choose "First Frame", or a Seedance or Wan model.');
    }
    const references = (await read('References', 'references')).map((file) => ({
        ...file,
        role: file.mimeType.startsWith('video/') ? 'reference_video' : 'reference_image',
    }));
    const videos = references.filter(({ role }) => role === 'reference_video').length;
    if (videos > model.videos || references.length - videos > model.images) {
        throw refuse(`${model.name} takes at most ${model.images} reference images and ${model.videos} reference videos`, `"References" holds ${references.length - videos} images and ${videos} videos.`);
    }
    return references;
}
function contentFields(model, prompt, { aspectRatio, sound }, media) {
    var _a;
    let ratio = aspectRatio;
    if (model.startsWith('seedance-2.5') && ((_a = media[0]) === null || _a === void 0 ? void 0 : _a.role) === 'first_frame')
        ratio = 'adaptive';
    if (model === 'MiniMax-H3' && media.length === 0)
        ratio !== null && ratio !== void 0 ? ratio : (ratio = '16:9');
    return {
        content: [
            { type: 'text', text: prompt },
            ...media.map(({ url, role }) => role === 'reference_video'
                ? { type: 'video_url', video_url: { url }, role }
                : { type: 'image_url', image_url: { url }, role }),
        ],
        generate_audio: sound !== null && sound !== void 0 ? sound : true,
        ...(ratio && { ratio }),
    };
}
function klingFields({ aspectRatio, sound }, [first, last], refuse) {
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
async function waitForVideos(videos) {
    let open = videos.filter(({ options }) => options.wait !== false);
    while (open.length > 0) {
        await (0, n8n_workflow_1.sleep)(LOOK_EVERY_MS);
        for (const video of open) {
            if ((0, api_1.isCancelled)(this))
                return;
            try {
                Object.assign(video, await readState.call(this, video.itemIndex, video.id));
            }
            catch (error) {
                const failure = error;
                if (failure.httpCode && !(0, api_1.isTemporary)(Number(failure.httpCode)))
                    video.failure = failure;
            }
        }
        open = open.filter(({ status, failure, deadline }) => !isFinal(status) && !failure && Date.now() < deadline);
    }
}
async function readState(itemIndex, id) {
    const answer = await api_1.flatkeyRequest.call(this, itemIndex, `/v1/videos/${encodeURIComponent(id)}`);
    return { status: String(answer.status), reason: (0, api_1.reasonOf)(answer) };
}
function isFinal(status) {
    return status === 'completed' || status === 'failed';
}
async function deliverVideo(video) {
    const { itemIndex, id, status, reason, order, options, failure } = video;
    if (failure)
        throw failure;
    if (status === 'failed') {
        throw new n8n_workflow_1.NodeOperationError(this.getNode(), reason !== null && reason !== void 0 ? reason : 'The model could not make this video', {
            itemIndex,
            description: `Flatkey refunds a failed video automatically. Change the prompt or the files and run the node again. Video ID: ${id}`,
        });
    }
    if (status !== 'completed' && options.wait !== false) {
        throw new n8n_workflow_1.NodeOperationError(this.getNode(), 'The video is not finished yet', {
            itemIndex,
            description: 'It is still being made. Raise "Timeout (Minutes)" if your videos need longer.',
        });
    }
    try {
        return await toItem.call(this, itemIndex, id, status, order, options);
    }
    catch (error) {
        throw new n8n_workflow_1.NodeOperationError(this.getNode(), 'The video is finished, but not downloaded', {
            itemIndex,
            description: error.message,
        });
    }
}
async function getVideo(itemIndex) {
    const id = this.getNodeParameter('videoId', itemIndex).trim();
    const options = this.getNodeParameter('options', itemIndex, {});
    const { status, reason } = await readState.call(this, itemIndex, id);
    return await toItem.call(this, itemIndex, id, status, { ...(reason && { reason }) }, options);
}
async function toItem(itemIndex, id, status, details, options) {
    const item = {
        json: { id, status, ...details },
        pairedItem: { item: itemIndex },
    };
    if (status !== 'completed')
        return item;
    item.json.url = (0, api_1.videoUrl)(id);
    if (options.download !== false) {
        item.binary = {
            [options.outputField || 'data']: await api_1.downloadVideo.call(this, itemIndex, id),
        };
    }
    return item;
}
//# sourceMappingURL=video.js.map