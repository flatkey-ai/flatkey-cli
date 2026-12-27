// A small stand-in for n8n: runs the built node on the given items and keeps every request it sends.
const { setImmediate: nextTurn } = require('node:timers/promises');

const { Flatkey } = require('../dist/nodes/Flatkey/Flatkey.node.js');

const JPEG = Buffer.from('ffd8ffe000104a46494600010100', 'hex');
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const MP4 = Buffer.from('000000206674797069736f6d00000200', 'hex');

const ok = (body) => ({ statusCode: 200, body });
const refusal = (statusCode, message) => ({ statusCode, body: { error: { message } } });

/** Runs `work` on a clock of its own, on which every pause is over at once. */
async function withoutWaiting(t, work) {
	t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
	let running = true;
	const result = work().finally(() => {
		running = false;
		t.mock.timers.reset();
	});
	result.catch(() => {});
	while (running) {
		t.mock.timers.runAll();
		await nextTurn();
	}
	return await result;
}

/**
 * `service` answers the requests. `parameters` can be a function of the item's index.
 * Resolves to { items, requests }. A run that fails throws an error that carries `requests`.
 */
async function run(t, { parameters, service, files = [{}], continueOnFail = false, cancelled }) {
	const requests = [];
	const send = async (options) => {
		requests.push(options);
		return await service(options, requests.length);
	};
	const valuesOf = (item) => (typeof parameters === 'function' ? parameters(item) : parameters);
	const n8n = {
		getNode: () => ({ id: '1', name: 'Flatkey', type: 'flatkey', typeVersion: 1, parameters: {} }),
		getInputData: () => files.map(() => ({ json: {} })),
		getNodeParameter: (name, item, fallback) => valuesOf(item)[name] ?? fallback,
		continueOnFail: () => continueOnFail,
		getExecutionCancelSignal: () => ({ aborted: cancelled?.() ?? false }),
		helpers: {
			httpRequest: send,
			httpRequestWithAuthentication: async (credential, options) =>
				await send({ credential, ...options }),
			assertBinaryData: (item, field) => {
				if (!files[item][field]) throw new Error(`no file in "${field}"`);
			},
			getBinaryDataBuffer: async (item, field) => files[item][field],
			prepareBinaryData: async (data, fileName, mimeType) => ({ data, fileName, mimeType }),
		},
	};
	try {
		const [items] = await withoutWaiting(t, async () => await new Flatkey().execute.call(n8n));
		return { items, requests };
	} catch (error) {
		throw Object.assign(error, { requests });
	}
}

module.exports = { JPEG, MP4, PNG, ok, refusal, run };
