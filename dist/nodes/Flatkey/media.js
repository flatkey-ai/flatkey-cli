"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.readMedia = readMedia;
exports.mimeTypeOfFile = mimeTypeOfFile;
const crypto_1 = require("crypto");
const n8n_workflow_1 = require("n8n-workflow");
const api_1 = require("./api");
const MEGABYTE = 1024 * 1024;
const EXTENSIONS = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'video/mp4': 'mp4',
    'video/quicktime': 'mov',
};
async function readMedia(itemIndex, parameter, value) {
    const media = [];
    for (const entry of entriesOf(value)) {
        if (/^https:\/\//i.test(entry)) {
            media.push({ url: entry, mimeType: mimeTypeOfAddress(entry) });
        }
        else if (/^\w+:\/\//.test(entry)) {
            throw new n8n_workflow_1.NodeOperationError(this.getNode(), `"${parameter}" needs addresses that start with https://`, {
                itemIndex,
                description: `Flatkey can't read ${entry}. Download the file with an HTTP Request node and enter the name of its output field instead.`,
            });
        }
        else {
            media.push(await uploadField.call(this, itemIndex, parameter, entry));
        }
    }
    return media;
}
function entriesOf(value) {
    const lines = Array.isArray(value)
        ? value.map(String)
        : String(value !== null && value !== void 0 ? value : '').split(/,(?=\s|https?:)|\n/);
    return lines
        .flatMap((line) => (line.includes('://') ? [line] : line.split(',')))
        .map((entry) => entry.trim())
        .filter((entry) => entry !== '');
}
async function uploadField(itemIndex, parameter, field) {
    var _a, _b;
    this.helpers.assertBinaryData(itemIndex, field);
    const file = await this.helpers.getBinaryDataBuffer(itemIndex, field);
    const mimeType = mimeTypeOfFile(file);
    if (mimeType === undefined || !(mimeType in EXTENSIONS)) {
        throw new n8n_workflow_1.NodeOperationError(this.getNode(), `The file in "${field}" has a type that Flatkey can't use`, {
            itemIndex,
            description: `"${parameter}" takes JPEG, PNG and WebP images, and MP4 and MOV videos.`,
        });
    }
    const isVideo = mimeType.startsWith('video/');
    const limit = isVideo ? 200 : 20;
    if (file.length > limit * MEGABYTE) {
        throw new n8n_workflow_1.NodeOperationError(this.getNode(), `The file in "${field}" is larger than ${limit} MB`, {
            itemIndex,
            description: `"${parameter}" takes images of up to 20 MB and videos of up to 200 MB.`,
        });
    }
    const boundary = `flatkey-${(0, crypto_1.randomUUID)()}`;
    const answer = await api_1.flatkeyRequest.call(this, itemIndex, `/v1/temp-media/${isVideo ? 'videos' : 'images'}`, {
        method: 'POST',
        headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
        body: Buffer.concat([
            Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="input.${EXTENSIONS[mimeType]}"\r\nContent-Type: ${mimeType}\r\n\r\n`),
            file,
            Buffer.from(`\r\n--${boundary}--\r\n`),
        ]),
    });
    const url = (_a = answer.data) === null || _a === void 0 ? void 0 : _a.signed_url;
    if (typeof url !== 'string') {
        throw new n8n_workflow_1.NodeOperationError(this.getNode(), `Flatkey did not take the file in "${field}"`, {
            itemIndex,
            description: (_b = (0, api_1.reasonOf)(answer)) !== null && _b !== void 0 ? _b : 'Try another file.',
        });
    }
    return { url, mimeType };
}
function mimeTypeOfFile(file) {
    const start = file.toString('latin1', 0, 12);
    if (start.startsWith('\xff\xd8\xff'))
        return 'image/jpeg';
    if (start.startsWith('\x89PNG'))
        return 'image/png';
    if (start.startsWith('RIFF') && start.endsWith('WEBP'))
        return 'image/webp';
    if (start.slice(4, 8) !== 'ftyp')
        return undefined;
    const brand = start.slice(8);
    if (/^(hei|hev|mif|msf|avi)/.test(brand))
        return 'image/heif';
    return brand.startsWith('qt') ? 'video/quicktime' : 'video/mp4';
}
function mimeTypeOfAddress(address) {
    const path = address.split(/[?#]/)[0].toLowerCase();
    const extension = path.slice(path.lastIndexOf('.') + 1).replace('jpeg', 'jpg');
    const known = Object.keys(EXTENSIONS).find((mimeType) => EXTENSIONS[mimeType] === extension);
    return known !== null && known !== void 0 ? known : 'image/png';
}
//# sourceMappingURL=media.js.map