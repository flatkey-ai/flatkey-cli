const assert = require('node:assert/strict');
const { test } = require('node:test');

const { JPEG, MP4, ok, PNG, run } = require('./n8n');

const UPLOADED = 'https://storage.example.com/input?signature=1';

const service = ({ url }) =>
	url.includes('/temp-media/')
		? ok({ success: true, data: { signed_url: UPLOADED } })
		: ok({ data: [{ b64_json: PNG.toString('base64') }] });
const withReferences = (references) => ({
	resource: 'image',
	operation: 'generate',
	model: 'seedream-5-0',
	prompt: 'The shoe from image 1',
	options: { references },
});

test('a file from an earlier node is uploaded with the type its content has', async (t) => {
	const { requests } = await run(t, {
		parameters: withReferences('photo'),
		files: [{ photo: JPEG }],
		service,
	});
	const [upload, order] = requests;
	assert.equal(upload.url, 'https://router.flatkey.ai/v1/temp-media/images');
	const boundary = upload.headers['Content-Type'].split('boundary=')[1];
	const [start, end] = [`--${boundary}\r\n`, `\r\n--${boundary}--\r\n`];
	assert.ok(upload.body.subarray(0, start.length).equals(Buffer.from(start)));
	assert.ok(
		upload.body.subarray(-JPEG.length - end.length).equals(Buffer.concat([JPEG, Buffer.from(end)])),
	);
	assert.match(
		upload.body.toString('latin1'),
		/name="file"; filename="input\.jpg"\r\nContent-Type: image\/jpeg\r\n\r\n/,
	);
	assert.deepEqual(order.body.image, [UPLOADED]);
});

test('fields and addresses can stand in one list, also with commas inside an address', async (t) => {
	const address = 'https://example.com/w_800,h_600/shoe.png';
	const parameters = withReferences(`photo,logo, ${address},https://example.com/2.jpg`);
	const { requests } = await run(t, { parameters, files: [{ photo: JPEG, logo: PNG }], service });
	assert.deepEqual(requests.at(-1).body.image, [
		UPLOADED,
		UPLOADED,
		address,
		'https://example.com/2.jpg',
	]);
});

test('files that Flatkey cannot use are refused before the order', async (t) => {
	const heic = Buffer.from('00000018667479706865696300000000', 'hex');
	const large = Buffer.concat([PNG, Buffer.alloc(20 * 1024 * 1024)]);
	const cases = [
		['photo', { photo: heic }, /"photo" has a type that Flatkey can't use/],
		['photo', { photo: Buffer.from('%PDF-1.7') }, /"photo" has a type that Flatkey can't use/],
		['photo', { photo: large }, /"photo" is larger than 20 MB/],
		['photo', {}, /no file in "photo"/],
		['http://example.com/1.png', {}, /needs addresses that start with https/],
	];
	for (const [references, file, message] of cases) {
		await assert.rejects(
			run(t, { parameters: withReferences(references), files: [file], service }),
			(error) => {
				assert.match(error.message, message);
				assert.equal(error.requests.length, 0);
				return true;
			},
		);
	}
});

test('a refused upload shows the reason and nothing is ordered', async (t) => {
	const refused = () => ok({ success: false, message: 'The image is too small' });
	const parameters = withReferences('clip');
	await assert.rejects(
		run(t, { parameters, files: [{ clip: MP4 }], service: refused }),
		(error) => {
			assert.equal(error.message, 'Flatkey did not take the file in "clip"');
			assert.equal(error.description, 'The image is too small');
			assert.deepEqual(
				error.requests.map(({ url }) => url),
				['https://router.flatkey.ai/v1/temp-media/videos'],
			);
			return true;
		},
	);
});
