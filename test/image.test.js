const assert = require('node:assert/strict');
const { test } = require('node:test');

const { JPEG, ok, PNG, run } = require('./n8n');

const seedream = {
	resource: 'image',
	operation: 'generate',
	model: 'seedream-5-0',
	prompt: 'A red sneaker',
};
const gemini = { ...seedream, model: 'gemini-3.1-flash-image' };

const answerSeedream = ({ body }) =>
	ok({
		data: [
			{
				[body.response_format]:
					body.response_format === 'url' ? 'https://example.com/1.png' : PNG.toString('base64'),
			},
		],
	});
const answerGemini = () =>
	ok({
		candidates: [
			{
				content: {
					parts: [{ text: 'Here it is' }, { inlineData: { data: JPEG.toString('base64') } }],
				},
			},
		],
	});

const orderOf = async (t, parameters, service = answerSeedream) => {
	const { items, requests } = await run(t, { parameters, service });
	assert.equal(requests.length, 1);
	return { item: items[0], url: requests[0].url, body: requests[0].body };
};
const refuses = async (t, parameters, message) =>
	await assert.rejects(run(t, { parameters, service: answerSeedream }), (error) => {
		assert.match(error.message, message);
		assert.equal(error.requests.length, 0);
		return true;
	});

test('Seedream makes an image without a mark and returns it as a file', async (t) => {
	const { item, url, body } = await orderOf(t, seedream);
	assert.equal(url, 'https://router.flatkey.ai/v1/images/generations');
	assert.deepEqual(body, {
		model: 'seedream-5-0',
		prompt: 'A red sneaker',
		size: '2K',
		response_format: 'b64_json',
		watermark: false,
	});
	assert.deepEqual(item.json, { model: 'seedream-5-0', resolution: '2K', mimeType: 'image/png' });
	assert.deepEqual(item.binary.data, { data: PNG, fileName: 'image.png', mimeType: 'image/png' });
});

test('every size of every Seedream model is one the model makes', async (t) => {
	const models = {
		'seedream-4-5': { resolutions: ['2K', '4K'], pixels: [3_686_400, 16_777_216] },
		'seedream-5-0': { resolutions: ['2K', '3K', '4K'], pixels: [3_686_400, 16_777_216] },
		'seedream-5-0-pro': { resolutions: ['1K', '1.5K', '2K'], pixels: [921_600, 4_624_220] },
	};
	const ratios = ['1:1', '16:9', '2:3', '21:9', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16'];
	for (const [model, { resolutions, pixels }] of Object.entries(models)) {
		for (const resolution of resolutions) {
			for (const aspectRatio of ratios) {
				const options = { resolution, aspectRatio };
				const { body } = await orderOf(t, { ...seedream, model, options });
				const [width, height] = body.size.split('x').map(Number);
				const [across, down] = aspectRatio.split(':').map(Number);
				const what = `${model} ${resolution} ${aspectRatio}: ${body.size}`;
				assert.ok(width * height >= pixels[0] && width * height <= pixels[1], what);
				assert.ok(Math.abs(width / height / (across / down) - 1) < 0.02, what);
			}
		}
	}
});

test('Seedream takes a file format and returns a link when asked', async (t) => {
	const options = { fileFormat: 'jpeg', returnLink: true };
	const { item, body } = await orderOf(t, { ...seedream, options });
	assert.equal(body.output_format, 'jpeg');
	assert.equal(item.json.url, 'https://example.com/1.png');
	assert.equal(item.binary, undefined);
});

test('Gemini gets its own request and the file type comes from the file', async (t) => {
	const options = {
		aspectRatio: '4:5',
		references: 'https://example.com/shoe.webp',
		outputField: 'ad',
	};
	const { item, url, body } = await orderOf(t, { ...gemini, options }, answerGemini);
	assert.equal(
		url,
		'https://router.flatkey.ai/v1beta/models/gemini-3.1-flash-image:generateContent',
	);
	assert.deepEqual(body.contents[0].parts, [
		{ text: 'A red sneaker' },
		{ fileData: { mimeType: 'image/webp', fileUri: 'https://example.com/shoe.webp' } },
	]);
	assert.deepEqual(body.generationConfig.imageConfig, { imageSize: '1K', aspectRatio: '4:5' });
	assert.equal(item.json.mimeType, 'image/jpeg');
	assert.equal(item.binary.ad.fileName, 'image.jpeg');
});

test('when Gemini answers with words only, people see the words', async (t) => {
	const service = () =>
		ok({ candidates: [{ content: { parts: [{ text: 'I cannot draw this.' }] } }] });
	await assert.rejects(run(t, { parameters: gemini, service }), {
		message: 'The model returned no image',
		description: 'The model says: I cannot draw this.',
	});
});

test('what a model does not take is refused before anything is ordered', async (t) => {
	const many = Array.from({ length: 11 }, (_, n) => `https://example.com/${n}.png`).join(', ');
	const cases = [
		[{ ...seedream, options: { resolution: '1K' } }, /Seedream 5\.0 does not make images in 1K/],
		[{ ...gemini, options: { resolution: '3K' } }, /does not make images in 3K/],
		[{ ...gemini, options: { fileFormat: 'png' } }, /does not let you choose the file format/],
		[{ ...gemini, options: { returnLink: true } }, /returns files only/],
		[
			{ ...seedream, model: 'seedream-5-0-pro', options: { references: many } },
			/at most 10 reference/,
		],
		[{ ...seedream, options: { references: 'https://example.com/clip.mp4' } }, /take images only/],
		[{ ...seedream, model: 'dall-e-3' }, /no image model "dall-e-3"/],
	];
	for (const [parameters, message] of cases) await refuses(t, parameters, message);
});
