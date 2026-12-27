import type { IExecuteFunctions, INodeExecutionData, INodeProperties } from 'n8n-workflow';

import { flatkeyRequest } from './api';

export const accountProperties: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['account'] } },
		options: [
			{
				name: 'Get Balance',
				value: 'getBalance',
				description: 'Get the balance that is left and what was used so far',
				action: 'Get the balance of an account',
			},
		],
		default: 'getBalance',
	},
];

export async function getBalance(
	this: IExecuteFunctions,
	itemIndex: number,
): Promise<INodeExecutionData> {
	return { json: await flatkeyRequest.call(this, itemIndex, '/v1/credits') };
}
