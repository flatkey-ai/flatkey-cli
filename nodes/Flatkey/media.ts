import { randomUUID } from 'crypto';
import type { IDataObject, IExecuteFunctions } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { flatkeyRequest, reasonOf } from './api';

/** A file from an earlier node or from the web, at an address Flatkey can read. */
export interface Media {
	url: string;
	mimeType: string;
}

const MEGABYTE = 1024 * 1024;

const EXTENSIONS: Record<string, string> = {
	'image/jpeg': 'jpg',
	'image/png': 'png',
	'image/webp': 'webp',
	'video/mp4': 'mp4',
	'video/quicktime': 'mov',
};

/**
 * Reads a parameter such as "data, https://example.com/photo.jpg": names of input fields that hold
 * a file, and HTTPS addresses. Files are uploaded to Flatkey's temporary storage. Uploads are free.
 */
export async function readMedia(
	this: IExecuteFunctions,
	itemIndex: number,
	parameter: string,
	value: unknown,
): Promise<Media[]> {
	const media: Media[] = [];
	for (const entry of entriesOf(value)) {
		if (/^https:\/\//i.test(entry)) {
			media.push({ url: entry, mimeType: mimeTypeOfAddress(entry) });
		} else if (/^\w+:\/\//.test(entry)) {
			throw new NodeOperationError(
				this.getNode(),
				`"${parameter}" needs addresses that start with https://`,
				{
					itemIndex,
					description: `Flatkey can't read ${entry}. Download the file with an HTTP Request node and enter the name of its output field instead.`,
				},
			);
		} else {
			media.push(await uploadField.call(this, itemIndex, parameter, entry));
		}
	}
	return media;
}

/** Splits a list. A comma can be part of an address, so it ends one only before a space or the next address. */
function entriesOf(value: unknown): string[] {
	const lines = Array.isArray(value)
		? value.map(String)
		: String(value ?? '').split(/,(?=\s|https?:)|\n/);
	return lines
		.flatMap((line) => (line.includes('://') ? [line] : line.split(',')))
		.map((entry) => entry.trim())
		.filter((entry) => entry !== '');
}

async function uploadField(
	this: IExecuteFunctions,
	itemIndex: number,
	parameter: string,
	field: string,
): Promise<Media> {
	this.helpers.assertBinaryData(itemIndex, field);
	const file = await this.helpers.getBinaryDataBuffer(itemIndex, field);
	const mimeType = mimeTypeOfFile(file);
	if (mimeType === undefined || !(mimeType in EXTENSIONS)) {
		throw new NodeOperationError(
			this.getNode(),
			`The file in "${field}" has a type that Flatkey can't use`,
			{
				itemIndex,
				description: `"${parameter}" takes JPEG, PNG and WebP images, and MP4 and MOV videos.`,
			},
		);
	}
	const isVideo = mimeType.startsWith('video/');
	const limit = isVideo ? 200 : 20;
	if (file.length > limit * MEGABYTE) {
		throw new NodeOperationError(
			this.getNode(),
			`The file in "${field}" is larger than ${limit} MB`,
			{
				itemIndex,
				description: `"${parameter}" takes images of up to 20 MB and videos of up to 200 MB.`,
			},
		);
	}

	const boundary = `flatkey-${randomUUID()}`;
	const answer = await flatkeyRequest.call(
		this,
		itemIndex,
		`/v1/temp-media/${isVideo ? 'videos' : 'images'}`,
		{
			method: 'POST',
			headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
			body: Buffer.concat([
				Buffer.from(
					`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="input.${EXTENSIONS[mimeType]}"\r\nContent-Type: ${mimeType}\r\n\r\n`,
				),
				file,
				Buffer.from(`\r\n--${boundary}--\r\n`),
			]),
		},
	);
	// A file that is refused is answered with status 200 and a message.
	const url = (answer.data as IDataObject | undefined)?.signed_url;
	if (typeof url !== 'string') {
		throw new NodeOperationError(this.getNode(), `Flatkey did not take the file in "${field}"`, {
			itemIndex,
			description: reasonOf(answer) ?? 'Try another file.',
		});
	}
	return { url, mimeType };
}

/** The type of a file by its first bytes. The type an earlier node gives can be wrong. */
export function mimeTypeOfFile(file: Buffer): string | undefined {
	const start = file.toString('latin1', 0, 12);
	if (start.startsWith('\xff\xd8\xff')) return 'image/jpeg';
	if (start.startsWith('\x89PNG')) return 'image/png';
	if (start.startsWith('RIFF') && start.endsWith('WEBP')) return 'image/webp';
	if (start.slice(4, 8) !== 'ftyp') return undefined;
	const brand = start.slice(8);
	// HEIC and AVIF photos use the same container as MP4.
	if (/^(hei|hev|mif|msf|avi)/.test(brand)) return 'image/heif';
	return brand.startsWith('qt') ? 'video/quicktime' : 'video/mp4';
}

function mimeTypeOfAddress(address: string): string {
	const path = address.split(/[?#]/)[0].toLowerCase();
	const extension = path.slice(path.lastIndexOf('.') + 1).replace('jpeg', 'jpg');
	const known = Object.keys(EXTENSIONS).find((mimeType) => EXTENSIONS[mimeType] === extension);
	return known ?? 'image/png';
}
