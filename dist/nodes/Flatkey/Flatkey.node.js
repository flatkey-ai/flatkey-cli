"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Flatkey = void 0;
const n8n_workflow_1 = require("n8n-workflow");
const account_1 = require("./account");
const api_1 = require("./api");
const image_1 = require("./image");
const video_1 = require("./video");
const OPERATIONS = {
    'account:getBalance': account_1.getBalance,
    'image:generate': image_1.generateImage,
    'video:get': video_1.getVideo,
};
class Flatkey {
    constructor() {
        this.description = {
            displayName: 'Flatkey',
            name: 'flatkey',
            icon: { light: 'file:../../icons/flatkey.svg', dark: 'file:../../icons/flatkey.dark.svg' },
            group: ['transform'],
            version: 1,
            subtitle: '={{ $parameter["resource"] + ": " + $parameter["operation"] }}',
            description: 'Generate images and videos with Seedream, Seedance, Kling, Gemini and other models',
            defaults: {
                name: 'Flatkey',
            },
            usableAsTool: true,
            inputs: [n8n_workflow_1.NodeConnectionTypes.Main],
            outputs: [n8n_workflow_1.NodeConnectionTypes.Main],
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
                ...account_1.accountProperties,
                ...image_1.imageProperties,
                ...video_1.videoProperties,
            ],
        };
    }
    async execute() {
        const resource = this.getNodeParameter('resource', 0);
        const operation = this.getNodeParameter('operation', 0);
        if (resource === 'video' && operation === 'generate')
            return [await video_1.generateVideos.call(this)];
        const run = OPERATIONS[`${resource}:${operation}`];
        const results = [];
        for (let itemIndex = 0; itemIndex < this.getInputData().length; itemIndex++) {
            try {
                results.push({ ...(await run.call(this, itemIndex)), pairedItem: { item: itemIndex } });
            }
            catch (error) {
                const failure = (0, api_1.asNodeError)(this, error, itemIndex);
                if (!this.continueOnFail())
                    throw failure;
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
exports.Flatkey = Flatkey;
//# sourceMappingURL=Flatkey.node.js.map