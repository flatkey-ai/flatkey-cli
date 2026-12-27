"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CLIENT_HEADERS = exports.BASE_URL = void 0;
exports.flatkeyRequest = flatkeyRequest;
exports.downloadVideo = downloadVideo;
exports.videoUrl = videoUrl;
exports.asNodeError = asNodeError;
exports.isTemporary = isTemporary;
exports.isCancelled = isCancelled;
exports.reasonOf = reasonOf;
const n8n_workflow_1 = require("n8n-workflow");
exports.BASE_URL = 'https://router.flatkey.ai';
exports.CLIENT_HEADERS = { 'x-flatkey-client': 'n8n' };
const CONSOLE_URL = 'https://console.flatkey.ai';
const CHECK_FIRST = `The order may have been accepted all the same. Look for the result at ${CONSOLE_URL}/usage-logs/task before you run the node again.`;
const RETRY_AFTER_MS = [2000, 5000, 10000];
const REQUEST_TIMEOUT_MS = 2 * 60000;
const ORDER_TIMEOUT_MS = 10 * 60000;
async function flatkeyRequest(itemIndex, path, { order, headers, ...request } = {}) {
    const options = {
        ...request,
        url: `${exports.BASE_URL}${path}`,
        headers: { ...exports.CLIENT_HEADERS, ...headers },
        json: true,
        timeout: order ? ORDER_TIMEOUT_MS : REQUEST_TIMEOUT_MS,
        returnFullResponse: true,
        ignoreHttpStatusErrors: true,
    };
    const body = await send.call(this, itemIndex, async () => await this.helpers.httpRequestWithAuthentication.call(this, 'flatkeyApi', options), order);
    return jsonOf(body);
}
async function downloadVideo(itemIndex, id) {
    const options = {
        url: videoUrl(id),
        encoding: 'arraybuffer',
        timeout: ORDER_TIMEOUT_MS,
        returnFullResponse: true,
        ignoreHttpStatusErrors: true,
    };
    const file = await send.call(this, itemIndex, async () => await this.helpers.httpRequest(options));
    return await this.helpers.prepareBinaryData(Buffer.from(file), `${id}.mp4`, 'video/mp4');
}
function videoUrl(id) {
    return `${exports.BASE_URL}/v1/videos/${encodeURIComponent(id)}/content`;
}
async function send(itemIndex, request, order) {
    for (let attempt = 0;; attempt++) {
        const pause = isCancelled(this) ? undefined : RETRY_AFTER_MS[attempt];
        let response;
        try {
            response = await request();
        }
        catch (error) {
            if (order || pause === undefined) {
                throw new n8n_workflow_1.NodeApiError(this.getNode(), error, {
                    itemIndex,
                    message: 'No answer from Flatkey',
                    description: order
                        ? CHECK_FIRST
                        : 'Check the internet connection of n8n and run the node again.',
                });
            }
            await (0, n8n_workflow_1.sleep)(pause);
            continue;
        }
        const { statusCode, body } = response;
        if (statusCode < 400)
            return body;
        if (pause !== undefined && (order ? statusCode === 429 : isTemporary(statusCode))) {
            await (0, n8n_workflow_1.sleep)(pause);
            continue;
        }
        const reason = reasonOf(body);
        throw new n8n_workflow_1.NodeApiError(this.getNode(), { message: reason !== null && reason !== void 0 ? reason : '', statusCode }, { itemIndex, httpCode: String(statusCode), ...explain(statusCode, reason, order) });
    }
}
function asNodeError(context, error, itemIndex) {
    if (error instanceof n8n_workflow_1.NodeApiError)
        return error;
    return new n8n_workflow_1.NodeOperationError(context.getNode(), error, { itemIndex });
}
function isTemporary(statusCode) {
    return statusCode === 408 || statusCode === 429 || statusCode >= 500;
}
function isCancelled(context) {
    var _a;
    return ((_a = context.getExecutionCancelSignal()) === null || _a === void 0 ? void 0 : _a.aborted) === true;
}
function reasonOf(body) {
    var _a, _b;
    const { error, message } = jsonOf(body);
    const reason = (_b = (_a = error === null || error === void 0 ? void 0 : error.message) !== null && _a !== void 0 ? _a : error) !== null && _b !== void 0 ? _b : message;
    return typeof reason === 'string' && reason.trim() ? reason.trim() : undefined;
}
function jsonOf(body) {
    const text = Buffer.isBuffer(body) ? body.toString() : body;
    if (typeof text !== 'string')
        return (text !== null && text !== void 0 ? text : {});
    return (0, n8n_workflow_1.jsonParse)(text, { fallbackValue: {} });
}
function explain(statusCode, reason, order) {
    const said = reason ? ` Flatkey says: ${reason}` : '';
    if (statusCode === 401) {
        return {
            message: 'Flatkey does not accept this API key',
            description: `Check the key in the credential. Your keys are at ${CONSOLE_URL}/keys.${said}`,
        };
    }
    if (statusCode === 402 || (statusCode === 403 && /quota|balance/i.test(reason !== null && reason !== void 0 ? reason : ''))) {
        return {
            message: 'The balance is too low for this request',
            description: `Add balance at ${CONSOLE_URL}/wallet, or raise the quota of the key at ${CONSOLE_URL}/keys.${said}`,
        };
    }
    if (statusCode === 403 && order) {
        return {
            message: `This API key may not use ${order}`,
            description: `Allow the model in the settings of the key at ${CONSOLE_URL}/keys, or choose another model.${said}`,
        };
    }
    if (reason === 'task_not_exist') {
        return {
            message: 'Flatkey has no video with this ID',
            description: 'Check the ID. A video can only be read with a key of the account that ordered it.',
        };
    }
    if (statusCode === 410) {
        return {
            message: 'Flatkey no longer has this video',
            description: 'Flatkey keeps finished videos for 30 days. Generate the video again.',
        };
    }
    if (statusCode === 429) {
        return {
            message: 'Too many requests at once',
            description: `Wait a minute and run the node again, or send fewer items at a time.${said}`,
        };
    }
    if (statusCode >= 500) {
        const next = order
            ? reason
                ? 'Run the node again in a few minutes, or choose another model.'
                : CHECK_FIRST
            : 'Run the node again in a few minutes.';
        return { message: 'Flatkey could not complete the request', description: `${next}${said}` };
    }
    return {
        message: reason !== null && reason !== void 0 ? reason : `Flatkey refused the request with status ${statusCode}`,
        description: 'Check the values in the node and run it again.',
    };
}
//# sourceMappingURL=api.js.map