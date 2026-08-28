/**
 * SQLManager Optimized Renderer Module
 * Uses DocumentFragments and requestAnimationFrame chunking for rendering large result sets.
 */

export function renderTableRowsChunked(containerElement, rowsData, columnsHeader, chunkSize = 200) {
    if (!containerElement) return;
    containerElement.innerHTML = '';
    
    if (!rowsData || rowsData.length === 0) {
        containerElement.innerHTML = '<tr><td colspan="100%" style="text-align: center; color: var(--text-muted); padding: 20px;">Нет данных</td></tr>';
        return;
    }

    let currentIndex = 0;
    const totalRows = rowsData.length;

    function renderNextBatch() {
        const fragment = document.createDocumentFragment();
        const nextIndex = Math.min(currentIndex + chunkSize, totalRows);

        for (let i = currentIndex; i < nextIndex; i++) {
            const row = rowsData[i];
            const tr = document.createElement('tr');
            
            if (Array.isArray(row)) {
                for (let j = 0; j < row.length; j++) {
                    const td = document.createElement('td');
                    const val = row[j];
                    td.textContent = val !== null && val !== undefined ? String(val) : 'NULL';
                    if (val === null) td.style.color = 'var(--text-muted)';
                    tr.appendChild(td);
                }
            } else if (typeof row === 'object' && row !== null) {
                const keys = columnsHeader || Object.keys(row);
                for (const k of keys) {
                    const td = document.createElement('td');
                    const val = row[k];
                    td.textContent = val !== null && val !== undefined ? String(val) : 'NULL';
                    if (val === null) td.style.color = 'var(--text-muted)';
                    tr.appendChild(td);
                }
            }
            fragment.appendChild(tr);
        }

        containerElement.appendChild(fragment);
        currentIndex = nextIndex;

        if (currentIndex < totalRows) {
            requestAnimationFrame(renderNextBatch);
        }
    }

    renderNextBatch();
}
