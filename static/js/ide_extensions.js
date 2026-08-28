// =============================================================================
// IDE EXTENSIONS – loaded after app.js
// =============================================================================

// ── 1. Sidebar mode switcher ─────────────────────────────────────────────────
// Called when user switches between "Схема БД" and "SQL IDE Редактор" tabs.
function switchSidebarToMode(mode) {
    if (window.workspaceSplitMode && window.workspaceSplitMode !== 'tabs') {
        const schemaView = document.getElementById('workspace-schema-view');
        const ideView = document.getElementById('workspace-ide-view');
        if (schemaView) schemaView.classList.remove('hidden');
        if (ideView) ideView.classList.remove('hidden');

        // Style both tabs as active
        const btnWorkspaceSchema = document.getElementById('btn-workspace-schema');
        const btnWorkspaceIde = document.getElementById('btn-workspace-ide');
        if (btnWorkspaceSchema) btnWorkspaceSchema.classList.add('active');
        if (btnWorkspaceIde) btnWorkspaceIde.classList.add('active');
        return;
    }

    const btnTabIdeAnalysis = document.getElementById('btn-tab-ide-analysis');
    const rightSidebar = document.getElementById('panel-objects');

    // Graph control elements to selectively hide
    const graphControls = [
        document.getElementById('group-view-mode'),
        document.getElementById('group-depth'),
        document.getElementById('group-physics'),
        document.getElementById('btn-fit'),
        document.getElementById('btn-reset'),
        document.getElementById('btn-export')
    ];

    const btnTabFiles = document.getElementById('btn-tab-files');

    if (mode === 'ide') {
        // Show the Analysis and Files tab headers alongside Scheme and Filters
        if (btnTabIdeAnalysis) {
            btnTabIdeAnalysis.classList.remove('hidden');
            btnTabIdeAnalysis.click();
            runScriptAnalysis();
        }
        if (btnTabFiles) {
            btnTabFiles.classList.remove('hidden');
        }
        if (window.openFiles && window.openFiles.length === 0) {
            openNewUntitledTab();
        }
        
        // Hide graph-only controls
        graphControls.forEach(ctrl => {
            if (ctrl) ctrl.style.setProperty('display', 'none', 'important');
        });
        
        // Show right Explorer panel and its resizer if not manually collapsed
        if (rightSidebar && !window.rightSidebarManuallyCollapsed) rightSidebar.classList.remove('hidden');
        const rightResizer = document.getElementById('right-resizer');
        if (rightResizer) rightResizer.classList.remove('hidden');
    } else {
        // Hide the Analysis and Files tab headers
        if (btnTabIdeAnalysis) {
            if (btnTabIdeAnalysis.classList.contains('active')) {
                const btnTabSchema = document.getElementById('btn-tab-schema');
                if (btnTabSchema) btnTabSchema.click();
            }
            btnTabIdeAnalysis.classList.add('hidden');
        }
        if (btnTabFiles) {
            if (btnTabFiles.classList.contains('active')) {
                const btnTabSchema = document.getElementById('btn-tab-schema');
                if (btnTabSchema) btnTabSchema.click();
            }
            btnTabFiles.classList.add('hidden');
        }
        
        // Restore graph-only controls
        graphControls.forEach(ctrl => {
            if (ctrl) {
                // Restore default display
                if (ctrl.id === 'group-depth') {
                    ctrl.style.display = 'flex';
                } else {
                    ctrl.style.display = '';
                }
            }
        });
    }
}

// ── 2. Explorer (right panel) context menu ───────────────────────────────────
let explorerCtxName = null;
let explorerCtxType = null;

function initExplorerContextMenu() {
    const explorerMenu = document.getElementById('explorer-context-menu');
    const panel = document.getElementById('panel-objects');
    if (!explorerMenu || !panel) return;

    // Attach right-click listener to the objects container via delegation
    panel.addEventListener('contextmenu', (e) => {
        const li = e.target.closest('li[data-name]');
        if (!li) return;
        e.preventDefault();
        e.stopPropagation();

        explorerCtxName = li.dataset.name;
        explorerCtxType = li.dataset.type;

        // Determine which items to show
        const isRoutine = (explorerCtxType === 'procedure' || explorerCtxType === 'function');
        const isDataObject = (explorerCtxType === 'table' || explorerCtxType === 'view');
        const isTable = (explorerCtxType === 'table');
        const isFile = (explorerCtxType === 'file');
        document.getElementById('exp-ctx-run').style.display       = isRoutine   ? '' : 'none';
        document.getElementById('exp-ctx-call-ide').style.display  = isRoutine   ? '' : 'none';
        document.getElementById('exp-ctx-show-code').style.display = (isRoutine || isDataObject) ? '' : 'none';
        document.getElementById('exp-ctx-show-data').style.display = isDataObject ? '' : 'none';
        document.getElementById('exp-ctx-write-data').style.display = isTable ? '' : 'none';
        
        const expCtxOpenFilePath = document.getElementById('exp-ctx-open-file-path');
        if (expCtxOpenFilePath) {
            expCtxOpenFilePath.style.display = isFile ? '' : 'none';
        }

        // Position menu
        explorerMenu.style.left = e.clientX + 'px';
        explorerMenu.style.top  = e.clientY + 'px';
        explorerMenu.classList.remove('hidden');
    });

    // Actions
    document.getElementById('exp-ctx-call-ide').addEventListener('click', () => {
        if (explorerCtxName) callObjectInSqlEditor(explorerCtxName, explorerCtxType);
        explorerMenu.classList.add('hidden');
    });

    document.getElementById('exp-ctx-run').addEventListener('click', () => {
        if (explorerCtxName) {
            selectedObjectName = explorerCtxName;
            selectedObjectType = explorerCtxType;
            openProcExecutionDialog();
        }
        explorerMenu.classList.add('hidden');
    });

    document.getElementById('exp-ctx-show-code').addEventListener('click', () => {
        if (explorerCtxName) {
            selectedObjectName = explorerCtxName;
            selectedObjectType = explorerCtxType;
            showCodeModal(explorerCtxName, explorerCtxType);
        }
        explorerMenu.classList.add('hidden');
    });

    document.getElementById('exp-ctx-show-data').addEventListener('click', () => {
        if (explorerCtxName) {
            selectedObjectName = explorerCtxName;
            selectedObjectType = explorerCtxType;
            openDataViewer(explorerCtxName, explorerCtxType);
        }
        explorerMenu.classList.add('hidden');
    });

    document.getElementById('exp-ctx-write-data').addEventListener('click', () => {
        if (explorerCtxName) {
            selectedObjectName = explorerCtxName;
            selectedObjectType = explorerCtxType;
            if (window.openWriteDataDialog) {
                window.openWriteDataDialog(explorerCtxName);
            }
        }
        explorerMenu.classList.add('hidden');
    });

    document.getElementById('exp-ctx-search-graph').addEventListener('click', () => {
        if (explorerCtxName) searchObjectInExplorer(explorerCtxName);
        explorerMenu.classList.add('hidden');
    });

    const expCtxOpenFilePath = document.getElementById('exp-ctx-open-file-path');
    if (expCtxOpenFilePath) {
        expCtxOpenFilePath.addEventListener('click', () => {
            if (explorerCtxName && typeof openExplorerPath === 'function') {
                openExplorerPath(explorerCtxName);
            }
            explorerMenu.classList.add('hidden');
        });
    }

    // Close on outside click
    document.addEventListener('click', () => explorerMenu.classList.add('hidden'));
}

// ── 3. IDE Editor (CodeMirror) context menu ──────────────────────────────────
function initIdeEditorContextMenu() {
    const ideMenu = document.getElementById('ide-editor-context-menu');
    const cmHost  = document.getElementById('ide-codemirror-host');
    if (!ideMenu || !cmHost) return;

    cmHost.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        // Only show if there's a selection or cursor
        const selection = window.ideEditor ? window.ideEditor.getSelection() : '';
        document.getElementById('ide-ctx-search').style.display       = selection ? '' : 'none';
        document.getElementById('ide-ctx-run-selection').style.display = selection ? '' : 'none';
        document.getElementById('ide-ctx-copy').style.display          = selection ? '' : 'none';

        // If nothing is selected, show only "copy" and "search" disabled
        if (!selection) {
            document.getElementById('ide-ctx-copy').style.display   = '';
            document.getElementById('ide-ctx-search').style.display = '';
        }

        ideMenu.style.left = e.clientX + 'px';
        ideMenu.style.top  = e.clientY + 'px';
        ideMenu.classList.remove('hidden');
    }, true);

    // Search in Explorer
    document.getElementById('ide-ctx-search').addEventListener('click', () => {
        const sel = window.ideEditor ? window.ideEditor.getSelection().trim() : '';
        if (sel) searchObjectInExplorer(sel);
        ideMenu.classList.add('hidden');
    });

    // Run selected SQL
    document.getElementById('ide-ctx-run-selection').addEventListener('click', () => {
        const sel = window.ideEditor ? window.ideEditor.getSelection().trim() : '';
        if (sel) runSqlInIde(sel);
        ideMenu.classList.add('hidden');
    });

    // Copy
    document.getElementById('ide-ctx-copy').addEventListener('click', () => {
        const sel = window.ideEditor ? window.ideEditor.getSelection() : '';
        if (sel) navigator.clipboard.writeText(sel).catch(() => {});
        ideMenu.classList.add('hidden');
    });

    document.addEventListener('click', () => ideMenu.classList.add('hidden'));
}

// Helper: put text into search-objects and open Explorer panel
function searchObjectInExplorer(text) {
    const searchInput = document.getElementById('search-objects');
    const rightPanel  = document.getElementById('panel-objects');

    if (searchInput) {
        searchInput.value = text;
        // Trigger the input event so filterObjectsList runs
        searchInput.dispatchEvent(new Event('input', { bubbles: true }));
    }

    // Ensure right panel is visible if not manually collapsed
    if (rightPanel && !window.rightSidebarManuallyCollapsed) rightPanel.classList.remove('hidden');

    // Switch to Schema view so the graph + explorer are both visible
    const btnWorkspaceSchema = document.getElementById('btn-workspace-schema');
    if (btnWorkspaceSchema && activeWorkspaceTab === 'ide') {
        btnWorkspaceSchema.click();
    }
}

// Helper: run arbitrary SQL string in IDE (used by run-selection)
async function runSqlInIde(sql) {
    if (!sql) return;
    if (window.ideEditor) window.ideEditor.setValue(sql);
    const btnWorkspaceIde = document.getElementById('btn-workspace-ide');
    if (btnWorkspaceIde) btnWorkspaceIde.click();
    // Small delay to let CodeMirror settle
    setTimeout(() => executeIdeQuery(), 50);
}

// ── 4. SQL Script Analyser ───────────────────────────────────────────────────
function initScriptAnalysis() {
    const btn = document.getElementById('btn-analyze-script');
    if (!btn) return;
    btn.addEventListener('click', runScriptAnalysis);
}

// ── Helpers: Token locations scanning and navigation ────────────────────────
window.analysisClickState = {};

function getSqlWithoutComments(sql) {
    if (!sql) return '';
    // Replace block comments /* ... */ with spaces of identical length, preserving line breaks
    let clean = sql.replace(/\/\*([\s\S]*?)\*\//g, (match) => {
        return match.replace(/[^\r\n]/g, ' ');
    });
    // Replace line comments -- ... with spaces of identical length, preserving line break at end
    clean = clean.replace(/--[^\r\n]*/g, (match) => {
        return match.replace(/./g, ' ');
    });
    return clean;
}

function findTokenLocations(sql, token) {
    const cleanSql = getSqlWithoutComments(sql);
    const locations = [];
    const lines = cleanSql.split('\n');
    const escaped = token.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
    
    let regex;
    if (token.startsWith('@')) {
        // Variable: preceded by non-word/non-@ or line start, followed by word boundary
        regex = new RegExp('(^|[^@\\w])(' + escaped + ')\\b', 'gi');
    } else if (token.startsWith('#')) {
        // Temp table: preceded by non-word/non-# or line start, followed by word boundary
        regex = new RegExp('(^|[^#\\w])(' + escaped + ')\\b', 'gi');
    } else if (/^\w+$/.test(token)) {
        regex = new RegExp('\\b' + escaped + '\\b', 'gi');
    } else {
        regex = new RegExp(escaped, 'gi');
    }

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        let match;
        regex.lastIndex = 0;
        while ((match = regex.exec(line)) !== null) {
            let ch = match.index;
            if (token.startsWith('@') || token.startsWith('#')) {
                ch += match[1].length;
            }
            locations.push({ line: i, ch: ch });
        }
    }
    return locations;
}

window.navigateToAnalysisItem = function(name, tokenType) {
    if (!window.ideEditor) return;
    const sql = window.ideEditor.getValue();
    const locs = findTokenLocations(sql, name);
    if (locs.length === 0) return;
    
    const key = tokenType + '_' + name;
    let idx = window.analysisClickState[key] || 0;
    if (idx >= locs.length) idx = 0;
    
    const loc = locs[idx];
    window.analysisClickState[key] = idx + 1;
    
    window.ideEditor.setSelection(
        CodeMirror.Pos(loc.line, loc.ch),
        CodeMirror.Pos(loc.line, loc.ch + name.length)
    );
    window.ideEditor.scrollIntoView(CodeMirror.Pos(loc.line, loc.ch), 150);
    window.ideEditor.focus();
};

