import type { IExecuteFunctions, INodeExecutionData, INodeProperties } from 'n8n-workflow';
export declare const imageProperties: INodeProperties[];
export declare function generateImage(this: IExecuteFunctions, itemIndex: number): Promise<INodeExecutionData>;
export declare function listOf(values: string[]): string;
