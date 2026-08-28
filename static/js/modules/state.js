/**
 * SQLManager State & Constants Module
 */

export const SVG_ICONS = {
    COPY: `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="margin-right: 4px; vertical-align: middle;"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"></path><rect x="8" y="2" width="8" height="4" rx="1" ry="1"></rect></svg>`,
    CHECK: `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="margin-right: 4px; vertical-align: middle;"><polyline points="20 6 9 17 4 12"></polyline></svg>`,
    PK: `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="margin-right: 3px; vertical-align: middle;"><path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"></path></svg>`,
    FK: `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="margin-right: 3px; vertical-align: middle;"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path></svg>`
};

export class AppState {
    constructor() {
        this.tables = [];
        this.relationships = [];
        this.procedures = [];
        this.functions = [];
        this.triggers = [];
        this.views = [];
        this.indexes = [];
        this.dependencies = [];
        this.files = [];
        this.fileDependencies = [];
        this.customScripts = [];
        this.adjacencyList = {};
        
        this.activeConnectionString = "";
        this.activeDbType = "";
        this.databases = [];
        this.schemas = [];
        this.selectedDatabase = "";
        this.selectedSchema = "";
        
        this.selectedObjectName = null;
        this.selectedObjectType = null;
        this.currentViewMode = 'selected';
        this.currentDepth = 1;
    }

    resetSchema() {
        this.tables = [];
        this.relationships = [];
        this.procedures = [];
        this.functions = [];
        this.triggers = [];
        this.views = [];
        this.indexes = [];
        this.dependencies = [];
        this.adjacencyList = {};
    }
}

export const state = new AppState();