window.navigateToBlock = function(startLine, endLine) {
    if (!window.ideEditor) return;
    const endLineText = window.ideEditor.getLine(endLine) || "";
    window.ideEditor.setSelection(
        CodeMirror.Pos(startLine, 0),
        CodeMirror.Pos(endLine, endLineText.length)
    );
    window.ideEditor.scrollIntoView(CodeMirror.Pos(startLine, 0), 150);
    window.ideEditor.focus();
};

window.navigateToLineCol = function(line, ch, len) {
    if (!window.ideEditor) return;
    window.ideEditor.setSelection(
        CodeMirror.Pos(line, ch),
        CodeMirror.Pos(line, ch + len)
    );
    window.ideEditor.scrollIntoView(CodeMirror.Pos(line, ch), 150);
    window.ideEditor.focus();
};

function findComplexityLocations(sql) {
    const cleanSql = getSqlWithoutComments(sql);
    const joins = [];
    const wheres = [];
    const subqueries = [];
    const lines = cleanSql.split('\n');
    
    const joinRegex = /\b(INNER\s+|LEFT\s+|RIGHT\s+|CROSS\s+|FULL\s+)?JOIN\b/gi;
    const whereRegex = /\bWHERE\b/gi;
    const subqueryRegex = /\(\s*SELECT\b/gi;

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        let m;
        
        joinRegex.lastIndex = 0;
        while ((m = joinRegex.exec(line)) !== null) {
            joins.push({ type: m[0].toUpperCase(), line: i, ch: m.index });
        }

        whereRegex.lastIndex = 0;
        while ((m = whereRegex.exec(line)) !== null) {
            wheres.push({ type: 'WHERE', line: i, ch: m.index });
        }

        subqueryRegex.lastIndex = 0;
        while ((m = subqueryRegex.exec(line)) !== null) {
            subqueries.push({ type: 'SUBQUERY', line: i, ch: m.index });
        }
    }
    return { joins, wheres, subqueries };
}

