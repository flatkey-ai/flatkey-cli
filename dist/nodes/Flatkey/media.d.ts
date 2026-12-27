import type { IExecuteFunctions } from 'n8n-workflow';
export interface Media {
    url: string;
    mimeType: string;
}
export declare function readMedia(this: IExecuteFunctions, itemIndex: number, parameter: string, value: unknown): Promise<Media[]>;
export declare function mimeTypeOfFile(file: Buffer): string | undefined;
