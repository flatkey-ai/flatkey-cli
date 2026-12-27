import type { ILoadOptionsFunctions, INodeListSearchResult, INodeType, INodeTypeDescription, ISupplyDataFunctions, SupplyData } from 'n8n-workflow';
export declare class LmChatFlatkey implements INodeType {
    description: INodeTypeDescription;
    methods: {
        listSearch: {
            searchModels(this: ILoadOptionsFunctions, filter?: string): Promise<INodeListSearchResult>;
        };
    };
    supplyData(this: ISupplyDataFunctions, itemIndex: number): Promise<SupplyData>;
}