function detectCodeBlocks(sql) {
    const cleanSql = getSqlWithoutComments(sql);
    const blocks = [];
    const cleanLines = cleanSql.split('\n');
    const originalLines = sql.split('\n');
    
    // 1. Detect BEGIN ... END blocks
    let beginLines = [];
    for (let i = 0; i < cleanLines.length; i++) {
        const text = cleanLines[i];
        
        // Find all BEGIN/END tokens on this line in clean code
        const regex = /\b(BEGIN|END)\b/gi;
        let match;
        while ((match = regex.exec(text)) !== null) {
            const word = match[1].toUpperCase();
            if (word === 'BEGIN') {
                beginLines.push(i);
            } else if (word === 'END') {
                if (beginLines.length > 0) {
                    const startLine = beginLines.pop();
                    const blockLines = originalLines.slice(startLine, i + 1);
                    const blockCleanSql = cleanLines.slice(startLine, i + 1).join('\n');
                    const joinsCount = (blockCleanSql.match(/\bJOIN\b/gi) || []).length;
                    const wheresCount = (blockCleanSql.match(/\bWHERE\b/gi) || []).length;
                    
                    blocks.push({
                        type: 'BEGIN...END',
                        startLine: startLine,
                        endLine: i,
                        summary: `Блок BEGIN-END (${blockLines.length} строк, ${joinsCount} JOIN, ${wheresCount} WHERE)`
                    });
                }
            }
        }
    }

    // 2. Detect CTE blocks (handles multiple chained CTEs)
    const withRegex = /\bWITH\s+/gi;
    let withMatch;
    while ((withMatch = withRegex.exec(cleanSql)) !== null) {
        let currentPos = withMatch.index + withMatch[0].length;
        
        // Match CTE name and "AS ("
        const cteDefRegex = /\s*([\w]+)\s+AS\s*\(/giy;
        cteDefRegex.lastIndex = currentPos;
        
        let cteMatch;
        while ((cteMatch = cteDefRegex.exec(cleanSql)) !== null) {
            const cteName = cteMatch[1];
            const startPos = cteDefRegex.lastIndex; // index after the open parenthesis
            const closeParenPos = findClosingParenthesis(cleanSql, startPos);
            if (closeParenPos === -1) break;
            
            const startLine = cleanSql.substring(0, cteMatch.index).split('\n').length - 1;
            const endLine = cleanSql.substring(0, closeParenPos).split('\n').length - 1;
            const blockCleanSql = cleanLines.slice(startLine, endLine + 1).join('\n');
            const joinsCount = (blockCleanSql.match(/\bJOIN\b/gi) || []).length;
            
            blocks.push({
                type: 'CTE',
                startLine: startLine,
                endLine: endLine,
                summary: `CTE: ${cteName} (${endLine - startLine + 1} строк, ${joinsCount} JOIN)`
            });
            
            // Advance past closing parenthesis
            currentPos = closeParenPos + 1;
            
            // Skip comments and whitespaces to see if the next char is a comma
            let nextChar = '';
            while (currentPos < cleanSql.length) {
                const char = cleanSql[currentPos];
                if (/\s/.test(char)) {
                    currentPos++;
                } else {
                    nextChar = char;
                    break;
                }
            }
            
            if (nextChar === ',') {
                currentPos++;
                cteDefRegex.lastIndex = currentPos;
            } else {
                break;
            }
        }
    }

    // 3. Detect DECLARE sections bounded by statement terminators
    let declareStart = -1;
    const terminateKeywords = /^\s*(SELECT|INSERT|UPDATE|DELETE|EXEC|EXECUTE|CREATE|ALTER|DROP|MERGE|TRUNCATE|BEGIN|COMMIT|ROLLBACK|WITH|SET|PRINT|IF|WHILE|RETURN|USE)\b/i;
    for (let i = 0; i < cleanLines.length; i++) {
        const line = cleanLines[i];
        if (/^\s*DECLARE\b/i.test(line)) {
            if (declareStart === -1) {
                declareStart = i;
            }
        } else if (declareStart !== -1) {
            if (terminateKeywords.test(line)) {
                blocks.push({
                    type: 'DECLARE',
                    startLine: declareStart,
                    endLine: i - 1,
                    summary: `Секция DECLARE (${i - declareStart} строк)`
                });
                declareStart = -1;
            }
        }
    }
    if (declareStart !== -1) {
        blocks.push({
            type: 'DECLARE',
            startLine: declareStart,
            endLine: cleanLines.length - 1,
            summary: `Секция DECLARE (${cleanLines.length - declareStart} строк)`
        });
    }

    return blocks;
}

function findClosingParenthesis(text, startPos) {
    let depth = 1;
    for (let i = startPos; i < text.length; i++) {
        if (text[i] === '(') depth++;
        else if (text[i] === ')') {
            depth--;
            if (depth === 0) return i;
        }
    }
    return -1;
}

// Block highlight cursor activity handler
function clearBlockHighlights(cm) {
    const lastLine = cm.lastLine();
    for (let i = 0; i <= lastLine; i++) {
        cm.removeLineClass(i, "background", "cm-block-highlight");
    }
}

function clearSidebarBlockHighlights() {
    const items = document.querySelectorAll('.analysis-block-item');
    items.forEach(el => el.classList.remove('active-analysis-block-highlight'));
}

function highlightSidebarBlock(startLine, endLine) {
    // Disabled auto-scrolling of sidebar to prevent disrupting navigation in variables/analysis badges
    const el = document.querySelector(`.analysis-block-item[data-start="${startLine}"][data-end="${endLine}"]`);
    if (el) {
        el.classList.add('active-analysis-block-highlight');
    }
}

function handleCursorActivity(cm) {
    const toggleCb = document.getElementById('toggle-block-highlight');
    if (!toggleCb || !toggleCb.checked) {
        clearBlockHighlights(cm);
        clearSidebarBlockHighlights();
        return;
    }

    const cursor = cm.getCursor();
    const sql = cm.getValue();
    const blocks = detectCodeBlocks(sql);

    let activeBlock = null;
    let minBlockSize = Infinity;

    for (const b of blocks) {
        if (cursor.line >= b.startLine && cursor.line <= b.endLine) {
            const size = b.endLine - b.startLine;
            if (size < minBlockSize) {
                minBlockSize = size;
                activeBlock = b;
            }
        }
    }

    clearBlockHighlights(cm);
    clearSidebarBlockHighlights();

    if (activeBlock) {
        for (let i = activeBlock.startLine; i <= activeBlock.endLine; i++) {
            cm.addLineClass(i, "background", "cm-block-highlight");
        }
    }
}

function initCodeMirrorBlockHighlighting() {
    if (window.ideEditor) {
        window.ideEditor.on("cursorActivity", handleCursorActivity);
        const toggleCb = document.getElementById('toggle-block-highlight');
        if (toggleCb) {
            toggleCb.addEventListener('change', () => {
                if (window.ideEditor) handleCursorActivity(window.ideEditor);
            });
        }
    } else {
        setTimeout(initCodeMirrorBlockHighlighting, 100);
    }
}

function runScriptAnalysis() {
    const sql = window.ideEditor ? window.ideEditor.getValue() : '';
    const placeholder = document.getElementById('script-analysis-placeholder');
    const result      = document.getElementById('script-analysis-result');
    if (!sql.trim()) {
        if (placeholder) { placeholder.style.display = ''; }
        if (result)       { result.classList.add('hidden'); result.innerHTML = ''; }
        return;
    }

    const analysis = analyseSql(sql);
    renderScriptAnalysis(analysis);
}

// Lightweight SQL AST-less analyser using regex heuristics
function analyseSql(sql) {
    const cleanSql = getSqlWithoutComments(sql);
    const upper = cleanSql.toUpperCase();
    const lines = sql.split('\n');

    // ── Statements ──────────────────────────────────────────────────────────
    const statements = [];
    const stmtRegex = /\b(SELECT|INSERT|UPDATE|DELETE|EXEC|EXECUTE|CREATE|ALTER|DROP|MERGE|TRUNCATE|BEGIN|COMMIT|ROLLBACK|WITH|DECLARE|SET|PRINT|IF|WHILE|RETURN|USE)\b/gi;
    let m;
    while ((m = stmtRegex.exec(cleanSql)) !== null) {
        statements.push({ keyword: m[1].toUpperCase(), pos: m.index });
    }

    // ── Tables referenced ────────────────────────────────────────────────────
    const tableSet = new Set();
    const fromRegex = /\bFROM\s+([\[\"]?[\w.]+[\]\"]?)/gi;
    const joinRegex = /\bJOIN\s+([\[\"]?[\w.]+[\]\"]?)/gi;
    const updateRegex = /\bUPDATE\s+([\[\"]?[\w.]+[\]\"]?)/gi;
    const intoRegex = /\bINTO\s+([\[\"]?[\w.]+[\]\"]?)/gi;
    [fromRegex, joinRegex, updateRegex, intoRegex].forEach(rx => {
        while ((m = rx.exec(cleanSql)) !== null) {
            tableSet.add(m[1].replace(/[\[\]"]/g, ''));
        }
    });

    // ── Procedures / Functions called ────────────────────────────────────────
    const callSet = new Set();
    const execRegex = /\bEXEC(?:UTE)?\s+([\[\"]?[\w.]+[\]\"]?)/gi;
    while ((m = execRegex.exec(cleanSql)) !== null) {
        callSet.add(m[1].replace(/[\[\]"]/g, ''));
    }

    // ── Variables ────────────────────────────────────────────────────────────
    const varSet = new Set();
    const varRegex = /@[\w]+/g;
    while ((m = varRegex.exec(cleanSql)) !== null) {
        varSet.add(m[0]);
    }

    // ── Temp tables ──────────────────────────────────────────────────────────
    const tempSet = new Set();
    const tempRegex = /[#]{1,2}[\w]+/g;
    while ((m = tempRegex.exec(cleanSql)) !== null) {
        tempSet.add(m[0]);
    }

    // ── CTEs ─────────────────────────────────────────────────────────────────
    const cteSet = new Set();
    const cteRegex = /\bWITH\s+([\w]+)\s+AS\s*\(/gi;
    while ((m = cteRegex.exec(cleanSql)) !== null) {
        cteSet.add(m[1]);
    }

    // Complexity details
    const complexity = findComplexityLocations(sql);
    const codeBlocks = detectCodeBlocks(sql);

    // Map sets to objects with count and details
    const mapToStats = (list, type) => {
        return list.map(item => {
            const locs = findTokenLocations(sql, item);
            return { name: item, count: locs.length, locations: locs, type: type };
        });
    };

    return {
        lineCount:    lines.length,
        charCount:    sql.length,
        statements:   mapToStats([...new Set(statements.map(s => s.keyword))], 'statement'),
        tables:       mapToStats([...tableSet], 'table'),
        calls:        mapToStats([...callSet], 'call'),
        variables:    mapToStats([...varSet], 'variable'),
        tempTables:   mapToStats([...tempSet], 'tempTable'),
        ctes:         mapToStats([...cteSet], 'cte'),
        complexity,
        codeBlocks
    };
}

function renderScriptAnalysis(a) {
    const placeholder = document.getElementById('script-analysis-placeholder');
    const result      = document.getElementById('script-analysis-result');
    if (!result) return;

    if (placeholder) placeholder.style.display = 'none';
    result.classList.remove('hidden');

    const badge = (item, color) => `
        <span onclick="navigateToAnalysisItem('${item.name.replace(/'/g,"\\'")}','${item.type}'); return false;"
              style="display:inline-block;background:${color}15;border:1px solid ${color}44;color:${color};
                     border-radius:4px;padding:2px 8px;font-size:10px;font-family:var(--font-mono);
                     margin:2px 2px 2px 0;cursor:pointer;user-select:none;transition:background-color 0.15s;"
              title="Перейти к вхождению в коде (всего: ${item.count})">
            ${item.name} <strong style="color:var(--text-primary);opacity:0.85;font-size:9px;margin-left:2px;">(x${item.count})</strong>
        </span>
    `;

    const section = (icon, title, content) => `
        <div style="background:rgba(255,255,255,0.03);border:1px solid var(--border-color);border-radius:6px;padding:10px;">
            <div style="font-size:10px;text-transform:uppercase;color:var(--text-muted);font-weight:700;
                        letter-spacing:.6px;margin-bottom:7px;display:flex;align-items:center;gap:5px;">
                ${icon} ${title}
            </div>
            <div style="font-size:11px;line-height:1.6;">${content}</div>
        </div>`;

    const iconSvg = (path, color='#94a3b8') =>
        `<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="none"
              stroke="${color}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;

    let html = '';

    // Stats row
    html += `<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
        <div style="background:rgba(139,92,246,.1);border:1px solid rgba(139,92,246,.3);border-radius:6px;padding:8px;text-align:center;">
            <div style="font-size:18px;font-weight:700;color:#bd93f9;font-family:var(--font-mono);">${a.lineCount}</div>
            <div style="font-size:10px;color:var(--text-muted);">строк</div>
        </div>
        <div style="background:rgba(56,189,248,.1);border:1px solid rgba(56,189,248,.3);border-radius:6px;padding:8px;text-align:center;">
            <div style="font-size:18px;font-weight:700;color:#38bdf8;font-family:var(--font-mono);">${a.charCount}</div>
            <div style="font-size:10px;color:var(--text-muted);">символов</div>
        </div>
    </div>`;

    // 1. Variables
    if (a.variables.length > 0) {
        html += section(
            iconSvg('<line x1="4" y1="9" x2="20" y2="9"></line><line x1="4" y1="15" x2="20" y2="15"></line><line x1="10" y1="3" x2="8" y2="21"></line><line x1="16" y1="3" x2="14" y2="21"></line>', '#f472b6'),
            `Переменные (${a.variables.length})`,
            a.variables.map(v => badge(v, '#f472b6')).join('')
        );
    }

    // 2. Tables / Objects
    if (a.tables.length > 0) {
        html += section(
            iconSvg('<rect x="3" y="3" width="18" height="18" rx="2"></rect><line x1="9" y1="3" x2="9" y2="21"></line>', '#38bdf8'),
            `Таблицы / Объекты (${a.tables.length})`,
            a.tables.map(t => badge(t, '#38bdf8')).join('')
        );
    }

    // 3. Temp tables
    if (a.tempTables.length > 0) {
        html += section(
            iconSvg('<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>', '#facc15'),
            `Временные таблицы (${a.tempTables.length})`,
            a.tempTables.map(t => badge(t, '#facc15')).join('')
        );
    }

    // 4. Calls
    if (a.calls.length > 0) {
        html += section(
            iconSvg('<polygon points="5 3 19 12 5 21 5 3"></polygon>', '#c084fc'),
            `Вызовы процедур / функций (${a.calls.length})`,
            a.calls.map(c => badge(c, '#c084fc')).join('')
        );
    }

    // CTEs
    if (a.ctes.length > 0) {
        html += section(
            iconSvg('<circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line>', '#34d399'),
            `CTE (${a.ctes.length})`,
            a.ctes.map(c => badge(c, '#34d399')).join('')
        );
    }

    // 5. Code Blocks
    if (a.codeBlocks.length > 0) {
        const blocksHtml = a.codeBlocks.map(b => `
            <div class="analysis-block-item"
                 data-start="${b.startLine}"
                 data-end="${b.endLine}"
                 onclick="navigateToBlock(${b.startLine}, ${b.endLine}); return false;"
                 style="background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.04);border-radius:4px;
                        padding:5px 8px;margin-bottom:4px;cursor:pointer;transition:all 0.2s;"
                 onmouseover="this.style.background='rgba(255,255,255,0.05)';this.style.borderColor='var(--accent-indigo)';"
                 onmouseout="if(!this.classList.contains('active-analysis-block-highlight')){this.style.background='rgba(255,255,255,0.02)';this.style.borderColor='rgba(255,255,255,0.04)';}"
                 title="Кликните, чтобы выделить весь блок">
                <div style="display:flex;justify-content:space-between;font-size:9px;color:var(--accent-indigo);font-weight:bold;margin-bottom:2px;">
                    <span>${b.type}</span>
                    <span>Стр. ${b.startLine + 1} - ${b.endLine + 1}</span>
                </div>
                <div style="color:var(--text-secondary);font-size:10px;">${b.summary}</div>
            </div>
        `).join('');
        html += section(
            iconSvg('<rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><line x1="3" y1="9" x2="21" y2="9"></line><line x1="9" y1="21" x2="9" y2="9"></line>', '#818cf8'),
            `Блоки кода (${a.codeBlocks.length})`,
            blocksHtml
        );
    }

    // 6. Complexity metrics detailed
    const joins = a.complexity.joins;
    const wheres = a.complexity.wheres;
    const subqueries = a.complexity.subqueries;

    const joinsDetail = joins.length === 0 ? '' : `
        <details style="margin-bottom:5px;background:rgba(255,255,255,0.015);border:1px solid rgba(255,255,255,0.04);border-radius:4px;padding:4px 6px;">
            <summary style="cursor:pointer;outline:none;font-weight:600;display:flex;justify-content:space-between;user-select:none;">
                <span>JOIN'ов:</span>
                <span style="font-family:var(--font-mono);color:#fb923c;">${joins.length} ▾</span>
            </summary>
            <div style="margin-top:6px;display:flex;flex-direction:column;gap:3px;padding-left:6px;border-left:1px solid rgba(251,146,60,0.3);">
                ${joins.map(j => `
                    <a href="#" onclick="navigateToLineCol(${j.line}, ${j.ch}, ${j.type.length}); return false;" 
                       style="color:#fb923c;text-decoration:none;font-size:10px;font-family:var(--font-mono);display:flex;justify-content:space-between;">
                        <span>${j.type}</span>
                        <span style="opacity:0.6;">Стр. ${j.line + 1}</span>
                    </a>
                `).join('')}
            </div>
        </details>
    `;

    const wheresDetail = wheres.length === 0 ? '' : `
        <details style="margin-bottom:5px;background:rgba(255,255,255,0.015);border:1px solid rgba(255,255,255,0.04);border-radius:4px;padding:4px 6px;">
            <summary style="cursor:pointer;outline:none;font-weight:600;display:flex;justify-content:space-between;user-select:none;">
                <span>WHERE условий:</span>
                <span style="font-family:var(--font-mono);color:#fb923c;">${wheres.length} ▾</span>
            </summary>
            <div style="margin-top:6px;display:flex;flex-direction:column;gap:3px;padding-left:6px;border-left:1px solid rgba(251,146,60,0.3);">
                ${wheres.map(w => `
                    <a href="#" onclick="navigateToLineCol(${w.line}, ${w.ch}, 5); return false;" 
                       style="color:#fb923c;text-decoration:none;font-size:10px;font-family:var(--font-mono);display:flex;justify-content:space-between;">
                        <span>WHERE</span>
                        <span style="opacity:0.6;">Стр. ${w.line + 1}</span>
                    </a>
                `).join('')}
            </div>
        </details>
    `;

    const subqueriesDetail = subqueries.length === 0 ? '' : `
        <details style="background:rgba(255,255,255,0.015);border:1px solid rgba(255,255,255,0.04);border-radius:4px;padding:4px 6px;">
            <summary style="cursor:pointer;outline:none;font-weight:600;display:flex;justify-content:space-between;user-select:none;">
                <span>Подзапросов:</span>
                <span style="font-family:var(--font-mono);color:#fb923c;">${subqueries.length} ▾</span>
            </summary>
            <div style="margin-top:6px;display:flex;flex-direction:column;gap:3px;padding-left:6px;border-left:1px solid rgba(251,146,60,0.3);">
                ${subqueries.map(s => `
                    <a href="#" onclick="navigateToLineCol(${s.line}, ${s.ch}, 7); return false;" 
                       style="color:#fb923c;text-decoration:none;font-size:10px;font-family:var(--font-mono);display:flex;justify-content:space-between;">
                        <span>SELECT (...)</span>
                        <span style="opacity:0.6;">Стр. ${s.line + 1}</span>
                    </a>
                `).join('')}
            </div>
        </details>
    `;

    const complexityHtml = `
        <div style="display:flex;flex-direction:column;gap:4px;">
            ${joinsDetail || `<div style="display:flex;justify-content:space-between;color:var(--text-muted);"><span>JOIN'ов:</span><span>0</span></div>`}
            ${wheresDetail || `<div style="display:flex;justify-content:space-between;color:var(--text-muted);"><span>WHERE условий:</span><span>0</span></div>`}
            ${subqueriesDetail || `<div style="display:flex;justify-content:space-between;color:var(--text-muted);"><span>Подзапросов:</span><span>0</span></div>`}
        </div>
    `;

    html += section(
        iconSvg('<polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline>', '#fb923c'),
        'Метрики сложности',
        complexityHtml
    );

    // 7. Operators / Statements
    if (a.statements.length > 0) {
        html += section(
            iconSvg('<polyline points="16 18 22 12 16 6"></polyline><polyline points="8 6 2 12 8 18"></polyline>', '#a78bfa'),
            'Операторы',
            a.statements.map(s => badge(s, '#a78bfa')).join('')
        );
    }

    result.innerHTML = html;
}

// ── 5. IDE Bottom Results Panel Toggle ────────────────────────────────────────
function toggleIdeResultsPanel(forceState) {
    const resPanel = document.getElementById('ide-results-subpanel');
    const editorPanel = document.getElementById('ide-editor-subpanel');
    const resizer = document.getElementById('ide-split-resizer');
    if (!resPanel || !editorPanel || !resizer) return;

    const isHidden = (resPanel.style.display === 'none' || !resPanel.style.display);
    const shouldShow = (forceState === 'show') || (forceState !== 'hide' && isHidden);

    if (shouldShow) {
        resPanel.style.display = 'flex';
        resPanel.style.flexBasis = '50%';
        resizer.style.display = 'block';
        editorPanel.style.flexBasis = '50%';
        
        // Refresh CodeMirror layout
        if (window.ideEditor) {
            setTimeout(() => window.ideEditor.refresh(), 50);
        }
        
        // Refresh VisJS plan network if visible
        if (window.planNetwork) {
            setTimeout(() => {
                window.planNetwork.setSize('100%', '100%');
                window.planNetwork.fit();
            }, 80);
        }
    } else {
        resPanel.style.display = 'none';
        resPanel.style.flexBasis = '100%';
        resizer.style.display = 'none';
        editorPanel.style.flexBasis = '100%';
        
        // Refresh CodeMirror layout
        if (window.ideEditor) {
            setTimeout(() => window.ideEditor.refresh(), 50);
        }
    }
}

function initResultsPanelToggle() {
    const btnToggle = document.getElementById('btn-ide-toggle-panel');
    if (btnToggle) {
        btnToggle.addEventListener('click', () => toggleIdeResultsPanel());
    }

    // Wrap query execution functions to auto-reveal bottom results panel
    if (typeof window.executeIdeQuery === 'function') {
        const origExecute = window.executeIdeQuery;
        window.executeIdeQuery = async function() {
            toggleIdeResultsPanel('show');
            return await origExecute.apply(this, arguments);
        };
    }
    
    if (typeof window.generateQueryPlan === 'function') {
        const origPlan = window.generateQueryPlan;
        window.generateQueryPlan = async function() {
            toggleIdeResultsPanel('show');
            return await origPlan.apply(this, arguments);
        };
    }
}

// ── 6. SQL Folding Helper & Registration ─────────────────────────────────────
function foldSqlBeginEnd(cm, start) {
    const lineText = cm.getLine(start.line);
    if (!lineText || !/\bBEGIN\b/i.test(lineText)) return null;

    let depth = 0;
    const lastLine = cm.lastLine();
    for (let i = start.line; i <= lastLine; i++) {
        const text = cm.getLine(i);
        const begins = (text.match(/\bBEGIN\b/gi) || []).length;
        const ends = (text.match(/\bEND\b/gi) || []).length;
        
        if (i === start.line) {
            depth += begins;
        } else {
            depth += begins;
        }
        depth -= ends;

        if (depth <= 0) {
            const endLineText = cm.getLine(i);
            const endCol = endLineText.toUpperCase().indexOf("END") + 3;
            const beginCol = lineText.toUpperCase().indexOf("BEGIN");
            return {
                from: CodeMirror.Pos(start.line, beginCol + 5),
                to: CodeMirror.Pos(i, endCol)
            };
        }
    }
    return null;
}

function initCodeMirrorFolding() {
    if (window.CodeMirror && CodeMirror.fold) {
        CodeMirror.registerHelper("fold", "sql", function(cm, start) {
            // 1. Try BEGIN/END block fold first
            const range = foldSqlBeginEnd(cm, start);
            if (range) return range;
            
            // 2. Fallback to indent fold
            if (CodeMirror.fold.indent) {
                return CodeMirror.fold.indent(cm, start);
            }
            return null;
        });
    }
}

// ── 7. Bootstrap all extensions ──────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
    initExplorerContextMenu();
    initIdeEditorContextMenu();
    initScriptAnalysis();
    initResultsPanelToggle();
    initCodeMirrorFolding();

    // Reset button in the explorer right panel
    const btnResetExplorer = document.getElementById('btn-reset-explorer');
    if (btnResetExplorer) {
        btnResetExplorer.addEventListener('click', () => {
            const searchInput = document.getElementById('search-objects');
            if (searchInput) {
                searchInput.value = '';
                searchInput.dispatchEvent(new Event('input', { bubbles: true }));
            }
            if (typeof hideDetails === 'function') {
                hideDetails();
            }
        });
    }

    // Initialize block highlighting, split resizers, layout tab menus, drag&drop, and sidebar border collapse buttons
    initCodeMirrorBlockHighlighting();
    initWorkspaceSplitResizer();
    initWorkspaceTabContextMenu();
    initWorkspaceTabDragAndDrop();
    initSidebarsCollapseButtons();
});

// ── 8. Split Pane Layout System ──────────────────────────────────────────────
window.workspaceSplitMode = 'tabs';
let isWorkspaceSplitDragging = false;

function initWorkspaceSplitResizer() {
    const resizer = document.getElementById('workspace-layout-split-resizer');
    const container = document.getElementById('workspace-split-container');
    const schemaView = document.getElementById('workspace-schema-view');
    const ideView = document.getElementById('workspace-ide-view');

    if (!resizer || !container || !schemaView || !ideView) return;

    resizer.addEventListener('mousedown', (e) => {
        e.preventDefault();
        isWorkspaceSplitDragging = true;
        document.addEventListener('mousemove', handleWorkspaceSplitDrag);
        document.addEventListener('mouseup', stopWorkspaceSplitDrag);
    });
}

function handleWorkspaceSplitDrag(e) {
    if (!isWorkspaceSplitDragging) return;
    const container = document.getElementById('workspace-split-container');
    const schemaView = document.getElementById('workspace-schema-view');
    const ideView = document.getElementById('workspace-ide-view');
    if (!container || !schemaView || !ideView) return;

    const rect = container.getBoundingClientRect();
    const isHorizontal = (window.workspaceSplitMode === 'right' || window.workspaceSplitMode === 'left');

    if (isHorizontal) {
        const offsetX = e.clientX - rect.left;
        const totalWidth = rect.width;
        let pct = (offsetX / totalWidth) * 100;
        
        if (window.workspaceSplitMode === 'left') {
            pct = 100 - pct;
        }
        
        pct = Math.max(15, Math.min(85, pct));
        schemaView.style.flexBasis = `${pct}%`;
        schemaView.style.width = `${pct}%`;
        ideView.style.flexBasis = `${100 - pct}%`;
        ideView.style.width = `${100 - pct}%`;
    } else {
        const offsetY = e.clientY - rect.top;
        const totalHeight = rect.height;
        let pct = (offsetY / totalHeight) * 100;
        
        if (window.workspaceSplitMode === 'up') {
            pct = 100 - pct;
        }
        
        pct = Math.max(15, Math.min(85, pct));
        schemaView.style.flexBasis = `${pct}%`;
        schemaView.style.height = `${pct}%`;
        ideView.style.flexBasis = `${100 - pct}%`;
        ideView.style.height = `${100 - pct}%`;
    }

    if (window.ideEditor) window.ideEditor.refresh();
    if (window.network) window.network.setSize('100%', '100%');
}

function stopWorkspaceSplitDrag() {
    isWorkspaceSplitDragging = false;
    document.removeEventListener('mousemove', handleWorkspaceSplitDrag);
    document.removeEventListener('mouseup', stopWorkspaceSplitDrag);
}

window.applyWorkspaceSplit = function(mode) {
    window.workspaceSplitMode = mode;
    const container = document.getElementById('workspace-split-container');
    const schemaView = document.getElementById('workspace-schema-view');
    const ideView = document.getElementById('workspace-ide-view');
    const resizer = document.getElementById('workspace-layout-split-resizer');
    
    if (!container || !schemaView || !ideView || !resizer) return;

    schemaView.classList.remove('hidden');
    ideView.classList.remove('hidden');
    
    schemaView.style.order = '';
    ideView.style.order = '';
    resizer.style.order = '';
    
    schemaView.style.flexBasis = '';
    schemaView.style.width = '';
    schemaView.style.height = '';
    
    ideView.style.flexBasis = '';
    ideView.style.width = '';
    ideView.style.height = '';

    const btnSchema = document.getElementById('btn-workspace-schema');
    const btnIde = document.getElementById('btn-workspace-ide');

    if (mode === 'tabs') {
        resizer.style.display = 'none';
        container.style.flexDirection = 'column';
        
        if (window.activeWorkspaceTab === 'ide') {
            schemaView.classList.add('hidden');
            if (btnIde) btnIde.click();
        } else {
            ideView.classList.add('hidden');
            if (btnSchema) btnSchema.click();
        }
        
        switchSidebarToMode(window.activeWorkspaceTab);
    } else {
        resizer.style.display = 'block';
        
        const btnTabIdeAnalysis = document.getElementById('btn-tab-ide-analysis');
        if (btnTabIdeAnalysis) btnTabIdeAnalysis.classList.remove('hidden');
        
        const blocksToggle = document.getElementById('block-highlight-container');
        if (blocksToggle) blocksToggle.classList.remove('hidden');

        const graphControls = [
            document.getElementById('group-view-mode'),
            document.getElementById('group-depth'),
            document.getElementById('group-physics'),
            document.getElementById('btn-fit'),
            document.getElementById('btn-reset'),
            document.getElementById('btn-export')
        ];
        graphControls.forEach(ctrl => {
            if (ctrl) {
                if (ctrl.id === 'group-depth') ctrl.style.display = 'flex';
                else ctrl.style.display = '';
            }
        });

        if (mode === 'right') {
            container.style.flexDirection = 'row';
            resizer.style.cursor = 'col-resize';
            resizer.style.width = '6px';
            resizer.style.height = '100%';
            
            schemaView.style.order = '1';
            resizer.style.order = '2';
            ideView.style.order = '3';
            
            schemaView.style.flexBasis = '50%';
            ideView.style.flexBasis = '50%';
        } else if (mode === 'left') {
            container.style.flexDirection = 'row';
            resizer.style.cursor = 'col-resize';
            resizer.style.width = '6px';
            resizer.style.height = '100%';
            
            ideView.style.order = '1';
            resizer.style.order = '2';
            schemaView.style.order = '3';
            
            ideView.style.flexBasis = '50%';
            schemaView.style.flexBasis = '50%';
        } else if (mode === 'down') {
            container.style.flexDirection = 'column';
            resizer.style.cursor = 'row-resize';
            resizer.style.height = '6px';
            resizer.style.width = '100%';
            
            schemaView.style.order = '1';
            resizer.style.order = '2';
            ideView.style.order = '3';
            
            schemaView.style.flexBasis = '50%';
            ideView.style.flexBasis = '50%';
        } else if (mode === 'up') {
            container.style.flexDirection = 'column';
            resizer.style.cursor = 'row-resize';
            resizer.style.height = '6px';
            resizer.style.width = '100%';
            
            ideView.style.order = '1';
            resizer.style.order = '2';
            schemaView.style.order = '3';
            
            ideView.style.flexBasis = '50%';
            schemaView.style.flexBasis = '50%';
        }
    }

    setTimeout(() => {
        if (window.ideEditor) window.ideEditor.refresh();
        if (window.network) {
            window.network.setSize('100%', '100%');
            window.network.fit();
        }
        if (window.planNetwork) {
            window.planNetwork.setSize('100%', '100%');
            window.planNetwork.fit();
        }
    }, 100);
};

function initWorkspaceTabContextMenu() {
    const tabsContainer = document.querySelector('.workspace-tabs');
    const menu = document.getElementById('workspace-tab-context-menu');
    if (!tabsContainer || !menu) return;

    tabsContainer.addEventListener('contextmenu', (e) => {
        const tabBtn = e.target.closest('.workspace-tab');
        if (!tabBtn) return;
        
        e.preventDefault();
        menu.style.left = `${e.clientX}px`;
        menu.style.top = `${e.clientY}px`;
        menu.classList.remove('hidden');
    });

    document.addEventListener('click', (e) => {
        if (!e.target.closest('#workspace-tab-context-menu')) {
            menu.classList.add('hidden');
        }
    });

    document.getElementById('layout-split-right').addEventListener('click', () => {
        applyWorkspaceSplit('right');
        menu.classList.add('hidden');
    });
    document.getElementById('layout-split-left').addEventListener('click', () => {
        applyWorkspaceSplit('left');
        menu.classList.add('hidden');
    });
    document.getElementById('layout-split-down').addEventListener('click', () => {
        applyWorkspaceSplit('down');
        menu.classList.add('hidden');
    });
    document.getElementById('layout-split-up').addEventListener('click', () => {
        applyWorkspaceSplit('up');
        menu.classList.add('hidden');
    });
    document.getElementById('layout-restore').addEventListener('click', () => {
        applyWorkspaceSplit('tabs');
        menu.classList.add('hidden');
    });
}

function initWorkspaceTabDragAndDrop() {
    const btnSchema = document.getElementById('btn-workspace-schema');
    const btnIde = document.getElementById('btn-workspace-ide');
    const container = document.getElementById('workspace-split-container');
    
    if (!btnSchema || !btnIde || !container) return;

    btnSchema.setAttribute('draggable', 'true');
    btnIde.setAttribute('draggable', 'true');

    btnSchema.addEventListener('dragstart', (e) => {
        e.dataTransfer.setData("text/plain", e.target.id);
        e.dataTransfer.effectAllowed = "move";
    });
    btnIde.addEventListener('dragstart', (e) => {
        e.dataTransfer.setData("text/plain", e.target.id);
        e.dataTransfer.effectAllowed = "move";
    });

    container.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        container.style.outline = "2px dashed var(--accent-indigo)";
        container.style.outlineOffset = "-4px";
    });

    const removeOutline = () => {
        container.style.outline = "";
        container.style.outlineOffset = "";
    };

    container.addEventListener('dragleave', removeOutline);
    container.addEventListener('dragend', removeOutline);

    container.addEventListener('drop', (e) => {
        e.preventDefault();
        removeOutline();
        
        const rect = container.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        const w = rect.width;
        const h = rect.height;

        const distLeft = x;
        const distRight = w - x;
        const distTop = y;
        const distBottom = h - y;

        const minDist = Math.min(distLeft, distRight, distTop, distBottom);
        let targetSplit = 'tabs';
        
        if (minDist === distLeft) targetSplit = 'left';
        else if (minDist === distRight) targetSplit = 'right';
        else if (minDist === distTop) targetSplit = 'up';
        else if (minDist === distBottom) targetSplit = 'down';
        
        applyWorkspaceSplit(targetSplit);
    });
}

// ── 9. Left and Right Sidebar Manual Collapse System ─────────────────────────
window.leftSidebarManuallyCollapsed = false;
window.rightSidebarManuallyCollapsed = false;

window.toggleLeftSidebar = function(forceState) {
    const sidebar = document.getElementById('left-sidebar');
    const btn = document.getElementById('btn-collapse-left');
    const resizer = document.getElementById('left-resizer');
    if (!sidebar) return;

    const isHidden = sidebar.classList.contains('hidden');
    const shouldHide = (forceState === 'hide') || (forceState !== 'show' && !isHidden);

    if (shouldHide) {
        sidebar.classList.add('hidden');
        window.leftSidebarManuallyCollapsed = true;
        if (btn) btn.textContent = '▶';
        if (resizer) resizer.style.display = 'block'; // Keep resizer visible
    } else {
        sidebar.classList.remove('hidden');
        window.leftSidebarManuallyCollapsed = false;
        if (btn) btn.textContent = '◀';
    }
    
    // Refresh VisJS schema layout
    if (window.network) {
        setTimeout(() => {
            window.network.setSize('100%', '100%');
            window.network.fit();
        }, 50);
    }
};

window.toggleRightSidebar = function(forceState) {
    const sidebar = document.getElementById('panel-objects');
    const btn = document.getElementById('btn-collapse-right');
    const resizer = document.getElementById('right-resizer');
    if (!sidebar) return;

    const isHidden = sidebar.classList.contains('hidden');
    const shouldHide = (forceState === 'hide') || (forceState !== 'show' && !isHidden);

    if (shouldHide) {
        sidebar.classList.add('hidden');
        window.rightSidebarManuallyCollapsed = true;
        if (btn) btn.textContent = '◀';
        if (resizer) resizer.style.display = 'block'; // Keep resizer visible
    } else {
        sidebar.classList.remove('hidden');
        window.rightSidebarManuallyCollapsed = false;
        if (btn) btn.textContent = '▶';
    }
    
    if (window.network) {
        setTimeout(() => {
            window.network.setSize('100%', '100%');
            window.network.fit();
        }, 50);
    }
};

function initSidebarsCollapseButtons() {
    const btnLeft = document.getElementById('btn-collapse-left');
    if (btnLeft) {
        btnLeft.addEventListener('mousedown', (e) => e.stopPropagation());
        btnLeft.addEventListener('click', (e) => {
            e.stopPropagation();
            window.toggleLeftSidebar();
        });
    }

    const btnRight = document.getElementById('btn-collapse-right');
    if (btnRight) {
        btnRight.addEventListener('mousedown', (e) => e.stopPropagation());
        btnRight.addEventListener('click', (e) => {
            e.stopPropagation();
            window.toggleRightSidebar();
        });
    }

    // Auto-expand sidebars if dragged from collapsed state
    const leftResizer = document.getElementById('left-resizer');
    const leftSidebar = document.getElementById('left-sidebar');
    if (leftResizer && leftSidebar) {
        leftResizer.addEventListener('mousedown', (e) => {
            if (e.target.closest('.resizer-collapse-btn')) return;
            if (leftSidebar.classList.contains('hidden')) {
                leftSidebar.classList.remove('hidden');
                window.leftSidebarManuallyCollapsed = false;
                if (btnLeft) btnLeft.textContent = '◀';
            }
        });
    }

    const rightResizer = document.getElementById('right-resizer');
    const rightSidebar = document.getElementById('panel-objects');
    if (rightResizer && rightSidebar) {
        rightResizer.addEventListener('mousedown', (e) => {
            if (e.target.closest('.resizer-collapse-btn')) return;
            if (rightSidebar.classList.contains('hidden')) {
                rightSidebar.classList.remove('hidden');
                window.rightSidebarManuallyCollapsed = false;
                if (btnRight) btnRight.textContent = '▶';
            }
        });
    }
}

// ── 10. Local Filesystem, Tabs, Minimap, and Diff Systems ─────────────────────────

// Open files array structure: { path: string, name: string, content: string, isDirty: boolean, fileType: string }
window.openFiles = [];
window.activeFile = null;
window.selectedScriptsDir = "";
window.activeFolderForCreation = "";
window.collapsedFolders = new Set();

// Minimap configuration state
window.minimapZoomLevel = 3; // base font size in px
window.minimapVisible = true;

document.addEventListener('DOMContentLoaded', () => {
    initFilesystemEvents();
    initMinimapEvents();
    initDiffViewerEvents();
    initTabsEvents();
    
    // Coordinate sidebar tab switching across all tabs including Files
    const allTabButtons = document.querySelectorAll('.sidebar-tab');
    allTabButtons.forEach(btn => {
        btn.addEventListener('click', (e) => {
            // Hide all tab panes
            document.querySelectorAll('.sidebar-scrollable > .tab-pane').forEach(pane => {
                pane.classList.add('hidden');
            });
            // Deactivate all tab headers
            allTabButtons.forEach(b => b.classList.remove('active'));
            
            // Show target tab pane
            const targetId = btn.id.replace('btn-tab-', 'tab-content-');
            const targetPane = document.getElementById(targetId);
            if (targetPane) {
                targetPane.classList.remove('hidden');
                btn.classList.add('active');
            }
        });
    });

    // Auto-show/hide file manager and tabs on workspace toggles
    const btnWorkspaceIde = document.getElementById('btn-workspace-ide');
    const btnWorkspaceSchema = document.getElementById('btn-workspace-schema');
    const btnTabFiles = document.getElementById('btn-tab-files');
    
    if (btnWorkspaceIde) {
        btnWorkspaceIde.addEventListener('click', () => {
            if (btnTabFiles) btnTabFiles.classList.remove('hidden');
        });
    }
    
    if (btnWorkspaceSchema) {
        btnWorkspaceSchema.addEventListener('click', () => {
            if (btnTabFiles) btnTabFiles.classList.add('hidden');
        });
    }
    
    // Setup DDL export item in context menu
    setupExplorerDdlExportOption();
});

// 10b. File Manager Tree & Selection Logic
function initFilesystemEvents() {
    const btnSelectDir = document.getElementById('btn-select-scripts-dir');
    const btnCreateFile = document.getElementById('btn-create-file');
    const btnCreateFolder = document.getElementById('btn-create-folder');
    const btnFolderHistory = document.getElementById('btn-folder-history');
    
    if (btnSelectDir) {
        btnSelectDir.addEventListener('click', async () => {
            try {
                const response = await fetch('/api/files/select-dir', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ path: "" })
                });
                const result = await response.json();
                if (result.success) {
                    window.selectedScriptsDir = result.path;
                    window.activeFolderForCreation = result.path;
                    
                    document.getElementById('current-scripts-dir-container').classList.remove('hidden');
                    document.getElementById('current-scripts-dir-text').textContent = result.path;
                    document.getElementById('file-manager-toolbar').classList.remove('hidden');
                    document.getElementById('files-placeholder').classList.add('hidden');
                    
                    refreshFilesTree();
                } else {
                    alert('Ошибка при выборе папки: ' + result.detail);
                }
            } catch (err) {
                console.error(err);
                alert('Не удалось связаться с сервером для выбора папки.');
            }
        });
    }
    
    if (btnCreateFile) {
        btnCreateFile.addEventListener('click', async () => {
            if (!window.selectedScriptsDir) return;
            let name = prompt('Введите имя нового файла:');
            if (!name) return;
            if (!name.toLowerCase().endsWith('.sql') && !name.includes('.')) {
                name += '.sql';
            }
            
            const targetFolder = window.activeFolderForCreation || window.selectedScriptsDir;
            try {
                const res = await fetch('/api/files/create', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ parent_path: targetFolder, name: name, is_dir: false })
                });
                const result = await res.json();
                if (result.success) {
                    refreshFilesTree();
                    openFileInEditor(result.path);
                } else {
                    alert('Ошибка: ' + result.detail);
                }
            } catch (err) {
                console.error(err);
            }
        });
    }
    
    if (btnCreateFolder) {
        btnCreateFolder.addEventListener('click', async () => {
            if (!window.selectedScriptsDir) return;
            const name = prompt('Введите имя новой папки:');
            if (!name) return;
            
            const targetFolder = window.activeFolderForCreation || window.selectedScriptsDir;
            try {
                const res = await fetch('/api/files/create', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ parent_path: targetFolder, name: name, is_dir: true })
                });
                const result = await res.json();
                if (result.success) {
                    refreshFilesTree();
                } else {
                    alert('Ошибка: ' + result.detail);
                }
            } catch (err) {
                console.error(err);
            }
        });
    }
    
    if (btnFolderHistory) {
        btnFolderHistory.addEventListener('click', () => {
            if (!window.selectedScriptsDir) return;
            showHistoryModal(window.selectedScriptsDir, null);
        });
    }

    const btnSidebarSave = document.getElementById('btn-sidebar-save');
    if (btnSidebarSave) {
        btnSidebarSave.addEventListener('click', () => {
            saveActiveFile();
        });
    }

    const btnSidebarRevert = document.getElementById('btn-sidebar-revert');
    if (btnSidebarRevert) {
        btnSidebarRevert.addEventListener('click', () => {
            if (window.activeFile) {
                if (confirm(`Отменить все несохраненные изменения в файле ${window.activeFile.name}?`)) {
                    if (window.ideEditor) {
                        window.ideEditor.setValue(window.activeFile.content || '');
                    }
                    window.activeFile.isDirty = false;
                    refreshTabsLayout();
                    refreshFilesTree();
                    updateFileBufferActionsToolbar();
                }
            }
        });
    }

    // Auto-load saved directory from file search settings
    (async () => {
        try {
            const res = await fetch('/api/settings/file-search');
            const data = await res.json();
            if (data.success && data.settings && data.settings.scan_dir) {
                const savedDir = data.settings.scan_dir.trim();
                if (savedDir) {
                    window.selectedScriptsDir = savedDir;
                    window.activeFolderForCreation = savedDir;
                    const dirContainer = document.getElementById('current-scripts-dir-container');
                    const dirText = document.getElementById('current-scripts-dir-text');
                    const toolbar = document.getElementById('file-manager-toolbar');
                    const placeholder = document.getElementById('files-placeholder');
                    if (dirContainer) dirContainer.classList.remove('hidden');
                    if (dirText) dirText.textContent = savedDir;
                    if (toolbar) toolbar.classList.remove('hidden');
                    if (placeholder) placeholder.classList.add('hidden');
                    refreshFilesTree();
                }
            }
        } catch (e) {
            console.warn('Could not auto-load saved scripts dir:', e);
        }
    })();
}

async function refreshFilesTree() {
    if (!window.selectedScriptsDir) return;
    try {
        const res = await fetch(`/api/files/list?path=${encodeURIComponent(window.selectedScriptsDir)}`);
        const result = await res.json();
        if (result.success) {
            const rootContainer = document.getElementById('files-tree-root');
            rootContainer.innerHTML = '';
            renderTreeNodes(result.tree, rootContainer);
        }
    } catch (err) {
        console.error(err);
    }
}

function renderTreeNodes(nodes, container) {
    nodes.forEach(node => {
        const li = document.createElement('li');
        li.style.margin = '2px 0';
        
        const nodeDiv = document.createElement('div');
        nodeDiv.className = 'files-tree-node';
        if (node.is_dir && window.activeFolderForCreation === node.path) {
            nodeDiv.classList.add('active-folder');
        }
        if (!node.is_dir && window.activeFile && window.activeFile.path === node.path) {
            nodeDiv.classList.add('active-file');
        }
        
        // Icons based on type classification
        let iconHtml = '';
        if (node.is_dir) {
            iconHtml = `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="color: #fbbf24;"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>`;
        } else {
            iconHtml = getSqlFileIcon(node.file_type);
        }
        
        const displayName = node.is_dir ? node.name : node.name.replace(/\.sql$/i, '');
        nodeDiv.innerHTML = `
            ${iconHtml}
            <span style="flex-grow: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${displayName}</span>
        `;
        
        // Add action icons on hover (e.g. Delete icon)
        const actionsDiv = document.createElement('div');
        actionsDiv.style.display = 'none';
        actionsDiv.style.alignItems = 'center';
        actionsDiv.style.gap = '4px';
        
        if (!node.is_dir) {
            const btnFileHistory = document.createElement('span');
            btnFileHistory.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>`;
            btnFileHistory.style.color = 'var(--accent-indigo)';
            btnFileHistory.style.cursor = 'pointer';
            btnFileHistory.title = 'История файла';
            btnFileHistory.style.marginRight = '4px';
            
            btnFileHistory.addEventListener('click', (e) => {
                e.stopPropagation();
                showHistoryModal(window.selectedScriptsDir, node.path);
            });
            actionsDiv.appendChild(btnFileHistory);
        }

        const btnDelete = document.createElement('span');
        btnDelete.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>`;
        btnDelete.style.color = '#ef4444';
        btnDelete.style.cursor = 'pointer';
        btnDelete.title = 'Удалить';
        
        btnDelete.addEventListener('click', async (e) => {
            e.stopPropagation();
            if (!confirm(`Вы действительно хотите удалить ${node.name}?`)) return;
            
            try {
                const res = await fetch('/api/files/delete', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ path: node.path })
                });
                const result = await res.json();
                if (result.success) {
                    // If open tab, close it
                    closeFileTab(node.path);
                    refreshFilesTree();
                } else {
                    alert('Ошибка при удалении: ' + result.detail);
                }
            } catch (err) {
                console.error(err);
            }
        });
        
        actionsDiv.appendChild(btnDelete);
        nodeDiv.appendChild(actionsDiv);
        
        nodeDiv.addEventListener('mouseenter', () => { actionsDiv.style.display = 'flex'; });
        nodeDiv.addEventListener('mouseleave', () => { actionsDiv.style.display = 'none'; });
        
        nodeDiv.addEventListener('click', (e) => {
            e.stopPropagation();
            if (node.is_dir) {
                window.activeFolderForCreation = node.path;
                // Highlight active folder
                document.querySelectorAll('.files-tree-node').forEach(el => el.classList.remove('active-folder'));
                nodeDiv.classList.add('active-folder');
                
                // Toggle expand state
                const childrenContainer = li.querySelector('ul');
                if (childrenContainer) {
                    const isCollapsed = childrenContainer.style.display === 'none';
                    childrenContainer.style.display = isCollapsed ? 'block' : 'none';
                    if (isCollapsed) {
                        window.collapsedFolders.delete(node.path);
                    } else {
                        window.collapsedFolders.add(node.path);
                    }
                }
            } else {
                openFileInEditor(node.path);
            }
        });
        
        li.appendChild(nodeDiv);
        
        if (node.is_dir && node.children && node.children.length > 0) {
            const ul = document.createElement('ul');
            ul.className = 'files-tree-children';
            
            // Check persistence state
            const isCollapsed = window.collapsedFolders.has(node.path);
            ul.style.display = isCollapsed ? 'none' : 'block';
            
            renderTreeNodes(node.children, ul);
            li.appendChild(ul);
        }
        
        container.appendChild(li);
    });
}

function getSqlFileIcon(type) {
    let color = 'var(--text-muted)';
    let letter = 'S';
    if (type === 'table') { color = '#10b981'; letter = 'T'; }
    else if (type === 'procedure') { color = '#3b82f6'; letter = 'P'; }
    else if (type === 'view') { color = '#a855f7'; letter = 'V'; }
    else if (type === 'function') { color = '#f59e0b'; letter = 'F'; }
    else if (type === 'trigger') { color = '#ec4899'; letter = 'R'; }
    else if (type === 'index') { color = '#06b6d4'; letter = 'I'; }
    else if (type === 'mixed') { color = '#8b5cf6'; letter = 'M'; }
    
    return `<span style="width: 12px; height: 12px; border-radius: 2px; background: ${color}; color: #fff; font-size: 8px; font-weight: bold; display: inline-flex; align-items: center; justify-content: center; margin-right: 2px;">${letter}</span>`;
}

// 10c. Open Files, Tabs, and Changes State Management
function initTabsEvents() {
    const btnCreateTab = document.getElementById('btn-create-tab');
    if (btnCreateTab) {
        btnCreateTab.addEventListener('click', () => {
            openNewUntitledTab();
        });
    }
    
    // Save hotkey Ctrl+S handler
    document.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === 's') {
            e.preventDefault();
            saveActiveFile();
        }
    });
}

function openNewUntitledTab() {
    const untitledCount = window.openFiles.filter(f => f.path.startsWith('untitled_')).length + 1;
    const path = `untitled_${untitledCount}`;
    const name = `скрипт_${untitledCount}.sql`;
    
    const newFile = {
        path: path,
        name: name,
        content: '',
        isDirty: false,
        fileType: 'script'
    };
    
    window.openFiles.push(newFile);
    switchActiveTab(newFile);
}

async function openFileInEditor(path) {
    // Check if already open
    let file = window.openFiles.find(f => f.path === path);
    if (!file) {
        try {
            const res = await fetch(`/api/files/read?path=${encodeURIComponent(path)}`);
            const result = await res.json();
            if (result.success) {
                // Determine file type from backend list structure if found, or fetch it
                file = {
                    path: path,
                    name: path.split(/[\\/]/).pop(),
                    content: result.content,
                    isDirty: false,
                    fileType: 'script' // classification will run on write
                };
                window.openFiles.push(file);
            } else {
                alert('Не удалось прочитать файл: ' + result.detail);
                return;
            }
        } catch (err) {
            console.error(err);
            return;
        }
    }
    switchActiveTab(file);
}

function switchActiveTab(file) {
    // Store current content into previous active file buffer only if switching to a different file
    if (window.activeFile && window.activeFile !== file && window.ideEditor) {
        const currentText = window.ideEditor.getValue();
        if (window.activeFile.content !== currentText) {
            window.activeFile.content = currentText;
            window.activeFile.isDirty = true;
        }
    }
    
    window.activeFile = file;
    
    if (window.ideEditor) {
        window.ideEditor.setValue(file.content || '');
        // Clear CodeMirror history to prevent undoing across file switches
        window.ideEditor.clearHistory();
    }
    
    // Highlight files tree node
    document.querySelectorAll('.files-tree-node').forEach(el => el.classList.remove('active-file'));
    refreshTabsLayout();
    
    // Refresh tree highlights
    refreshFilesTree();
    
    // Trigger block analyses on switch
    if (window.ideEditor) {
        syncMinimapContent();
        triggerScriptAnalysisAuto();
    }
    
    updateFileBufferActionsToolbar();
}

function closeFileTab(path) {
    const idx = window.openFiles.findIndex(f => f.path === path);
    if (idx === -1) return;
    
    const fileToClose = window.openFiles[idx];
    if (fileToClose.isDirty) {
        if (!confirm(`Файл ${fileToClose.name} изменен. Закрыть без сохранения?`)) return;
    }
    
    window.openFiles.splice(idx, 1);
    
    if (window.activeFile && window.activeFile.path === path) {
        if (window.openFiles.length > 0) {
            // switch to previous tab
            switchActiveTab(window.openFiles[Math.max(0, idx - 1)]);
        } else {
            window.activeFile = null;
            if (window.ideEditor) window.ideEditor.setValue('');
            refreshTabsLayout();
        }
    } else {
        refreshTabsLayout();
    }
    
    updateFileBufferActionsToolbar();
}

function refreshTabsLayout() {
    const tabsContainer = document.getElementById('ide-editor-tabs');
    if (!tabsContainer) return;
    
    // Remove all tabs, keep only btn-create-tab
    const btnCreate = document.getElementById('btn-create-tab');
    tabsContainer.innerHTML = '';
    
    window.openFiles.forEach(file => {
        const tab = document.createElement('div');
        tab.className = 'editor-tab';
        if (window.activeFile && window.activeFile.path === file.path) {
            tab.classList.add('active');
        }
        
        const isDirty = file.isDirty || (window.activeFile && window.activeFile.path === file.path && window.ideEditor && window.ideEditor.getValue() !== file.content);
        
        let dirtyHtml = '';
        if (isDirty) {
            dirtyHtml = `<span class="editor-tab-dirty" title="Не сохранено"></span>`;
        }
        
        const tabDisplayName = file.name.replace(/\.sql$/i, '');
        tab.innerHTML = `
            ${getSqlFileIcon(file.fileType)}
            <span style="max-width: 100px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${tabDisplayName}</span>
            ${dirtyHtml}
            <span class="editor-tab-close">×</span>
        `;
        
        tab.addEventListener('click', (e) => {
            if (e.target.classList.contains('editor-tab-close')) {
                e.stopPropagation();
                closeFileTab(file.path);
            } else {
                switchActiveTab(file);
            }
        });
        
        tab.addEventListener('auxclick', (e) => {
            if (e.button === 1) { // Middle click / scroll wheel click
                e.stopPropagation();
                e.preventDefault();
                closeFileTab(file.path);
            }
        });
        
        tab.addEventListener('mousedown', (e) => {
            if (e.button === 1) { // Prevent browser auto-scroll overlay on middle click
                e.preventDefault();
            }
        });
        
        tabsContainer.appendChild(tab);
    });
    
    // Append back btnCreate
    if (btnCreate) tabsContainer.appendChild(btnCreate);
}

// Safely initialize editor event listeners once CodeMirror is fully loaded
window.onIdeEditorInitialized = function() {
    if (!window.ideEditor) return;
    
    // Bind Ctrl+S directly inside CodeMirror
    const existingKeys = window.ideEditor.getOption("extraKeys") || {};
    window.ideEditor.setOption("extraKeys", {
        ...existingKeys,
        "Ctrl-S": function(cm) {
            saveActiveFile();
        },
        "Cmd-S": function(cm) {
            saveActiveFile();
        }
    });

    // Bind Undo / Redo toolbar button listeners
    const btnIdeUndo = document.getElementById('btn-ide-undo');
    if (btnIdeUndo) {
        btnIdeUndo.onclick = () => {
            if (window.ideEditor) window.ideEditor.undo();
        };
    }
    const btnIdeRedo = document.getElementById('btn-ide-redo');
    if (btnIdeRedo) {
        btnIdeRedo.onclick = () => {
            if (window.ideEditor) window.ideEditor.redo();
        };
    }
    
    window.ideEditor.on('change', () => {
        if (window.activeFile) {
            const currentText = window.ideEditor.getValue();
            const wasDirty = window.activeFile.isDirty;
            window.activeFile.isDirty = (window.activeFile.content !== currentText);
            
            if (wasDirty !== window.activeFile.isDirty) {
                refreshTabsLayout();
            }
            updateFileBufferActionsToolbar();
        }
        syncMinimapContent();
    });
    
    window.ideEditor.on('scroll', () => {
        updateMinimapViewport();
    });
    
    syncMinimapContent();
};

if (window.ideEditor) {
    window.onIdeEditorInitialized();
}

// Save active file
async function saveActiveFile() {
    if (!window.activeFile) return;
    
    // Check if it's a Custom Script (stored in local SQLite DB)
    if (window.activeFile.isCustomScript || (window.activeFile.path && window.activeFile.path.startsWith('custom_script_'))) {
        const text = window.ideEditor.getValue();
        try {
            const scriptId = window.activeFile.customScriptId;
            const scriptName = window.activeFile.name.replace(/\.sql$/i, '');
            const res = await fetch('/api/custom-scripts/save', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    id: scriptId || null,
                    name: scriptName,
                    sql_content: text
                })
            });
            const result = await res.json();
            if (result.success) {
                window.activeFile.content = text;
                window.activeFile.isDirty = false;
                if (result.script && result.script.id) {
                    window.activeFile.customScriptId = result.script.id;
                    window.activeFile.path = `custom_script_${result.script.id}`;
                    window.activeFile.name = `${result.script.name}.sql`;
                }
                refreshTabsLayout();
                if (typeof loadCustomScripts === 'function') {
                    loadCustomScripts();
                }
                updateFileBufferActionsToolbar();
            } else {
                alert('Ошибка сохранения скрипта: ' + (result.detail || 'Неизвестная ошибка'));
            }
        } catch (err) {
            alert('Ошибка сохранения скрипта: ' + err.message);
        }
        return;
    }
    
    // Check if not dirty and already a real file on disk - skip operation
    if (!window.activeFile.isDirty && !window.activeFile.path.startsWith('untitled_')) {
        console.log('File is already saved, skipping save API call');
        return;
    }
    
    let targetPath = window.activeFile.path;
    let name = window.activeFile.name;
    
    // If it's an untitled tab, ask where to save
    if (window.activeFile.path.startsWith('untitled_')) {
        if (!window.selectedScriptsDir) {
            alert('Сначала выберите папку хранения скриптов!');
            return;
        }
        let inputName = prompt('Сохранить как (имя файла):', window.activeFile.name.replace(/\.sql$/i, ''));
        if (!inputName) return;
        
        // Force .sql extension
        if (!inputName.toLowerCase().endsWith('.sql') && !inputName.includes('.')) {
            inputName += '.sql';
        } else if (!inputName.toLowerCase().endsWith('.sql')) {
            inputName = inputName.replace(/\.[a-zA-Z0-9]+$/, '') + '.sql';
        }
        
        targetPath = window.selectedScriptsDir + '/' + inputName;
        name = inputName;
        
        // Check if file already exists
        try {
            const checkRes = await fetch(`/api/files/exists?path=${encodeURIComponent(targetPath)}`);
            const checkResult = await checkRes.json();
            if (checkResult.exists) {
                const choice = prompt(
                    `Файл "${name.replace(/\.sql$/i, '')}" уже существует!\n\n` +
                    `Введите "replace" - чтобы заменить файл\n` +
                    `Введите новое имя - чтобы сохранить под другим именем\n` +
                    `Или нажмите "Отмена" для отмены.`,
                    name.replace(/\.sql$/i, '')
                );
                if (choice === null) return; // Cancel saving
                if (choice.trim().toLowerCase() === 'replace') {
                    // Overwrite
                } else if (choice.trim() !== '') {
                    let newName = choice.trim();
                    if (!newName.toLowerCase().endsWith('.sql')) newName += '.sql';
                    name = newName;
                    targetPath = window.selectedScriptsDir + '/' + newName;
                } else {
                    return;
                }
            }
        } catch (err) {
            console.error('Error checking file existence:', err);
        }
        
        window.activeFile.path = targetPath;
        window.activeFile.name = name;
    }
    
    const text = window.ideEditor.getValue();
    try {
        const res = await fetch('/api/files/write', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ path: window.activeFile.path, content: text })
        });
        const result = await res.json();
        if (result.success) {
            window.activeFile.content = text;
            window.activeFile.isDirty = false;
            
            // Re-classify tab file type dynamically
            const classificationRes = await fetch(`/api/files/list?path=${encodeURIComponent(window.selectedScriptsDir)}`);
            const classificationResult = await classificationRes.json();
            if (classificationResult.success) {
                // Find node
                const flatFind = (arr) => {
                    for (const n of arr) {
                        if (n.path === window.activeFile.path) return n.file_type;
                        if (n.children) {
                            const ft = flatFind(n.children);
                            if (ft) return ft;
                        }
                    }
                    return null;
                };
                const ft = flatFind(classificationResult.tree);
                if (ft) window.activeFile.fileType = ft;
            }
            
            refreshTabsLayout();
            refreshFilesTree();
            updateFileBufferActionsToolbar();
        } else {
            alert('Ошибка сохранения: ' + result.detail);
        }
    } catch (err) {
        console.error(err);
        alert('Ошибка связи с сервером при сохранении.');
    }
}

// Helper: trigger script analysis automatically on switch/change
function triggerScriptAnalysisAuto() {
    const btnAnalyze = document.getElementById('btn-analyze-script');
    const placeholder = document.getElementById('script-analysis-placeholder');
    const resultPane = document.getElementById('script-analysis-result');
    if (btnAnalyze && resultPane && !resultPane.classList.contains('hidden')) {
        btnAnalyze.click();
    }
}

// 10d. Absolute Minimap Overlay Controller
function initMinimapEvents() {
    const btnZoomIn = document.getElementById('btn-minimap-zoom-in');
    const btnZoomOut = document.getElementById('btn-minimap-zoom-out');
    const btnToggle = document.getElementById('btn-minimap-toggle');
    const btnToolbarToggle = document.getElementById('btn-ide-toggle-minimap');
    const minimapContainer = document.getElementById('ide-minimap-container');
    const viewport = document.getElementById('ide-minimap-viewport');
    
    if (btnZoomIn) {
        btnZoomIn.addEventListener('click', (e) => {
            e.stopPropagation();
            window.minimapZoomLevel = Math.min(6, window.minimapZoomLevel + 0.5);
            const content = document.getElementById('ide-minimap-content');
            if (content) {
                content.style.fontSize = window.minimapZoomLevel + 'px';
                content.style.lineHeight = window.minimapZoomLevel + 'px';
            }
            updateMinimapViewport();
        });
    }
    
    if (btnZoomOut) {
        btnZoomOut.addEventListener('click', (e) => {
            e.stopPropagation();
            window.minimapZoomLevel = Math.max(1.5, window.minimapZoomLevel - 0.5);
            const content = document.getElementById('ide-minimap-content');
            if (content) {
                content.style.fontSize = window.minimapZoomLevel + 'px';
                content.style.lineHeight = window.minimapZoomLevel + 'px';
            }
            updateMinimapViewport();
        });
    }
    
    const hideMinimap = () => {
        if (minimapContainer) minimapContainer.style.display = 'none';
        window.minimapVisible = false;
    };
    
    const showMinimap = () => {
        if (minimapContainer) {
            minimapContainer.style.display = 'flex';
            syncMinimapContent();
        }
        window.minimapVisible = true;
    };
    
    if (btnToggle) {
        btnToggle.addEventListener('click', (e) => {
            e.stopPropagation();
            hideMinimap();
        });
    }
    
    if (btnToolbarToggle) {
        btnToolbarToggle.addEventListener('click', () => {
            if (window.minimapVisible) {
                hideMinimap();
            } else {
                showMinimap();
            }
        });
    }
    
    // Viewport drag scrolling
    let isDragging = false;
    let startY = 0;
    let startScrollTop = 0;
    
    if (viewport) {
        viewport.addEventListener('mousedown', (e) => {
            e.stopPropagation();
            e.preventDefault();
            isDragging = true;
            startY = e.clientY;
            if (window.ideEditor) {
                startScrollTop = window.ideEditor.getScrollInfo().top;
            }
            viewport.style.cursor = 'grabbing';
        });
        
        document.addEventListener('mousemove', (e) => {
            if (!isDragging || !window.ideEditor) return;
            
            const dy = e.clientY - startY;
            const scrollInfo = window.ideEditor.getScrollInfo();
            const containerHeight = minimapContainer.clientHeight - 24;
            const ratio = scrollInfo.height / containerHeight;
            
            window.ideEditor.scrollTo(null, startScrollTop + (dy * ratio));
        });
        
        document.addEventListener('mouseup', () => {
            if (isDragging) {
                isDragging = false;
                viewport.style.cursor = 'grab';
            }
        });

        // Forward scroll wheel event to CodeMirror editor when mouse wheel is rolled over the minimap
        minimapContainer.addEventListener('wheel', (e) => {
            if (window.ideEditor) {
                e.preventDefault();
                const scrollInfo = window.ideEditor.getScrollInfo();
                window.ideEditor.scrollTo(null, scrollInfo.top + e.deltaY);
            }
        }, { passive: false });
    }
}

function syncMinimapContent() {
    const minimapContent = document.getElementById('ide-minimap-content');
    const container = document.getElementById('ide-minimap-container');
    if (!minimapContent || !window.ideEditor || !container || container.style.display === 'none') return;
    
    minimapContent.textContent = window.ideEditor.getValue() || '';
    updateMinimapViewport();
}

function updateMinimapViewport() {
    const viewport = document.getElementById('ide-minimap-viewport');
    const content = document.getElementById('ide-minimap-content');
    const container = document.getElementById('ide-minimap-container');
    if (!viewport || !content || !window.ideEditor || !container || container.style.display === 'none') return;
    
    const scrollInfo = window.ideEditor.getScrollInfo();
    const editorHeight = scrollInfo.clientHeight;
    const totalHeight = scrollInfo.height;
    const scrollTop = scrollInfo.top;
    
    const containerHeight = container.clientHeight - 24; // offset header
    const contentHeight = content.scrollHeight;
    
    let ratio = 1;
    if (totalHeight > 0) {
        ratio = containerHeight / totalHeight;
    }
    
    let vpHeight = editorHeight * ratio;
    let vpTop = scrollTop * ratio;
    
    if (vpHeight < 15) vpHeight = 15;
    if (vpHeight > containerHeight) vpHeight = containerHeight;
    
    viewport.style.top = (vpTop + 24) + 'px';
    viewport.style.height = vpHeight + 'px';
    
    if (contentHeight > containerHeight) {
        const contentScrollTop = scrollTop * (contentHeight - containerHeight) / (totalHeight - editorHeight);
        content.style.transform = `translateY(${-contentScrollTop}px)`;
    } else {
        content.style.transform = 'none';
    }
}

// 10e. Save Database Explorer Object DDL directly to chosen scripts folder
function setupExplorerDdlExportOption() {
    // Add menu option inside Custom Context Menu render hooks
    const menu = document.getElementById('custom-context-menu');
    if (!menu) return;
    
    // Add custom menu option dynamically
    const observer = new MutationObserver(() => {
        const existingExport = document.getElementById('ctx-export-file');
        if (existingExport) return;
        
        // Find Routine / Table launch controls in context menu
        const ctxShowData = document.getElementById('ctx-show-data');
        const ctxRunRoutine = document.getElementById('ctx-run-routine');
        
        const targetElement = ctxShowData || ctxRunRoutine;
        if (targetElement) {
            const li = document.createElement('li');
            li.id = 'ctx-export-file';
            li.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="margin-right: 8px; vertical-align: middle;"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"></path><polyline points="17 21 17 13 7 13 7 21"></polyline><polyline points="7 3 7 8 15 8"></polyline></svg>Сохранить DDL в файл...`;
            
            li.addEventListener('click', async () => {
                menu.classList.add('hidden');
                
                if (!window.selectedScriptsDir) {
                    alert('Сначала выберите рабочую папку в левой вкладке "Файлы"!');
                    return;
                }
                
                // Fetch the object DDL (from current active details view code block)
                const codeBlock = document.getElementById('modal-code-block') || document.querySelector('#pane-cols pre') || document.querySelector('#pane-deps pre');
                let codeText = '';
                if (window.ideEditor) {
                    // fallback or read from details pane DDL text content
                    const detailsCode = document.getElementById('details-body');
                    if (detailsCode) {
                        const pre = detailsCode.querySelector('pre');
                        if (pre) codeText = pre.textContent;
                    }
                }
                
                if (!codeText) {
                    alert('Не удалось извлечь DDL скрипт выбранного объекта.');
                    return;
                }
                
                // Resolve object name automatically
                let objName = 'object';
                if (typeof contextMenuObjectName !== 'undefined' && contextMenuObjectName) {
                    objName = contextMenuObjectName;
                }
                let name = objName + '.sql';
                let targetPath = window.selectedScriptsDir + '/' + name;
                
                // Check if file already exists
                try {
                    const checkRes = await fetch(`/api/files/exists?path=${encodeURIComponent(targetPath)}`);
                    const checkResult = await checkRes.json();
                    if (checkResult.exists) {
                        const choice = prompt(
                            `Файл DDL "${name.replace(/\.sql$/i, '')}" уже существует!\n\n` +
                            `Введите "replace" - чтобы заменить файл\n` +
                            `Введите новое имя - чтобы сохранить под другим именем\n` +
                            `Или нажмите "Отмена" для отмены.`,
                            name.replace(/\.sql$/i, '')
                        );
                        if (choice === null) return; // Cancel saving
                        if (choice.trim().toLowerCase() === 'replace') {
                            // Overwrite
                        } else if (choice.trim() !== '') {
                            let newName = choice.trim();
                            if (!newName.toLowerCase().endsWith('.sql')) newName += '.sql';
                            name = newName;
                            targetPath = window.selectedScriptsDir + '/' + newName;
                        } else {
                            return;
                        }
                    }
                } catch (err) {
                    console.error(err);
                }
                
                try {
                    const res = await fetch('/api/files/write', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ path: targetPath, content: codeText })
                    });
                    const result = await res.json();
                    if (result.success) {
                        refreshFilesTree();
                        openFileInEditor(targetPath);
                        alert(`DDL объекта "${name.replace(/\.sql$/i, '')}" успешно сохранен!`);
                    } else {
                        alert('Ошибка сохранения DDL: ' + result.detail);
                    }
                } catch (err) {
                    console.error(err);
                }
            });
            
            targetElement.parentNode.insertBefore(li, targetElement.nextSibling);
        }
    });
    
    observer.observe(menu, { childList: true, subtree: true });
}

// 10f. Myers Diff Engine and Highlighting
function initDiffViewerEvents() {
    const btnDiffFiles = document.getElementById('btn-diff-files');
    const btnClose = document.getElementById('diff-modal-close');
    const btnSwap = document.getElementById('btn-diff-swap');
    const btnRun = document.getElementById('btn-diff-run');
    const modal = document.getElementById('diff-viewer-modal');
    
    const selectLeft = document.getElementById('diff-select-left');
    const selectRight = document.getElementById('diff-select-right');
    
    // Track mousedown to prevent accidental drag-closes
    let isMouseDownOnDiffOverlay = false;
    if (modal) {
        modal.addEventListener('mousedown', (e) => {
            isMouseDownOnDiffOverlay = (e.target === modal);
        });
        modal.addEventListener('click', (e) => {
            if (e.target === modal && isMouseDownOnDiffOverlay) {
                modal.classList.add('hidden');
            }
        });
    }
    
    if (btnClose) {
        btnClose.addEventListener('click', () => {
            modal.classList.add('hidden');
        });
    }
    
    if (btnDiffFiles) {
        btnDiffFiles.addEventListener('click', () => {
            modal.classList.remove('hidden');
            populateDiffDropdowns();
            initDiffEditors();
        });
    }
    
    if (btnSwap) {
        btnSwap.addEventListener('click', () => {
            const leftVal = selectLeft.value;
            selectLeft.value = selectRight.value;
            selectRight.value = leftVal;
            
            const leftText = window.diffEditorLeft.getValue();
            window.diffEditorLeft.setValue(window.diffEditorRight.getValue());
            window.diffEditorRight.setValue(leftText);
            
            btnRun.click();
        });
    }
    
    if (btnRun) {
        btnRun.addEventListener('click', () => {
            const leftText = window.diffEditorLeft.getValue();
            const rightText = window.diffEditorRight.getValue();
            
            runMyersDiff(leftText, rightText);
        });
    }
}

async function populateDiffDropdowns() {
    const selectLeft = document.getElementById('diff-select-left');
    const selectRight = document.getElementById('diff-select-right');
    if (!selectLeft || !selectRight || !window.selectedScriptsDir) return;
    
    selectLeft.innerHTML = '<option value="manual">-- Ручной ввод / Текст --</option>';
    selectRight.innerHTML = '<option value="manual">-- Ручной ввод / Текст --</option>';
    
    // Add all open files first, then files from current workspace folder
    try {
        const res = await fetch(`/api/files/list?path=${encodeURIComponent(window.selectedScriptsDir)}`);
        const result = await res.json();
        if (result.success) {
            const appendOptions = (arr) => {
                arr.forEach(node => {
                    if (node.is_dir) {
                        appendOptions(node.children);
                    } else {
                        const opt = `<option value="${node.path}">${node.name}</option>`;
                        selectLeft.innerHTML += opt;
                        selectRight.innerHTML += opt;
                    }
                });
            };
            appendOptions(result.tree);
        }
    } catch (err) {
        console.error(err);
    }
    
    // Listen to changes in selects
    const loadContent = async (select, editor) => {
        if (select.value === 'manual') return;
        try {
            const res = await fetch(`/api/files/read?path=${encodeURIComponent(select.value)}`);
            const result = await res.json();
            if (result.success) {
                editor.setValue(result.content || '');
            }
        } catch (err) {
            console.error(err);
        }
    };
    
    selectLeft.addEventListener('change', () => loadContent(selectLeft, window.diffEditorLeft));
    selectRight.addEventListener('change', () => loadContent(selectRight, window.diffEditorRight));
}

function initDiffEditors() {
    const hostLeft = document.getElementById('diff-cm-left-host');
    const hostRight = document.getElementById('diff-cm-right-host');
    
    if (!hostLeft || !hostRight) return;
    if (window.diffEditorLeft && window.diffEditorRight) return; // already initialized
    
    hostLeft.innerHTML = '';
    hostRight.innerHTML = '';
    
    window.diffEditorLeft = CodeMirror(hostLeft, {
        value: '',
        mode: 'text/x-sql',
        theme: 'default',
        lineNumbers: true,
        lineWrapping: false
    });
    
    window.diffEditorRight = CodeMirror(hostRight, {
        value: '',
        mode: 'text/x-sql',
        theme: 'default',
        lineNumbers: true,
        lineWrapping: false
    });
    
    // Synchronize scrolling side-by-side
    let isLeftScrolling = false;
    let isRightScrolling = false;
    
    window.diffEditorLeft.on('scroll', () => {
        if (isRightScrolling) return;
        isLeftScrolling = true;
        const scrollInfo = window.diffEditorLeft.getScrollInfo();
        window.diffEditorRight.scrollTo(scrollInfo.left, scrollInfo.top);
        isLeftScrolling = false;
    });
    
    window.diffEditorRight.on('scroll', () => {
        if (isLeftScrolling) return;
        isRightScrolling = true;
        const scrollInfo = window.diffEditorRight.getScrollInfo();
        window.diffEditorLeft.scrollTo(scrollInfo.left, scrollInfo.top);
        isRightScrolling = false;
    });
}

function runMyersDiff(leftText, rightText) {
    const oldLines = rightText.split('\n');
    const newLines = leftText.split('\n');
    
    const n = oldLines.length;
    const m = newLines.length;
    
    // DP dynamic programming array for line LCS
    const dp = Array.from({ length: n + 1 }, () => Array(m + 1).fill(0));
    for (let i = 1; i <= n; i++) {
        for (let j = 1; j <= m; j++) {
            if (oldLines[i - 1].trim() === newLines[j - 1].trim()) {
                dp[i][j] = dp[i - 1][j - 1] + 1;
            } else {
                dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
            }
        }
    }
    
    let i = n, j = m;
    const oldDiff = [];
    const newDiff = [];
    
    while (i > 0 || j > 0) {
        if (i > 0 && j > 0 && oldLines[i - 1].trim() === newLines[j - 1].trim()) {
            oldDiff.unshift({ type: 'equal', text: oldLines[i - 1] });
            newDiff.unshift({ type: 'equal', text: newLines[j - 1] });
            i--;
            j--;
        } else if (j > 0 && (i === 0 || dp[i][j - 1] >= dp[i - 1][j])) {
            newDiff.unshift({ type: 'added', text: newLines[j - 1] });
            oldDiff.unshift({ type: 'empty', text: '' });
            j--;
        } else {
            oldDiff.unshift({ type: 'removed', text: oldLines[i - 1] });
            newDiff.unshift({ type: 'empty', text: '' });
            i--;
        }
    }
    
    // Post-process to mark modified blocks (removed adjacent to added)
    for (let k = 0; k < oldDiff.length; k++) {
        if (oldDiff[k].type === 'removed' && newDiff[k].type === 'added') {
            oldDiff[k].type = 'modified';
            newDiff[k].type = 'modified';
        }
    }
    
    // Populate editors with aligned code
    const alignedLeft = newDiff.map(d => d.text).join('\n');
    const alignedRight = oldDiff.map(d => d.text).join('\n');
    
    window.diffEditorLeft.setValue(alignedLeft);
    window.diffEditorRight.setValue(alignedRight);
    
    // Highlight lines accordingly
    window.diffEditorLeft.operation(() => {
        for (let k = 0; k < newDiff.length; k++) {
            window.diffEditorLeft.removeLineClass(k, 'background');
            if (newDiff[k].type === 'added') {
                window.diffEditorLeft.addLineClass(k, 'background', 'diff-line-added');
            } else if (newDiff[k].type === 'modified') {
                window.diffEditorLeft.addLineClass(k, 'background', 'diff-line-modified');
            }
        }
    });
    
    window.diffEditorRight.operation(() => {
        for (let k = 0; k < oldDiff.length; k++) {
            window.diffEditorRight.removeLineClass(k, 'background');
            if (oldDiff[k].type === 'removed') {
                window.diffEditorRight.addLineClass(k, 'background', 'diff-line-removed');
            } else if (oldDiff[k].type === 'modified') {
                window.diffEditorRight.addLineClass(k, 'background', 'diff-line-modified');
            }
        }
    });
}

// 10g. History changes JSON logs system
function initDiffHistoryEditors() {
    const hostLeft = document.getElementById('history-cm-new-host');
    const hostRight = document.getElementById('history-cm-old-host');
    
    if (!hostLeft || !hostRight) return;
    if (window.historyEditorNew && window.historyEditorOld) return;
    
    hostLeft.innerHTML = '';
    hostRight.innerHTML = '';
    
    window.historyEditorNew = CodeMirror(hostLeft, {
        value: '',
        mode: 'text/x-sql',
        theme: 'default',
        lineNumbers: true,
        lineWrapping: false
    });
    
    window.historyEditorOld = CodeMirror(hostRight, {
        value: '',
        mode: 'text/x-sql',
        theme: 'default',
        lineNumbers: true,
        lineWrapping: false
    });
    
    // Synchronize scrolling side-by-side
    let isNewScrolling = false;
    let isOldScrolling = false;
    
    window.historyEditorNew.on('scroll', () => {
        if (isOldScrolling) return;
        isNewScrolling = true;
        const scrollInfo = window.historyEditorNew.getScrollInfo();
        window.historyEditorOld.scrollTo(scrollInfo.left, scrollInfo.top);
        isNewScrolling = false;
    });
    
    window.historyEditorOld.on('scroll', () => {
        if (isNewScrolling) return;
        isOldScrolling = true;
        const scrollInfo = window.historyEditorOld.getScrollInfo();
        window.historyEditorNew.scrollTo(scrollInfo.left, scrollInfo.top);
        isOldScrolling = false;
    });
}

function runHistoryMyersDiff(newText, oldText) {
    const oldLines = oldText.split('\n');
    const newLines = newText.split('\n');
    const n = oldLines.length, m = newLines.length;
    
    const dp = Array.from({ length: n + 1 }, () => Array(m + 1).fill(0));
    for (let i = 1; i <= n; i++) {
        for (let j = 1; j <= m; j++) {
            if (oldLines[i - 1].trim() === newLines[j - 1].trim()) {
                dp[i][j] = dp[i - 1][j - 1] + 1;
            } else {
                dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
            }
        }
    }
    
    let i = n, j = m;
    const oldDiff = [];
    const newDiff = [];
    while (i > 0 || j > 0) {
        if (i > 0 && j > 0 && oldLines[i - 1].trim() === newLines[j - 1].trim()) {
            oldDiff.unshift({ type: 'equal', text: oldLines[i - 1] });
            newDiff.unshift({ type: 'equal', text: newLines[j - 1] });
            i--;
            j--;
        } else if (j > 0 && (i === 0 || dp[i][j - 1] >= dp[i - 1][j])) {
            newDiff.unshift({ type: 'added', text: newLines[j - 1] });
            oldDiff.unshift({ type: 'empty', text: '' });
            j--;
        } else {
            oldDiff.unshift({ type: 'removed', text: oldLines[i - 1] });
            newDiff.unshift({ type: 'empty', text: '' });
            i--;
        }
    }
    
    for (let k = 0; k < oldDiff.length; k++) {
        if (oldDiff[k].type === 'removed' && newDiff[k].type === 'added') {
            oldDiff[k].type = 'modified';
            newDiff[k].type = 'modified';
        }
    }
    
    window.historyEditorNew.setValue(newDiff.map(d => d.text).join('\n'));
    window.historyEditorOld.setValue(oldDiff.map(d => d.text).join('\n'));
    
    window.historyEditorNew.operation(() => {
        for (let k = 0; k < newDiff.length; k++) {
            window.historyEditorNew.removeLineClass(k, 'background');
            if (newDiff[k].type === 'added') {
                window.historyEditorNew.addLineClass(k, 'background', 'diff-line-added');
            } else if (newDiff[k].type === 'modified') {
                window.historyEditorNew.addLineClass(k, 'background', 'diff-line-modified');
            }
        }
    });
    
    window.historyEditorOld.operation(() => {
        for (let k = 0; k < oldDiff.length; k++) {
            window.historyEditorOld.removeLineClass(k, 'background');
            if (oldDiff[k].type === 'removed') {
                window.historyEditorOld.addLineClass(k, 'background', 'diff-line-removed');
            } else if (oldDiff[k].type === 'modified') {
                window.historyEditorOld.addLineClass(k, 'background', 'diff-line-modified');
            }
        }
    });
}

function initHistoryViewerEvents() {
    const modal = document.getElementById('history-viewer-modal');
    const btnClose = document.getElementById('history-modal-close');
    
    let isMouseDownOnHistoryOverlay = false;
    if (modal) {
        modal.addEventListener('mousedown', (e) => {
            isMouseDownOnHistoryOverlay = (e.target === modal);
        });
        modal.addEventListener('click', (e) => {
            if (e.target === modal && isMouseDownOnHistoryOverlay) {
                modal.classList.add('hidden');
            }
        });
    }
    
    if (btnClose) {
        btnClose.addEventListener('click', () => {
            modal.classList.add('hidden');
        });
    }
}

async function showHistoryModal(folderPath, filePath = null) {
    const modal = document.getElementById('history-viewer-modal');
    if (!modal) return;
    
    modal.classList.remove('hidden');
    initHistoryViewerEvents();
    initDiffHistoryEditors();
    
    const title = document.getElementById('history-modal-title');
    if (filePath) {
        title.textContent = 'История файла: ' + filePath.split(/[\\/]/).pop();
    } else {
        title.textContent = 'История папки: ' + folderPath.split(/[\\/]/).pop();
    }
    
    // Hide details block initially
    document.getElementById('history-detail-empty').classList.remove('hidden');
    document.getElementById('history-detail-pane').classList.add('hidden');
    
    try {
        let url = `/api/files/history?folder_path=${encodeURIComponent(folderPath)}`;
        if (filePath) url += `&file_path=${encodeURIComponent(filePath)}`;
        
        const res = await fetch(url);
        const result = await res.json();
        if (result.success) {
            const listContainer = document.getElementById('history-log-list');
            listContainer.innerHTML = '';
            
            if (result.history.length === 0) {
                listContainer.innerHTML = '<div style="color: var(--text-muted); font-style: italic; font-size: 12px; text-align: center; padding-top: 20px;">Нет записей об изменениях</div>';
                return;
            }
            
            result.history.forEach((h, idx) => {
                const item = document.createElement('div');
                item.style.padding = '8px 12px';
                item.style.background = 'rgba(255,255,255,0.02)';
                item.style.border = '1px solid var(--border-color)';
                item.style.borderRadius = '6px';
                item.style.cursor = 'pointer';
                item.style.transition = 'all 0.15s';
                
                const timeStr = new Date(h.timestamp).toLocaleString();
                
                let actionColor = '#fbbf24'; // modify
                let actionName = 'Изменен';
                if (h.action === 'create' || h.action === 'create_file') { actionColor = '#10b981'; actionName = 'Создан'; }
                else if (h.action === 'delete_file') { actionColor = '#ef4444'; actionName = 'Удален'; }
                
                item.innerHTML = `
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
                        <span style="font-size: 11px; font-weight: bold; color: ${actionColor};">${actionName}</span>
                        <span style="font-size: 9px; color: var(--text-muted);">${timeStr}</span>
                    </div>
                    <div style="font-size: 11px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${h.file_name}</div>
                    <div style="font-size: 9px; color: var(--text-muted); margin-top: 2px;">${h.diff_summary || ''}</div>
                `;
                
                item.addEventListener('mouseenter', () => { item.style.background = 'rgba(255,255,255,0.05)'; });
                item.addEventListener('mouseleave', () => { item.style.background = 'rgba(255,255,255,0.02)'; });
                
                item.addEventListener('click', () => {
                    document.getElementById('history-detail-empty').classList.add('hidden');
                    document.getElementById('history-detail-pane').classList.remove('remove');
                    document.getElementById('history-detail-pane').classList.remove('hidden');
                    
                    document.getElementById('history-detail-meta').innerHTML = `
                        Версия от: <strong>${timeStr}</strong> (${actionName}) – Файл: <strong>${h.file_name}</strong>
                    `;
                    
                    runHistoryMyersDiff(h.new_content || '', h.old_content || '');
                    
                    // Setup Restore Button
                    const btnRestore = document.getElementById('btn-history-restore');
                    if (btnRestore) {
                        btnRestore.onclick = () => {
                            if (window.ideEditor) {
                                window.ideEditor.setValue(h.new_content || '');
                                modal.classList.add('hidden');
                                alert('Версия восстановлена в редактор! Нажмите Ctrl+S для сохранения на диск.');
                            }
                        };
                    }
                });
                
                listContainer.appendChild(item);
            });
        }
    } catch (err) {
        console.error(err);
    }
}

function updateFileBufferActionsToolbar() {
    const bar = document.getElementById('file-buffer-actions');
    const nameEl = document.getElementById('file-buffer-name');
    
    if (!bar || !nameEl) return;
    
    if (window.activeFile) {
        bar.classList.remove('hidden');
        
        let label = window.activeFile.name.replace(/\.sql$/i, '');
        if (window.activeFile.isDirty) {
            label += ' *';
        }
        nameEl.textContent = label;
        nameEl.title = window.activeFile.path;
    } else {
        bar.classList.add('hidden');
    }
}

window.openObjectDdlInTab = function(name, type, code) {
    // Generate a unique path key
    const mockPath = `object_ddl_${name.replace(/[^a-zA-Z0-9_]/g, '_').toLowerCase()}.sql`;
    
    // Check if already open
    let existing = window.openFiles.find(f => f.path === mockPath);
    if (existing) {
        existing.content = code;
        existing.isDirty = false;
        switchActiveTab(existing);
    } else {
        const newFile = {
            path: mockPath,
            name: `${name}.sql`,
            content: code,
            isDirty: false,
            fileType: type
        };
        window.openFiles.push(newFile);
        switchActiveTab(newFile);
    }
};

window.openCustomScriptInTab = function(script) {
    if (!script) return;
    if (!window.openFiles) window.openFiles = [];
    const mockPath = `custom_script_${script.id}`;
    
    // Switch to IDE tab
    const btnWorkspaceIde = document.getElementById('btn-workspace-ide');
    if (btnWorkspaceIde) btnWorkspaceIde.click();
    
    let existing = window.openFiles.find(f => f.path === mockPath || (f.isCustomScript && f.customScriptId === script.id));
    if (existing) {
        existing.name = `${script.name}.sql`;
        if (!existing.isDirty) {
            existing.content = script.sql_content;
        }
        existing.isCustomScript = true;
        existing.customScriptId = script.id;
        switchActiveTab(existing);
    } else {
        const newFile = {
            path: mockPath,
            name: `${script.name}.sql`,
            content: script.sql_content,
            isDirty: false,
            fileType: 'script',
            isCustomScript: true,
            customScriptId: script.id
        };
        window.openFiles.push(newFile);
        switchActiveTab(newFile);
    }
    
    setTimeout(() => {
        if (window.ideEditor) {
            window.ideEditor.refresh();
            window.ideEditor.focus();
        }
    }, 80);
};

document.addEventListener('DOMContentLoaded', () => {
    const btnSaveAsCustom = document.getElementById('btn-ide-save-as-custom');
    if (btnSaveAsCustom) {
        btnSaveAsCustom.addEventListener('click', async () => {
            if (!window.ideEditor) return;
            const sql = window.ideEditor.getValue().trim();
            if (!sql) {
                alert('Редактор пуст. Введите SQL-запрос для сохранения.');
                return;
            }
            
            const currentTabName = window.activeFile ? window.activeFile.name.replace(/\.sql$/i, '') : 'Новый скрипт';
            const name = prompt("Сохранить как 'Мой скрипт' (в локальную БД SQLite):\nВведите имя скрипта:", currentTabName);
            if (!name || !name.trim()) return;
            
            const desc = prompt("Введите краткое описание скрипта (необязательно):", "") || "";
            
            try {
                const res = await fetch('/api/custom-scripts', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        name: name.trim(),
                        description: desc,
                        sql_content: sql
                    })
                });
                const data = await res.json();
                if (res.ok && data.success) {
                    if (typeof loadCustomScripts === 'function') {
                        await loadCustomScripts();
                    }
                    if (window.openCustomScriptInTab) {
                        window.openCustomScriptInTab(data.script);
                    }
                } else {
                    alert('Ошибка: ' + (data.detail || 'Не удалось сохранить скрипт.'));
                }
            } catch (err) {
                alert('Ошибка сохранения: ' + err.message);
            }
        });
    }
});

