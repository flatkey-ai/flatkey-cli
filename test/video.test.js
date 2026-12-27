const assert = require('node:assert/strict');
const { test } = require('node:test');

const { MP4, ok, refusal, run } = require('./n8n');

const video = {
	resource: 'video',
	operation: 'generate',
	model: 'seedance-2.0-mini',
	prompt: 'A paper boat drifts away',
	startFrom: 'prompt',
	duration: 5,
	resolution: '720p',
};
const PHOTO = 'https://example.com/photo.jpg';
const CLIP = 'https://example.com/clip.mp4';

/** A service that makes videos. `looks[id]` holds what each look at a video answers, the last answer stays. */
function videoService(looks = {}, file = () => ok(MP4)) {
	let ordered = 0;
	return ({ method, url }) => {
		if (method === 'POST') return ok({ id: `task_${++ordered}`, status: 'queued' });
		if (url.endsWith('/content')) return file();
		const answers = looks[url.split('/').pop()] ?? [ok({ status: 'completed' })];
		return answers.length > 1 ? answers.shift() : answers[0];
	};
}
const bodyOf = async (t, parameters) =>
	(await run(t, { parameters: { ...video, ...parameters }, service: videoService() })).requests[0]
		.body;

test('a video is ordered, waited for and downloaded', async (t) => {
	const looks = {
		task_1: [ok({ status: 'queued' }), ok({ status: 'in_progress' }), ok({ status: 'completed' })],
	};
	const { items, requests } = await run(t, { parameters: video, service: videoService(looks) });
	assert.deepEqual(requests[0].body, {
		model: 'seedance-2.0-mini',
		duration: 5,
		resolution: '720p',
		content: [{ type: 'text', text: 'A paper boat drifts away' }],
		generate_audio: true,
	});
	assert.equal(requests.length, 5);
	assert.equal(
		requests[4].credential,
		undefined,
		'the download goes to a storage, so it carries no key',
	);
	assert.deepEqual(items[0].json, {
		id: 'task_1',
		status: 'completed',
		model: 'seedance-2.0-mini',
		duration: 5,
		resolution: '720p',
		url: 'https://router.flatkey.ai/v1/videos/task_1/content',
	});
	assert.deepEqual(items[0].binary.data, {
		data: MP4,
		fileName: 'task_1.mp4',
		mimeType: 'video/mp4',
	});
});

test('files get the role they have in the video', async (t) => {
	const rolesOf = ({ content }) => content.slice(1).map((part) => [part.role, part[part.type].url]);
	const frames = await bodyOf(t, {
		startFrom: 'firstAndLastFrame',
		firstFrame: PHOTO,
		lastFrame: PHOTO,
	});
	assert.deepEqual(rolesOf(frames), [
		['first_frame', PHOTO],
		['last_frame', PHOTO],
	]);
	const references = await bodyOf(t, { startFrom: 'references', references: `${PHOTO}, ${CLIP}` });
	assert.deepEqual(rolesOf(references), [
		['reference_image', PHOTO],
		['reference_video', CLIP],
	]);
});

test('each model gets the shape it accepts', async (t) => {
	const first = { startFrom: 'firstFrame', firstFrame: PHOTO };
	const ratioOf = async (parameters) => (await bodyOf(t, parameters)).ratio;
	assert.equal(await ratioOf({ options: { aspectRatio: '9:16' } }), '9:16');
	assert.equal(
		await ratioOf({ model: 'seedance-2.5', ...first, options: { aspectRatio: '9:16' } }),
		'adaptive',
	);
	assert.equal(await ratioOf({ model: 'MiniMax-H3', resolution: '768P' }), '16:9');
	assert.equal(await ratioOf({ model: 'MiniMax-H3', resolution: '768P', ...first }), undefined);
});

test('Kling gets only the fields it knows', async (t) => {
	const kling = {
		model: 'kling-4.0',
		startFrom: 'firstAndLastFrame',
		firstFrame: PHOTO,
		lastFrame: PHOTO,
	};
	assert.deepEqual(await bodyOf(t, kling), {
		model: 'kling-4.0',
		duration: 5,
		resolution: '720p',
		prompt: 'A paper boat drifts away',
		image: PHOTO,
		metadata: { image_tail: PHOTO },
	});
});

