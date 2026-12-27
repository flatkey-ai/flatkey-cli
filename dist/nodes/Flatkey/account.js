"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.accountProperties = void 0;
exports.getBalance = getBalance;
const api_1 = require("./api");
exports.accountProperties = [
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
async function getBalance(itemIndex) {
    return { json: await api_1.flatkeyRequest.call(this, itemIndex, '/v1/credits') };
}
//# sourceMappingURL=account.js.map