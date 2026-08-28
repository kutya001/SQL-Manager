/**
 * SQLManager Vis.js Graph Module
 * Encapsulates Vis.js Network setup, node dataset, physics toggle, and canvas operations.
 */

export class GraphManager {
    constructor(containerElement) {
        this.container = containerElement;
        this.network = null;
        this.nodesDataset = null;
        this.edgesDataset = null;
    }

    initNetwork(nodes = [], edges = [], options = {}) {
        if (!this.container || typeof vis === 'undefined') return;

        this.nodesDataset = new vis.DataSet(nodes);
        this.edgesDataset = new vis.DataSet(edges);

        const data = {
            nodes: this.nodesDataset,
            edges: this.edgesDataset
        };

        const defaultOptions = {
            nodes: {
                shape: 'box',
                margin: 10,
                font: { face: 'Outfit, sans-serif', color: '#ffffff' }
            },
            physics: {
                enabled: true,
                barnesHut: { gravConstant: -2000, centralGravity: 0.3, springLength: 95 }
            },
            interaction: { hover: true, tooltipDelay: 200 }
        };

        this.network = new vis.Network(this.container, data, { ...defaultOptions, ...options });
        return this.network;
    }

    fit() {
        if (this.network) this.network.fit({ animation: true });
    }

    setPhysics(enabled) {
        if (this.network) this.network.setOptions({ physics: { enabled } });
    }
}
