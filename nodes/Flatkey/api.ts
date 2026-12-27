import type {
	IBinaryData,
	IDataObject,
	IExecuteFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	IN8nHttpFullResponse,
	JsonObject,
} from 'n8n-workflow';
import { jsonParse, NodeApiError, NodeOperationError, sleep } from 'n8n-workflow';

export const BASE_URL = 'https://router.flatkey.ai';

/** Tells Flatkey that a request comes from n8n. */
export const CLIENT_HEADERS = { 'x-flatkey-client': 'n8n' };

const CONSOLE_URL = 'https://console.flatkey.ai';

/** The console keeps every finished image and video for 30 days. */
const CHECK_FIRST = `The order may have been accepted all the same. Look for the result at ${CONSOLE_URL}/usage-logs/task before you run the node again.`;

/** Pauses before the same request is sent again. */
const RETRY_AFTER_MS = [2_000, 5_000, 10_000];

const REQUEST_TIMEOUT_MS = 2 * 60_000;
/** Large images and long videos can take several minutes. */
const ORDER_TIMEOUT_MS = 10 * 60_000;

export interface FlatkeyRequest {
	method?: IHttpRequestMethods;
	body?: IDataObject | Buffer;
	headers?: IDataObject;
	/** The model this request orders something from. Set it for every request that costs money. */
	order?: string;
}

/** Sends a request with the Flatkey credential and returns the JSON answer. */
export async function flatkeyRequest(
	this: IExecuteFunctions,
	itemIndex: number,
	path: string,
	{ order, headers, ...request }: FlatkeyRequest = {},
): Promise<IDataObject> {
	const options: IHttpRequestOptions = {
		...request,
		url: `${BASE_URL}${path}`,
		headers: { ...CLIENT_HEADERS, ...headers },
		json: true,
		timeout: order ? ORDER_TIMEOUT_MS : REQUEST_TIMEOUT_MS,
		returnFullResponse: true,
		ignoreHttpStatusErrors: true,
	};
	const body = await send.call(
		this,
		itemIndex,
		async () => await this.helpers.httpRequestWithAuthentication.call(this, 'flatkeyApi', options),
		order,
	);
	return jsonOf(body);
}

/** Downloads a finished video. Its address needs no key and forwards to the storage. */
export async function downloadVideo(
	this: IExecuteFunctions,
	itemIndex: number,
	id: string,
): Promise<IBinaryData> {
	const options: IHttpRequestOptions = {
		url: videoUrl(id),
		encoding: 'arraybuffer',
		timeout: ORDER_TIMEOUT_MS,
		returnFullResponse: true,
		ignoreHttpStatusErrors: true,
	};
	const file = await send.call(
		this,
		itemIndex,
		async () => await this.helpers.httpRequest(options),
	);
	return await this.helpers.prepareBinaryData(
		Buffer.from(file as Buffer),
		`${id}.mp4`,
		'video/mp4',
	);
}

export function videoUrl(id: string): string {
	return `${BASE_URL}/v1/videos/${encodeURIComponent(id)}/content`;
}

/**
 * Reading, uploading and downloading are free, so those requests are repeated when the connection
 * or the service has a bad moment. An order is repeated only after a 429, the one answer that
 * proves it was not accepted. After any other answer a second order could be charged as well.
 */
async function send(
	this: IExecuteFunctions,
	itemIndex: number,
	request: () => Promise<IN8nHttpFullResponse>,
	order?: string,
): Promise<unknown> {
	for (let attempt = 0; ; attempt++) {
		const pause = isCancelled(this) ? undefined : RETRY_AFTER_MS[attempt];
		let response: IN8nHttpFullResponse;
		try {
			response = await request();
		} catch (error) {
			if (order || pause === undefined) {
				throw new NodeApiError(this.getNode(), error as JsonObject, {
					itemIndex,
					message: 'No answer from Flatkey',
					description: order
						? CHECK_FIRST
						: 'Check the internet connection of n8n and run the node again.',
				});
			}
			await sleep(pause);
			continue;
		}

		const { statusCode, body } = response;
		if (statusCode < 400) return body;
		if (pause !== undefined && (order ? statusCode === 429 : isTemporary(statusCode))) {
			await sleep(pause);
			continue;
		}
		const reason = reasonOf(body);
		throw new NodeApiError(
			this.getNode(),
			{ message: reason ?? '', statusCode },
			{ itemIndex, httpCode: String(statusCode), ...explain(statusCode, reason, order) },
		);
	}
}

/** What a failed item reports. An answer of Flatkey keeps its status, everything else gets the item it belongs to. */
export function asNodeError(
	context: IExecuteFunctions,
	error: unknown,
	itemIndex: number,
): NodeApiError | NodeOperationError {
	if (error instanceof NodeApiError) return error;
	return new NodeOperationError(context.getNode(), error as Error, { itemIndex });
}

/** Whether the same request can be answered a moment later. */
export function isTemporary(statusCode: number): boolean {
	return statusCode === 408 || statusCode === 429 || statusCode >= 500;
}

export function isCancelled(context: IExecuteFunctions): boolean {
	return context.getExecutionCancelSignal()?.aborted === true;
}

/** The reason Flatkey gives in an answer. The shape of the answer depends on what refused the request. */
export function reasonOf(body: unknown): string | undefined {
	const { error, message } = jsonOf(body);
	const reason = (error as IDataObject | undefined)?.message ?? error ?? message;
	return typeof reason === 'string' && reason.trim() ? reason.trim() : undefined;
}

function jsonOf(body: unknown): IDataObject {
	const text = Buffer.isBuffer(body) ? body.toString() : body;
	if (typeof text !== 'string') return (text ?? {}) as IDataObject;
	return jsonParse<IDataObject>(text, { fallbackValue: {} });
}

function explain(
	statusCode: number,
	reason: string | undefined,
	order: string | undefined,
): { message: string; description: string } {
	const said = reason ? ` Flatkey says: ${reason}` : '';
	if (statusCode === 401) {
		return {
			message: 'Flatkey does not accept this API key',
			description: `Check the key in the credential. Your keys are at ${CONSOLE_URL}/keys.${said}`,
		};
	}
	if (statusCode === 402 || (statusCode === 403 && /quota|balance/i.test(reason ?? ''))) {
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
			description:
				'Check the ID. A video can only be read with a key of the account that ordered it.',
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
		// Without a reason the answer comes from a gateway on the way, which knows nothing about the order.
		const next = order
			? reason
				? 'Run the node again in a few minutes, or choose another model.'
				: CHECK_FIRST
			: 'Run the node again in a few minutes.';
		return { message: 'Flatkey could not complete the request', description: `${next}${said}` };
	}
	return {
		message: reason ?? `Flatkey refused the request with status ${statusCode}`,
		description: 'Check the values in the node and run it again.',
	};
}
