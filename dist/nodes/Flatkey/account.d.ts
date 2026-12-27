import type { IExecuteFunctions, INodeExecutionData, INodeProperties } from 'n8n-workflow';
export declare const accountProperties: INodeProperties[];
export declare function getBalance(this: IExecuteFunctions, itemIndex: number): Promise<INodeExecutionData>;
