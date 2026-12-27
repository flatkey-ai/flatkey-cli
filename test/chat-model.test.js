const assert = require('node:assert/strict');
const Module = require('node:module');
const { test } = require('node:test');

const { LmChatFlatkey } = require('../dist/nodes/LmChatFlatkey/LmChatFlatkey.node.js');

const node = new LmChatFlatkey();

/** Runs the node with `sdk` in place of the package that n8n brings along. */
async function supply(t, { model, options = {}, sdk }) {
	const load = Module._load;
	t.mock.method(Module, '_load', (name, ...rest) =>
		name === '@n8n/ai-node-sdk' ? sdk() : load(name, ...rest),
	);
	const n8n = {
		getNode: () => ({ name: 'Flatkey Chat Model', type: 'lmChatFlatkey', typeVersion: 1 }),
		getCredentials: async () => ({ apiKey: 'sk-example' }),
		getNodeParameter: (name) => ({ model, options })[name],
	};
	try {
		return await node.supplyData.call(n8n, 0);
	} finally {
		t.mock.restoreAll();
	}
}
const settingsOf = async (t, parameters) =>
	await supply(t, { ...parameters, sdk: () => ({ supplyModel: (context, settings) => settings }) });

test('the chat model talks to Flatkey with the key of the credential', async (t) => {
	const settings = await settingsOf(t, {
		model: 'glm-5.4',
		options: { temperature: 0.2, responseFormat: 'json_object' },
	});
	assert.deepEqual(settings, {
		type: 'openai',
		baseUrl: 'https://router.flatkey.ai/v1',
		apiKey: 'sk-example',
		defaultHeaders: { 'x-flatkey-client': 'n8n' },
		model: 'glm-5.4',
		maxRetries: 2,
		timeout: 360_000,
		temperature: 0.2,
		additionalParams: { response_format: { type: 'json_object' } },
	});
});

test('DeepSeek does not think unless asked, because n8n does not send its thoughts back', async (t) => {
	const model = 'deepseek-v4-1-flash-1214';
	assert.deepEqual((await settingsOf(t, { model })).additionalParams, {
		thinking: { type: 'disabled' },
	});
	assert.deepEqual(
		(await settingsOf(t, { model, options: { thinking: true } })).additionalParams,
		{},
	);
});

test('on n8n 1 the node says what to use instead', async (t) => {
	const sdk = () => {
		throw new Error("Cannot find module '@n8n/ai-node-sdk'");
	};
	await assert.rejects(supply(t, { model: 'glm-5.4', sdk }), {
		message: 'This node needs n8n 2 or later',
		description: /OpenAI Chat Model.*https:\/\/router\.flatkey\.ai\/v1/,
	});
});

test('the list shows chat models only, sorted and filtered', async () => {
	const models = [
		{ id: 'qwen4-max', type: 'text' },
		{ id: 'seedream-5-0', type: 'image' },
		{ id: 'deepseek-v4-1-flash-1214', type: 'text' },
		{ id: 'grok-4.20-multi-agent', type: 'text' },
		{ id: 'typesafe/jev-1.13', type: 'text' },
		{ id: 'MiniMax-M4', type: 'text' },
	];
	const search = async (filter) => {
		const n8n = { helpers: { httpRequestWithAuthentication: async () => ({ data: models }) } };
		const { results } = await node.methods.listSearch.searchModels.call(n8n, filter);
		return results.map(({ value }) => value);
	};
	assert.deepEqual(await search(), ['deepseek-v4-1-flash-1214', 'MiniMax-M4', 'qwen4-max']);
	assert.deepEqual(await search('MAX'), ['MiniMax-M4', 'qwen4-max']);
});
