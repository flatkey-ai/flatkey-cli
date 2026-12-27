import type { IExecuteFunctions, INodeExecutionData, INodeProperties } from 'n8n-workflow';
export declare const videoProperties: INodeProperties[];
export declare function generateVideos(this: IExecuteFunctions): Promise<INodeExecutionData[]>;
export declare function getVideo(this: IExecuteFunctions, itemIndex: number): Promise<INodeExecutionData>;
