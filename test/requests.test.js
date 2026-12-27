const assert = require('node:assert/strict');
const { test } = require('node:test');

const { ok, PNG, refusal, run } = require('./n8n');

const balance = { resource: 'account', operation: 'getBalance' };
const image = {
	resource: 'image',
	operation: 'generate',
	model: 'seedream-5-0',
	prompt: 'A red sneaker',
};
const picture = ok({ data: [{ b64_json: PNG.toString('base64') }] });

const lostConnection = () => {
	throw new Error('socket hang up');
};

test('a request goes out with the credential and says that it comes from n8n', async (t) => {
	const { items, requests } = await run(t, {
		parameters: balance,
		service: () => ok({ remaining: 34.18, used: 185.13 }),
	});
	assert.deepEqual(items, [{ json: { remaining: 34.18, used: 185.13 }, pairedItem: { item: 0 } }]);
	assert.equal(requests[0].credential, 'flatkeyApi');
	assert.equal(requests[0].url, 'https://router.flatkey.ai/v1/credits');
	assert.equal(requests[0].headers['x-flatkey-client'], 'n8n');
});

test('a free request is sent again when the service or the connection has a bad moment', async (t) => {
	const answers = [() => refusal(503, 'try again'), lostConnection, () => ok({ remaining: 1 })];
	const { items, requests } = await run(t, {
		parameters: balance,
		service: (request, n) => answers[n - 1](),
	});
	assert.equal(requests.length, 3);
	assert.equal(items[0].json.remaining, 1);
});

test('an order is sent again only after "too many requests"', async (t) => {
	const { requests } = await run(t, {
		parameters: image,
		service: (request, n) => (n === 1 ? refusal(429, 'slow down') : picture),
	});
	assert.equal(requests.length, 2);

	for (const service of [
		lostConnection,
		() => refusal(500, 'broken'),
		() => refusal(503, 'down'),
	]) {
		await assert.rejects(run(t, { parameters: image, service }), (error) => {
			assert.equal(error.requests.length, 1);
			return true;
		});
	}
});

test('after an order without a clear answer people are sent to their finished files first', async (t) => {
	const gateway = () => ({ statusCode: 524, body: '<html>A timeout occurred</html>' });
	for (const service of [lostConnection, gateway]) {
		await assert.rejects(run(t, { parameters: image, service }), {
			description: /may have been accepted.*console\.flatkey\.ai\/usage-logs\/task before/,
		});
	}
	await assert.rejects(
		run(t, { parameters: image, service: () => refusal(503, 'The model is not available') }),
		{ description: /^Run the node again in a few minutes.*The model is not available$/ },
	);
});

test('a refusal says what to do next', async (t) => {
	const cases = [
		[401, 'Invalid token', 'Flatkey does not accept this API key', /console\.flatkey\.ai\/keys/],
		[403, 'This token has insufficient quota', 'The balance is too low for this request', /wallet/],
		[402, 'Payment required', 'The balance is too low for this request', /wallet/],
		[403, 'No access', 'This API key may not use seedream-5-0', /settings of the key/],
		[400, 'The prompt is too long', 'The prompt is too long', /Check the values/],
	];
	for (const [status, said, message, description] of cases) {
		await assert.rejects(run(t, { parameters: image, service: () => refusal(status, said) }), {
			name: 'NodeApiError',
			httpCode: String(status),
			message,
			description,
		});
	}
});

test('nothing is sent again after the run was stopped', async (t) => {
	await assert.rejects(
		run(t, { parameters: image, service: () => refusal(429, 'slow down'), cancelled: () => true }),
		(error) => {
			assert.equal(error.requests.length, 1);
			return true;
		},
	);
});

test('with "continue" a failed item does not stop the others', async (t) => {
	const { items } = await run(t, {
		parameters: image,
		files: [{}, {}],
		continueOnFail: true,
		service: (request, n) => (n === 1 ? refusal(400, 'The prompt is too long') : picture),
	});
	assert.deepEqual(items[0].json, { error: 'The prompt is too long' });
	assert.deepEqual(items[0].pairedItem, { item: 0 });
	assert.equal(items[1].binary.data.mimeType, 'image/png');
	assert.deepEqual(items[1].pairedItem, { item: 1 });
});
