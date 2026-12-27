"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.imageProperties = void 0;
exports.generateImage = generateImage;
exports.listOf = listOf;
const n8n_workflow_1 = require("n8n-workflow");
const api_1 = require("./api");
const media_1 = require("./media");
const SEEDREAM_MODELS = [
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
const GEMINI_MODELS = [
    { name: 'Gemini 3 Pro Image', value: 'gemini-3-pro-image', ...GEMINI },
    { name: 'Gemini 3.1 Flash Image', value: 'gemini-3.1-flash-image', ...GEMINI },
    { name: 'Nano Banana 3', value: 'gemini-nano-banana-3', ...GEMINI },
];
const SEEDREAM_SIDES = {
    '1K': 1024,
    '1.5K': 1536,
    '2K': 2048,
    '3K': 3072,
    '4K': 4096,
};
const ASPECT_RATIOS = ['1:1', '16:9', '2:3', '21:9', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16'];
const showForGenerate = { show: { resource: ['image'], operation: ['generate'] } };
exports.imageProperties = [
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
        options: [...GEMINI_MODELS, ...SEEDREAM_MODELS].map(({ name, value, resolutions, references }) => ({
            name,
            value,
            description: `${listOf(resolutions)}, up to ${references} reference images`,
        })),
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
                description: 'The shape of the image. Without this option the model chooses one that suits the prompt.',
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
                description: 'Images the model works from. Enter names of input fields that hold a file, or HTTPS addresses, and separate them with commas.',
            },
            {
                displayName: 'Resolution',
                name: 'resolution',
                type: 'options',
                options: Object.keys(SEEDREAM_SIDES).map((value) => ({ name: value, value })),
                default: '2K',
                description: 'The size of the image. The list of models shows which sizes each of them makes.',
            },
            {
                displayName: 'Return a Link',
                name: 'returnLink',
                type: 'boolean',
                default: false,
                description: 'Whether to return a link that works for 24 hours instead of a file. Turn it on when an AI Agent uses this node. Works with the Seedream models.',
            },
        ],
    },
];
async function generateImage(itemIndex) {
    var _a, _b;
    const id = this.getNodeParameter('model', itemIndex);
    const prompt = this.getNodeParameter('prompt', itemIndex);
    const options = this.getNodeParameter('options', itemIndex, {});
    const refuse = (message, description) => new n8n_workflow_1.NodeOperationError(this.getNode(), message, { itemIndex, description });
    const seedream = SEEDREAM_MODELS.find(({ value }) => value === id);
    const model = seedream !== null && seedream !== void 0 ? seedream : GEMINI_MODELS.find(({ value }) => value === id);
    if (!model)
        throw refuse(`This node has no image model "${id}"`, 'Choose a model from the list "Model".');
    const resolution = (_a = options.resolution) !== null && _a !== void 0 ? _a : model.resolution;
    if (!model.resolutions.includes(resolution)) {
        throw refuse(`${model.name} does not make images in ${resolution}`, `Set "Resolution" to ${listOf(model.resolutions)}.`);
    }
    if (options.fileFormat && (!seedream || id === 'seedream-4-5')) {
        throw refuse(`${model.name} does not let you choose the file format`, 'Remove the option "File Format".');
    }
    if (options.returnLink && !seedream) {
        throw refuse(`${model.name} returns files only`, 'Turn off "Return a Link", or choose a Seedream model.');
    }
    const references = await media_1.readMedia.call(this, itemIndex, 'Reference Images', options.references);
    if (references.some(({ mimeType }) => mimeType.startsWith('video/'))) {
        throw refuse('Image models take images only', 'Remove the video from "Reference Images".');
    }
    if (references.length > model.references) {
        throw refuse(`${model.name} takes at most ${model.references} reference images`, `"Reference Images" holds ${references.length}.`);
    }
    const json = { model: id, resolution };
    if (options.aspectRatio)
        json.aspectRatio = options.aspectRatio;
    const image = seedream
        ? await orderSeedream.call(this, itemIndex, id, prompt, resolution, options, references)
        : await orderGemini.call(this, itemIndex, id, prompt, resolution, options, references);
    if (options.returnLink)
        return { json: { ...json, url: image } };
    const file = Buffer.from(image, 'base64');
    const mimeType = (_b = (0, media_1.mimeTypeOfFile)(file)) !== null && _b !== void 0 ? _b : 'image/png';
    const binary = await this.helpers.prepareBinaryData(file, `image.${mimeType.split('/')[1]}`, mimeType);
    return { json: { ...json, mimeType }, binary: { [options.outputField || 'data']: binary } };
}
async function orderSeedream(itemIndex, model, prompt, resolution, { aspectRatio, fileFormat, returnLink }, references) {
    var _a;
    const format = returnLink ? 'url' : 'b64_json';
    const { data } = await api_1.flatkeyRequest.call(this, itemIndex, '/v1/images/generations', {
        method: 'POST',
        order: model,
        body: {
            model,
            prompt,
            size: aspectRatio ? seedreamSize(resolution, aspectRatio) : resolution,
            ...(references.length > 0 && { image: references.map(({ url }) => url) }),
            ...(fileFormat && { output_format: fileFormat }),
            response_format: format,
            watermark: false,
        },
    });
    const image = (_a = data === null || data === void 0 ? void 0 : data[0]) === null || _a === void 0 ? void 0 : _a[format];
    if (typeof image !== 'string')
        throw noImage(this, itemIndex);
    return image;
}
function seedreamSize(resolution, aspectRatio) {
    const [width, height] = aspectRatio.split(':').map(Number);
    const side = (ratio) => Math.floor((SEEDREAM_SIDES[resolution] * Math.sqrt(ratio)) / 16) * 16;
    return `${side(width / height)}x${side(height / width)}`;
}
async function orderGemini(itemIndex, model, prompt, resolution, { aspectRatio }, references) {
    var _a, _b, _c, _d, _e;
    const { candidates } = await api_1.flatkeyRequest.call(this, itemIndex, `/v1beta/models/${model}:generateContent`, {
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
    });
    const content = (_a = candidates === null || candidates === void 0 ? void 0 : candidates[0]) === null || _a === void 0 ? void 0 : _a.content;
    const parts = ((_b = content === null || content === void 0 ? void 0 : content.parts) !== null && _b !== void 0 ? _b : []);
    const image = (_d = (_c = parts.find(({ inlineData }) => inlineData === null || inlineData === void 0 ? void 0 : inlineData.data)) === null || _c === void 0 ? void 0 : _c.inlineData) === null || _d === void 0 ? void 0 : _d.data;
    if (!image)
        throw noImage(this, itemIndex, (_e = parts.find(({ text }) => text)) === null || _e === void 0 ? void 0 : _e.text);
    return image;
}
function noImage(context, itemIndex, said) {
    return new n8n_workflow_1.NodeOperationError(context.getNode(), 'The model returned no image', {
        itemIndex,
        description: said ? `The model says: ${said}` : 'Change the prompt and run the node again.',
    });
}
function listOf(values) {
    return values.length > 1
        ? `${values.slice(0, -1).join(', ')} or ${values[values.length - 1]}`
        : values[0];
}
//# sourceMappingURL=image.js.map