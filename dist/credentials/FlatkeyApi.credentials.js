"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.FlatkeyApi = void 0;
class FlatkeyApi {
    constructor() {
        this.name = 'flatkeyApi';
        this.displayName = 'Flatkey API';
        this.icon = { light: 'file:../icons/flatkey.svg', dark: 'file:../icons/flatkey.dark.svg' };
        this.documentationUrl = 'https://docs.flatkey.ai/guides/n8n';
        this.properties = [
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
        this.authenticate = {
            type: 'generic',
            properties: {
                headers: {
                    Authorization: '=Bearer {{$credentials.apiKey}}',
                },
            },
        };
        this.test = {
            request: {
                baseURL: 'https://router.flatkey.ai',
                url: '/v1/credits',
            },
        };
    }
}
exports.FlatkeyApi = FlatkeyApi;
//# sourceMappingURL=FlatkeyApi.credentials.js.map