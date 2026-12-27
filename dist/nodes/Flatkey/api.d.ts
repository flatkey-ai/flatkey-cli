import type { IBinaryData, IDataObject, IExecuteFunctions, IHttpRequestMethods } from 'n8n-workflow';
import { NodeApiError, NodeOperationError } from 'n8n-workflow';
export declare const BASE_URL = "https://router.flatkey.ai";
export declare const CLIENT_HEADERS: {
    'x-flatkey-client': string;
};
export interface FlatkeyRequest {
    method?: IHttpRequestMethods;
    body?: IDataObject | Buffer;
    headers?: IDataObject;
    order?: string;
}
export declare function flatkeyRequest(this: IExecuteFunctions, itemIndex: number, path: string, { order, headers, ...request }?: FlatkeyRequest): Promise<IDataObject>;
export declare function downloadVideo(this: IExecuteFunctions, itemIndex: number, id: string): Promise<IBinaryData>;
export declare function videoUrl(id: string): string;
export declare function asNodeError(context: IExecuteFunctions, error: unknown, itemIndex: number): NodeApiError | NodeOperationError;
export declare function isTemporary(statusCode: number): boolean;
export declare function isCancelled(context: IExecuteFunctions): boolean;
export declare function reasonOf(body: unknown): string | undefined;