test('what a model does not take is refused before anything is ordered', async (t) => {
	const images = (count) =>
		Array.from({ length: count }, (_, n) => `https://example.com/${n}.png`).join(', ');
	const cases = [
		[{ duration: 3 }, /Seedance 2\.0 Mini does not make videos of 3 seconds/],
		[{ duration: 4.5 }, /does not make videos of 4\.5 seconds/],
		[{ resolution: '1080p' }, /does not make videos in 1080p/],
		[
			{ startFrom: 'references', references: images(10) },
			/at most 9 reference images and 3 reference videos/,
		],
		[{ startFrom: 'references', references: '' }, /"References" is empty/],
		[{ startFrom: 'firstFrame', firstFrame: CLIP }, /"First Frame" takes one image/],
		[
			{ model: 'kling-4.0', startFrom: 'references', references: PHOTO },
			/Kling 4\.0 does not take references/,
		],
		[
			{ model: 'kling-4.0', options: { aspectRatio: '9:16' } },
			/Kling does not let you choose the shape/,
		],
		[{ model: 'kling-4.0', options: { sound: false } }, /Kling has no switch for the sound/],
		[{ model: 'veo-3' }, /no video model "veo-3"/],
	];
	for (const [parameters, message] of cases) {
		await assert.rejects(
			run(t, { parameters: { ...video, ...parameters }, service: videoService() }),
			(error) => {
				assert.match(error.message, message);
				assert.equal(error.requests.length, 0);
				return true;
			},
		);
	}
});

test('all videos of a run are ordered before the first one is waited for', async (t) => {
	const { items, requests } = await run(t, {
		parameters: video,
		files: [{}, {}, {}],
		service: videoService(),
	});
	assert.deepEqual(
		requests.slice(0, 4).map(({ method = 'GET' }) => method),
		['POST', 'POST', 'POST', 'GET'],
	);
	assert.deepEqual(
		items.map(({ json, pairedItem }) => [json.id, pairedItem.item]),
		[
			['task_1', 0],
			['task_2', 1],
			['task_3', 2],
		],
	);
});

test('a look that fails for a moment does not end the wait', async (t) => {
	const looks = {
		task_1: [...Array.from({ length: 4 }, () => refusal(503, 'busy')), ok({ status: 'completed' })],
	};
	const { items } = await run(t, { parameters: video, service: videoService(looks) });
	assert.equal(items[0].json.status, 'completed');
});

test('a video that failed says why, and that it was refunded', async (t) => {
	const looks = {
		task_1: [ok({ status: 'failed', error: { message: 'The image shows a real face' } })],
	};
	await assert.rejects(run(t, { parameters: video, service: videoService(looks) }), {
		message: 'The image shows a real face',
		description:
			'Flatkey refunds a failed video automatically. Change the prompt or the files and run the node again. Video ID: task_1',
	});
});

test('a run that stops names every video it ordered and did not return', async (t) => {
	const failed = [ok({ status: 'failed' })];
	const cases = [
		[{ task_2: failed }, () => ok(MP4), 'The model could not make this video', 'task_1, task_3'],
		[
			{},
			() => refusal(410, 'expired'),
			'The video is finished, but not downloaded',
			'task_1, task_2, task_3',
		],
		[
			{ task_1: [refusal(401, 'Invalid token')] },
			() => ok(MP4),
			'Flatkey does not accept this API key',
			'task_1, task_2, task_3',
		],
		[
			{ task_1: [ok({ status: 'queued' })] },
			() => ok(MP4),
			'The video is not finished yet',
			'task_1, task_2, task_3',
		],
	];
	for (const [looks, file, message, ids] of cases) {
		const service = videoService(looks, file);
		await assert.rejects(run(t, { parameters: video, files: [{}, {}, {}], service }), (error) => {
			assert.equal(error.message, message);
			assert.ok(
				error.description.endsWith(`with the operation "Get". Video ID: ${ids}`),
				error.description,
			);
			return true;
		});
	}
});

test('with "continue" a failed item keeps the ID of its video', async (t) => {
	const looks = { task_1: [ok({ status: 'queued' })] };
	const { items } = await run(t, {
		parameters: video,
		files: [{}, {}],
		continueOnFail: true,
		service: videoService(looks),
	});
	assert.deepEqual(items[0].json, { error: 'The video is not finished yet', id: 'task_1' });
	assert.match(items[0].error.description, /Video ID: task_1$/);
	assert.equal(items[1].json.status, 'completed');
});

test('without waiting the ID comes back at once and "Get" fetches the video later', async (t) => {
	const looks = { task_1: [ok({ status: 'in_progress' }), ok({ status: 'completed' })] };
	const service = videoService(looks);
	const ordered = await run(t, { parameters: { ...video, options: { wait: false } }, service });
	assert.equal(ordered.requests.length, 1);
	assert.deepEqual(ordered.items[0].json, {
		id: 'task_1',
		status: 'queued',
		model: 'seedance-2.0-mini',
		duration: 5,
		resolution: '720p',
	});

	const get = { resource: 'video', operation: 'get', videoId: ' task_1 ' };
	const early = await run(t, { parameters: get, service });
	assert.deepEqual(early.items[0].json, { id: 'task_1', status: 'in_progress' });
	const late = await run(t, { parameters: get, service });
	assert.equal(late.items[0].json.url, 'https://router.flatkey.ai/v1/videos/task_1/content');
	assert.deepEqual(late.items[0].binary.data.data, MP4);
});
