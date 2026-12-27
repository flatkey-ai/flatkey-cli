import type {
	IAuthenticateGeneric,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
	Icon,
} from 'n8n-workflow';

export class FlatkeyApi implements ICredentialType {
	name = 'flatkeyApi';

	displayName = 'Flatkey API';

	icon: Icon = { light: 'file:../icons/flatkey.svg', dark: 'file:../icons/flatkey.dark.svg' };

	documentationUrl = 'https://docs.flatkey.ai/guides/n8n';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			hint: 'No key yet? <a href="https://console.flatkey.ai/sign-up?redirect=/keys&utm_source=n8n&utm_medium=plugin&utm_campaign=own_n8n" target="_blank">Create one in the Flatkey console</a>.',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.apiKey}}',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: 'https://router.flatkey.ai',
			url: '/v1/credits',
		},
	};
}
