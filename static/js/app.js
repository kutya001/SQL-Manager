// Remote logger helper for terminal logging
function logRemote(message, level = 'INFO') {
    console.log(`[Remote Log] ${level}: ${message}`);
    fetch('/api/log', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message, level })
    }).catch(err => console.error("Failed to send remote log:", err));
}

// Global API error formatter to prevent [object Object] errors
function formatApiError(data, defaultMsg = 'Произошла ошибка.') {
    if (!data) return defaultMsg;
    if (data.detail) {
        if (typeof data.detail === 'string') return data.detail;
        if (Array.isArray(data.detail)) {
            return data.detail.map(d => d.msg || d.message || JSON.stringify(d)).join('; ');
        }
        if (typeof data.detail === 'object') {
            return data.detail.msg || data.detail.message || JSON.stringify(data.detail);
        }
    }
    if (data.message && typeof data.message === 'string') return data.message;
    if (data.error && typeof data.error === 'string') return data.error;
    return defaultMsg;
}

// State variables
const SVG_COPY_ICON = `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="margin-right: 4px; vertical-align: middle;"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"></path><rect x="8" y="2" width="8" height="4" rx="1" ry="1"></rect></svg>`;
const SVG_CHECK_ICON = `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="margin-right: 4px; vertical-align: middle;"><polyline points="20 6 9 17 4 12"></polyline></svg>`;
const SVG_PK_ICON = `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="margin-right: 3px; vertical-align: middle;"><path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"></path></svg>`;
const SVG_FK_ICON = `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="margin-right: 3px; vertical-align: middle;"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path></svg>`;

let tables = [];
let relationships = [];
let procedures = [];
let functions = [];
let triggers = [];
let views = [];
let indexes = [];
let dependencies = [];
let files = [];
let file_dependencies = [];
let customScripts = [];
window.customScripts = customScripts;
let adjacencyList = {};
let graphHistoryStack = [];
let graphHistoryIndex = -1;
let isInitialLoad = false;

async function loadCustomScripts() {
    try {
        const res = await fetch('/api/custom-scripts');
        const data = await res.json();
        if (data.success && Array.isArray(data.scripts)) {
            customScripts = data.scripts;
            window.customScripts = customScripts;
            renderObjectsList();
        }
    } catch (err) {
        console.error("Failed to load custom scripts:", err);
    }
}
window.loadCustomScripts = loadCustomScripts;

async function createNewCustomScriptPrompt() {
    const name = prompt("Введите имя нового скрипта:", "Новый скрипт");
    if (!name || !name.trim()) return;
    
    const desc = prompt("Введите краткое описание скрипта (необязательно):", "") || "";
    const defaultSql = `-- Пользовательский скрипт: ${name.trim()}\n-- Описание: ${desc}\n\nSELECT 1 AS test;\n`;
    
    try {
        const res = await fetch('/api/custom-scripts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                name: name.trim(),
                description: desc,
                sql_content: defaultSql,
                database_name: selectedDatabase || "",
                schema_name: selectedSchema || ""
            })
        });
        const data = await res.json();
        if (res.ok && data.success) {
            await loadCustomScripts();
            if (window.openCustomScriptInTab) {
                window.openCustomScriptInTab(data.script);
            }
        } else {
            alert(data.detail || "Не удалось создать скрипт.");
        }
    } catch (err) {
        alert(`Ошибка создания скрипта: ${err.message}`);
    }
}
window.createNewCustomScriptPrompt = createNewCustomScriptPrompt;

async function renameCustomScriptPrompt(scriptId, currentName) {
    const newName = prompt("Введите новое имя скрипта:", currentName);
    if (!newName || !newName.trim() || newName.trim() === currentName) return;
    
    try {
        const res = await fetch(`/api/custom-scripts/${scriptId}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: newName.trim() })
        });
        const data = await res.json();
        if (res.ok && data.success) {
            await loadCustomScripts();
            if (window.openFiles) {
                const tab = window.openFiles.find(f => f.isCustomScript && f.customScriptId === scriptId);
                if (tab) {
                    tab.name = `${newName.trim()}.sql`;
                    if (window.refreshTabsLayout) window.refreshTabsLayout();
                }
            }
        } else {
            alert(data.detail || "Не удалось переименовать скрипт.");
        }
    } catch (err) {
        alert(`Ошибка: ${err.message}`);
    }
}
window.renameCustomScriptPrompt = renameCustomScriptPrompt;

async function deleteCustomScriptPrompt(scriptId, scriptName) {
    if (!confirm(`Вы действительно хотите удалить скрипт «${scriptName}» из локальной базы данных SQLite?`)) return;
    
    try {
        const res = await fetch(`/api/custom-scripts/${scriptId}`, {
            method: 'DELETE'
        });
        const data = await res.json();
        if (res.ok && data.success) {
            await loadCustomScripts();
            if (window.openFiles) {
                const tabIndex = window.openFiles.findIndex(f => f.isCustomScript && f.customScriptId === scriptId);
                if (tabIndex !== -1 && window.closeFileTab) {
                    window.closeFileTab(tabIndex);
                }
            }
        } else {
            alert(data.detail || "Не удалось удалить скрипт.");
        }
    } catch (err) {
        alert(`Ошибка удаления: ${err.message}`);
    }
}
window.deleteCustomScriptPrompt = deleteCustomScriptPrompt;


let activeConnectionString = "";
let activeDbType = "";
let databases = [];
let schemas = [];
let selectedDatabase = "";
let selectedSchema = "";

let network = null;
let loadedQueryData = null;
let currentQueryObjectName = null;
let currentQueryObjectType = null;
let nodesDataset = null;
let edgesDataset = null;
let allNodesMap = new Map();
let allEdgesArray = [];

let selectedObjectName = null;
let selectedObjectType = null;

let contextMenuObjectName = null;
let contextMenuObjectType = null;

let currentViewMode = 'selected'; // 'all' or 'selected'
let currentDepth = 1;

let currentInfoText = "";
let currentInfoJson = null;

// DOM Elements
const btnConnect = document.getElementById('btn-connect');
const btnScan = document.getElementById('btn-scan');
const btnSample = document.getElementById('btn-sample');
const btnOverlaySample = document.getElementById('btn-overlay-sample');
const connStatus = document.getElementById('connection-status');
const canvasOverlay = document.getElementById('canvas-overlay');
const activeDbText = document.getElementById('active-db-text');
const statusDot = document.getElementById('status-dot');

const panelSelectDbSchema = document.getElementById('panel-select-db-schema');
const selectDb = document.getElementById('select-db');
const selectSchema = document.getElementById('select-schema');
const panelFilters = document.getElementById('filter-checkbox'); // We'll query checkboxes directly
const panelObjects = document.getElementById('panel-objects');

const searchObjects = document.getElementById('search-objects');
const detailsPanel = document.getElementById('details-panel');
const detailsTitle = document.getElementById('details-title');
const detailsTable = document.getElementById('details-table');
const columnsBody = document.getElementById('columns-body');
const detailsSimple = document.getElementById('details-simple');
const closeDetails = document.getElementById('close-details');

const btnFit = document.getElementById('btn-fit');
const btnReset = document.getElementById('btn-reset');
const btnExport = document.getElementById('btn-export');
const togglePhysics = document.getElementById('toggle-physics');

const customContextMenu = document.getElementById('custom-context-menu');
const ctxShowCode = document.getElementById('ctx-show-code');
const ctxWriteData = document.getElementById('ctx-write-data');
const btnShowCodeDetails = document.getElementById('btn-show-code-details');
const btnShowInfoDetails = document.getElementById('btn-show-info-details');
const btnOpenExplorerDetails = document.getElementById('btn-open-explorer-details');
const infoViewerModal = document.getElementById('info-viewer-modal');
const infoModalTitle = document.getElementById('info-modal-title');
const infoModalClose = document.getElementById('info-modal-close');
const infoTextBlock = document.getElementById('info-text-block');
const infoJsonBlock = document.getElementById('info-json-block');
const infoTabText = document.getElementById('info-tab-text');
const infoTabJson = document.getElementById('info-tab-json');
const infoPaneText = document.getElementById('info-pane-text');
const infoPaneJson = document.getElementById('info-pane-json');
const infoBtnCopy = document.getElementById('info-btn-copy');
const infoBtnDownload = document.getElementById('info-btn-download');
const infoModalStatus = document.getElementById('info-modal-status');


// Left Sidebar Tabs DOM Elements
const btnTabSchema = document.getElementById('btn-tab-schema');
const btnTabFilters = document.getElementById('btn-tab-filters');
const btnTabIdeAnalysis = document.getElementById('btn-tab-ide-analysis');
const btnTabFileSearch = document.getElementById('btn-tab-file-search');
const tabContentSchema = document.getElementById('tab-content-schema');
const tabContentFilters = document.getElementById('tab-content-filters');
const tabContentIdeAnalysis = document.getElementById('tab-content-ide-analysis');
const tabContentFileSearch = document.getElementById('tab-content-file-search');
const schemaPlaceholder = document.getElementById('schema-placeholder');
const filtersPlaceholder = document.getElementById('filters-placeholder');

// Filters Checkboxes
const filterTables = document.getElementById('filter-tables');
const filterViews = document.getElementById('filter-views');
const filterProcedures = document.getElementById('filter-procedures');
const filterFunctions = document.getElementById('filter-functions');
const filterTriggers = document.getElementById('filter-triggers');
const filterIndexes = document.getElementById('filter-indexes');
const filterFiles = document.getElementById('filter-files');

// Initialize Event Listeners
document.addEventListener('DOMContentLoaded', () => {
    // Sidebar Tabs switching logic
    const tabs = [
        { button: btnTabSchema, content: tabContentSchema },
        { button: btnTabFilters, content: tabContentFilters },
        { button: btnTabIdeAnalysis, content: tabContentIdeAnalysis },
        { button: btnTabFileSearch, content: tabContentFileSearch }
    ];

    tabs.forEach(tab => {
        if (tab.button) {
            tab.button.addEventListener('click', () => {
                tabs.forEach(t => {
                    t.button.classList.remove('active');
                    t.content.classList.add('hidden');
                });
                tab.button.classList.add('active');
                tab.content.classList.remove('hidden');
            });
        }
    });

    btnConnect.addEventListener('click', () => connectServer(getCompiledConnectionString()));
    btnScan.addEventListener('click', scanScope);
    btnSample.addEventListener('click', generateSampleDb);
    btnOverlaySample.addEventListener('click', generateSampleDb);
    
    closeDetails.addEventListener('click', hideDetails);
    searchObjects.addEventListener('input', filterObjectsList);
    
    btnFit.addEventListener('click', fitGraph);
    btnReset.addEventListener('click', resetGraph);
    btnExport.addEventListener('click', exportGraphPng);
    
    togglePhysics.addEventListener('change', (e) => {
        if (network) {
            network.setOptions({ physics: { enabled: e.target.checked } });
        }
        localStorage.setItem('sqlmanager_physics_enabled', e.target.checked ? 'true' : 'false');
    });

    // View Mode & Depth Controls
    const selectViewMode = document.getElementById('select-view-mode');
    const groupDepth = document.getElementById('group-depth');
    const rangeDepth = document.getElementById('range-depth');
    const labelDepth = document.getElementById('label-depth');
    
    selectViewMode.addEventListener('change', (e) => {
        currentViewMode = e.target.value;
        if (currentViewMode === 'selected') {
            groupDepth.style.display = 'flex';
        } else {
            groupDepth.style.display = 'none';
        }
        updateGraphData();
        if (currentViewMode === 'all') fitGraph();
        filterObjectsList();
    });
    
    rangeDepth.addEventListener('input', (e) => {
        currentDepth = parseInt(e.target.value);
        labelDepth.textContent = currentDepth;
        updateGraphData();
        filterObjectsList();
    });

    // Physics Tuning Sliders
    const tuningGravity = document.getElementById('tuning-gravity');
    const tuningDistance = document.getElementById('tuning-distance');
    const tuningStrength = document.getElementById('tuning-strength');
    const valGravity = document.getElementById('val-gravity');
    const valDistance = document.getElementById('val-distance');
    const valStrength = document.getElementById('val-strength');
    
    const updatePhysicsOptions = () => {
        if (network) {
            const gravityVal = parseInt(tuningGravity.value);
            const distanceVal = parseInt(tuningDistance.value);
            const strengthVal = parseFloat(tuningStrength.value);
            network.setOptions({
                physics: {
                    solver: 'barnesHut',
                    barnesHut: {
                        gravitationalConstant: gravityVal * 10,
                        springLength: distanceVal * 1.8,
                        springConstant: strengthVal * 3
                    }
                }
            });
        }
    };
    
    tuningGravity.addEventListener('input', (e) => {
        valGravity.textContent = e.target.value;
        updatePhysicsOptions();
    });
    
    tuningDistance.addEventListener('input', (e) => {
        valDistance.textContent = e.target.value;
        updatePhysicsOptions();
    });
    
    tuningStrength.addEventListener('input', (e) => {
        valStrength.textContent = e.target.value;
        updatePhysicsOptions();
    });

    // Details tabs
    const tabCols = document.getElementById('tab-cols');
    const tabDeps = document.getElementById('tab-deps');
    const paneCols = document.getElementById('pane-cols');
    const paneDeps = document.getElementById('pane-deps');
    
    tabCols.addEventListener('click', () => {
        tabCols.classList.add('active');
        tabDeps.classList.remove('active');
        paneCols.classList.remove('hidden');
        paneDeps.classList.add('hidden');
    });
    
    tabDeps.addEventListener('click', () => {
        tabDeps.classList.add('active');
        tabCols.classList.remove('active');
        paneDeps.classList.remove('hidden');
        paneCols.classList.add('hidden');
    });

    // Dropdown change listeners
    selectDb.addEventListener('change', (e) => {
        selectedDatabase = e.target.value;
        if (window.clearActiveDatabaseState) {
            window.clearActiveDatabaseState();
        } else {
            clearActiveDatabaseState();
        }
        loadSchemas(selectedDatabase);
    });
    
    selectSchema.addEventListener('change', (e) => {
        selectedSchema = e.target.value;
        if (window.clearActiveDatabaseState) {
            window.clearActiveDatabaseState();
        } else {
            clearActiveDatabaseState();
        }
    });

    // Filters change listeners
    [filterTables, filterViews, filterProcedures, filterFunctions, filterTriggers, filterIndexes, filterFiles].forEach(cb => {
        cb.addEventListener('change', () => {
            if (cb === filterFiles) {
                const container = document.getElementById('file-extensions-subfilters');
                if (container) {
                    container.style.display = filterFiles.checked ? 'flex' : 'none';
                }
            }
            if (nodesDataset) {
                updateGraphData();
                filterObjectsList();
            }
        });
    });

    // Accordion Headers click handlers
    document.querySelectorAll('.accordion-header').forEach(header => {
        if (header.closest('.docs-accordion')) return;
        header.addEventListener('click', () => {
            header.parentElement.classList.toggle('open');
        });
    });

    const buildType = document.getElementById('build-type');
    const fieldsSqlite = document.getElementById('fields-sqlite');
    const fieldsMssql = document.getElementById('fields-mssql');
    const buildAuth = document.getElementById('build-auth');
    const fieldsSqlAuth = document.getElementById('fields-sql-auth');
    
    const tabBuilder = document.getElementById('tab-builder');
    const tabUrl = document.getElementById('tab-url');
    const contentBuilder = document.getElementById('content-builder');
    const contentUrl = document.getElementById('content-url');

    // Переключение вкладок подключения
    if (tabBuilder && tabUrl) {
        tabBuilder.addEventListener('click', () => {
            tabBuilder.classList.add('active');
            tabUrl.classList.remove('active');
            contentBuilder.classList.remove('hidden');
            contentUrl.classList.add('hidden');
        });

        tabUrl.addEventListener('click', () => {
            tabUrl.classList.add('active');
            tabBuilder.classList.remove('active');
            contentUrl.classList.remove('hidden');
            contentBuilder.classList.add('hidden');
            updateUrlHint();
        });
    }

    function updateUrlHint() {
        const val = buildType.value;
        const urlInput = document.getElementById('build-url-input');
        const urlHint = document.getElementById('build-url-hint');
        if (!urlInput || !urlHint) return;
        
        let placeholder = '';
        let hint = '';
        
        if (val === 'sqlite') {
            placeholder = 'sample_database.db  ИЛИ  C:\\path\\to\\database.db  ИЛИ  jdbc:sqlite:C:\\path\\to\\database.db';
            hint = 'Поддерживается относительный/абсолютный путь к файлу SQLite на диске, либо DBeaver-совместимая строка вида jdbc:sqlite:C:\\...';
        } else if (val === 'mssql') {
            placeholder = 'jdbc:sqlserver://localhost:1433;databaseName=MyDatabase;user=sa;password=SecretPassword;';
            hint = 'Формат: jdbc:sqlserver://[хост]:[порт];databaseName=[БД];user=[логин];password=[пароль];  ИЛИ с интегрированной авторизацией Windows.';
        } else if (val === 'postgresql') {
            placeholder = 'postgresql://username:password@localhost:5432/database_name';
            hint = 'Формат: postgresql://[пользователь]:[пароль]@[хост]:[порт]/[имя_бд]';
        } else if (val === 'mysql') {
            placeholder = 'mysql://username:password@localhost:3306/database_name';
            hint = 'Формат: mysql://[пользователь]:[пароль]@[хост]:[порт]/[имя_бд]';
        } else if (val === 'oracle') {
            placeholder = 'oracle://username:password@localhost:1521/service_name_or_sid';
            hint = 'Формат: oracle://[пользователь]:[пароль]@[хост]:[порт]/[service_name_or_sid]';
        }
        
        urlInput.placeholder = placeholder;
        urlHint.textContent = hint;
    }

    buildType.addEventListener('change', () => {
        const val = buildType.value;
        const portInput = document.getElementById('build-port');
        
        updateUrlHint();
        
        if (val === 'sqlite') {
            fieldsSqlite.classList.remove('hidden');
            fieldsMssql.classList.add('hidden');
        } else {
            fieldsSqlite.classList.add('hidden');
            fieldsMssql.classList.remove('hidden');
            
            // Настройка плейсхолдера порта по умолчанию
            if (val === 'mssql') {
                portInput.placeholder = 'По умолчанию 1433';
            } else if (val === 'postgresql') {
                portInput.placeholder = 'По умолчанию 5432';
            } else if (val === 'mysql') {
                portInput.placeholder = 'По умолчанию 3306';
            } else if (val === 'oracle') {
                portInput.placeholder = 'По умолчанию 1521';
            }
            
            // Скрывать блок выбора авторизации Windows/SQL для всех баз, кроме MSSQL
            const authGroup = buildAuth.closest('.input-group');
            if (val === 'mssql') {
                authGroup.classList.remove('hidden');
                if (buildAuth.value === 'sql') {
                    fieldsSqlAuth.classList.remove('hidden');
                } else {
                    fieldsSqlAuth.classList.add('hidden');
                }
            } else {
                authGroup.classList.add('hidden');
                fieldsSqlAuth.classList.remove('hidden'); // для других БД всегда показываем логин/пароль
            }
        }
    });

    buildAuth.addEventListener('change', () => {
        if (buildAuth.value === 'sql') {
            fieldsSqlAuth.classList.remove('hidden');
        } else {
            fieldsSqlAuth.classList.add('hidden');
        }
    });

    // Инициализация подсказок
    updateUrlHint();

    // Helper to get connection string based on builder
    function getCompiledConnectionString() {
        if (tabUrl && tabUrl.classList.contains('active')) {
            const urlInput = document.getElementById('build-url-input');
            return urlInput ? urlInput.value.trim() : '';
        }

        const type = buildType.value;
        if (type === 'sqlite') {
            return document.getElementById('build-sqlite-path').value;
        }
        
        const host = document.getElementById('build-host').value;
        let port = document.getElementById('build-port').value;
        const db = document.getElementById('build-db').value;
        const user = document.getElementById('build-user').value;
        const pass = document.getElementById('build-pass').value;
        
        if (type === 'mssql') {
            let parts = [`serverName=${host}`];
            if (port) parts.push(`port=${port}`);
            if (db) parts.push(`databaseName=${db}`);
            const auth = buildAuth.value;
            if (auth === 'sql') {
                if (user) parts.push(`user=${user}`);
                if (pass) parts.push(`password=${pass}`);
            } else {
                parts.push('integratedSecurity=true');
            }
            return `jdbc:sqlserver://;${parts.join(';')};`;
        }
        
        // Для PostgreSQL, MySQL, Oracle
        if (!port) {
            if (type === 'postgresql') port = '5432';
            else if (type === 'mysql') port = '3306';
            else if (type === 'oracle') port = '1521';
        }
        
        const credentials = (user || pass) ? `${user}:${pass}@` : '';
        const portPart = port ? `:${port}` : '';
        
        return `${type}://${credentials}${host}${portPart}/${db}`;
    }

    // Toggle Sidebar listeners
    const btnToggleLeft = document.getElementById('btn-toggle-left');
    const btnToggleRight = document.getElementById('btn-toggle-right');
    const leftSidebar = document.getElementById('left-sidebar');
    const rightSidebar = document.getElementById('panel-objects');
    const leftResizer = document.getElementById('left-resizer');
    const rightResizer = document.getElementById('right-resizer');
    
    if (btnToggleLeft) {
        btnToggleLeft.addEventListener('click', () => {
            leftSidebar.classList.toggle('hidden');
            if (leftResizer) {
                leftResizer.classList.toggle('hidden', leftSidebar.classList.contains('hidden'));
            }
        });
    }
    if (btnToggleRight) {
        btnToggleRight.addEventListener('click', () => {
            rightSidebar.classList.toggle('hidden');
            if (rightResizer) {
                rightResizer.classList.toggle('hidden', rightSidebar.classList.contains('hidden'));
            }
        });
    }

    if (leftSidebar && leftResizer) {
        makeSidebarResizable(leftSidebar, leftResizer, true);
    }
    if (rightSidebar && rightResizer) {
        makeSidebarResizable(rightSidebar, rightResizer, false);
    }

    // Context Menu action: Show SQL code
    if (ctxShowCode) {
        ctxShowCode.addEventListener('click', () => {
            if (contextMenuObjectName && contextMenuObjectType) {
                showCodeModal(contextMenuObjectName, contextMenuObjectType);
            }
            hideContextMenu();
        });
    }

    // Context Menu action: Write data
    if (ctxWriteData) {
        ctxWriteData.addEventListener('click', () => {
            if (contextMenuObjectName && contextMenuObjectType === 'table') {
                if (window.openWriteDataDialog) {
                    window.openWriteDataDialog(contextMenuObjectName);
                }
            }
            hideContextMenu();
        });
    }

    // Context Menu action: Run procedure/function modal
    const ctxRunRoutine = document.getElementById('ctx-run-routine');
    if (ctxRunRoutine) {
        ctxRunRoutine.addEventListener('click', () => {
            if (contextMenuObjectName && contextMenuObjectType) {
                selectedObjectName = contextMenuObjectName;
                selectedObjectType = contextMenuObjectType;
                openProcExecutionDialog();
            }
            hideContextMenu();
        });
    }

    // Context Menu action: Switch to IDE with call script
    const ctxCallScriptIde = document.getElementById('ctx-call-script-ide');
    if (ctxCallScriptIde) {
        ctxCallScriptIde.addEventListener('click', () => {
            if (contextMenuObjectName && contextMenuObjectType) {
                callObjectInSqlEditor(contextMenuObjectName, contextMenuObjectType);
            }
            hideContextMenu();
        });
    }

    // Context Menu action: Open File in Explorer
    const ctxOpenFilePath = document.getElementById('ctx-open-file-path');
    if (ctxOpenFilePath) {
        ctxOpenFilePath.addEventListener('click', () => {
            if (contextMenuObjectName && contextMenuObjectType === 'file') {
                openExplorerPath(contextMenuObjectName);
            }
            hideContextMenu();
        });
    }

    // Context Menu action: Rename custom script
    const ctxRenameCustom = document.getElementById('ctx-rename-custom');
    if (ctxRenameCustom) {
        ctxRenameCustom.addEventListener('click', () => {
            if (contextMenuObjectName && contextMenuObjectType === 'custom_script') {
                const s = customScripts.find(x => x.name === contextMenuObjectName);
                if (s) renameCustomScriptPrompt(s.id, s.name);
            }
            hideContextMenu();
        });
    }

    // Context Menu action: Delete custom script
    const ctxDeleteCustom = document.getElementById('ctx-delete-custom');
    if (ctxDeleteCustom) {
        ctxDeleteCustom.addEventListener('click', () => {
            if (contextMenuObjectName && contextMenuObjectType === 'custom_script') {
                const s = customScripts.find(x => x.name === contextMenuObjectName);
                if (s) deleteCustomScriptPrompt(s.id, s.name);
            }
            hideContextMenu();
        });
    }

    // Add custom script button in Explorer header
    const btnAddCustomScript = document.getElementById('btn-add-custom-script');
    if (btnAddCustomScript) {
        btnAddCustomScript.addEventListener('click', (e) => {
            e.stopPropagation();
            createNewCustomScriptPrompt();
        });
    }

    // Top Panel Action: Switch to IDE with call script
    const btnCallScriptDetails = document.getElementById('btn-call-script-details');
    if (btnCallScriptDetails) {
        btnCallScriptDetails.addEventListener('click', () => {
            if (selectedObjectName && selectedObjectType) {
                callObjectInSqlEditor(selectedObjectName, selectedObjectType);
            }
        });
    }

    // Hide context menu on left click anywhere on document
    document.addEventListener('click', () => {
        hideContextMenu();
    });

    // Keyboard events: Escape key to close modal and hide context menu
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            hideInfoModal();
            hideContextMenu();
        }
    });

    // Show code details button handler (from properties panel)
    if (btnShowCodeDetails) {
        btnShowCodeDetails.addEventListener('click', () => {
            if (selectedObjectName && selectedObjectType) {
                showCodeModal(selectedObjectName, selectedObjectType);
            }
        });
    }

    // Show info details button handler (from properties panel)
    if (btnShowInfoDetails) {
        btnShowInfoDetails.addEventListener('click', () => {
            if (selectedObjectName && selectedObjectType) {
                showInfoModal(selectedObjectName, selectedObjectType);
            }
        });
    }

    // Show file in explorer details button handler
    if (btnOpenExplorerDetails) {
        btnOpenExplorerDetails.addEventListener('click', () => {
            if (selectedObjectName && selectedObjectType === 'file') {
                openExplorerPath(selectedObjectName);
            }
        });
    }

    // Close info modal handlers
    if (infoModalClose) {
        infoModalClose.addEventListener('click', () => {
            hideInfoModal();
        });
    }
    let isInfoMouseDownOnOverlay = false;
    if (infoViewerModal) {
        infoViewerModal.addEventListener('mousedown', (e) => {
            isInfoMouseDownOnOverlay = (e.target === infoViewerModal);
        });
        infoViewerModal.addEventListener('click', (e) => {
            if (e.target === infoViewerModal && isInfoMouseDownOnOverlay) {
                hideInfoModal();
            }
        });
    }

    // Info Modal Tabs Switching
    if (infoTabText && infoTabJson) {
        infoTabText.addEventListener('click', () => {
            infoTabText.classList.add('active');
            infoTabJson.classList.remove('active');
            infoPaneText.classList.remove('hidden');
            infoPaneJson.classList.add('hidden');
            if (infoModalStatus) infoModalStatus.textContent = 'Формат: Текст';
        });

        infoTabJson.addEventListener('click', () => {
            infoTabJson.classList.add('active');
            infoTabText.classList.remove('active');
            infoPaneJson.classList.remove('hidden');
            infoPaneText.classList.add('hidden');
            if (infoModalStatus) infoModalStatus.textContent = 'Формат: JSON';
        });
    }

    // Info Modal Copy handler
    if (infoBtnCopy) {
        infoBtnCopy.addEventListener('click', () => {
            copyInfoContent();
        });
    }

    // Info Modal Download handler
    if (infoBtnDownload) {
        infoBtnDownload.addEventListener('click', () => {
            downloadInfoContent();
        });
    }

    // Context Menu action: Show Info summary
    const ctxShowInfo = document.getElementById('ctx-show-info');
    if (ctxShowInfo) {
        ctxShowInfo.addEventListener('click', () => {
            if (contextMenuObjectName && contextMenuObjectType) {
                showInfoModal(contextMenuObjectName, contextMenuObjectType);
            }
            hideContextMenu();
        });
    }

    // Context Menu action: Show Data view
    const ctxShowData = document.getElementById('ctx-show-data');
    if (ctxShowData) {
        ctxShowData.addEventListener('click', () => {
            if (contextMenuObjectName && contextMenuObjectType) {
                selectAndFocusObject(contextMenuObjectName, contextMenuObjectType);
                openDataViewer();
            }
            hideContextMenu();
        });
    }

    // Load connection fields from localStorage
    const cachedType = localStorage.getItem('sqlmanager_build_type') || 'mssql';
    document.getElementById('build-type').value = cachedType;
    
    if (localStorage.getItem('sqlmanager_sqlite_path') !== null) {
        document.getElementById('build-sqlite-path').value = localStorage.getItem('sqlmanager_sqlite_path');
    }
    if (localStorage.getItem('sqlmanager_host') !== null) {
        document.getElementById('build-host').value = localStorage.getItem('sqlmanager_host');
    }
    if (localStorage.getItem('sqlmanager_port') !== null) {
        document.getElementById('build-port').value = localStorage.getItem('sqlmanager_port');
    }
    if (localStorage.getItem('sqlmanager_db') !== null) {
        document.getElementById('build-db').value = localStorage.getItem('sqlmanager_db');
    }
    if (localStorage.getItem('sqlmanager_auth') !== null) {
        document.getElementById('build-auth').value = localStorage.getItem('sqlmanager_auth');
    }
    if (localStorage.getItem('sqlmanager_user') !== null) {
        document.getElementById('build-user').value = localStorage.getItem('sqlmanager_user');
    }
    if (localStorage.getItem('sqlmanager_pass') !== null) {
        document.getElementById('build-pass').value = localStorage.getItem('sqlmanager_pass');
    }
    
    if (localStorage.getItem('sqlmanager_physics_enabled') !== null) {
        togglePhysics.checked = localStorage.getItem('sqlmanager_physics_enabled') === 'true';
    }

    // Trigger change events to update fields visibility based on loaded values
    document.getElementById('build-type').dispatchEvent(new Event('change'));
    document.getElementById('build-auth').dispatchEvent(new Event('change'));

    // Data Viewer Event Listeners
    const btnShowDataDetails = document.getElementById('btn-show-data-details');
    const dataModalClose = document.getElementById('data-modal-close');
    const dataViewerModal = document.getElementById('data-viewer-modal');
    
    const btnRunQuery = document.getElementById('btn-run-query');
    const btnResetQuery = document.getElementById('btn-reset-query');
    const btnExportCsv = document.getElementById('btn-export-csv');
    const btnExportExcel = document.getElementById('btn-export-excel');
    const chkLimitRows = document.getElementById('chk-limit-rows');

    if (btnShowDataDetails) {
        btnShowDataDetails.addEventListener('click', openDataViewer);
    }
    const btnWriteDataDetails = document.getElementById('btn-write-data-details');
    if (btnWriteDataDetails) {
        btnWriteDataDetails.addEventListener('click', () => {
            if (selectedObjectName && selectedObjectType === 'table') {
                if (window.openWriteDataDialog) {
                    window.openWriteDataDialog(selectedObjectName);
                }
            }
        });
    }
    if (dataModalClose) {
        dataModalClose.addEventListener('click', closeDataViewer);
    }
    let isDataMouseDownOnOverlay = false;
    if (dataViewerModal) {
        dataViewerModal.addEventListener('mousedown', (e) => {
            isDataMouseDownOnOverlay = (e.target === dataViewerModal);
        });
        dataViewerModal.addEventListener('click', (e) => {
            if (e.target === dataViewerModal && isDataMouseDownOnOverlay) closeDataViewer();
        });
    }
    if (btnRunQuery) {
        btnRunQuery.addEventListener('click', executeDataQuery);
    }
    if (btnResetQuery) {
        btnResetQuery.addEventListener('click', resetQueryBuilder);
    }
    if (btnExportCsv) {
        btnExportCsv.addEventListener('click', exportToCSV);
    }
    if (btnExportExcel) {
        btnExportExcel.addEventListener('click', exportToExcel);
    }
    if (chkLimitRows) {
        chkLimitRows.addEventListener('change', updateSQLPreview);
    }

    // Initialize drag and drop and full screen toggle
    setupDragAndDrop();
    initSQLEditor();
    initFullscreenToggle();

    // Setup Clear SELECT button
    const btnClearSelect = document.getElementById('btn-clear-select');
    if (btnClearSelect) {
        btnClearSelect.addEventListener('click', (e) => {
            e.stopPropagation();
            queryRows = [];
            updateDropZoneUI('zone-rows', queryRows);
            updateSQLPreview();
            populateQueryBuilder();
        });
    }

    // Setup Regenerate SQL button
    const btnRegenerateSql = document.getElementById('btn-regenerate-sql');
    if (btnRegenerateSql) {
        btnRegenerateSql.addEventListener('click', (e) => {
            e.stopPropagation();
            switchToBuilderMode();
        });
    }

    // Setup Fullscreen SQL Editor button
    const btnSqlFullscreen = document.getElementById('btn-sql-fullscreen');
    const sqlSection = document.querySelector('.left-builder-section-sql');
    if (btnSqlFullscreen && sqlSection) {
        btnSqlFullscreen.addEventListener('click', (e) => {
            e.stopPropagation();
            sqlSection.classList.toggle('sql-fullscreen');
            const isFull = sqlSection.classList.contains('sql-fullscreen');
            btnSqlFullscreen.title = isFull ? 'Свернуть редактор' : 'Развернуть редактор';
            btnSqlFullscreen.innerHTML = isFull 
                ? `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 14h6v6M20 10h-6V4M14 10l7-7M10 14l-7 7"/></svg>`
                : `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>`;
        });
    }

    // --- Graph Navigation History Handlers ---
    const btnGraphBack = document.getElementById('btn-graph-back');
    const btnGraphForward = document.getElementById('btn-graph-forward');
    
    if (btnGraphBack) {
        btnGraphBack.addEventListener('click', () => {
            if (graphHistoryIndex > 0) {
                graphHistoryIndex--;
                const item = graphHistoryStack[graphHistoryIndex];
                selectAndFocusObject(item.name, item.type, false);
                updateHistoryButtons();
            }
        });
    }
    
    if (btnGraphForward) {
        btnGraphForward.addEventListener('click', () => {
            if (graphHistoryIndex < graphHistoryStack.length - 1) {
                graphHistoryIndex++;
                const item = graphHistoryStack[graphHistoryIndex];
                selectAndFocusObject(item.name, item.type, false);
                updateHistoryButtons();
            }
        });
    }

    // --- File Search Settings UI Handlers ---
    const btnFsSelectDir = document.getElementById('btn-fs-select-dir');
    if (btnFsSelectDir) {
        btnFsSelectDir.addEventListener('click', async () => {
            try {
                const currentPath = document.getElementById('fs-scan-dir').value.trim();
                const res = await fetch('/api/files/select-dir', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ path: currentPath })
                });
                const data = await res.json();
                if (data.success && data.path) {
                    document.getElementById('fs-scan-dir').value = data.path;
                }
            } catch(err) {
                console.error("Error picking folder:", err);
            }
        });
    }

    const btnFsSave = document.getElementById('btn-fs-save');
    if (btnFsSave) {
        btnFsSave.addEventListener('click', saveFileSearchSettings);
    }

    const btnFsScan = document.getElementById('btn-fs-scan');
    if (btnFsScan) {
        btnFsScan.addEventListener('click', triggerFileScan);
    }

    // Load file search settings
    loadFileSearchSettings();

    // Auto-connect on load
    connectServer(getCompiledConnectionString());
    
    // Initialize SQL IDE & Procedure Execution Developments
    initSQLIDEDevelopments();
    
    // Initialize SQL IDE Results Pagination
    initIdePagination();
    
    // Initialize ERD Diagram Mode & Help Modal
    initERDDevelopments();
    initDocsModal();
});

// --- File Search Settings Functions ---
async function loadFileSearchSettings() {
    try {
        const res = await fetch('/api/settings/file-search');
        const data = await res.json();
        if (data.success && data.settings) {
            const s = data.settings;
            document.getElementById('fs-is-enabled').checked = s.is_enabled === 'true';
            document.getElementById('fs-scan-dir').value = s.scan_dir || '';
            document.getElementById('fs-file-extensions').value = s.file_extensions || '';
            document.getElementById('fs-exclude-dirs').value = s.exclude_dirs || '';
        }
    } catch(err) {
        console.error("Error loading file search settings:", err);
    }
}

async function saveFileSearchSettings() {
    const isEnabled = document.getElementById('fs-is-enabled').checked ? 'true' : 'false';
    const scanDir = document.getElementById('fs-scan-dir').value.trim();
    const fileExtensions = document.getElementById('fs-file-extensions').value.trim();
    const excludeDirs = document.getElementById('fs-exclude-dirs').value.trim();
    
    try {
        const res = await fetch('/api/settings/file-search', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                is_enabled: isEnabled,
                scan_dir: scanDir,
                file_extensions: fileExtensions,
                exclude_dirs: excludeDirs
            })
        });
        const data = await res.json();
        if (data.success) {
            updateStatus("Настройки поиска файлов сохранены успешно!", "success");
            if (activeConnectionString) {
                scanScope();
            }
        } else {
            alert("Не удалось сохранить настройки: " + (data.detail || "Неизвестная ошибка"));
        }
    } catch(err) {
        alert("Ошибка сохранения настроек: " + err.message);
    }
}

// --- Graph Navigation History Helper Functions ---
async function loadGraphViewHistory() {
    if (!activeConnectionString) return;
    try {
        const res = await fetch('/api/history/graph-view/list', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                connection_string: activeConnectionString,
                database_name: selectedDatabase || 'default'
            })
        });
        const data = await res.json();
        if (data.success && data.history) {
            graphHistoryStack = data.history.map(h => ({ name: h.name, type: h.type }));
            graphHistoryIndex = graphHistoryStack.length - 1;
            updateHistoryButtons();
        }
    } catch(err) {
        console.error("Error loading graph view history:", err);
    }
}

function updateHistoryButtons() {
    const btnBack = document.getElementById('btn-graph-back');
    const btnForward = document.getElementById('btn-graph-forward');
    if (btnBack) {
        btnBack.disabled = graphHistoryIndex <= 0;
    }
    if (btnForward) {
        btnForward.disabled = graphHistoryIndex >= graphHistoryStack.length - 1;
    }
}

async function recordGraphView(name, type) {
    if (!activeConnectionString) return;
    try {
        await fetch('/api/history/graph-view/record', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                connection_string: activeConnectionString,
                database_name: selectedDatabase || 'default',
                schema_name: selectedSchema || '',
                object_name: name,
                object_type: type
            })
        });
    } catch(err) {
        console.error("Error recording view to DB:", err);
    }
}

// Generate and connect to the sample SQLite Database
async function generateSampleDb() {
    updateStatus('Создание демонстрационной базы данных...', 'loading');
    setLoadingState(true);
    
    try {
        const response = await fetch('/api/sample-db', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' }
        });
        
        const data = await response.json();
        if (data.success) {
            activeConnectionString = data.connection_string;
            activeDbType = "sqlite";
            
            // Populate scopes manually for sample DB
            databases = ['main'];
            selectedDatabase = 'main';
            schemas = ['main'];
            selectedSchema = 'main';
            
            updateStatus('Демонстрационная база данных успешно создана!', 'success');
            
            // Render Database Selectors with Sample values
            selectDb.innerHTML = `<option value="main" selected>main (SQLite)</option>`;
            selectSchema.innerHTML = `<option value="main" selected>main</option>`;
            panelSelectDbSchema.classList.remove('hidden');
            
            if (schemaPlaceholder) {
                schemaPlaceholder.classList.add('hidden');
            }
            if (btnTabSchema) {
                btnTabSchema.click();
            }
            
            // Automatically scan
            await scanScope();
        } else {
            throw new Error(data.detail || 'Не удалось создать демонстрационную базу данных');
        }
    } catch (err) {
        updateStatus(`Ошибка: ${err.message}`, 'error');
        setLoadingState(false);
    }
}

function clearActiveDatabaseState() {
    window.clearActiveDatabaseState = clearActiveDatabaseState;
    tables = [];
    relationships = [];
    procedures = [];
    functions = [];
    triggers = [];
    views = [];
    indexes = [];
    dependencies = [];
    
    // Очищаем списки в сайдбаре
    const listTbl = document.getElementById('list-tables');
    const listViews = document.getElementById('list-views');
    const listProc = document.getElementById('list-procedures');
    const listFunc = document.getElementById('list-functions');
    const listTrig = document.getElementById('list-triggers');
    const listIdx = document.getElementById('list-indexes');
    
    if (listTbl) listTbl.innerHTML = '<li class="empty-state">Таблицы не найдены</li>';
    if (listViews) listViews.innerHTML = '<li class="empty-state">Представления не найдены</li>';
    if (listProc) listProc.innerHTML = '<li class="empty-state">Процедуры не найдены</li>';
    if (listFunc) listFunc.innerHTML = '<li class="empty-state">Функции не найдены</li>';
    if (listTrig) listTrig.innerHTML = '<li class="empty-state">Триггеры не найдены</li>';
    if (listIdx) listIdx.innerHTML = '<li class="empty-state">Индексы не найдены</li>';
    
    // Обнуляем счетчики
    const cTbl = document.getElementById('count-tables');
    const cViews = document.getElementById('count-views');
    const cProc = document.getElementById('count-procedures');
    const cFunc = document.getElementById('count-functions');
    const cTrig = document.getElementById('count-triggers');
    const cIdx = document.getElementById('count-indexes');
    
    if (cTbl) cTbl.textContent = '0';
    if (cViews) cViews.textContent = '0';
    if (cProc) cProc.textContent = '0';
    if (cFunc) cFunc.textContent = '0';
    if (cTrig) cTrig.textContent = '0';
    if (cIdx) cIdx.textContent = '0';
    
    // Очищаем граф
    if (network) {
        network.destroy();
        network = null;
    }
    
    // Показываем оверлей графа
    if (canvasOverlay) {
        canvasOverlay.classList.remove('hidden');
        const overlayText = canvasOverlay.querySelector('.overlay-card p');
        if (overlayText) {
            overlayText.textContent = 'База данных загружена. Выберите схему и нажмите "Построить граф" для визуализации.';
        }
    }
    
    hideDetails();
}

// 1. Connect to server, retrieve list of databases
async function connectServer(connectionString) {
    if (!connectionString) {
        updateStatus('Строка подключения не может быть пустой', 'error');
        return;
    }
    
    clearActiveDatabaseState();
    updateStatus('Подключение к серверу...', 'loading');
    setLoadingState(true);
    hideDetails();
    
    try {
        const response = await fetch('/api/connect', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ connection_string: connectionString })
        });
        
        const data = await response.json();
        
        if (response.ok && data.success) {
            activeConnectionString = data.connection_string;
            activeDbType = data.db_type || "";
            databases = data.databases;
            selectedDatabase = data.default_database;
            
            // Cache all connection fields in localStorage
            localStorage.setItem('sqlmanager_build_type', document.getElementById('build-type').value);
            localStorage.setItem('sqlmanager_sqlite_path', document.getElementById('build-sqlite-path').value);
            localStorage.setItem('sqlmanager_host', document.getElementById('build-host').value);
            localStorage.setItem('sqlmanager_port', document.getElementById('build-port').value);
            localStorage.setItem('sqlmanager_db', document.getElementById('build-db').value);
            localStorage.setItem('sqlmanager_auth', document.getElementById('build-auth').value);
            localStorage.setItem('sqlmanager_user', document.getElementById('build-user').value);
            localStorage.setItem('sqlmanager_pass', document.getElementById('build-pass').value);
            
            updateStatus('Подключение успешно! Выберите базу данных и схему.', 'success');
            statusDot.className = 'status-indicator connected';
            activeDbText.textContent = getDbDisplayName(connectionString);
            
            // Render database dropdown
            selectDb.innerHTML = '';
            databases.forEach(db => {
                const opt = document.createElement('option');
                opt.value = db;
                opt.textContent = db;
                if (db === selectedDatabase) opt.selected = true;
                selectDb.appendChild(opt);
            });
            
            panelSelectDbSchema.classList.remove('hidden');
            
            if (schemaPlaceholder) {
                schemaPlaceholder.classList.add('hidden');
            }
            if (btnTabSchema) {
                btnTabSchema.click();
            }
            
            // Load schemas for default database
            await loadSchemas(selectedDatabase);
        } else {
            throw new Error(data.detail || 'Ошибка подключения');
        }
    } catch (err) {
        updateStatus(`Ошибка подключения: ${err.message}`, 'error');
        statusDot.className = 'status-indicator error';
        activeDbText.textContent = 'Ошибка подключения';
    } finally {
        setLoadingState(false);
    }
}

// 2. Load schemas for the selected database
async function loadSchemas(databaseName) {
    if (!databaseName) return;
    
    updateStatus(`Загрузка схем для базы данных ${databaseName}...`, 'loading');
    
    try {
        const response = await fetch('/api/schemas', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                connection_string: activeConnectionString,
                database_name: databaseName
            })
        });
        
        const data = await response.json();
        if (response.ok && data.success) {
            schemas = data.schemas;
            selectedSchema = data.default_schema;
            
            // Render schema dropdown
            selectSchema.innerHTML = '';
            schemas.forEach(schema => {
                const opt = document.createElement('option');
                opt.value = schema;
                opt.textContent = schema;
                if (schema === selectedSchema) opt.selected = true;
                selectSchema.appendChild(opt);
            });
            
            updateStatus(`Сервер готов. Выберите схему и нажмите 'Построить граф'.`, 'success');
        } else {
            throw new Error(data.detail || 'Не удалось получить схемы');
        }
    } catch (err) {
        updateStatus(`Не удалось загрузить схемы: ${err.message}`, 'error');
    }
}

// 3. Scan the selected schema scope and build the relationship graph
async function scanScope() {
    const term = document.getElementById('schema-terminal');
    if (term) term.innerHTML = '';
    
    logSchemaProgress(`Начало построения графа для схемы '${selectedSchema}'...`);
    updateStatus(`Сканирование схемы '${selectedSchema}'...`, 'loading');
    setLoadingState(true);
    hideDetails();
    
    try {
        logSchemaProgress("Отправка запроса метаданных схемы к API /api/scan...");
        const response = await fetch('/api/scan', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                connection_string: activeConnectionString,
                database_name: selectedDatabase,
                schema_name: selectedSchema
            })
        });
        
        const data = await response.json();
        
        if (response.ok && data.success) {
            tables = data.tables;
            relationships = data.relationships;
            procedures = data.procedures || [];
            functions = data.functions || [];
            triggers = data.triggers || [];
            views = data.views || [];
            indexes = data.indexes || [];
            dependencies = data.dependencies || [];
            files = data.files || [];
            file_dependencies = data.file_dependencies || [];
            
            logSchemaProgress(`Данные успешно получены:\n` +
                `  - Таблиц: ${tables.length}\n` +
                `  - Представлений: ${views.length}\n` +
                `  - Процедур: ${procedures.length}\n` +
                `  - Функций: ${functions.length}\n` +
                `  - Триггеров: ${triggers.length}\n` +
                `  - Индексов: ${indexes.length}\n` +
                `  - Файлов исходного кода: ${files.length}`);
                
            renderExtensionSubfilters();
            
            // Clear navigation history stack
            graphHistoryStack = [];
            graphHistoryIndex = -1;
            updateHistoryButtons();
            
            // Load history from SQLite DB
            logSchemaProgress("Загрузка истории просмотров...");
            loadGraphViewHistory();
            
            if (data.custom_scripts) {
                customScripts = data.custom_scripts;
                window.customScripts = customScripts;
            } else {
                loadCustomScripts();
            }
            
            updateStatus('Схема успешно сканирована!', 'success');
            canvasOverlay.classList.add('hidden');
            
            // Update UI elements
            document.getElementById('panel-filters').classList.remove('hidden');
            document.getElementById('panel-tuning').classList.remove('hidden');
            document.getElementById('panel-objects').classList.remove('hidden');
            
            if (filtersPlaceholder) {
                filtersPlaceholder.classList.add('hidden');
            }
            if (btnTabFilters) {
                btnTabFilters.click();
            }
            
            // Render Object listings in sidebar
            logSchemaProgress("Отрисовка списка объектов в Проводнике...");
            renderObjectsList();
            
            // Prepare abstract graph data
            logSchemaProgress("Расчет связей и ребер графа...");
            prepareGraphData();
            
            // Draw Vis.js Network Graph
            logSchemaProgress("Инициализация разметки графа Vis.js...");
            buildGraph();
        } else {
            throw new Error(data.detail || 'Ошибка сканирования');
        }
    } catch (err) {
        logSchemaProgress(`Ошибка сканирования: ${err.message}`);
        updateStatus(`Ошибка сканирования: ${err.message}`, 'error');
    } finally {
        setLoadingState(false);
    }
}

// Render objects list in the sidebar divided by types (custom scripts, tables, procedures, functions, triggers, files)
function renderObjectsList() {
    const listCustom = document.getElementById('list-custom-scripts');
    const listTbl = document.getElementById('list-tables');
    const listViews = document.getElementById('list-views');
    const listProc = document.getElementById('list-procedures');
    const listFunc = document.getElementById('list-functions');
    const listTrig = document.getElementById('list-triggers');
    const listIdx = document.getElementById('list-indexes');
    const listFile = document.getElementById('list-files');
    
    // Update Counts
    if (document.getElementById('count-custom-scripts')) {
        document.getElementById('count-custom-scripts').textContent = customScripts.length;
    }
    document.getElementById('count-tables').textContent = tables.length;
    document.getElementById('count-views').textContent = views.length;
    document.getElementById('count-procedures').textContent = procedures.length;
    document.getElementById('count-functions').textContent = functions.length;
    document.getElementById('count-triggers').textContent = triggers.length;
    document.getElementById('count-indexes').textContent = indexes.length;
    if (document.getElementById('count-files')) {
        document.getElementById('count-files').textContent = files.length;
    }
    
    // Helper to generate list item
    const createItem = (name, type, badgeClass, clickHandler) => {
        const li = document.createElement('li');
        li.dataset.name = name;
        li.dataset.type = type;
        
        let iconSvg = '';
        if (type === 'custom_script') {
            iconSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="color: #a78bfa; margin-right: 6px; flex-shrink: 0; vertical-align: middle;"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line><polyline points="10 9 9 9 8 9"></polyline></svg>`;
        } else if (type === 'table') {
            iconSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="color: #38bdf8; margin-right: 6px; flex-shrink: 0; vertical-align: middle;"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><line x1="9" y1="3" x2="9" y2="21"></line><line x1="15" y1="3" x2="15" y2="21"></line><line x1="3" y1="9" x2="21" y2="9"></line><line x1="3" y1="15" x2="21" y2="15"></line></svg>`;
        } else if (type === 'view') {
            iconSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="color: #06b6d4; margin-right: 6px; flex-shrink: 0; vertical-align: middle;"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>`;
        } else if (type === 'procedure') {
            iconSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="color: #c084fc; margin-right: 6px; flex-shrink: 0; vertical-align: middle;"><circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path></svg>`;
        } else if (type === 'function') {
            iconSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="color: #f472b6; margin-right: 6px; flex-shrink: 0; vertical-align: middle;"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline></svg>`;
        } else if (type === 'trigger') {
            iconSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="color: #facc15; margin-right: 6px; flex-shrink: 0; vertical-align: middle;"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon></svg>`;
        } else if (type === 'index') {
            iconSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="color: #f97316; margin-right: 6px; flex-shrink: 0; vertical-align: middle;"><path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"></path></svg>`;
        } else if (type === 'file') {
            iconSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="color: #ec4899; margin-right: 6px; flex-shrink: 0; vertical-align: middle;"><path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"></path><polyline points="13 2 13 9 20 9"></polyline></svg>`;
        }
        
        const typeLabels = {
            'custom_script': 'Скрипт',
            'table': 'Таблица',
            'view': 'Вью',
            'procedure': 'Процедура',
            'function': 'Функция',
            'trigger': 'Триггер',
            'index': 'Индекс',
            'file': 'Файл'
        };
        const typeLabel = typeLabels[type] || type;
        const displayName = type === 'file' ? name.split(/[/\\]/).pop() : name;
        
        li.innerHTML = `
            <div style="display: flex; align-items: center; min-width: 0; flex-grow: 1;">
                ${iconSvg}
                <span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="${name}">${displayName}</span>
            </div>
            <span class="badge-type ${badgeClass}" style="flex-shrink: 0; margin-left: 8px;">${typeLabel}</span>
        `;
        li.addEventListener('click', clickHandler);
        li.addEventListener('contextmenu', function(e) {
            e.preventDefault();
            e.stopPropagation();
            showContextMenu(e.clientX, e.clientY, name, type);
        });
        return li;
    };
    
    // Populate Custom Scripts (FIRST)
    if (listCustom) {
        listCustom.innerHTML = '';
        if (customScripts.length === 0) {
            listCustom.innerHTML = '<li class="empty-state">Скрипты не сохранены</li>';
        } else {
            customScripts.forEach(s => {
                listCustom.appendChild(createItem(s.name, 'custom_script', 'badge-proc', () => selectAndFocusObject(s.name, 'custom_script')));
            });
        }
    }

    // Populate Tables
    listTbl.innerHTML = '';
    if (tables.length === 0) listTbl.innerHTML = '<li class="empty-state">Таблицы не найдены</li>';
    tables.forEach(t => {
        if (views.includes(t.name)) return;
        listTbl.appendChild(createItem(t.name, 'table', 'badge-tbl', () => selectAndFocusObject(t.name, 'table')));
    });
    
    // Populate Views
    listViews.innerHTML = '';
    if (views.length === 0) listViews.innerHTML = '<li class="empty-state">Представления не найдены</li>';
    views.forEach(v => {
        listViews.appendChild(createItem(v, 'view', 'badge-view', () => selectAndFocusObject(v, 'view')));
    });
    
    // Populate Procedures
    listProc.innerHTML = '';
    if (procedures.length === 0) listProc.innerHTML = '<li class="empty-state">Процедуры не найдены</li>';
    procedures.forEach(p => {
        listProc.appendChild(createItem(p, 'procedure', 'badge-proc', () => selectAndFocusObject(p, 'procedure')));
    });
    
    // Populate Functions
    listFunc.innerHTML = '';
    if (functions.length === 0) listFunc.innerHTML = '<li class="empty-state">Функции не найдены</li>';
    functions.forEach(f => {
        listFunc.appendChild(createItem(f, 'function', 'badge-func', () => selectAndFocusObject(f, 'function')));
    });
    
    // Populate Triggers
    listTrig.innerHTML = '';
    if (triggers.length === 0) listTrig.innerHTML = '<li class="empty-state">Триггеры не найдены</li>';
    triggers.forEach(tr => {
        listTrig.appendChild(createItem(tr.name, 'trigger', 'badge-trig', () => selectAndFocusObject(tr.name, 'trigger')));
    });
    
    // Populate Indexes
    listIdx.innerHTML = '';
    if (indexes.length === 0) listIdx.innerHTML = '<li class="empty-state">Индексы не найдены</li>';
    indexes.forEach(idx => {
        listIdx.appendChild(createItem(idx.name, 'index', 'badge-idx', () => selectAndFocusObject(idx.name, 'index')));
    });
    
    // Populate Files
    if (listFile) {
        listFile.innerHTML = '';
        if (files.length === 0) listFile.innerHTML = '<li class="empty-state">Файлы не найдены</li>';
        files.forEach(f => {
            listFile.appendChild(createItem(f, 'file', 'badge-module', () => selectAndFocusObject(f, 'file')));
        });
    }
    
    filterObjectsList(); // Apply current search term if any
}

// Filter the sidebar list of objects based on search input and checkbox filters
function filterObjectsList() {
    const query = searchObjects.value.toLowerCase().trim();
    const listItems = document.querySelectorAll('.object-list li:not(.empty-state)');
    
    // Calculate visible set if an object is selected
    let visibleSet = null;
    if (selectedObjectName && selectedObjectType !== 'custom_script') {
        const startNodeId = getPrefixedId(selectedObjectName, selectedObjectType);
        visibleSet = getNodesInDepth(startNodeId, currentDepth);
    }
    
    // Track count for each accordion section
    let visibleCustomScripts = 0;
    let visibleTables = 0;
    let visibleViews = 0;
    let visibleProcs = 0;
    let visibleFuncs = 0;
    let visibleTrigs = 0;
    let visibleIndexes = 0;
    let visibleFilesCount = 0;
    
    listItems.forEach(item => {
        const name = item.dataset.name;
        const type = item.dataset.type;
        const nameLower = name.toLowerCase();
        
        // Check checkbox filters
        let matchesCheckbox = true;
        if (type === 'custom_script') matchesCheckbox = true;
        else if (type === 'table') matchesCheckbox = filterTables.checked;
        else if (type === 'view') matchesCheckbox = filterViews.checked;
        else if (type === 'procedure') matchesCheckbox = filterProcedures.checked;
        else if (type === 'function') matchesCheckbox = filterFunctions.checked;
        else if (type === 'trigger') matchesCheckbox = filterTriggers.checked;
        else if (type === 'index') matchesCheckbox = filterIndexes.checked;
        else if (type === 'file') {
            if (!filterFiles.checked) {
                matchesCheckbox = false;
            } else {
                const ext = '.' + name.split('.').pop().toLowerCase();
                const cbId = 'cb-ext-' + ext.replace('.', '');
                const cb = document.getElementById(cbId);
                if (cb && !cb.checked) {
                    matchesCheckbox = false;
                }
            }
        }
        
        const matchesSearch = !query || nameLower.includes(query);
        
        // Check relation to selected object (custom scripts ignore graph depth)
        let matchesRelation = true;
        if (visibleSet && type !== 'custom_script') {
            const nodePrefixedId = getPrefixedId(name, type);
            matchesRelation = visibleSet.has(nodePrefixedId);
        }
        
        const isVisible = matchesCheckbox && matchesSearch && matchesRelation;
        
        item.style.display = isVisible ? 'flex' : 'none';
        
        if (isVisible) {
            if (type === 'custom_script') visibleCustomScripts++;
            else if (type === 'table') visibleTables++;
            else if (type === 'view') visibleViews++;
            else if (type === 'procedure') visibleProcs++;
            else if (type === 'function') visibleFuncs++;
            else if (type === 'trigger') visibleTrigs++;
            else if (type === 'index') visibleIndexes++;
            else if (type === 'file') visibleFilesCount++;
        }
    });
    
    // Update Counts in accordion headers
    if (document.getElementById('count-custom-scripts')) {
        document.getElementById('count-custom-scripts').textContent = `${visibleCustomScripts}/${customScripts.length}`;
    }
    document.getElementById('count-tables').textContent = `${visibleTables}/${tables.length}`;
    document.getElementById('count-views').textContent = `${visibleViews}/${views.length}`;
    document.getElementById('count-procedures').textContent = `${visibleProcs}/${procedures.length}`;
    document.getElementById('count-functions').textContent = `${visibleFuncs}/${functions.length}`;
    document.getElementById('count-triggers').textContent = `${visibleTrigs}/${triggers.length}`;
    document.getElementById('count-indexes').textContent = `${visibleIndexes}/${indexes.length}`;
    if (document.getElementById('count-files')) {
        document.getElementById('count-files').textContent = `${visibleFilesCount}/${files.length}`;
    }
}

function renderExtensionSubfilters() {
    const container = document.getElementById('file-extensions-subfilters');
    if (!container) return;
    
    container.innerHTML = '';
    
    // Collect unique extensions
    const extSet = new Set();
    files.forEach(f => {
        const parts = f.split('.');
        if (parts.length > 1) {
            extSet.add('.' + parts.pop().toLowerCase());
        }
    });
    
    const sortedExts = Array.from(extSet).sort();
    if (sortedExts.length === 0) {
        container.style.display = 'none';
        return;
    }
    
    container.style.display = filterFiles && filterFiles.checked ? 'flex' : 'none';
    
    sortedExts.forEach(ext => {
        const div = document.createElement('div');
        div.style.display = 'flex';
        div.style.alignItems = 'center';
        div.style.gap = '6px';
        div.style.fontSize = '11px';
        
        const cbId = `cb-ext-${ext.replace('.', '')}`;
        div.innerHTML = `
            <input type="checkbox" id="${cbId}" checked style="accent-color: #ec4899; cursor: pointer; transform: scale(0.9); margin: 0;"/>
            <label for="${cbId}" style="cursor: pointer; color: var(--text-secondary); user-select: none; font-size: 10px;">${ext}</label>
        `;
        
        const cb = div.querySelector('input');
        cb.addEventListener('change', () => {
            if (nodesDataset) {
                updateGraphData();
                filterObjectsList();
            }
        });
        
        container.appendChild(div);
    });
}

function logSchemaProgress(msg) {
    const term = document.getElementById('schema-terminal');
    if (!term) return;
    const time = new Date().toLocaleTimeString();
    term.innerHTML += `[${time}] ${msg}\n`;
}

// Select an object, open details, highlight in list, and focus the node in the network graph
function selectAndFocusObject(name, type, recordHistory = true) {
    if (selectedObjectName === name && selectedObjectType === type) {
        return;
    }
    
    // Manage history stack
    if (recordHistory) {
        if (graphHistoryIndex < graphHistoryStack.length - 1) {
            graphHistoryStack = graphHistoryStack.slice(0, graphHistoryIndex + 1);
        }
        graphHistoryStack.push({ name, type });
        graphHistoryIndex = graphHistoryStack.length - 1;
        updateHistoryButtons();
        recordGraphView(name, type);
    }

    // 0. Clear search input
    searchObjects.value = '';

    // 1. Highlight in sidebar lists
    const normName = normalizeObjectName(name);
    const listItems = document.querySelectorAll('.object-list li');
    listItems.forEach(item => {
        if (normalizeObjectName(item.dataset.name) === normName && item.dataset.type === type) {
            item.classList.add('active');
            item.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        } else {
            item.classList.remove('active');
        }
    });
    
    // 2. Open details panel
    showObjectDetails(name, type);
    if (btnTabFilters) {
        btnTabFilters.click();
    }
    
    // Filter Object Explorer to only show related objects
    filterObjectsList();
    
    // Refresh view mode filter if we are in 'selected' view mode
    if (currentViewMode === 'selected') {
        updateGraphData();
    }
    
    // 3. Select and focus node in graph
    const prefixedId = type === 'index' ? 
        ('index:' + normalizeObjectName(indexes.find(i => normalizeObjectName(i.name) === normName)?.table_name || '') + ':' + normName) : 
        (type + ':' + normName);
        
    if (network && nodesDataset && nodesDataset.get(prefixedId)) {
        network.selectNodes([prefixedId]);
        network.focus(prefixedId, {
            scale: 0.95,
            animation: {
                duration: 500,
                easingFunction: 'easeInOutQuad'
            }
        });
    }
    
    if (activeWorkspaceTab === 'erd') {
        erdSelectedCardId = prefixedId;
        renderERD();
    }
}

// Display details of the columns/metadata of an object in the bottom-left sidebar panel
function showObjectDetails(name, type) {
    selectedObjectName = name;
    selectedObjectType = type;
    detailsTitle.textContent = name;
    
    // Show/hide "💻 Код" and "ℹ️ Инфо" in the top bar actions container
    const actionsContainer = document.getElementById('selected-object-actions');
    const objectLabel = document.getElementById('selected-object-label');
    if (actionsContainer && objectLabel) {
        const typeLabels = {
            'custom_script': 'Мой скрипт',
            'table': 'Таблица',
            'view': 'Вью',
            'procedure': 'Процедура',
            'function': 'Функция',
            'trigger': 'Триггер',
            'index': 'Индекс',
            'file': 'Файл'
        };
        const typeRu = typeLabels[type] || type;
        const shortName = type === 'file' ? name.split(/[/\\]/).pop() : name;
        objectLabel.textContent = `${shortName} (${typeRu})`;
        actionsContainer.classList.remove('hidden');
    }

    // Show/hide "💻 Код" button based on object type
    if (btnShowCodeDetails) {
        const validTypes = ['table', 'view', 'procedure', 'function', 'trigger', 'custom_script'];
        if (validTypes.includes(type)) {
            btnShowCodeDetails.classList.remove('hidden');
        } else {
            btnShowCodeDetails.classList.add('hidden');
        }
    }

    // Show/hide "ℹ️ Инфо" button based on object type
    if (btnShowInfoDetails) {
        const validTypes = ['table', 'view', 'procedure', 'function', 'trigger', 'index', 'custom_script'];
        if (validTypes.includes(type)) {
            btnShowInfoDetails.classList.remove('hidden');
        } else {
            btnShowInfoDetails.classList.add('hidden');
        }
    }

    // Show/hide "В проводнике" button based on object type
    if (btnOpenExplorerDetails) {
        if (type === 'file') {
            btnOpenExplorerDetails.classList.remove('hidden');
        } else {
            btnOpenExplorerDetails.classList.add('hidden');
        }
    }

    // Show/hide "Запустить", "Данные" and "Вызвать в редакторе SQL" actions
    const btnExecuteObjectDetails = document.getElementById('btn-execute-object-details');
    const btnShowDataDetails = document.getElementById('btn-show-data-details');
    const btnCallScriptDetails = document.getElementById('btn-call-script-details');
    const btnWriteDataDetails = document.getElementById('btn-write-data-details');
    
    if (type === 'procedure' || type === 'function' || type === 'custom_script') {
        if (btnExecuteObjectDetails) btnExecuteObjectDetails.classList.remove('hidden');
        if (btnShowDataDetails) btnShowDataDetails.classList.add('hidden');
        if (btnWriteDataDetails) btnWriteDataDetails.classList.add('hidden');
    } else {
        if (btnExecuteObjectDetails) btnExecuteObjectDetails.classList.add('hidden');
        if (type === 'table' || type === 'view') {
            if (btnShowDataDetails) btnShowDataDetails.classList.remove('hidden');
        } else {
            if (btnShowDataDetails) btnShowDataDetails.classList.add('hidden');
        }
        if (type === 'table') {
            if (btnWriteDataDetails) btnWriteDataDetails.classList.remove('hidden');
        } else {
            if (btnWriteDataDetails) btnWriteDataDetails.classList.add('hidden');
        }
    }
    
    if (btnCallScriptDetails) {
        if (type === 'table' || type === 'view' || type === 'procedure' || type === 'function' || type === 'custom_script') {
            btnCallScriptDetails.classList.remove('hidden');
        } else {
            btnCallScriptDetails.classList.add('hidden');
        }
    }
    
    if (type === 'table' || type === 'view') {
        const tableData = tables.find(t => t.name === name);
        if (tableData) {
            detailsTable.classList.remove('hidden');
            detailsSimple.classList.add('hidden');
            columnsBody.innerHTML = '';
            
            tableData.columns.forEach(col => {
                const tr = document.createElement('tr');
                const isFk = relationships.some(r => r.from_table === name && r.from_columns.includes(col.name));
                
                let keysHtml = '';
                if (col.primary_key) keysHtml += `<span class="badge-pk" title="Первичный ключ">${SVG_PK_ICON}PK</span> `;
                if (isFk) keysHtml += `<span class="badge-fk" title="Внешний ключ">${SVG_FK_ICON}FK</span>`;
                
                tr.innerHTML = `
                    <td class="col-name" style="${col.primary_key ? 'font-weight: 600; color: var(--warning);' : ''}">${col.name}</td>
                    <td class="col-type">${col.type}</td>
                    <td><div class="key-badge">${keysHtml}</div></td>
                `;
                columnsBody.appendChild(tr);
            });
        } else {
            detailsTable.classList.add('hidden');
            detailsSimple.classList.remove('hidden');
            detailsSimple.innerHTML = `
                <div style="margin-bottom: 8px;"><strong>Тип:</strong> Представление <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align: middle; margin-left: 4px; color: var(--accent-teal);"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg></div>
                <div style="margin-bottom: 8px;"><strong>Схема:</strong> ${selectedSchema}</div>
                <div>Колонки для этого представления недоступны.</div>
            `;
        }
    } else {
        // Show simple description card for Custom Scripts/Procedures/Functions/Triggers/Indexes
        detailsTable.classList.add('hidden');
        detailsSimple.classList.remove('hidden');
        
        let desc = '';
        if (type === 'custom_script') {
            const script = customScripts.find(s => s.name === name);
            const descText = script && script.description ? `<div style="margin-bottom: 8px;"><strong>Описание:</strong> ${script.description}</div>` : '';
            const createdText = script && script.created_at ? `<div style="margin-bottom: 8px; font-size: 11px; color: var(--text-muted);">Создан: ${script.created_at}</div>` : '';
            desc = `
                <div style="margin-bottom: 8px;"><strong>Тип:</strong> Мой скрипт <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align: middle; margin-left: 4px; color: #a78bfa;"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line><polyline points="10 9 9 9 8 9"></polyline></svg></div>
                <div style="margin-bottom: 8px;"><strong>Хранение:</strong> Локальная SQLite БД</div>
                ${descText}
                ${createdText}
                <div style="margin-top: 10px; font-size: 11px; color: var(--accent-indigo);">Нажмите <strong>«Запустить»</strong> для выполнения с параметрами или <strong>«Код в SQL»</strong> для редактирования.</div>
            `;
        } else if (type === 'procedure') {
            desc = `
                <div style="margin-bottom: 8px;"><strong>Тип:</strong> Хранимая процедура <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align: middle; margin-left: 4px; color: #c084fc;"><circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path></svg></div>
                <div style="margin-bottom: 8px;"><strong>Схема:</strong> ${selectedSchema}</div>
                <div>Это скомпилированный SQL-код процедуры, хранящийся в схеме базы данных.</div>
            `;
        } else if (type === 'function') {
            desc = `
                <div style="margin-bottom: 8px;"><strong>Тип:</strong> Функция <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align: middle; margin-left: 4px; color: #f472b6;"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline></svg></div>
                <div style="margin-bottom: 8px;"><strong>Схема:</strong> ${selectedSchema}</div>
                <div>Это пользовательская функция, выполняющая операции и возвращающая значения.</div>
            `;
        } else if (type === 'trigger') {
            const trig = triggers.find(t => t.name === name);
            const parentTable = trig ? trig.table_name : 'unknown';
            desc = `
                <div style="margin-bottom: 8px;"><strong>Тип:</strong> Триггер таблицы <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align: middle; margin-left: 4px; color: #facc15;"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon></svg></div>
                <div style="margin-bottom: 8px;"><strong>Схема:</strong> ${selectedSchema}</div>
                <div style="margin-bottom: 8px;"><strong>Родительская таблица:</strong> <span style="color: var(--accent-indigo-hover); cursor: pointer;" onclick="selectAndFocusObject('${parentTable}', 'table')"><u>${parentTable}</u></span></div>
                <div>Процедура, автоматически выполняемая при модификации данных (INSERT, UPDATE, DELETE) в родительской таблице.</div>
            `;
        } else if (type === 'index') {
            const idx = indexes.find(i => i.name === name);
            const parentTable = idx ? idx.table_name : 'unknown';
            const idxType = idx ? idx.type : 'N/A';
            desc = `
                <div style="margin-bottom: 8px;"><strong>Тип:</strong> Индекс базы данных <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align: middle; margin-left: 4px; color: #f97316;"><path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"></path></svg></div>
                <div style="margin-bottom: 8px;"><strong>Схема:</strong> ${selectedSchema}</div>
                <div style="margin-bottom: 8px;"><strong>Тип индекса:</strong> ${idxType}</div>
                <div style="margin-bottom: 8px;"><strong>Родительская таблица:</strong> <span style="color: var(--accent-indigo-hover); cursor: pointer;" onclick="selectAndFocusObject('${parentTable}', 'table')"><u>${parentTable}</u></span></div>
                <div>Ускоряет поиск и выборку данных по указанным столбцам таблицы.</div>
            `;
        } else if (type === 'file') {
            const basename = name.split(/[/\\]/).pop();
            desc = `
                <div style="margin-bottom: 8px;"><strong>Тип:</strong> Файл исходного кода <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align: middle; margin-left: 4px; color: #ec4899;" class="feather-file"><path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"></path><polyline points="13 2 13 9 20 9"></polyline></svg></div>
                <div style="margin-bottom: 8px;"><strong>Имя файла:</strong> ${basename}</div>
                <div style="margin-bottom: 8px; word-break: break-all;"><strong>Полный путь:</strong> <br/><span style="font-family: monospace; font-size: 10px; color: var(--text-secondary);">${name}</span></div>
                <div style="margin-top: 12px;"><button class="btn btn-secondary" onclick="openExplorerPath('${name.replace(/\\/g, '\\\\')}')" style="font-size: 11px; padding: 4px 8px; display: inline-flex; align-items: center; gap: 6px;"><svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg> Показать в проводнике</button></div>
            `;
        }
        detailsSimple.innerHTML = desc;
    }
    
    // Fetch and render the 6 dependency blocks in parallel
    fetchAndRenderObjectDetails(name, type);
    
    detailsPanel.classList.remove('collapsed');
}

// Hide the details panel
function hideDetails() {
    selectedObjectName = null;
    selectedObjectType = null;
    detailsPanel.classList.add('collapsed');
    
    const actionsContainer = document.getElementById('selected-object-actions');
    if (actionsContainer) {
        actionsContainer.classList.add('hidden');
    }
    
    if (btnShowCodeDetails) {
        btnShowCodeDetails.classList.add('hidden');
    }
    if (btnShowInfoDetails) {
        btnShowInfoDetails.classList.add('hidden');
    }
    if (btnOpenExplorerDetails) {
        btnOpenExplorerDetails.classList.add('hidden');
    }
    const btnWriteDataDetails = document.getElementById('btn-write-data-details');
    if (btnWriteDataDetails) {
        btnWriteDataDetails.classList.add('hidden');
    }
    
    const listItems = document.querySelectorAll('.object-list li');
    listItems.forEach(item => item.classList.remove('active'));
    
    if (network) {
        network.unselectAll();
    }
    
    // Refresh view mode filter to return graph to initial state
    updateGraphData();
    
    // Restore full objects list inside right explorer
    filterObjectsList();
}

function escapeHtml(text) {
    if (!text) return '';
    return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
}

// Prepare all graph data into JS memory maps without passing to vis.js yet
function prepareGraphData() {
    allNodesMap.clear();
    allEdgesArray = [];
    
    // 1. Add Tables
    tables.forEach(table => {
        if (views.includes(table.name)) return;
        let tooltipContent = `<div style="text-align: left;"><strong>${table.name}</strong> (Таблица)<hr style="margin: 4px 0; border: none; border-top: 1px solid rgba(255,255,255,0.15);"/>`;
        table.columns.forEach(c => {
            let prefix = c.primary_key ? '⚿ ' : '';
            tooltipContent += `<div style="padding: 2px 0; font-family: monospace; font-size: 11px;">${prefix}${c.name}: ${c.type}</div>`;
        });
        tooltipContent += `</div>`;
        
        allNodesMap.set('table:' + normalizeObjectName(table.name), {
            id: 'table:' + normalizeObjectName(table.name),
            originalName: table.name,
            label: `  ⛁ ${table.name}  \n(${table.columns.length} ст.)`,
            title: tooltipContent,
            shape: 'box',
            type: 'table',
            font: { size: 13, face: 'Outfit', color: '#f3f4f6', bold: true },
            color: {
                background: '#1a2030',
                border: '#38bdf8', // Light blue table border
                highlight: { background: '#1e293b', border: '#8b5cf6' },
                hover: { background: '#222d42', border: '#0ea5e9' }
            },
            borderWidth: 2,
            borderWidthSelected: 3,
            margin: { top: 12, bottom: 12, left: 16, right: 16 },
            shadow: { enabled: true, color: 'rgba(0, 0, 0, 0.4)', size: 5, x: 0, y: 3 }
        });
    });
    
    // Add Table Relationships
    relationships.forEach(rel => {
        const labelText = `${rel.from_columns.join(', ')} → ${rel.to_columns.join(', ')}`;
        allEdgesArray.push({
            id: `edge:rel:${normalizeObjectName(rel.from_table)}->${normalizeObjectName(rel.to_table)}:${rel.name}`,
            from: 'table:' + normalizeObjectName(rel.from_table),
            to: 'table:' + normalizeObjectName(rel.to_table),
            arrows: 'to',
            title: `<strong>${rel.name}</strong><br/>${labelText}`,
            color: { color: '#4b5563', highlight: '#8b5cf6', hover: '#9ca3af', inherit: false },
            width: 1.5,
            selectionWidth: 3,
            hoverWidth: 2.5,
            smooth: { enabled: true, type: 'cubicBezier', roundness: 0.4 }
        });
    });
    
    // 2. Add Procedures
    procedures.forEach(proc => {
        allNodesMap.set('procedure:' + normalizeObjectName(proc), {
            id: 'procedure:' + normalizeObjectName(proc),
            originalName: proc,
            label: `⚙ ${proc}\n(Проц.)`,
            title: `<strong>${proc}</strong><br/>Хранимая процедура`,
            shape: 'hexagon',
            type: 'procedure',
            font: { size: 12, face: 'Outfit', color: '#e9d5ff' },
            color: {
                background: '#2e1065',
                border: '#c084fc',
                highlight: { background: '#3b0764', border: '#a78bfa' },
                hover: { background: '#3b0764', border: '#d8b4fe' }
            },
            borderWidth: 1.5,
            borderWidthSelected: 2.5,
            margin: 12,
            shadow: { enabled: true, color: 'rgba(0, 0, 0, 0.3)', size: 4 }
        });
    });
    
    // 3. Add Functions
    functions.forEach(func => {
        allNodesMap.set('function:' + normalizeObjectName(func), {
            id: 'function:' + normalizeObjectName(func),
            originalName: func,
            label: `ƒ ${func}\n(Функ.)`,
            title: `<strong>${func}</strong><br/>Пользовательская функция`,
            shape: 'ellipse',
            type: 'function',
            font: { size: 12, face: 'Outfit', color: '#fbcfe8' },
            color: {
                background: '#500730',
                border: '#f472b6',
                highlight: { background: '#700c47', border: '#f472b6' },
                hover: { background: '#700c47', border: '#fbcfe8' }
            },
            borderWidth: 1.5,
            borderWidthSelected: 2.5,
            margin: 12,
            shadow: { enabled: true, color: 'rgba(0, 0, 0, 0.3)', size: 4 }
        });
    });
    
    // 4. Add Triggers
    triggers.forEach(trig => {
        const trigId = 'trigger:' + normalizeObjectName(trig.name);
        allNodesMap.set(trigId, {
            id: trigId,
            originalName: trig.name,
            label: `⚡ ${trig.name}\n(Тригг.)`,
            title: `<strong>${trig.name}</strong><br/>Триггер на таблице [${trig.table_name}]`,
            shape: 'diamond',
            type: 'trigger',
            font: { size: 11, face: 'Outfit', color: '#fef08a' },
            color: {
                background: '#422006',
                border: '#facc15',
                highlight: { background: '#713f12', border: '#facc15' },
                hover: { background: '#713f12', border: '#fef08a' }
            },
            borderWidth: 1.5,
            borderWidthSelected: 2.5,
            margin: 12,
            shadow: { enabled: true, color: 'rgba(0, 0, 0, 0.3)', size: 4 }
        });
        
        allEdgesArray.push({
            id: `edge:trig:${trigId}->table:${normalizeObjectName(trig.table_name)}`,
            from: trigId,
            to: 'table:' + normalizeObjectName(trig.table_name),
            arrows: 'to',
            dashes: true,
            title: `Триггер '${trig.name}' срабатывает на события в '${trig.table_name}'`,
            color: { color: '#facc15', highlight: '#fef08a', hover: '#fde047', inherit: false },
            width: 1.2
        });
    });
    
    // 5. Add Views
    views.forEach(v => {
        allNodesMap.set('view:' + normalizeObjectName(v), {
            id: 'view:' + normalizeObjectName(v),
            originalName: v,
            label: `☉ ${v}\n(Предст.)`,
            title: `<strong>${v}</strong><br/>Представление (View)`,
            shape: 'box',
            type: 'view',
            font: { size: 12, face: 'Outfit', color: '#e2e8f0' },
            color: {
                background: '#0f3a40',
                border: '#06b6d4',
                highlight: { background: '#154e57', border: '#22d3ee' },
                hover: { background: '#154e57', border: '#22d3ee' }
            },
            borderWidth: 1.5,
            borderWidthSelected: 2.5,
            margin: 12,
            shadow: { enabled: true, color: 'rgba(0, 0, 0, 0.3)', size: 4 }
        });
    });
    
    // 6. Add Indexes
    indexes.forEach(idx => {
        const idxId = 'index:' + normalizeObjectName(idx.table_name) + ':' + normalizeObjectName(idx.name);
        allNodesMap.set(idxId, {
            id: idxId,
            originalName: idx.name,
            label: `⚿ ${idx.name}\n(Индекс)`,
            title: `<strong>${idx.name}</strong><br/>Индекс на таблице [${idx.table_name}]<br/>Тип: ${idx.type}`,
            shape: 'ellipse',
            type: 'index',
            font: { size: 10, face: 'Outfit', color: '#ffedd5' },
            color: {
                background: '#4c2e05',
                border: '#d97706',
                highlight: { background: '#663d07', border: '#fbbf24' },
                hover: { background: '#663d07', border: '#fbbf24' }
            },
            borderWidth: 1,
            borderWidthSelected: 2,
            margin: 8,
            shadow: { enabled: true, color: 'rgba(0, 0, 0, 0.2)', size: 3 }
        });
        
        allEdgesArray.push({
            id: `edge:idx:${idxId}->table:${normalizeObjectName(idx.table_name)}`,
            from: idxId,
            to: 'table:' + normalizeObjectName(idx.table_name),
            arrows: 'to',
            dashes: true,
            title: `Индекс '${idx.name}' принадлежит таблице '${idx.table_name}'`,
            color: { color: '#d97706', highlight: '#fbbf24', hover: '#fbbf24', inherit: false },
            width: 1.0
        });
    });
    
    // 7. Add Files
    files.forEach(f => {
        const basename = f.split(/[/\\]/).pop();
        allNodesMap.set('file:' + normalizeObjectName(f), {
            id: 'file:' + normalizeObjectName(f),
            originalName: f,
            label: `📄 ${basename}\n(Файл)`,
            title: `<strong>${basename}</strong><br/>Путь: ${f}`,
            shape: 'box',
            type: 'file',
            extension: '.' + f.split('.').pop().toLowerCase(),
            font: { size: 12, face: 'Outfit', color: '#fdf4ff', bold: true },
            color: {
                background: '#701a75',
                border: '#f472b6',
                highlight: { background: '#86198f', border: '#f472b6' },
                hover: { background: '#86198f', border: '#fbcfe8' }
            },
            borderWidth: 2,
            margin: 12,
            shadow: { enabled: true, color: 'rgba(0,0,0,0.4)', size: 5 }
        });
    });

    // Add File dependencies (code matches)
    file_dependencies.forEach(dep => {
        const fileNodeId = 'file:' + normalizeObjectName(dep.file);
        const objNodeId = getPrefixedId(dep.object, dep.object_type);
        
        if (allNodesMap.has(fileNodeId) && allNodesMap.has(objNodeId)) {
            const edgeExists = allEdgesArray.some(e => e.from === fileNodeId && e.to === objNodeId);
            if (!edgeExists) {
                allEdgesArray.push({
                    id: `edge:filedep:${fileNodeId}->${objNodeId}:${dep.line}`,
                    from: fileNodeId,
                    to: objNodeId,
                    arrows: 'to',
                    dashes: true,
                    title: `Файл использует '${dep.object}'<br/>Строка: ${dep.line}<br/>Код: <i>${escapeHtml(dep.text)}</i>`,
                    color: { color: '#ec4899', highlight: '#f472b6', hover: '#f472b6', inherit: false },
                    width: 1.5
                });
            }
        }
    });
    
    // 8. Add Object-to-Object expression dependencies
    dependencies.forEach(dep => {
        const fromId = getPrefixedId(dep.from, dep.from_type);
        const toId = getPrefixedId(dep.to, dep.to_type);
        
        if (fromId && toId && fromId !== toId) {
            const referencingExists = allNodesMap.has(fromId);
            const referencedExists = allNodesMap.has(toId);
            
            if (referencingExists && referencedExists) {
                const isFkEdge = relationships.some(r => ('table:' + normalizeObjectName(r.from_table)) === fromId && ('table:' + normalizeObjectName(r.to_table)) === toId);
                if (!isFkEdge) {
                    allEdgesArray.push({
                        id: `edge:objdep:${fromId}->${toId}`,
                        from: fromId,
                        to: toId,
                        arrows: 'to',
                        title: `Объект '${dep.from}' ссылается на '${dep.to}'`,
                        color: { color: '#64748b', highlight: '#38bdf8', hover: '#38bdf8', inherit: false },
                        width: 1.0,
                        dashes: true
                    });
                }
            }
        }
    });
    
    // Re-build adjacency list using the complete, unfiltered nodes & edges
    adjacencyList = {};
    for (const [id, node] of allNodesMap) {
        adjacencyList[id] = [];
    }
    allEdgesArray.forEach(e => {
        if (!adjacencyList[e.from]) adjacencyList[e.from] = [];
        if (!adjacencyList[e.to]) adjacencyList[e.to] = [];
        
        adjacencyList[e.from].push(e.to);
        adjacencyList[e.to].push(e.from);
    });
}

function checkFilters(node) {
    if (selectedObjectName && selectedObjectType) {
        const normSelName = normalizeObjectName(selectedObjectName);
        let startNodeId = '';
        if (selectedObjectType === 'index') {
            const idx = indexes.find(i => normalizeObjectName(i.name) === normSelName);
            const pTable = idx ? normalizeObjectName(idx.table_name) : '';
            startNodeId = 'index:' + pTable + ':' + normSelName;
        } else {
            startNodeId = selectedObjectType + ':' + normSelName;
        }
        if (normalizeObjectName(node.id) === normalizeObjectName(startNodeId)) return true;
    }

    if (node.type === 'table' && !filterTables.checked) return false;
    if (node.type === 'view' && !filterViews.checked) return false;
    if (node.type === 'procedure' && !filterProcedures.checked) return false;
    if (node.type === 'function' && !filterFunctions.checked) return false;
    if (node.type === 'trigger' && !filterTriggers.checked) return false;
    if (node.type === 'index' && !filterIndexes.checked) return false;
    if (node.type === 'file') {
        if (!filterFiles.checked) return false;
        if (node.extension) {
            const cbId = 'cb-ext-' + node.extension.replace('.', '');
            const cb = document.getElementById(cbId);
            if (cb && !cb.checked) return false;
        }
    }
    return true;
}

// Push only the filtered subset of nodes/edges to vis.js DataSets
function updateGraphData() {
    if (!nodesDataset || !edgesDataset) return;
    
    const visibleNodes = [];
    const visibleEdges = [];
    const visibleNodeIds = new Set();
    
    if (currentViewMode === 'selected') {
        if (selectedObjectName) {
            const startNodeId = getPrefixedId(selectedObjectName, selectedObjectType);
            const visibleSet = getNodesInDepth(startNodeId, currentDepth);
            for (const id of visibleSet) {
                const node = allNodesMap.get(id);
                if (node && checkFilters(node)) {
                    visibleNodes.push(node);
                    visibleNodeIds.add(id);
                }
            }
        }
    } else {
        // 'all' mode
        for (const [id, node] of allNodesMap) {
            if (checkFilters(node)) {
                visibleNodes.push(node);
                visibleNodeIds.add(id);
            }
        }
    }
    
    allEdgesArray.forEach(edge => {
        if (visibleNodeIds.has(edge.from) && visibleNodeIds.has(edge.to)) {
            visibleEdges.push(edge);
        }
    });
    
    // Dynamically update nodesDataset instead of clear() and add()
    const currentNodesMap = new Map(nodesDataset.get().map(n => [n.id, n]));
    const targetNodesMap = new Map(visibleNodes.map(n => [n.id, n]));
    
    const nodesToRemove = [];
    currentNodesMap.forEach((node, id) => {
        if (!targetNodesMap.has(id)) {
            nodesToRemove.push(id);
        }
    });
    
    const nodesToAdd = [];
    targetNodesMap.forEach((node, id) => {
        if (!currentNodesMap.has(id)) {
            nodesToAdd.push(node);
        }
    });
    
    if (nodesToRemove.length > 0) {
        nodesDataset.remove(nodesToRemove);
    }
    if (nodesToAdd.length > 0) {
        nodesDataset.add(nodesToAdd);
    }
    
    // Dynamically update edgesDataset instead of clear() and add()
    const getEdgeId = (e) => e.id || `gen:${e.from}->${e.to}`;
    const currentEdgesMap = new Map(edgesDataset.get().map(e => [getEdgeId(e), e]));
    const targetEdgesMap = new Map(visibleEdges.map(e => [getEdgeId(e), e]));
    
    const edgesToRemove = [];
    currentEdgesMap.forEach((edge, id) => {
        if (!targetEdgesMap.has(id)) {
            edgesToRemove.push(id);
        }
    });
    
    const edgesToAdd = [];
    targetEdgesMap.forEach((edge, id) => {
        if (!currentEdgesMap.has(id)) {
            edgesToAdd.push(edge);
        }
    });
    
    if (edgesToRemove.length > 0) {
        edgesDataset.remove(edgesToRemove);
    }
    if (edgesToAdd.length > 0) {
        edgesDataset.add(edgesToAdd);
    }

    // Force simulation if physics is enabled and something changed
    if (togglePhysics && togglePhysics.checked && network && (nodesToRemove.length > 0 || nodesToAdd.length > 0)) {
        network.startSimulation();
    }
}

// Build the Vis.js Network Graph including/excluding based on Filter Checkboxes
function buildGraph() {
    isInitialLoad = true;
    const container = document.getElementById('network-canvas');
    
    // Create the datasets if they don't exist
    if (!nodesDataset) nodesDataset = new vis.DataSet();
    if (!edgesDataset) edgesDataset = new vis.DataSet();
    
    // We already built allNodesMap and allEdgesArray in prepareGraphData()
    updateGraphData();
    
    const data = { nodes: nodesDataset, edges: edgesDataset };
    
    const isLargeSchema = allNodesMap.size > 50;
    
    const gravityVal = parseInt(document.getElementById('tuning-gravity').value);
    const distanceVal = parseInt(document.getElementById('tuning-distance').value);
    const strengthVal = parseFloat(document.getElementById('tuning-strength').value);
    
    const options = {
        interaction: {
            hover: true,
            tooltipDelay: 200,
            zoomView: true,
            dragView: true,
            hideEdgesOnDrag: true
        },
        layout: {
            improvedLayout: !isLargeSchema
        },
        physics: {
            enabled: togglePhysics.checked,
            solver: 'barnesHut',
            barnesHut: {
                gravitationalConstant: gravityVal * 10, // BarnesHut expects stronger force
                centralGravity: 0.25,
                springLength: distanceVal * 1.8,
                springConstant: strengthVal * 3,
                damping: 0.09,
                avoidOverlap: 0.1
            },
            stabilization: {
                enabled: true,
                iterations: isLargeSchema ? 30 : 120,
                updateInterval: 25
            }
        }
    };
    
    // Instantiate network or reset it
    if (network) {
        network.destroy();
    }
    logSchemaProgress(`Рендеринг Vis.js: ${nodesDataset.length} узлов, ${edgesDataset.length} связей.`);
    network = new vis.Network(container, data, options);
    
    // Dynamic physics deactivation on stabilization completed
    network.on('stabilized', function() {
        logSchemaProgress("Разметка графа стабилизирована. Выравнивание успешно завершено.");
        isInitialLoad = false;
    });
    
    // Network Event handlers
    network.on('click', function(params) {
        if (params.nodes.length > 0) {
            const clickedId = params.nodes[0];
            const parts = clickedId.split(':');
            const clickedType = parts[0];
            const nodeData = allNodesMap.get(clickedId);
            const clickedName = nodeData ? nodeData.originalName : parts.slice(1).join(':');
            
            selectAndFocusObject(clickedName, clickedType);
        }
    });

    network.on('doubleClick', function(params) {
        if (params.nodes.length > 0) {
            const clickedId = params.nodes[0];
            const parts = clickedId.split(':');
            const clickedType = parts[0];
            const nodeData = allNodesMap.get(clickedId);
            const clickedName = nodeData ? nodeData.originalName : parts.slice(1).join(':');
            
            const validTypes = ['table', 'view', 'procedure', 'function', 'trigger'];
            if (validTypes.includes(clickedType)) {
                showCodeModal(clickedName, clickedType);
            }
        } else {
            hideDetails();
        }
    });
    
    network.on('hoverNode', function(params) {
        const parts = params.node.split(':');
        const nodeData = allNodesMap.get(params.node);
        const name = nodeData ? nodeData.originalName : parts.slice(1).join(':');
        const item = document.querySelector(`.object-list li[data-name="${name}"][data-type="${parts[0]}"]`);
        if (item) item.style.backgroundColor = 'rgba(255,255,255,0.06)';
    });
    
    network.on('blurNode', function(params) {
        const parts = params.node.split(':');
        const nodeData = allNodesMap.get(params.node);
        const name = nodeData ? nodeData.originalName : parts.slice(1).join(':');
        const item = document.querySelector(`.object-list li[data-name="${name}"][data-type="${parts[0]}"]`);
        if (item && !item.classList.contains('active')) {
            item.style.backgroundColor = '';
        }
    });

    // Custom Context Menu on Canvas right-click
    container.addEventListener('contextmenu', function(e) {
        e.preventDefault();
        
        if (!network) return;
        
        const rect = container.getBoundingClientRect();
        const pos = {
            x: e.clientX - rect.left,
            y: e.clientY - rect.top
        };
        const nodeId = network.getNodeAt(pos);
        
        if (nodeId) {
            const parts = nodeId.split(':');
            const clickedType = parts[0];
            const nodeData = allNodesMap.get(nodeId);
            const clickedName = nodeData ? nodeData.originalName : parts.slice(1).join(':');
            
            const validTypes = ['table', 'view', 'procedure', 'function', 'trigger', 'index', 'file'];
            if (validTypes.includes(clickedType)) {
                showContextMenu(e.clientX, e.clientY, clickedName, clickedType);
            }
        } else {
            hideContextMenu();
        }
    });
}

// Display cleaner DB names in header
function getDbDisplayName(connStr) {
    try {
        if (connStr.startsWith('sqlite:///')) {
            const parts = connStr.split('/');
            return 'sqlite://' + parts[parts.length - 1];
        }
        if (connStr.includes('serverName=')) {
            const match = connStr.match(/serverName=([^;]+)/);
            if (match) return 'mssql://' + match[1];
        }
        return connStr.replace(/:([^:@]+)@/, ':****@');
    } catch (e) {
        return 'Connected';
    }
}

// Helper to show loading states
function setLoadingState(loading) {
    btnConnect.disabled = loading;
    btnScan.disabled = loading;
    btnSample.disabled = loading;
    btnOverlaySample.disabled = loading;
    if (loading) {
        btnConnect.textContent = 'Connecting...';
    } else {
        btnConnect.textContent = 'Connect to Server';
    }
}

// Update text output in status label
function updateStatus(message, type) {
    connStatus.textContent = message;
    connStatus.className = 'status-msg';
    
    if (type === 'success') connStatus.classList.add('text-success');
    else if (type === 'error') connStatus.classList.add('text-danger');
    else if (type === 'loading') connStatus.classList.add('text-muted');
    else connStatus.classList.add('text-muted');
}

// Fit all nodes into screen view
function fitGraph() {
    if (network) {
        network.fit({
            animation: { duration: 600, easingFunction: 'easeInOutQuad' }
        });
    }
}

// Reset graph view zoom/pan
function resetGraph() {
    if (network) {
        network.moveTo({
            position: { x: 0, y: 0 },
            scale: 1.0,
            animation: { duration: 600, easingFunction: 'easeInOutQuad' }
        });
    }
}

// Export the Canvas visualization as a high-quality PNG image
function exportGraphPng() {
    if (!network) return;
    
    const canvas = document.querySelector('#network-canvas canvas');
    if (!canvas) return;
    
    const exportCanvas = document.createElement('canvas');
    exportCanvas.width = canvas.width;
    exportCanvas.height = canvas.height;
    
    const ctx = exportCanvas.getContext('2d');
    
    const gradient = ctx.createRadialGradient(
        canvas.width / 2, canvas.height / 2, 0,
        canvas.width / 2, canvas.height / 2, Math.max(canvas.width, canvas.height) / 1.2
    );
    gradient.addColorStop(0, '#171b26');
    gradient.addColorStop(1, '#0b0d13');
    
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    
    ctx.drawImage(canvas, 0, 0);
    
    const url = exportCanvas.toDataURL('image/png');
    const link = document.createElement('a');
    link.href = url;
    
    const timestamp = new Date().toISOString().slice(0,10);
    link.download = `database_schema_graph_${timestamp}.png`;
    
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
}

// Perform Breadth-First Search (BFS) starting from selected node to determine visible nodes in depth
function getNodesInDepth(startId, maxDepth) {
    if (!startId) return new Set();
    
    const visited = new Set();
    visited.add(startId);
    
    let currentLevel = [startId];
    
    for (let depth = 0; depth < maxDepth; depth++) {
        const nextLevel = [];
        for (const nodeId of currentLevel) {
            const neighbors = adjacencyList[nodeId] || [];
            for (const neighborId of neighbors) {
                if (!visited.has(neighborId)) {
                    visited.add(neighborId);
                    nextLevel.push(neighborId);
                }
            }
        }
        currentLevel = nextLevel;
    }
    
    return visited;
}

// Helper to render grouped incoming/outgoing dependencies with Russian labels
function renderGroupedDependencies(listElement, items, badgeCountId, direction) {
    listElement.innerHTML = '';
    const count = items ? items.length : 0;
    document.getElementById(badgeCountId).textContent = count;
    if (count === 0) {
        listElement.innerHTML = '<li style="background:transparent; border:none; color:var(--text-muted); font-style:italic;">Связи отсутствуют</li>';
        return;
    }
    
    // Grouping
    const groups = {
        files: [],
        tables: [],
        views: [],
        procedures: [],
        functions: [],
        triggers: [],
        indexes: [],
        others: []
    };
    
    const typeHeaders = {
        files: "Файлы проекта",
        tables: "Таблицы",
        views: "Представления",
        procedures: "Процедуры",
        functions: "Функции",
        triggers: "Триггеры",
        indexes: "Индексы",
        others: "Другие объекты"
    };
    
    items.forEach(item => {
        const t = (item.type || '').toUpperCase();
        if (t === 'FILE') {
            groups.files.push(item);
        } else if (t.includes('TABLE') || t === 'U') {
            groups.tables.push(item);
        } else if (t.includes('VIEW') || t === 'V') {
            groups.views.push(item);
        } else if (t.includes('PROCEDURE') || t === 'P') {
            groups.procedures.push(item);
        } else if (t.includes('FUNCTION') || t === 'FN' || t === 'IF' || t === 'TF') {
            groups.functions.push(item);
        } else if (t.includes('TRIGGER') || t === 'TR') {
            groups.triggers.push(item);
        } else if (t.includes('INDEX')) {
            groups.indexes.push(item);
        } else {
            groups.others.push(item);
        }
    });
    
    for (const [key, groupItems] of Object.entries(groups)) {
        if (groupItems.length === 0) continue;
        
        // Add header
        const headerLi = document.createElement('li');
        headerLi.className = 'dep-group-header';
        headerLi.style = 'font-weight: 600; font-size: 11px; color: var(--text-muted); text-transform: uppercase; margin-top: 8px; margin-bottom: 4px; list-style: none; border-bottom: 1px solid rgba(255,255,255,0.05); padding-bottom: 2px;';
        headerLi.textContent = `${typeHeaders[key]} (${groupItems.length})`;
        listElement.appendChild(headerLi);
        
        groupItems.forEach(item => {
            const li = document.createElement('li');
            li.style = 'margin-left: 8px; list-style: none; display: flex; justify-content: space-between; align-items: center; padding: 4px 0; border: none; background: transparent;';
            const normalizedType = getNormalizedType(item.type);
            
            // Get clear localized relationship description
            let relationDesc = '';
            const t = (item.type || '').toUpperCase();
            
            if (direction === 'incoming') {
                if (t === 'FILE') {
                    relationDesc = 'использует в исходном коде';
                } else if (t.includes('PROCEDURE') || t === 'P') {
                    relationDesc = 'вызывает/использует его';
                } else if (t.includes('FUNCTION') || t === 'FN' || t === 'IF' || t === 'TF') {
                    relationDesc = 'использует его';
                } else if (t.includes('TRIGGER') || t === 'TR') {
                    relationDesc = 'триггер использует его';
                } else if (t.includes('VIEW') || t === 'V') {
                    relationDesc = 'представление использует его';
                } else if (t.includes('TABLE') || t === 'U') {
                    relationDesc = 'таблица использует его';
                } else {
                    relationDesc = 'использует его';
                }
            } else {
                // Outgoing: current object uses the dependency
                const currentTypeUpper = (selectedObjectType || '').toUpperCase();
                if (currentTypeUpper.includes('PROCEDURE') || currentTypeUpper === 'PROCEDURE') {
                    relationDesc = 'вызывается/используется им';
                } else if (currentTypeUpper.includes('FUNCTION') || currentTypeUpper === 'FUNCTION') {
                    relationDesc = 'используется им';
                } else if (currentTypeUpper.includes('TRIGGER') || currentTypeUpper === 'TRIGGER') {
                    relationDesc = 'используется триггером';
                } else if (currentTypeUpper.includes('VIEW') || currentTypeUpper === 'VIEW') {
                    relationDesc = 'запрашивается представлением';
                } else if (currentTypeUpper.includes('TABLE') || currentTypeUpper === 'TABLE') {
                    relationDesc = 'таблица ссылается';
                } else {
                    relationDesc = 'используется им';
                }
            }
            
            const badgeClass = getTypeBadgeClass(item.type);
            const typeLabels = {
                'table': 'Табл',
                'view': 'Вью',
                'procedure': 'Проц',
                'function': 'Функ',
                'trigger': 'Тригг',
                'index': 'Индекс',
                'file': 'Файл'
            };
            const typeLabel = typeLabels[normalizedType] || normalizedType;
            
            li.innerHTML = `
                <div style="display: flex; align-items: center; gap: 6px; min-width: 0;">
                    <span class="dep-type-badge ${badgeClass}" style="font-size: 9px; padding: 1px 4px; border-radius: 3px; flex-shrink: 0;">${typeLabel}</span>
                    <span class="dep-name" style="cursor: pointer; text-decoration: underline; font-weight: 500; font-family: var(--font-mono); font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" onclick="selectAndFocusObject('${item.name}', '${normalizedType}')">${item.name}</span>
                </div>
                <span class="dep-relation-desc" style="font-size: 10px; color: var(--text-muted); max-width: 170px; text-align: right; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="${relationDesc}">${relationDesc}</span>
            `;
            listElement.appendChild(li);
        });
    }
}

// Fetch dynamic 6-block metadata from backend /api/object-details
async function fetchAndRenderObjectDetails(name, type) {
    const infoCard = document.getElementById('dep-object-info');
    const incomingList = document.getElementById('dep-incoming');
    const outgoingList = document.getElementById('dep-outgoing');
    const fksList = document.getElementById('dep-fks');
    const triggersList = document.getElementById('dep-triggers');
    const synonymsList = document.getElementById('dep-synonyms');
    
    infoCard.innerHTML = '<span class="text-muted">Загрузка...</span>';
    incomingList.innerHTML = '<li style="background:transparent; border:none; color:var(--text-muted);">Загрузка...</li>';
    outgoingList.innerHTML = '<li style="background:transparent; border:none; color:var(--text-muted);">Загрузка...</li>';
    fksList.innerHTML = '<li style="background:transparent; border:none; color:var(--text-muted);">Загрузка...</li>';
    triggersList.innerHTML = '<li style="background:transparent; border:none; color:var(--text-muted);">Загрузка...</li>';
    synonymsList.innerHTML = '<li style="background:transparent; border:none; color:var(--text-muted);">Загрузка...</li>';
    
    document.getElementById('badge-inc-count').textContent = '0';
    document.getElementById('badge-out-count').textContent = '0';
    document.getElementById('badge-fk-count').textContent = '0';
    document.getElementById('badge-trig-count').textContent = '0';
    document.getElementById('badge-syn-count').textContent = '0';
 
    try {
        const response = await fetch('/api/object-details', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                connection_string: activeConnectionString,
                database_name: selectedDatabase,
                schema_name: selectedSchema,
                object_name: name,
                object_type: type
            })
        });
        
        const data = await response.json();
        if (response.ok && data.success) {
            const details = data.data;
            
            // 1. Render ObjectInfo
            if (details.object_info) {
                const info = details.object_info;
                const typeLabels = {
                    'USER_TABLE': 'Таблица',
                    'VIEW': 'Представление',
                    'SQL_STORED_PROCEDURE': 'Хранимая процедура',
                    'SQL_SCALAR_FUNCTION': 'Функция (скалярная)',
                    'SQL_TABLE_VALUED_FUNCTION': 'Функция (табличная)',
                    'SQL_TRIGGER': 'Триггер',
                    'INDEX': 'Индекс'
                };
                const typeRu = typeLabels[info.type] || info.type;
                infoCard.innerHTML = `
                    <div style="margin-bottom: 6px;"><strong>Имя:</strong> <span style="font-family: var(--font-mono); color: var(--accent-teal);">${info.name}</span></div>
                    <div style="margin-bottom: 6px;"><strong>Тип:</strong> <span class="dep-type-badge ${getTypeBadgeClass(info.type)}">${typeRu}</span></div>
                    <div style="margin-bottom: 6px;"><strong>Создан:</strong> ${info.create_date || 'N/A'}</div>
                    <div style="margin-bottom: 6px;"><strong>Изменен:</strong> ${info.modify_date || 'N/A'}</div>
                    <div><strong>Схема:</strong> ${info.schema}</div>
                `;
            } else {
                infoCard.innerHTML = '<span class="text-muted">Информация не найдена</span>';
            }
            
            const renderList = (listElement, items, badgeCountId, buildItemHtml) => {
                listElement.innerHTML = '';
                document.getElementById(badgeCountId).textContent = items.length;
                if (items.length === 0) {
                    listElement.innerHTML = '<li style="background:transparent; border:none; color:var(--text-muted); font-style:italic;">Отсутствуют</li>';
                    return;
                }
                items.forEach(item => {
                    const li = document.createElement('li');
                    li.innerHTML = buildItemHtml(item);
                    listElement.appendChild(li);
                });
            };
            
            // 2. Render IncomingDependencies (Grouped)
            renderGroupedDependencies(incomingList, details.incoming_dependencies || [], 'badge-inc-count', 'incoming');
            
            // 3. OutgoingDependencies (Grouped)
            renderGroupedDependencies(outgoingList, details.outgoing_dependencies || [], 'badge-out-count', 'outgoing');
            
            // 4. ForeignKeys (Detailed column mapping)
            renderList(fksList, details.foreign_keys || [], 'badge-fk-count', (item) => {
                const isParent = item.parent_table === name;
                const relatedTable = isParent ? item.referenced_table : item.parent_table;
                const role = isParent ? 'Исходящий (FK)' : 'Входящий (PK)';
                
                let mappingsHtml = '';
                const pCols = item.parent_columns || [];
                const rCols = item.referenced_columns || [];
                const mapCount = Math.max(pCols.length, rCols.length);
                
                for (let i = 0; i < mapCount; i++) {
                    const parentCol = pCols[i] || '?';
                    const refCol = rCols[i] || '?';
                    if (isParent) {
                        mappingsHtml += `<div class="fk-col-mapping" style="font-family: var(--font-mono); font-size: 11px; margin-top: 4px; color: var(--text-secondary);">
                            <span style="color: var(--accent-teal);">${parentCol}</span> &rarr; <span class="clickable-rel-table" style="cursor: pointer; text-decoration: underline; color: var(--accent-indigo-hover);" onclick="selectAndFocusObject('${relatedTable}', 'table')">${relatedTable}</span>.<span style="color: var(--text-muted);">${refCol}</span>
                        </div>`;
                    } else {
                        mappingsHtml += `<div class="fk-col-mapping" style="font-family: var(--font-mono); font-size: 11px; margin-top: 4px; color: var(--text-secondary);">
                            <span class="clickable-rel-table" style="cursor: pointer; text-decoration: underline; color: var(--accent-indigo-hover);" onclick="selectAndFocusObject('${relatedTable}', 'table')">${relatedTable}</span>.<span style="color: var(--text-muted);">${parentCol}</span> &rarr; <span style="color: var(--accent-teal);">${refCol}</span>
                        </div>`;
                    }
                }
                
                return `
                    <div style="flex-grow: 1; min-width: 0;">
                        <span class="dep-name" style="font-weight: 600; display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">🔑 ${item.name}</span>
                        ${mappingsHtml}
                    </div>
                    <span class="dep-type-badge ${isParent ? 'dep-type-proc' : 'dep-type-table'}" style="margin-left: 8px; flex-shrink: 0; padding: 2px 6px; font-size: 9px;">${role}</span>
                `;
            });
            
            // 5. Triggers
            renderList(triggersList, details.triggers || [], 'badge-trig-count', (item) => {
                const statusRu = item.status === 'Disabled' ? 'Отключен' : 'Включен';
                return `
                    <span class="dep-name" style="cursor: pointer; text-decoration: underline;" onclick="selectAndFocusObject('${item.name}', 'trigger')">${item.name}</span>
                    <span class="dep-type-badge dep-type-trig">${statusRu}</span>
                `;
            });
            
            // 6. Synonyms
            renderList(synonymsList, details.synonyms || [], 'badge-syn-count', (item) => `
                <span class="dep-name">${item.name}</span>
                <span class="dep-type-badge dep-type-other" title="${item.base_object}">Синоним</span>
            `);
            
        } else {
            throw new Error(data.detail || 'Ошибка получения деталей');
        }
    } catch (err) {
        infoCard.innerHTML = `<span class="text-danger">Ошибка загрузки деталей: ${err.message}</span>`;
    }
}

function getTypeBadgeClass(type) {
    if (!type) return 'dep-type-other';
    const t = type.toUpperCase();
    if (t === 'MODULE' || t === 'FILE') return 'dep-type-module';
    if (t.includes('TABLE') || t === 'U') return 'dep-type-table';
    if (t.includes('PROCEDURE') || t === 'P') return 'dep-type-proc';
    if (t.includes('FUNCTION') || t === 'FN' || t === 'IF' || t === 'TF') return 'dep-type-func';
    if (t.includes('TRIGGER') || t === 'TR') return 'dep-type-trig';
    if (t.includes('VIEW') || t === 'V') return 'dep-type-view';
    return 'dep-type-other';
}

function getNormalizedType(type) {
    if (!type) return 'table';
    const t = type.toUpperCase();
    if (t === 'MODULE' || t === 'FILE') return 'file';
    if (t.includes('VIEW') || t === 'V') return 'view';
    if (t.includes('INDEX') || t === 'INDEX') return 'index';
    if (t.includes('PROCEDURE') || t === 'P') return 'procedure';
    if (t.includes('FUNCTION') || t === 'FN' || t === 'IF' || t === 'TF') return 'function';
    if (t.includes('TRIGGER') || t === 'TR') return 'trigger';
    return 'table';
}

function normalizeObjectName(name) {
    if (!name) return '';
    let cleaned = name.replace(/^\[?dbo\]?\./i, '');
    cleaned = cleaned.replace(/^\[?public\]?\./i, '');
    cleaned = cleaned.replace(/^\[?main\]?\./i, '');
    cleaned = cleaned.replace(/[\[\]]/g, '');
    return cleaned.trim().toLowerCase();
}

function getPrefixedId(name, type) {
    if (!name) return '';
    const normName = normalizeObjectName(name);
    const t = type ? type.toUpperCase() : '';
    
    let prefix = 'table';
    if (t.includes('TABLE') || t === 'U') prefix = 'table';
    else if (t.includes('VIEW') || t === 'V') prefix = 'view';
    else if (t.includes('PROCEDURE') || t === 'P') prefix = 'procedure';
    else if (t.includes('FUNCTION') || t === 'FN' || t === 'IF' || t === 'TF') prefix = 'function';
    else if (t.includes('TRIGGER') || t === 'TR') prefix = 'trigger';
    else if (t.includes('INDEX')) {
        const idx = indexes.find(i => normalizeObjectName(i.name) === normName);
        if (idx) return 'index:' + normalizeObjectName(idx.table_name) + ':' + normName;
        return 'index:' + normName;
    } else if (t.includes('FILE')) {
        return 'file:' + normName;
    } else {
        // Fallbacks
        const normViews = views.map(v => normalizeObjectName(v));
        const normProcs = procedures.map(p => normalizeObjectName(p));
        const normFuncs = functions.map(f => normalizeObjectName(f));
        
        if (normViews.includes(normName)) prefix = 'view';
        else if (normProcs.includes(normName)) prefix = 'procedure';
        else if (normFuncs.includes(normName)) prefix = 'function';
        else if (triggers.some(t => normalizeObjectName(t.name) === normName)) prefix = 'trigger';
    }
    
    return prefix + ':' + normName;
}

// Show custom context menu at (x, y) coordinates
function showContextMenu(x, y, objectName, objectType) {
    if (!customContextMenu) return;
    
    contextMenuObjectName = objectName;
    contextMenuObjectType = objectType;
    
    const ctxShowData = document.getElementById('ctx-show-data');
    const ctxRunRoutine = document.getElementById('ctx-run-routine');
    const ctxCallScriptIde = document.getElementById('ctx-call-script-ide');
    const ctxShowCode = document.getElementById('ctx-show-code');
    const ctxShowInfo = document.getElementById('ctx-show-info');
    const ctxOpenFilePath = document.getElementById('ctx-open-file-path');
    
    if (ctxShowCode) {
        const validTypes = ['table', 'view', 'procedure', 'function', 'trigger', 'custom_script'];
        ctxShowCode.style.display = validTypes.includes(objectType) ? '' : 'none';
    }
    
    if (ctxShowInfo) {
        const validTypes = ['table', 'view', 'procedure', 'function', 'trigger', 'index', 'custom_script'];
        ctxShowInfo.style.display = validTypes.includes(objectType) ? '' : 'none';
    }
    
    if (ctxShowData) {
        if (objectType === 'table' || objectType === 'view') {
            ctxShowData.classList.remove('hidden');
        } else {
            ctxShowData.classList.add('hidden');
        }
    }
    
    if (ctxRunRoutine) {
        if (objectType === 'procedure' || objectType === 'function' || objectType === 'custom_script') {
            ctxRunRoutine.classList.remove('hidden');
        } else {
            ctxRunRoutine.classList.add('hidden');
        }
    }
    
    if (ctxCallScriptIde) {
        if (objectType === 'procedure' || objectType === 'function' || objectType === 'view' || objectType === 'table' || objectType === 'custom_script') {
            ctxCallScriptIde.classList.remove('hidden');
        } else {
            ctxCallScriptIde.classList.add('hidden');
        }
    }
    
    if (ctxWriteData) {
        if (objectType === 'table') {
            ctxWriteData.classList.remove('hidden');
        } else {
            ctxWriteData.classList.add('hidden');
        }
    }
    
    if (ctxOpenFilePath) {
        if (objectType === 'file') {
            ctxOpenFilePath.classList.remove('hidden');
        } else {
            ctxOpenFilePath.classList.add('hidden');
        }
    }

    const ctxRenameCustom = document.getElementById('ctx-rename-custom');
    const ctxDeleteCustom = document.getElementById('ctx-delete-custom');
    if (ctxRenameCustom) {
        if (objectType === 'custom_script') {
            ctxRenameCustom.classList.remove('hidden');
        } else {
            ctxRenameCustom.classList.add('hidden');
        }
    }
    if (ctxDeleteCustom) {
        if (objectType === 'custom_script') {
            ctxDeleteCustom.classList.remove('hidden');
        } else {
            ctxDeleteCustom.classList.add('hidden');
        }
    }
    
    customContextMenu.style.left = `${x}px`;
    customContextMenu.style.top = `${y}px`;
    customContextMenu.classList.remove('hidden');
}

// Hide custom context menu
function hideContextMenu() {
    if (!customContextMenu) return;
    customContextMenu.classList.add('hidden');
}

// Fetch DDL from API and load it directly into the SQL IDE Editor tab
async function showCodeModal(name, type) {
    if (type === 'custom_script') {
        const script = customScripts.find(s => s.name === name);
        if (script && window.openCustomScriptInTab) {
            window.openCustomScriptInTab(script);
            return;
        }
    }

    // Switch to IDE tab
    const btnWorkspaceIde = document.getElementById('btn-workspace-ide');
    if (btnWorkspaceIde) btnWorkspaceIde.click();
    
    if (window.openObjectDdlInTab) {
        window.openObjectDdlInTab(name, type, `-- Загрузка кода для ${name} (${type})...`);
    } else if (window.ideEditor) {
        window.ideEditor.setValue(`-- Загрузка кода для ${name} (${type})...`);
    }
    
    try {
        const response = await fetch('/api/object-code', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                connection_string: activeConnectionString,
                database_name: selectedDatabase,
                schema_name: selectedSchema,
                object_name: name,
                object_type: type
            })
        });
        
        const data = await response.json();
        if (response.ok && data.success) {
            const finalCode = data.code || `-- Код для объекта '${name}' пуст или недоступен.`;
            if (type === 'custom_script' && data.custom_script && window.openCustomScriptInTab) {
                window.openCustomScriptInTab(data.custom_script);
            } else if (window.openObjectDdlInTab) {
                window.openObjectDdlInTab(name, type, finalCode);
            } else if (window.ideEditor) {
                window.ideEditor.setValue(finalCode);
            }
            
            // Run script analysis on the newly loaded code
            if (typeof runScriptAnalysis === 'function') {
                runScriptAnalysis();
            }
        } else {
            throw new Error(data.detail || 'Не удалось получить код объекта.');
        }
    } catch (err) {
        const errText = `-- Ошибка загрузки скрипта:\n-- ${err.message}`;
        if (window.openObjectDdlInTab) {
            window.openObjectDdlInTab(name, type, errText);
        } else if (window.ideEditor) {
            window.ideEditor.setValue(errText);
        }
    }
}


// Fetch detailed info summary and show Info Modal
async function showInfoModal(name, type) {
    if (!infoViewerModal || !infoModalTitle || !infoTextBlock || !infoJsonBlock) return;
    
    // Set title and placeholder
    infoModalTitle.textContent = `Сводная информация: ${name} (${type})`;
    infoTextBlock.textContent = 'Загрузка сводной информации...';
    infoJsonBlock.textContent = '{\n  "status": "loading"\n}';
    
    if (typeof Prism !== 'undefined') {
        Prism.highlightElement(infoJsonBlock);
    }
    
    // Reset tabs: Text active by default
    if (infoTabText) infoTabText.click();
    
    // Reset copy button text
    if (infoBtnCopy) {
        infoBtnCopy.innerHTML = SVG_COPY_ICON + '<span>Копировать</span>';
    }
    
    infoViewerModal.classList.remove('hidden');
    
    try {
        const filterTables = document.getElementById('filter-tables')?.checked !== false;
        const filterViews = document.getElementById('filter-views')?.checked !== false;
        const filterProcedures = document.getElementById('filter-procedures')?.checked !== false;
        const filterFunctions = document.getElementById('filter-functions')?.checked !== false;
        const filterTriggers = document.getElementById('filter-triggers')?.checked !== false;
        const filterIndexes = document.getElementById('filter-indexes')?.checked !== false;

        const response = await fetch('/api/object-info-summary', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                connection_string: activeConnectionString,
                database_name: selectedDatabase,
                schema_name: selectedSchema,
                object_name: name,
                object_type: type,
                filters: {
                    tables: filterTables,
                    views: filterViews,
                    procedures: filterProcedures,
                    functions: filterFunctions,
                    triggers: filterTriggers,
                    indexes: filterIndexes
                }
            })
        });
        
        const data = await response.json();
        if (response.ok && data.success) {
            currentInfoText = data.text;
            currentInfoJson = data.json;
            
            infoTextBlock.textContent = data.text;
            infoJsonBlock.textContent = JSON.stringify(data.json, null, 2);
        } else {
            throw new Error(data.detail || 'Не удалось получить сводную информацию.');
        }
    } catch (err) {
        currentInfoText = `Ошибка загрузки информации:\n${err.message}`;
        currentInfoJson = { error: err.message };
        
        infoTextBlock.textContent = currentInfoText;
        infoJsonBlock.textContent = JSON.stringify(currentInfoJson, null, 2);
    }
    
    // Highlight json using Prism
    if (typeof Prism !== 'undefined') {
        Prism.highlightElement(infoJsonBlock);
    }
}

// Hide Info Modal
function hideInfoModal() {
    if (!infoViewerModal) return;
    infoViewerModal.classList.add('hidden');
}

// Copy content of active tab to Clipboard
function copyInfoContent() {
    const isJsonActive = infoTabJson && infoTabJson.classList.contains('active');
    const contentToCopy = isJsonActive ? 
        JSON.stringify(currentInfoJson, null, 2) : 
        currentInfoText;
        
    navigator.clipboard.writeText(contentToCopy).then(() => {
        if (infoBtnCopy) {
            infoBtnCopy.innerHTML = SVG_CHECK_ICON + '<span>Скопировано!</span>';
            setTimeout(() => {
                infoBtnCopy.innerHTML = SVG_COPY_ICON + '<span>Копировать</span>';
            }, 2000);
        }
    }).catch(err => {
        console.error('Ошибка копирования: ', err);
    });
}

// Download content of active tab as a file
function downloadInfoContent() {
    const isJsonActive = infoTabJson && infoTabJson.classList.contains('active');
    const content = isJsonActive ? 
        JSON.stringify(currentInfoJson, null, 2) : 
        currentInfoText;
        
    const extension = isJsonActive ? 'json' : 'txt';
    const mimeType = isJsonActive ? 'application/json' : 'text/plain';
    
    const blob = new Blob([content], { type: `${mimeType};charset=utf-8` });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    
    const fileName = selectedObjectName || 'info';
    link.download = `${fileName}_info.${extension}`;
    
    document.body.appendChild(link);
    link.click();
    
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}

// Enable horizontal drag resizing on sidebars
function makeSidebarResizable(sidebar, resizer, isLeft) {
    let startX, startWidth;
    
    resizer.addEventListener('mousedown', initDrag);
    
    function initDrag(e) {
        e.preventDefault();
        startX = e.clientX;
        startWidth = parseInt(document.defaultView.getComputedStyle(sidebar).width, 10);
        
        document.body.style.cursor = 'col-resize';
        resizer.classList.add('resizing');
        
        // Remove transitions from sidebar temporarily to make drag resize smooth
        sidebar.style.transition = 'none';
        
        document.addEventListener('mousemove', doDrag);
        document.addEventListener('mouseup', stopDrag);
    }
    
    function doDrag(e) {
        let width;
        if (isLeft) {
            width = startWidth + (e.clientX - startX);
        } else {
            width = startWidth - (e.clientX - startX);
        }
        
        // Enforce min (260px) and max (500px) width limits
        if (width < 260) width = 260;
        if (width > 500) width = 500;
        
        // Enforce maximum 40% of the viewport width
        const maxWidth = window.innerWidth * 0.4;
        if (width > maxWidth) width = maxWidth;
        
        sidebar.style.width = width + 'px';
        sidebar.style.flex = '0 0 ' + width + 'px';
        
        if (window.network) {
            window.network.setSize('100%', '100%');
            window.network.redraw();
        }
    }
    
    function stopDrag() {
        document.body.style.cursor = '';
        resizer.classList.remove('resizing');
        
        // Restore transition
        sidebar.style.transition = '';
        
        document.removeEventListener('mousemove', doDrag);
        document.removeEventListener('mouseup', stopDrag);
        
        if (window.network) {
            window.network.setSize('100%', '100%');
            window.network.redraw();
        }
    }
}

// ============================================================================
// DATA VIEWER AND QUERY CONSTRUCTOR SYSTEM
// ============================================================================

// QUERY BUILDER DRAG-AND-DROP STATE
let queryRows = [];
let queryPivots = [];
let queryGroups = [];
let queryFilters = [];
let sqlMode = 'builder'; // builder | manual
let manualSQLOverride = null;
let expandedTablesSet = new Set();

function switchToBuilderMode() {
    sqlMode = 'builder';
    manualSQLOverride = null;
    updateSQLPreview();
}

// Populate Rows (SELECT) with default/main table columns on startup
function initDefaultColumns() {
    queryRows = [];
    if (currentQueryObjectName) {
        const mainTbl = tables.find(t => t.name === currentQueryObjectName);
        if (mainTbl && mainTbl.columns) {
            mainTbl.columns.forEach(col => {
                queryRows.push({
                    table: currentQueryObjectName,
                    column: col.name,
                    type: col.type,
                    alias: ''
                });
            });
        }
    }
}

// OPEN DATA VIEWER MODAL
function openDataViewer() {
    if (!selectedObjectName) return;
    
    currentQueryObjectName = selectedObjectName;
    currentQueryObjectType = selectedObjectType;
    
    const title = document.getElementById('data-modal-title');
    const typeRu = currentQueryObjectType === 'view' ? 'Представление' : 'Таблица';
    if (title) title.textContent = `Просмотр данных: ${typeRu} [${currentQueryObjectName}]`;
    
    const modal = document.getElementById('data-viewer-modal');
    if (modal) modal.classList.remove('hidden');
    
    expandedTablesSet = new Set([currentQueryObjectName]);
    resetQueryBuilder();
    
    // Auto-run on open
    executeDataQuery();
}

// CLOSE DATA VIEWER MODAL
function closeDataViewer() {
    const modal = document.getElementById('data-viewer-modal');
    if (modal) modal.classList.add('hidden');
}

// BFS to find shortest relationship path from startTable to targetTable
function findJoinPath(start, target) {
    if (!start || !target) return null;
    if (start.toLowerCase() === target.toLowerCase()) return [start];
    if (!relationships || relationships.length === 0) return null;
    
    let queue = [[start]];
    let visited = new Set([start.toLowerCase()]);
    
    while (queue.length > 0) {
        let path = queue.shift();
        let node = path[path.length - 1];
        
        if (node.toLowerCase() === target.toLowerCase()) return path;
        
        // Find neighbors linked in relationships
        let neighbors = [];
        relationships.forEach(rel => {
            const fromTbl = rel.from_table;
            const toTbl = rel.to_table;
            if (!fromTbl || !toTbl) return;
            
            if (fromTbl.toLowerCase() === node.toLowerCase() && !visited.has(toTbl.toLowerCase())) {
                neighbors.push(toTbl);
            }
            if (toTbl.toLowerCase() === node.toLowerCase() && !visited.has(fromTbl.toLowerCase())) {
                neighbors.push(fromTbl);
            }
        });
        
        for (let neighbor of neighbors) {
            visited.add(neighbor.toLowerCase());
            queue.push([...path, neighbor]);
        }
    }
    return null;
}

function getZoneDataArray(zoneId) {
    if (zoneId === 'zone-rows') return queryRows;
    if (zoneId === 'zone-columns') return queryPivots;
    if (zoneId === 'zone-grouping') return queryGroups;
    if (zoneId === 'zone-filtering') return queryFilters;
    return null;
}

// SETUP DRAG AND DROP HANDLERS FOR PANE ELEMENT DROP ZONES
function setupDragAndDrop() {
    const zones = ['zone-rows', 'zone-columns', 'zone-grouping', 'zone-filtering'];
    
    zones.forEach(zoneId => {
        const el = document.getElementById(zoneId);
        if (!el) return;
        
        el.addEventListener('dragover', (e) => {
            e.preventDefault();
            el.classList.add('dragover');
        });
        
        el.addEventListener('dragenter', (e) => {
            e.preventDefault();
            el.classList.add('dragover');
        });
        
        el.addEventListener('dragleave', () => {
            el.classList.remove('dragover');
        });
        
        el.addEventListener('drop', (e) => {
            e.preventDefault();
            el.classList.remove('dragover');
            
            try {
                const rawData = e.dataTransfer.getData('text/plain');
                if (!rawData) return;
                const data = JSON.parse(rawData);
                
                if (data && data.action === 'reorder') {
                    if (data.zoneId === zoneId) {
                        const dataArray = getZoneDataArray(zoneId);
                        if (dataArray) {
                            const fromIdx = data.index;
                            const movedItem = dataArray.splice(fromIdx, 1)[0];
                            dataArray.push(movedItem);
                            updateDropZoneUI(zoneId, dataArray);
                            updateSQLPreview();
                            populateQueryBuilder();
                        }
                    }
                    return;
                }
                handleDropInZone(zoneId, data);
            } catch (err) {
                console.error("Drop parsing error:", err);
            }
        });
    });
    
    // Bind search input
    const search = document.getElementById('columns-search');
    if (search) {
        search.addEventListener('input', populateQueryBuilder);
    }
    
    // Bind depth selector
    const depthSelect = document.getElementById('columns-depth-select');
    if (depthSelect) {
        depthSelect.addEventListener('change', populateQueryBuilder);
    }
}

// HANDLE COLUMN DROP INTO ZONE
function handleDropInZone(zoneId, data, insertIndex = -1) {
    if (!data || !data.table || !data.column) return;

    if (zoneId === 'zone-rows') {
        const exists = queryRows.some(item => item.table === data.table && item.column === data.column);
        if (!exists) {
            const newItem = {
                table: data.table,
                column: data.column,
                type: data.type,
                alias: ''
            };
            if (insertIndex >= 0) {
                queryRows.splice(insertIndex, 0, newItem);
            } else {
                queryRows.push(newItem);
            }
            updateDropZoneUI(zoneId, queryRows);
        }
    } else if (zoneId === 'zone-columns') {
        const exists = queryPivots.some(item => item.table === data.table && item.column === data.column);
        if (!exists) {
            const mainTbl = tables.find(t => t.name === currentQueryObjectName);
            const defaultAggCol = mainTbl ? mainTbl.columns[0]?.name : data.column;
            
            const newItem = {
                table: data.table,
                column: data.column,
                type: data.type,
                aggregate: 'SUM',
                agg_column: defaultAggCol,
                values: '',
                alias: ''
            };
            if (insertIndex >= 0) {
                queryPivots.splice(insertIndex, 0, newItem);
            } else {
                queryPivots.push(newItem);
            }
            updateDropZoneUI(zoneId, queryPivots);
        }
    } else if (zoneId === 'zone-grouping') {
        const exists = queryGroups.some(item => item.table === data.table && item.column === data.column);
        if (!exists) {
            const newItem = {
                table: data.table,
                column: data.column,
                type: data.type
            };
            if (insertIndex >= 0) {
                queryGroups.splice(insertIndex, 0, newItem);
            } else {
                queryGroups.push(newItem);
            }
            // Clear aggregate for this column in queryRows if it exists
            const rItem = queryRows.find(item => item.table === data.table && item.column === data.column);
            if (rItem) rItem.aggregate = '';
            
            updateDropZoneUI(zoneId, queryGroups);
            updateDropZoneUI('zone-rows', queryRows);
        }
    } else if (zoneId === 'zone-filtering') {
        const newItem = {
            id: Date.now() + '_' + Math.random().toString(36).substr(2, 5),
            table: data.table,
            column: data.column,
            type: data.type,
            operator: '=',
            value: ''
        };
        if (insertIndex >= 0) {
            queryFilters.splice(insertIndex, 0, newItem);
        } else {
            queryFilters.push(newItem);
        }
        updateDropZoneUI(zoneId, queryFilters);
    }
    
    updateSQLPreview();
    populateQueryBuilder();
}

// UPDATE RENDERED CARDS IN THE DROP ZONE
function updateDropZoneUI(zoneId, dataArray) {
    const el = document.getElementById(zoneId);
    if (!el) return;
    
    el.innerHTML = '';
    
    if (dataArray.length === 0) {
        const emptyMsg = document.createElement('div');
        emptyMsg.className = 'drop-zone-empty';
        if (zoneId === 'zone-rows') emptyMsg.textContent = 'Перетащите столбцы (SELECT)';
        if (zoneId === 'zone-columns') emptyMsg.textContent = 'Перетащите для PIVOT';
        if (zoneId === 'zone-grouping') emptyMsg.textContent = 'Перетащите столбцы сюда для группировки';
        if (zoneId === 'zone-filtering') emptyMsg.textContent = 'Перетащите столбцы сюда для фильтрации';
        el.appendChild(emptyMsg);
        return;
    }
    
    dataArray.forEach((item, idx) => {
        const card = document.createElement('div');
        card.className = 'dropped-card';
        card.draggable = true;
        
        // Reordering drag event listeners
        card.addEventListener('dragstart', (e) => {
            e.stopPropagation();
            e.dataTransfer.setData('text/plain', JSON.stringify({
                action: 'reorder',
                zoneId: zoneId,
                index: idx
            }));
            card.classList.add('dragging');
        });
        
        card.addEventListener('dragend', () => {
            card.classList.remove('dragging');
        });
        
        card.addEventListener('dragover', (e) => {
            e.preventDefault();
            e.stopPropagation();
            card.classList.add('drag-over');
        });
        
        card.addEventListener('dragenter', (e) => {
            e.preventDefault();
            e.stopPropagation();
            card.classList.add('drag-over');
        });
        
        card.addEventListener('dragleave', () => {
            card.classList.remove('drag-over');
        });
        
        card.addEventListener('drop', (e) => {
            e.preventDefault();
            e.stopPropagation();
            card.classList.remove('drag-over');
            
            try {
                const rawData = e.dataTransfer.getData('text/plain');
                if (!rawData) return;
                const data = JSON.parse(rawData);
                if (data && data.action === 'reorder') {
                    if (data.zoneId === zoneId) {
                        const fromIdx = data.index;
                        const toIdx = idx;
                        if (fromIdx !== toIdx) {
                            const movedItem = dataArray.splice(fromIdx, 1)[0];
                            dataArray.splice(toIdx, 0, movedItem);
                            updateDropZoneUI(zoneId, dataArray);
                            updateSQLPreview();
                            populateQueryBuilder();
                        }
                    }
                } else {
                    // Tree column drop on a card: insert at this position
                    handleDropInZone(zoneId, data, idx);
                }
            } catch (err) {
                console.error(err);
            }
        });
        
        const header = document.createElement('div');
        header.className = 'dropped-card-header';
        
        const isSelectZone = (zoneId === 'zone-rows');
        const asBtnHtml = isSelectZone ? `
            <button class="btn-card-as ${item.alias ? 'active' : ''}" title="Псевдоним (AS)">AS</button>
        ` : '';
        
        header.innerHTML = `
            <span class="dropped-card-title" title="${item.table}.${item.column}">${item.table}.${item.column}</span>
            <div style="display: flex; align-items: center; gap: 4px;">
                ${asBtnHtml}
                <button class="btn-card-remove" title="Удалить">
                    <svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                </button>
            </div>
        `;
        card.appendChild(header);
        
        header.querySelector('.btn-card-remove').addEventListener('click', () => {
            dataArray.splice(idx, 1);
            updateDropZoneUI(zoneId, dataArray);
            if (zoneId === 'zone-grouping') {
                updateDropZoneUI('zone-rows', queryRows);
            }
            updateSQLPreview();
            populateQueryBuilder();
        });
        
        const body = document.createElement('div');
        body.className = 'dropped-card-body';
        
        if (zoneId === 'zone-rows') {
            const input = document.createElement('input');
            input.type = 'text';
            input.className = 'card-input card-input-as' + (!item.alias ? ' hidden-as' : '');
            input.placeholder = 'Псевдоним (AS)';
            input.value = item.alias || '';
            
            const btnAs = header.querySelector('.btn-card-as');
            btnAs.addEventListener('click', (e) => {
                e.stopPropagation();
                if (input.classList.contains('hidden-as')) {
                    input.classList.remove('hidden-as');
                    btnAs.classList.add('active');
                    input.focus();
                } else {
                    input.classList.add('hidden-as');
                    btnAs.classList.remove('active');
                }
            });
            
            input.addEventListener('input', (e) => {
                item.alias = e.target.value;
                if (item.alias) {
                    btnAs.classList.add('active');
                } else {
                    btnAs.classList.remove('active');
                }
                updateSQLPreview();
            });
            body.appendChild(input);
            
            // Add aggregate select if GROUP BY is active and column is not in GROUP BY
            const isGrouped = queryGroups.some(g => g.table === item.table && g.column === item.column);
            if (queryGroups.length > 0 && !isGrouped) {
                const selectAgg = document.createElement('select');
                selectAgg.className = 'card-select';
                selectAgg.style.marginTop = '4px';
                
                const optNone = document.createElement('option');
                optNone.value = '';
                optNone.textContent = 'Без агрегации';
                if (!item.aggregate) optNone.selected = true;
                selectAgg.appendChild(optNone);
                
                ['COUNT', 'SUM', 'AVG', 'MIN', 'MAX'].forEach(func => {
                    const opt = document.createElement('option');
                    opt.value = func;
                    opt.textContent = func;
                    if (item.aggregate === func) opt.selected = true;
                    selectAgg.appendChild(opt);
                });
                
                selectAgg.addEventListener('change', (e) => {
                    item.aggregate = e.target.value;
                    updateSQLPreview();
                });
                body.appendChild(selectAgg);
            }
        } else if (zoneId === 'zone-columns') {
            const selectAgg = document.createElement('select');
            selectAgg.className = 'card-select';
            ['SUM', 'COUNT', 'AVG', 'MIN', 'MAX'].forEach(func => {
                const opt = document.createElement('option');
                opt.value = func;
                opt.textContent = func;
                if (item.aggregate === func) opt.selected = true;
                selectAgg.appendChild(opt);
            });
            selectAgg.addEventListener('change', (e) => {
                item.aggregate = e.target.value;
                updateSQLPreview();
            });
            body.appendChild(selectAgg);
            
            const selectCol = document.createElement('select');
            selectCol.className = 'card-select';
            const mainTbl = tables.find(t => t.name === currentQueryObjectName);
            if (mainTbl) {
                mainTbl.columns.forEach(c => {
                    const opt = document.createElement('option');
                    opt.value = c.name;
                    opt.textContent = c.name;
                    if (item.agg_column === c.name) opt.selected = true;
                    selectCol.appendChild(opt);
                });
            }
            selectCol.addEventListener('change', (e) => {
                item.agg_column = e.target.value;
                updateSQLPreview();
            });
            body.appendChild(selectCol);
            
            const inputValues = document.createElement('input');
            inputValues.type = 'text';
            inputValues.className = 'card-input';
            inputValues.placeholder = 'Значения: [Jan],[Feb],[Mar]';
            inputValues.value = item.values || '';
            inputValues.addEventListener('input', (e) => {
                item.values = e.target.value;
                updateSQLPreview();
            });
            body.appendChild(inputValues);
        } else if (zoneId === 'zone-filtering') {
            const selectOp = document.createElement('select');
            selectOp.className = 'card-select';
            ['=', '<>', '>', '<', '>=', '<=', 'LIKE', 'IN', 'IS NULL', 'IS NOT NULL'].forEach(op => {
                const opt = document.createElement('option');
                opt.value = op;
                opt.textContent = op;
                if (item.operator === op) opt.selected = true;
                selectOp.appendChild(opt);
            });
            selectOp.addEventListener('change', (e) => {
                item.operator = e.target.value;
                if (item.operator === 'IS NULL' || item.operator === 'IS NOT NULL') {
                    inputVal.classList.add('hidden');
                } else {
                    inputVal.classList.remove('hidden');
                }
                updateSQLPreview();
            });
            body.appendChild(selectOp);
            
            const inputVal = document.createElement('input');
            inputVal.type = 'text';
            inputVal.className = 'card-input';
            inputVal.placeholder = 'Значение';
            inputVal.value = item.value || '';
            if (item.operator === 'IS NULL' || item.operator === 'IS NOT NULL') {
                inputVal.classList.add('hidden');
            }
            inputVal.addEventListener('input', (e) => {
                item.value = e.target.value;
                updateSQLPreview();
            });
            body.appendChild(inputVal);
        }
        
        if (body.children.length > 0) {
            card.appendChild(body);
        }
        el.appendChild(card);
    });
}

// BEAUTIFY GENERATED SQL
function formatSQL(sql) {
    let formatted = '';
    sql = sql.replace(/\s+/g, ' ');
    
    const keywords = ['SELECT', 'FROM', 'LEFT JOIN', 'JOIN', 'WHERE', 'GROUP BY', 'ORDER BY', 'HAVING', 'PIVOT'];
    let tokens = sql.split(/(\bSELECT\b|\bFROM\b|\bLEFT JOIN\b|\bJOIN\b|\bWHERE\b|\bGROUP BY\b|\bORDER BY\b|\bHAVING\b|\bPIVOT\b|\bAND\b|\bOR\b|,)/i);
    
    let parenCount = 0;
    for (let i = 0; i < tokens.length; i++) {
        let token = tokens[i];
        if (!token) continue;
        
        let tokenUpper = token.toUpperCase().trim();
        
        for (let char of token) {
            if (char === '(') parenCount++;
            if (char === ')') parenCount--;
        }
        
        if (keywords.includes(tokenUpper)) {
            formatted += '\n' + tokenUpper + '\n    ';
        } else if (tokenUpper === 'AND' || tokenUpper === 'OR') {
            if (parenCount === 0) {
                formatted += '\n    ' + tokenUpper + ' ';
            } else {
                formatted += ' ' + token.trim() + ' ';
            }
        } else if (token === ',') {
            if (parenCount === 0) {
                formatted += ',\n    ';
            } else {
                formatted += ', ';
            }
        } else {
            let t = token.trim();
            if (t) {
                formatted += t + ' ';
            }
        }
    }
    
    return formatted
        .split('\n')
        .map(line => line.trimRight())
        .filter((line, idx, arr) => line !== '' || (idx > 0 && arr[idx-1] !== ''))
        .join('\n')
        .trim();
}

// SETUP INTERACTIVE SQL TEXTAREA EDITOR
function initSQLEditor() {
    const textarea = document.getElementById('query-sql-preview');
    const highlightCode = document.getElementById('sql-editor-code');
    const highlightContainer = document.getElementById('sql-editor-highlight');
    
    if (!textarea || !highlightCode) return;
    
    let _prismTimer = null;
    
    function syncScroll() {
        highlightContainer.scrollTop = textarea.scrollTop;
        highlightContainer.scrollLeft = textarea.scrollLeft;
    }
    
    function updateHighlight() {
        let code = textarea.value;
        
        // Trailing newline fix: <pre><code> collapses a trailing newline,
        // so add a space after it to preserve the blank line height.
        if (code.endsWith('\n')) {
            code += ' ';
        }
        
        // Use textContent for safe, reliable content injection.
        // Unlike innerHTML, textContent never misinterprets HTML entities
        // or strips/doubles leading newlines.
        highlightCode.textContent = code;
        
        // Debounced Prism highlighting to prevent flicker on fast typing.
        // The textContent is already visible as plain colored text;
        // Prism just adds syntax token spans on top.
        if (_prismTimer) clearTimeout(_prismTimer);
        _prismTimer = setTimeout(() => {
            if (typeof Prism !== 'undefined') {
                Prism.highlightElement(highlightCode);
            }
        }, 30);
        
        // Keep scroll in sync immediately
        syncScroll();
    }
    window.updateSQLEditorHighlight = updateHighlight;
    
    // Scroll sync: immediate, no requestAnimationFrame delay
    // to prevent the 1-frame visual "doubling" effect.
    textarea.addEventListener('scroll', syncScroll);
    
    textarea.addEventListener('input', () => {
        sqlMode = 'manual';
        manualSQLOverride = textarea.value;
        updateHighlight();
    });
    
    textarea.addEventListener('keydown', (e) => {
        if (e.key === 'Tab') {
            e.preventDefault();
            const start = textarea.selectionStart;
            const end = textarea.selectionEnd;
            const val = textarea.value;
            textarea.value = val.substring(0, start) + '    ' + val.substring(end);
            textarea.selectionStart = textarea.selectionEnd = start + 4;
            sqlMode = 'manual';
            manualSQLOverride = textarea.value;
            updateHighlight();
        } else if (e.key === 'Enter') {
            // Auto-indent: preserve the leading whitespace of the current line
            const start = textarea.selectionStart;
            const val = textarea.value;
            const lineStart = val.lastIndexOf('\n', start - 1) + 1;
            const currentLine = val.substring(lineStart, start);
            const match = currentLine.match(/^(\s*)/);
            const indent = match ? match[1] : '';
            
            if (indent.length > 0) {
                e.preventDefault();
                const insertText = '\n' + indent;
                textarea.value = val.substring(0, start) + insertText + val.substring(textarea.selectionEnd);
                textarea.selectionStart = textarea.selectionEnd = start + insertText.length;
                sqlMode = 'manual';
                manualSQLOverride = textarea.value;
                updateHighlight();
            }
        }
    });
    
    window.updateSQLEditorContent = function(val) {
        textarea.value = val;
        // Reset Prism timer to apply highlight immediately for programmatic updates
        if (_prismTimer) clearTimeout(_prismTimer);
        highlightCode.textContent = val.endsWith('\n') ? val + ' ' : val;
        if (typeof Prism !== 'undefined') {
            Prism.highlightElement(highlightCode);
        }
        textarea.scrollTop = 0;
        textarea.scrollLeft = 0;
        highlightContainer.scrollTop = 0;
        highlightContainer.scrollLeft = 0;
    };
}

// SETUP FULLSCREEN STATE TOGGLER
function initFullscreenToggle() {
    const btn = document.getElementById('data-modal-fullscreen');
    const modal = document.getElementById('data-viewer-modal');
    if (!btn || !modal) return;
    
    btn.addEventListener('click', () => {
        modal.classList.toggle('fullscreen');
        if (modal.classList.contains('fullscreen')) {
            btn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 14h6v6M20 10h-6V4M14 10l7-7M10 14l-7 7"/></svg>`;
            btn.title = "Свернуть в окно";
        } else {
            btn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>`;
            btn.title = "Во весь экран";
        }
    });
}

function findAllRelatedTablesAndViews(startName, startType, maxDepth = 2) {
    if (!startName || !startType) return { relatedSet: new Set(), tableLevels: {} };
    
    const startNodeId = startType.toLowerCase() + ':' + startName;
    const startNodeIdLower = startNodeId.toLowerCase();
    
    let visited = new Set([startNodeIdLower]);
    let currentQueue = [startNodeIdLower];
    
    let nodeLevels = {};
    nodeLevels[startNodeIdLower] = 0;
    
    // Traversal to custom maxDepth (e.g. 1, 2, 3, or all/99)
    for (let depth = 0; depth < maxDepth; depth++) {
        let nextQueue = [];
        if (allEdgesArray && allEdgesArray.length > 0) {
            allEdgesArray.forEach(edge => {
                if (!edge.from || !edge.to) return;
                const fromId = edge.from.toLowerCase();
                const toId = edge.to.toLowerCase();
                
                currentQueue.forEach(nodeId => {
                    const currentLevel = nodeLevels[nodeId];
                    if (fromId === nodeId) {
                        if (!visited.has(toId)) {
                            visited.add(toId);
                            nodeLevels[toId] = currentLevel + 1;
                            nextQueue.push(toId);
                        }
                    } else if (toId === nodeId) {
                        if (!visited.has(fromId)) {
                            visited.add(fromId);
                            nodeLevels[fromId] = currentLevel + 1;
                            nextQueue.push(fromId);
                        }
                    }
                });
            });
        }
        if (nextQueue.length === 0) break;
        currentQueue = nextQueue;
    }
    
    // Extract simple names of tables and views
    let relatedSet = new Set();
    let tableLevels = {};
    
    visited.forEach(nodeId => {
        const parts = nodeId.split(':');
        if (parts[0] === 'table' || parts[0] === 'view') {
            const tblName = parts[1].toLowerCase();
            relatedSet.add(tblName);
            tableLevels[tblName] = nodeLevels[nodeId];
        }
    });
    
    return { relatedSet, tableLevels };
}


function populateQueryBuilder() {
    const colsList = document.getElementById('query-columns-list');
    if (!colsList) return;
    colsList.innerHTML = '';
    
    const searchVal = document.getElementById('columns-search')?.value.toLowerCase() || '';
    const depthSelect = document.getElementById('columns-depth-select');
    const maxDepth = depthSelect ? parseInt(depthSelect.value, 10) : 2;
    
    const { relatedSet, tableLevels } = findAllRelatedTablesAndViews(currentQueryObjectName, currentQueryObjectType, maxDepth);
    
    const sortedTables = [...tables].filter(t => {
        return relatedSet.has(t.name.toLowerCase());
    }).sort((a, b) => {
        if (a.name === currentQueryObjectName) return -1;
        if (b.name === currentQueryObjectName) return 1;
        return a.name.localeCompare(b.name);
    });
    
    // Group sorted tables by level
    const tablesByLevel = {};
    sortedTables.forEach(t => {
        const lvl = tableLevels[t.name.toLowerCase()] || 0;
        if (!tablesByLevel[lvl]) tablesByLevel[lvl] = [];
        tablesByLevel[lvl].push(t);
    });
    
    const levels = Object.keys(tablesByLevel).map(Number).sort((a, b) => a - b);
    
    levels.forEach(lvl => {
        // Create header label for level
        const levelHeader = document.createElement('div');
        levelHeader.className = 'level-section-header';
        if (lvl === 0) {
            levelHeader.textContent = 'Основной объект';
        } else if (lvl === 1) {
            levelHeader.textContent = 'Связи 1-го уровня (Прямые)';
        } else if (lvl === 2) {
            levelHeader.textContent = 'Связи 2-го уровня';
        } else {
            levelHeader.textContent = `Связи ${lvl}-го уровня`;
        }
        colsList.appendChild(levelHeader);
        
        tablesByLevel[lvl].forEach(t => {
            const isMain = t.name === currentQueryObjectName;
            const isExpanded = expandedTablesSet.has(t.name) || (searchVal !== '');
            
            const matchingCols = t.columns.filter(c => 
                c.name.toLowerCase().includes(searchVal) || 
                t.name.toLowerCase().includes(searchVal)
            );
            
            if (matchingCols.length === 0) return;
            
            const tableGroup = document.createElement('div');
            tableGroup.className = 'query-table-group';
            
            const tableHeader = document.createElement('div');
            tableHeader.className = 'query-table-header';
            if (isMain) {
                tableHeader.style.background = 'rgba(6, 182, 212, 0.15)';
                tableHeader.style.borderColor = 'var(--accent-teal)';
                tableHeader.style.color = 'var(--accent-teal)';
            }
            
            const arrowChar = isExpanded ? '▼' : '▶';
            tableHeader.innerHTML = `
                <div>
                    <span class="tree-arrow" style="margin-right: 6px; font-size: 8px; display: inline-block; width: 10px; opacity: 0.7;">${arrowChar}</span>
                    <span>${t.name}</span>
                </div>
                <span style="font-size: 10px; font-weight: 600; opacity: 0.75; padding: 2px 6px; background: rgba(255,255,255,0.06); border-radius: 10px;">${t.columns.length}</span>
            `;
            tableGroup.appendChild(tableHeader);
            
            const colsContainer = document.createElement('div');
            colsContainer.className = 'table-cols-container';
            if (!isExpanded) {
                colsContainer.classList.add('collapsed');
            }
            
            // Toggle collapse handler
            tableHeader.addEventListener('click', () => {
                const arrow = tableHeader.querySelector('.tree-arrow');
                if (colsContainer.classList.contains('collapsed')) {
                    colsContainer.classList.remove('collapsed');
                    arrow.textContent = '▼';
                    expandedTablesSet.add(t.name);
                } else {
                    colsContainer.classList.add('collapsed');
                    arrow.textContent = '▶';
                    expandedTablesSet.delete(t.name);
                }
            });
            
            matchingCols.forEach(c => {
                const colItem = document.createElement('div');
                colItem.className = 'drag-column-item';
                colItem.draggable = true;
                colItem.dataset.table = t.name;
                colItem.dataset.column = c.name;
                colItem.dataset.type = c.type;
                
                let iconSvg = '';
                if (c.primary_key) {
                    iconSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="var(--warning)" stroke-width="2.5" style="margin-right:6px;"><path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"/></svg>`;
                } else if (c.type.toLowerCase().includes('int') || c.type.toLowerCase().includes('decimal') || c.type.toLowerCase().includes('numeric') || c.type.toLowerCase().includes('float') || c.type.toLowerCase().includes('double')) {
                    iconSvg = `<span style="color:var(--accent-teal); font-family:var(--font-mono); font-weight:bold; font-size:11px; margin-right:6px;">#</span>`;
                } else {
                    iconSvg = `<span style="color:var(--text-muted); font-family:var(--font-mono); font-size:11px; margin-right:6px;">Abc</span>`;
                }
                
                // Build badges for selection states: s-1, p-1, w-1, g-1
                let badgesHtml = '';
                
                const selectIdx = queryRows.findIndex(item => item.table === t.name && item.column === c.name);
                if (selectIdx !== -1) {
                    badgesHtml += `<span class="column-select-badge badge-s" title="Выбрано в SELECT">s-${selectIdx + 1}</span>`;
                }
                
                const pivotIdx = queryPivots.findIndex(item => item.table === t.name && item.column === c.name);
                if (pivotIdx !== -1) {
                    badgesHtml += `<span class="column-select-badge badge-p" title="Выбрано в PIVOT">p-${pivotIdx + 1}</span>`;
                }
                
                const filterIdx = queryFilters.findIndex(item => item.table === t.name && item.column === c.name);
                if (filterIdx !== -1) {
                    badgesHtml += `<span class="column-select-badge badge-w" title="Выбрано в WHERE">w-${filterIdx + 1}</span>`;
                }
                
                const groupIdx = queryGroups.findIndex(item => item.table === t.name && item.column === c.name);
                if (groupIdx !== -1) {
                    badgesHtml += `<span class="column-select-badge badge-g" title="Выбрано в GROUP BY">g-${groupIdx + 1}</span>`;
                }
                
                colItem.innerHTML = `
                    <div style="display:flex; align-items:center; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; flex-grow:1;">
                        ${iconSvg}
                        <span style="font-family:var(--font-mono); font-size:11px;">${c.name}</span>
                        ${badgesHtml}
                    </div>
                    <span style="font-size:9px; color:var(--text-muted); margin-left:8px; flex-shrink:0;">${c.type}</span>
                `;
                
                colItem.addEventListener('dragstart', (e) => {
                    e.dataTransfer.setData('text/plain', JSON.stringify({
                        table: t.name,
                        column: c.name,
                        type: c.type
                    }));
                    colItem.style.opacity = '0.5';
                });
                
                colItem.addEventListener('dragend', () => {
                    colItem.style.opacity = '1';
                });
                
                colsContainer.appendChild(colItem);
            });
            
            tableGroup.appendChild(colsContainer);
            colsList.appendChild(tableGroup);
        });
    });
}

// RE-GENERATE AND SHOW GENERATED SQL STRING
function updateSQLPreview() {
    // If the user has manually edited the SQL, do not overwrite the textarea
    // with the auto-generated SQL. The user's text stays visible and will be
    // used on next execute via manualSQLOverride.
    if (sqlMode === 'manual') return;
    
    const preview = document.getElementById('query-sql-preview');
    if (preview) {
        const sql = buildQuerySQL();
        if (typeof window.updateSQLEditorContent === 'function') {
            window.updateSQLEditorContent(sql);
        } else {
            preview.value = sql;
            if (typeof window.updateSQLEditorHighlight === 'function') {
                window.updateSQLEditorHighlight();
            }
        }
    }
}

// SQL QUERY COMPILER / BUILDER
function buildQuerySQL() {
    if (!currentQueryObjectName) return '';
    
    const isMssql = activeDbType === 'mssql';
    const limitChecked = document.getElementById('chk-limit-rows')?.checked;
    
    // 1. Determine all referenced tables (excluding main table)
    const refTables = new Set();
    queryRows.forEach(item => { if (item.table !== currentQueryObjectName) refTables.add(item.table); });
    queryPivots.forEach(item => { if (item.table !== currentQueryObjectName) refTables.add(item.table); });
    queryGroups.forEach(item => { if (item.table !== currentQueryObjectName) refTables.add(item.table); });
    queryFilters.forEach(item => { if (item.table !== currentQueryObjectName) refTables.add(item.table); });
    
    // 2. Build join paths and gather join statements
    let joinedSet = new Set([currentQueryObjectName]);
    let joinStatements = [];
    
    refTables.forEach(targetTbl => {
        if (joinedSet.has(targetTbl)) return;
        
        let path = findJoinPath(currentQueryObjectName, targetTbl);
        if (path) {
            for (let i = 0; i < path.length - 1; i++) {
                const current = path[i];
                const next = path[i+1];
                if (joinedSet.has(next)) continue;
                
                const rel = relationships.find(r => 
                    (r.from_table && r.to_table) && (
                        (r.from_table.toLowerCase() === current.toLowerCase() && r.to_table.toLowerCase() === next.toLowerCase()) ||
                        (r.from_table.toLowerCase() === next.toLowerCase() && r.to_table.toLowerCase() === current.toLowerCase())
                    )
                );
                
                if (rel) {
                    const tablePrefix = selectedSchema ? `[${selectedSchema}].` : '';
                    let onClause = '';
                    if (rel.from_table === next) {
                        onClause = `[${next}].[${rel.from_columns[0]}] = [${current}].[${rel.to_columns[0]}]`;
                    } else {
                        onClause = `[${current}].[${rel.from_columns[0]}] = [${next}].[${rel.to_columns[0]}]`;
                    }
                    joinStatements.push(`LEFT JOIN ${tablePrefix}[${next}] ON ${onClause}`);
                    joinedSet.add(next);
                }
            }
        }
    });
    
    // 3. Columns SELECT formatting
    let selectedCols = [];
    queryRows.forEach(item => {
        let colExpr = `[${item.table}].[${item.column}]`;
        if (item.aggregate) {
            colExpr = `${item.aggregate}(${colExpr})`;
        }
        if (item.alias) {
            colExpr += ` AS [${item.alias}]`;
        }
        selectedCols.push(colExpr);
    });
    
    if (selectedCols.length === 0) {
        selectedCols.push('*');
    }
    
    // 4. Filters WHERE formatting
    let filterParts = [];
    queryFilters.forEach(item => {
        const colExpr = `[${item.table}].[${item.column}]`;
        if (item.operator === 'IS NULL' || item.operator === 'IS NOT NULL') {
            filterParts.push(`${colExpr} ${item.operator}`);
        } else if (item.value) {
            let val = item.value.trim();
            if (item.operator === 'LIKE') {
                val = `'%${val}%'`;
            } else if (isNaN(val) || val === '') {
                val = `'${val.replace(/'/g, "''")}'`;
            }
            filterParts.push(`${colExpr} ${item.operator} ${val}`);
        }
    });
    
    // 5. Grouping GROUP BY formatting
    let groupParts = [];
    queryGroups.forEach(item => {
        groupParts.push(`[${item.table}].[${item.column}]`);
    });
    
    // 6. Limits top/suffix
    let topPrefix = '';
    let limitSuffix = '';
    if (limitChecked) {
        if (isMssql) {
            topPrefix = 'TOP 200 ';
        } else {
            limitSuffix = ' LIMIT 200';
        }
    }
    
    const schemaPrefix = selectedSchema ? `[${selectedSchema}].` : '';
    let sql = '';
    
    // 7. PIVOT generation
    if (queryPivots.length > 0 && isMssql) {
        const pivotItem = queryPivots[0];
        const pivotValues = pivotItem.values || '[PivotColumnValues]';
        
        let innerSelects = [];
        queryRows.forEach(item => {
            innerSelects.push(`[${item.table}].[${item.column}]`);
        });
        
        const pivotColExpr = `[${pivotItem.table}].[${pivotItem.column}]`;
        const aggColExpr = `[${pivotItem.table}].[${pivotItem.agg_column}]`;
        
        if (!innerSelects.includes(pivotColExpr)) innerSelects.push(pivotColExpr);
        if (!innerSelects.includes(aggColExpr)) innerSelects.push(aggColExpr);
        
        let innerSql = `SELECT ${innerSelects.join(', ')}\nFROM ${schemaPrefix}[${currentQueryObjectName}]`;
        if (joinStatements.length > 0) {
            innerSql += '\n' + joinStatements.join('\n');
        }
        if (filterParts.length > 0) {
            innerSql += `\nWHERE ${filterParts.join(' AND ')}`;
        }
        
        let topClause = limitChecked ? 'TOP 200 ' : '';
        sql = `SELECT ${topClause}*\nFROM (\n${innerSql.split('\n').map(l => '  ' + l).join('\n')}\n) AS SourceTable\nPIVOT (\n  ${pivotItem.aggregate}([${pivotItem.agg_column}])\n  FOR [${pivotItem.column}] IN (${pivotValues})\n) AS PivotTable`;
    } else {
        sql = `SELECT ${topPrefix}${selectedCols.join(', ')}\nFROM ${schemaPrefix}[${currentQueryObjectName}]`;
        if (joinStatements.length > 0) {
            sql += '\n' + joinStatements.join('\n');
        }
        if (filterParts.length > 0) {
            sql += `\nWHERE ${filterParts.join(' AND ')}`;
        }
        if (groupParts.length > 0) {
            sql += `\nGROUP BY ${groupParts.join(', ')}`;
        }
        sql += limitSuffix;
    }
    
    return formatSQL(sql);
}

// EXECUTE QUERY AND RENDER RESULTS GRID
async function executeDataQuery() {
    const head = document.getElementById('grid-table-head');
    const body = document.getElementById('grid-table-body');
    const countLabel = document.getElementById('grid-row-count');
    
    if (head) head.innerHTML = '';
    if (body) {
        body.innerHTML = `<tr><td style="text-align: center; padding: 40px; color: var(--text-muted);"><span class="loading-spinner" style="display:inline-block; border: 2px solid rgba(255,255,255,0.1); border-radius: 50%; border-top: 2px solid var(--accent-indigo); width: 16px; height: 16px; animation: spin 1s linear infinite; vertical-align: middle; margin-right: 8px;"></span>Выполнение запроса...</td></tr>`;
    }
    if (countLabel) countLabel.textContent = 'Строк загружено: 0';
    
    const textarea = document.getElementById('query-sql-preview');
    const sql = textarea?.value?.trim();
    
    if (!sql) {
        throw new Error('SQL-запрос пустой');
    }
    
    loadedQueryData = null;
    
    try {
        const response = await fetch('/api/query-data', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                connection_string: activeConnectionString,
                database_name: selectedDatabase,
                schema_name: selectedSchema,
                query_sql: sql
            })
        });
        
        const data = await response.json();
        
        if (response.ok && data.success) {
            const columns = data.columns || [];
            const rows = data.rows || [];
            
            loadedQueryData = { columns, rows };
            
            if (countLabel) countLabel.textContent = `Строк загружено: ${rows.length}`;
            
            if (head) {
                const tr = document.createElement('tr');
                columns.forEach(col => {
                    const th = document.createElement('th');
                    th.textContent = col;
                    th.style = 'background: rgba(18, 22, 33, 0.6); padding: 10px 14px; border-bottom: 1px solid var(--border-color); font-family: Outfit; font-size:11px; text-transform:uppercase; text-align:left; color: var(--text-muted); font-weight:600;';
                    tr.appendChild(th);
                });
                head.appendChild(tr);
            }
            
            if (body) {
                body.innerHTML = '';
                if (rows.length === 0) {
                    body.innerHTML = `<tr><td colspan="${columns.length || 1}" style="text-align: center; padding: 30px; color: var(--text-muted); font-style: italic;">Запрос не вернул строк</td></tr>`;
                } else {
                    rows.forEach(row => {
                        const tr = document.createElement('tr');
                        tr.style = 'border-bottom: 1px solid rgba(255,255,255,0.03);';
                        columns.forEach(col => {
                            const td = document.createElement('td');
                            const val = row[col];
                            td.textContent = val === null ? 'NULL' : String(val);
                            if (val === null) {
                                td.style.color = 'var(--text-muted)';
                                td.style.fontStyle = 'italic';
                            }
                            td.style.padding = '8px 14px';
                            td.style.fontSize = '12px';
                            td.style.color = 'var(--text-secondary)';
                            td.style.fontFamily = 'monospace';
                            tr.appendChild(td);
                        });
                        tr.addEventListener('hover', () => {
                            tr.style.background = 'rgba(255, 255, 255, 0.02)';
                        });
                        body.appendChild(tr);
                    });
                }
            }
        } else {
            throw new Error(data.detail || 'Не удалось выполнить запрос');
        }
    } catch (err) {
        if (body) {
            body.innerHTML = `<tr><td style="text-align: center; padding: 30px; color: var(--text-danger); font-family: monospace; white-space: pre-wrap; font-size:12px; line-height: 1.4;">Ошибка: ${err.message}</td></tr>`;
        }
    }
}

// RESET QUERY BUILDER TO DEFAULT STATE
function resetQueryBuilder() {
    queryPivots = [];
    queryGroups = [];
    queryFilters = [];
    sqlMode = 'builder';
    manualSQLOverride = null;
    
    initDefaultColumns();
    
    const colSearch = document.getElementById('columns-search');
    if (colSearch) colSearch.value = '';
    
    const depthSelect = document.getElementById('columns-depth-select');
    if (depthSelect) depthSelect.value = '2';
    
    expandedTablesSet = new Set([currentQueryObjectName]);
    
    updateDropZoneUI('zone-rows', queryRows);
    updateDropZoneUI('zone-columns', queryPivots);
    updateDropZoneUI('zone-grouping', queryGroups);
    updateDropZoneUI('zone-filtering', queryFilters);
    
    populateQueryBuilder();
    
    const head = document.getElementById('grid-table-head');
    const body = document.getElementById('grid-table-body');
    if (head) head.innerHTML = '';
    if (body) {
        body.innerHTML = `
            <tr>
                <td style="text-align: center; padding: 40px; color: var(--text-muted); font-style: italic;">
                    Настройте конструктор и нажмите "Выполнить" для отображения данных
                </td>
            </tr>
        `;
    }
    const rowCount = document.getElementById('grid-row-count');
    if (rowCount) rowCount.textContent = 'Строк загружено: 0';
    
    updateSQLPreview();
}

// CLIENT SIDE CSV EXPORTER
function exportToCSV() {
    if (!loadedQueryData || !loadedQueryData.rows || loadedQueryData.rows.length === 0) {
        alert('Нет данных для экспорта. Выполните запрос.');
        return;
    }
    
    const columns = loadedQueryData.columns;
    const rows = loadedQueryData.rows;
    const csvRows = [];
    
    // Header
    csvRows.push(columns.map(col => `"${col.replace(/"/g, '""')}"`).join(','));
    
    // Data
    rows.forEach(row => {
        const values = columns.map(col => {
            const val = row[col];
            if (val === null) return '';
            const strVal = String(val);
            if (strVal.includes(',') || strVal.includes('"') || strVal.includes('\n')) {
                return `"${strVal.replace(/"/g, '""')}"`;
            }
            return strVal;
        });
        csvRows.push(values.join(','));
    });
    
    const csvContent = csvRows.join('\n');
    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${currentQueryObjectName}_export.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}

// CLIENT SIDE EXCEL (TSV) EXPORTER
function exportToExcel() {
    if (!loadedQueryData || !loadedQueryData.rows || loadedQueryData.rows.length === 0) {
        alert('Нет данных для экспорта. Выполните запрос.');
        return;
    }
    
    const columns = loadedQueryData.columns;
    const rows = loadedQueryData.rows;
    const tsvRows = [];
    
    // Header
    tsvRows.push(columns.join('\t'));
    
    // Data
    rows.forEach(row => {
        const values = columns.map(col => {
            const val = row[col];
            if (val === null) return '';
            return String(val).replace(/\t/g, ' ').replace(/\r?\n/g, ' ');
        });
        tsvRows.push(values.join('\t'));
    });
    
    const tsvContent = tsvRows.join('\n');
    const blob = new Blob(['\uFEFF' + tsvContent], { type: 'application/vnd.ms-excel;charset=utf-8;' });
    
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${currentQueryObjectName}_export.xls`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}

// ============================================================================
// SQL IDE, ROUTINE EXECUTION, AND INTERACTIVE QUERY PLAN DEVELOPMENTS
// ============================================================================

// SQL IDE & Routine Execution State Variables
let ideSplitterDragging = false;
let ideNetwork = null;
let currentIdeResults = null; 
let currentProcResults = null; 
let activeIdeTab = 'results'; 
let activeWorkspaceTab = 'schema'; 
let runningExecutionObject = null;

// Initialize SQL IDE & Procedure Execution
function initSQLIDEDevelopments() {
    // 1. Workspace Tab Switching
    const btnWorkspaceSchema = document.getElementById('btn-workspace-schema');
    const btnWorkspaceIde = document.getElementById('btn-workspace-ide');
    const btnWorkspaceErd = document.getElementById('btn-workspace-erd');
    const workspaceSchemaView = document.getElementById('workspace-schema-view');
    const workspaceIdeView = document.getElementById('workspace-ide-view');
    const workspaceErdView = document.getElementById('workspace-erd-view');
    
    if (btnWorkspaceSchema && btnWorkspaceIde && btnWorkspaceErd) {
        btnWorkspaceSchema.addEventListener('click', () => {
            logRemote("Switched workspace tab to: Schema Graph (Схема БД)");
            btnWorkspaceSchema.classList.add('active');
            btnWorkspaceIde.classList.remove('active');
            btnWorkspaceErd.classList.remove('active');
            workspaceSchemaView.classList.remove('hidden');
            workspaceIdeView.classList.add('hidden');
            workspaceErdView.classList.add('hidden');
            activeWorkspaceTab = 'schema';
            // Restore schema sidebar panels
            switchSidebarToMode('schema');
            if (network) {
                setTimeout(() => {
                    network.setSize('100%', '100%');
                    network.redraw();
                    if (togglePhysics && togglePhysics.checked) {
                        network.startSimulation();
                    }
                }, 50);
            }
        });
        
        btnWorkspaceIde.addEventListener('click', () => {
            logRemote("Switched workspace tab to: SQL IDE Редактор");
            btnWorkspaceIde.classList.add('active');
            btnWorkspaceSchema.classList.remove('active');
            btnWorkspaceErd.classList.remove('active');
            workspaceIdeView.classList.remove('hidden');
            workspaceSchemaView.classList.add('hidden');
            workspaceErdView.classList.add('hidden');
            activeWorkspaceTab = 'ide';
            // Switch sidebar to IDE mode and show explorer on right
            switchSidebarToMode('ide');
            // Refresh CodeMirror layout after the container becomes visible
            if (window.ideEditor) window.ideEditor.refresh();
        });

        btnWorkspaceErd.addEventListener('click', () => {
            logRemote("Switched workspace tab to: ERD Диаграмма");
            btnWorkspaceErd.classList.add('active');
            btnWorkspaceSchema.classList.remove('active');
            btnWorkspaceIde.classList.remove('active');
            workspaceErdView.classList.remove('hidden');
            workspaceSchemaView.classList.add('hidden');
            workspaceIdeView.classList.add('hidden');
            activeWorkspaceTab = 'erd';
            // Restore schema sidebar panels
            switchSidebarToMode('schema');
            
            // Populate focus select dropdown
            populateErdFocusSelect();
            // Render ERD
            renderERD();
            
            // Auto fit on first load if card positions are empty
            if (Object.keys(erdCardPositions).length === 0) {
                setTimeout(fitErdToViewport, 100);
            }
        });
    }

    // 2. Transfer SQL DDL script from Code Modal to IDE editor
    const btnModalTransfer = document.getElementById('modal-btn-transfer');
    if (btnModalTransfer) {
        btnModalTransfer.addEventListener('click', () => {
            const modalCode = document.getElementById('modal-code-block');
            if (modalCode && window.ideEditor) {
                window.ideEditor.setValue(modalCode.textContent);
            }
            // Close modal
            const codeModal = document.getElementById('code-viewer-modal');
            if (codeModal) codeModal.classList.add('hidden');
            
            // Switch Workspace Tab
            if (btnWorkspaceIde) btnWorkspaceIde.click();
        });
    }

    // 3. Initialize CodeMirror 5 editor
    const cmHost = document.getElementById('ide-codemirror-host');
    if (cmHost && window.CodeMirror) {
        window.ideEditor = CodeMirror(cmHost, {
            value: '',
            mode: 'text/x-sql',
            theme: 'default',
            lineNumbers: true,
            matchBrackets: true,
            autoCloseBrackets: true,
            indentWithTabs: false,
            indentUnit: 4,
            tabSize: 4,
            lineWrapping: false,
            autofocus: false,
            styleActiveLine: true,
            highlightSelectionMatches: { showToken: /\w/, annotateScrollbar: true },
            foldGutter: true,
            gutters: ["CodeMirror-linenumbers", "CodeMirror-foldgutter"],
            extraKeys: {
                'Ctrl-Enter': () => executeIdeQuery(),
                'Cmd-Enter':  () => executeIdeQuery(),
                'Tab': (cm) => cm.execCommand('insertSoftTab')
            }
        });
        // Force layout after init
        setTimeout(() => { if (window.ideEditor) window.ideEditor.refresh(); }, 100);
    }

    // 4. Vertical split resizer panel dragging
    const ideSplitResizer = document.getElementById('ide-split-resizer');
    const ideEditorSubpanel = document.getElementById('ide-editor-subpanel');
    const ideResultsSubpanel = document.getElementById('ide-results-subpanel');
    
    if (ideSplitResizer && ideEditorSubpanel && ideResultsSubpanel) {
        ideSplitResizer.addEventListener('mousedown', (e) => {
            e.preventDefault();
            ideSplitterDragging = true;
            document.addEventListener('mousemove', handleIdeSplitDrag);
            document.addEventListener('mouseup', stopIdeSplitDrag);
        });
    }

    // 5. Results workspace Tab Switching
    const tabIdeResults = document.getElementById('tab-ide-results');
    const tabIdeVisPlan = document.getElementById('tab-ide-vis-plan');
    const tabIdeTextPlan = document.getElementById('tab-ide-text-plan');
    const tabIdeAnalysis = document.getElementById('tab-ide-analysis');
    
    const idePaneResults = document.getElementById('ide-pane-results');
    const idePaneVisPlan = document.getElementById('ide-pane-vis-plan');
    const idePaneTextPlan = document.getElementById('ide-pane-text-plan');
    const idePaneAnalysis = document.getElementById('ide-pane-analysis');
    
    const ideTabs = [
        { btn: tabIdeResults, pane: idePaneResults, name: 'results' },
        { btn: tabIdeVisPlan, pane: idePaneVisPlan, name: 'vis-plan' },
        { btn: tabIdeTextPlan, pane: idePaneTextPlan, name: 'text-plan' },
        { btn: tabIdeAnalysis, pane: idePaneAnalysis, name: 'analysis' }
    ];
    
    ideTabs.forEach(tab => {
        if (tab.btn) {
            tab.btn.addEventListener('click', () => {
                ideTabs.forEach(t => {
                    t.btn.classList.remove('active');
                    t.pane.classList.add('hidden');
                });
                tab.btn.classList.add('active');
                tab.pane.classList.remove('hidden');
                activeIdeTab = tab.name;
                
                if (activeIdeTab === 'vis-plan' && ideNetwork) {
                    setTimeout(() => ideNetwork.fit(), 80);
                }
            });
        }
    });

    // 6. Action Button Triggers
    const btnIdeRun = document.getElementById('btn-ide-run');
    const btnIdePlan = document.getElementById('btn-ide-plan');
    const btnIdeClear = document.getElementById('btn-ide-clear');
    const btnIdeExportCsv = document.getElementById('btn-ide-export-csv');
    
    if (btnIdeRun) btnIdeRun.addEventListener('click', executeIdeQuery);
    if (btnIdePlan) btnIdePlan.addEventListener('click', generateQueryPlan);
    if (btnIdeClear) {
        btnIdeClear.addEventListener('click', () => {
            if (window.ideEditor) window.ideEditor.setValue('');
        });
    }
    if (btnIdeExportCsv) btnIdeExportCsv.addEventListener('click', exportIdeToCSV);

    // 7. Procedure execution dialog buttons
    const btnExecuteObjectDetails = document.getElementById('btn-execute-object-details');
    if (btnExecuteObjectDetails) {
        btnExecuteObjectDetails.addEventListener('click', openProcExecutionDialog);
    }
    
    const btnProcExecRun = document.getElementById('btn-proc-exec-run');
    if (btnProcExecRun) {
        btnProcExecRun.addEventListener('click', executeProcOrFunc);
    }

    const btnProcExecTransfer = document.getElementById('btn-proc-exec-transfer');
    if (btnProcExecTransfer) {
        btnProcExecTransfer.addEventListener('click', () => {
            const previewBlock = document.getElementById('proc-script-preview-code');
            const code = previewBlock ? previewBlock.textContent.trim() : '';
            if (!code) return;
            
            const objName = runningExecutionObject ? runningExecutionObject.name : 'Скрипт';
            const objType = runningExecutionObject ? runningExecutionObject.type : 'script';
            const tabName = `вызов_${objName}`;
            
            closeProcExecutionDialog();
            
            // Switch Workspace Tab to IDE
            const btnWorkspaceIde = document.getElementById('btn-workspace-ide');
            if (btnWorkspaceIde) btnWorkspaceIde.click();
            
            if (window.openObjectDdlInTab) {
                window.openObjectDdlInTab(tabName, objType, code);
            } else if (window.ideEditor) {
                window.ideEditor.setValue(code);
            }
            
            setTimeout(() => {
                if (window.ideEditor) {
                    window.ideEditor.refresh();
                    window.ideEditor.focus();
                }
            }, 100);
        });
    }
    
    const btnProcExecExport = document.getElementById('btn-proc-exec-export');
    if (btnProcExecExport) {
        btnProcExecExport.addEventListener('click', exportProcToCSV);
    }
    
    const procExecClose = document.getElementById('proc-exec-close');
    if (procExecClose) {
        procExecClose.addEventListener('click', closeProcExecutionDialog);
    }

    const procExecFullscreen = document.getElementById('proc-exec-fullscreen');
    if (procExecFullscreen) {
        procExecFullscreen.addEventListener('click', () => {
            const container = document.getElementById('proc-exec-modal-container');
            if (!container) return;
            container.classList.toggle('modal-fullscreen');
            const isFull = container.classList.contains('modal-fullscreen');
            procExecFullscreen.innerHTML = isFull
                ? `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3"></path></svg>`
                : `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"></path></svg>`;
        });
    }

    // Vertical Resizers inside Proc / Script Exec Modal
    const resizerParams = document.getElementById('proc-resizer-params');
    const resizerScript = document.getElementById('proc-resizer-script');
    const secParams = document.getElementById('proc-params-section');
    const secScript = document.getElementById('proc-script-preview-section');
    
    let isDraggingProcResizer = null;
    let procStartY = 0;
    let procStartH = 0;
    
    if (resizerParams && secParams) {
        resizerParams.addEventListener('mousedown', (e) => {
            isDraggingProcResizer = 'params';
            procStartY = e.clientY;
            procStartH = secParams.offsetHeight;
            resizerParams.classList.add('resizing');
            document.body.style.cursor = 'row-resize';
            document.body.style.userSelect = 'none';
        });
    }
    
    if (resizerScript && secScript) {
        resizerScript.addEventListener('mousedown', (e) => {
            isDraggingProcResizer = 'script';
            procStartY = e.clientY;
            procStartH = secScript.offsetHeight;
            resizerScript.classList.add('resizing');
            document.body.style.cursor = 'row-resize';
            document.body.style.userSelect = 'none';
        });
    }
    
    document.addEventListener('mousemove', (e) => {
        if (!isDraggingProcResizer) return;
        const delta = e.clientY - procStartY;
        if (isDraggingProcResizer === 'params' && secParams) {
            const newH = Math.max(60, Math.min(500, procStartH + delta));
            secParams.style.height = `${newH}px`;
            secParams.style.maxHeight = 'none';
        } else if (isDraggingProcResizer === 'script' && secScript) {
            const newH = Math.max(50, Math.min(450, procStartH + delta));
            secScript.style.height = `${newH}px`;
            secScript.style.maxHeight = 'none';
        }
    });
    
    document.addEventListener('mouseup', () => {
        if (isDraggingProcResizer) {
            if (resizerParams) resizerParams.classList.remove('resizing');
            if (resizerScript) resizerScript.classList.remove('resizing');
            document.body.style.cursor = '';
            document.body.style.userSelect = '';
            isDraggingProcResizer = null;
        }
    });
    
    // Close on clicking the modal overlay backdrop
    const procExecModal = document.getElementById('proc-exec-modal');
    let isProcMouseDownOnOverlay = false;
    if (procExecModal) {
        procExecModal.addEventListener('mousedown', (e) => {
            isProcMouseDownOnOverlay = (e.target === procExecModal);
        });
        procExecModal.addEventListener('click', (e) => {
            if (e.target === procExecModal && isProcMouseDownOnOverlay) closeProcExecutionDialog();
        });
    }

    // 8a. Send query from Data Viewer SQL editor to IDE
    const btnSendQueryToIde = document.getElementById('btn-send-query-to-ide');
    if (btnSendQueryToIde) {
        btnSendQueryToIde.addEventListener('click', () => {
            const sqlPreview = document.getElementById('query-sql-preview');
            const sql = sqlPreview ? sqlPreview.value.trim() : '';
            if (sql && window.ideEditor) {
                window.ideEditor.setValue(sql);
                closeDataViewer();
                const btnWorkspaceIde = document.getElementById('btn-workspace-ide');
                if (btnWorkspaceIde) btnWorkspaceIde.click();
            }
        });
    }

    // 8. Vis plan Fullscreen and Text plan Copy buttons
    const btnVisPlanFullscreen = document.getElementById('btn-vis-plan-fullscreen');
    if (btnVisPlanFullscreen) {
        btnVisPlanFullscreen.addEventListener('click', () => {
            const visPane = document.getElementById('ide-pane-vis-plan');
            if (visPane) {
                visPane.classList.toggle('vis-plan-fullscreen-active');
                const spanText = btnVisPlanFullscreen.querySelector('span');
                if (visPane.classList.contains('vis-plan-fullscreen-active')) {
                    if (spanText) spanText.textContent = 'Свернуть';
                    btnVisPlanFullscreen.title = 'Свернуть';
                } else {
                    if (spanText) spanText.textContent = 'На весь экран';
                    btnVisPlanFullscreen.title = 'На весь экран';
                }
                if (planNetwork) {
                    planNetwork.setSize('100%', '100%');
                    planNetwork.fit();
                }
            }
        });
    }

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            const visPane = document.getElementById('ide-pane-vis-plan');
            if (visPane && visPane.classList.contains('vis-plan-fullscreen-active')) {
                visPane.classList.remove('vis-plan-fullscreen-active');
                const btn = document.getElementById('btn-vis-plan-fullscreen');
                if (btn) {
                    const spanText = btn.querySelector('span');
                    if (spanText) spanText.textContent = 'На весь экран';
                    btn.title = 'На весь экран';
                }
                if (planNetwork) {
                    planNetwork.setSize('100%', '100%');
                    planNetwork.fit();
                }
            }
        }
    });

    const btnCopyTextPlan = document.getElementById('btn-copy-text-plan');
    if (btnCopyTextPlan) {
        btnCopyTextPlan.addEventListener('click', () => {
            const textBlock = document.getElementById('ide-text-plan-block');
            if (textBlock) {
                navigator.clipboard.writeText(textBlock.textContent).then(() => {
                    const spanText = btnCopyTextPlan.querySelector('span');
                    const origText = spanText ? spanText.textContent : 'Копировать всё';
                    if (spanText) spanText.textContent = 'Скопировано!';
                    setTimeout(() => {
                        if (spanText) spanText.textContent = origText;
                    }, 2000);
                }).catch(err => {
                    alert('Не удалось скопировать текст плана: ' + err);
                });
            }
        });
    }
    
    if (typeof window.onIdeEditorInitialized === 'function') {
        window.onIdeEditorInitialized();
    }
}

// No-op stub: syncIdeHighlight is kept for safety but CodeMirror handles its own rendering
function syncIdeHighlight() { /* replaced by CodeMirror – no action needed */ }

// IDE Split resizer handlers
function handleIdeSplitDrag(e) {
    if (!ideSplitterDragging) return;
    const workspaceIdeView = document.getElementById('workspace-ide-view');
    const ideEditorSubpanel = document.getElementById('ide-editor-subpanel');
    const ideResultsSubpanel = document.getElementById('ide-results-subpanel');
    if (!workspaceIdeView || !ideEditorSubpanel || !ideResultsSubpanel) return;
    
    const ideViewRect = workspaceIdeView.getBoundingClientRect();
    const offsetY = e.clientY - ideViewRect.top;
    const totalHeight = ideViewRect.height;
    
    const editorPct = Math.max(10, Math.min(80, (offsetY / totalHeight) * 100));
    ideEditorSubpanel.style.flexBasis = `${editorPct}%`;
    ideResultsSubpanel.style.flexBasis = `${100 - editorPct}%`;
}

function stopIdeSplitDrag() {
    ideSplitterDragging = false;
    document.removeEventListener('mousemove', handleIdeSplitDrag);
    document.removeEventListener('mouseup', stopIdeSplitDrag);
}

// RENDER GENERAL DATA TABLES HELPERS (WITH EXCEL-LIKE SORTING, FILTERING & DRAG-AND-DROP COLUMNS)
window.tableStates = window.tableStates || {};

function renderResultsGrid(headId, bodyId, columns, rows, emptyMsg = 'Нет данных для отображения', preserveState = false) {
    const tableHead = document.getElementById(headId);
    const tableBody = document.getElementById(bodyId);
    if (!tableHead || !tableBody) return;
    
    tableHead.innerHTML = '';
    tableBody.innerHTML = '';
    
    const pagControls = document.getElementById('ide-pagination-controls');
    
    if (!columns || columns.length === 0 || !rows || rows.length === 0) {
        tableBody.innerHTML = `<tr><td style="text-align: center; padding: 40px; color: var(--text-muted); font-style: italic;">${emptyMsg}</td></tr>`;
        if (headId === 'ide-table-head' && pagControls) {
            pagControls.classList.add('hidden');
        }
        delete window.tableStates[headId];
        return;
    }
    
    // Initialize or preserve grid state
    let state = window.tableStates[headId];
    if (!state || !preserveState) {
        state = {
            columns: [...columns],
            originalColumns: [...columns],
            rows: rows,
            sortCol: null,
            sortDir: null,
            filters: {}
        };
        window.tableStates[headId] = state;
    } else {
        state.rows = rows;
    }
    
    // Apply filters
    let currentRows = state.rows.filter(row => {
        for (const [colName, selectedVals] of Object.entries(state.filters)) {
            if (selectedVals && selectedVals instanceof Set && selectedVals.size > 0) {
                const val = row[colName];
                const valStr = val === null ? '(NULL)' : String(val);
                if (!selectedVals.has(valStr)) {
                    return false;
                }
            }
        }
        return true;
    });
    
    // Apply sorting
    if (state.sortCol && state.sortDir) {
        currentRows.sort((a, b) => {
            const valA = a[state.sortCol];
            const valB = b[state.sortCol];
            if (valA === null && valB === null) return 0;
            if (valA === null) return state.sortDir === 'asc' ? -1 : 1;
            if (valB === null) return state.sortDir === 'asc' ? 1 : -1;
            if (typeof valA === 'number' && typeof valB === 'number') {
                return state.sortDir === 'asc' ? valA - valB : valB - valA;
            }
            const strA = String(valA).toLowerCase();
            const strB = String(valB).toLowerCase();
            return state.sortDir === 'asc' ? strA.localeCompare(strB, 'ru') : strB.localeCompare(strA, 'ru');
        });
    }
    
    // Render Table Header
    const trHead = document.createElement('tr');
    let draggedCol = null;
    
    state.columns.forEach((col, colIndex) => {
        const th = document.createElement('th');
        th.className = 'draggable-col';
        th.draggable = true;
        th.dataset.col = col;
        th.dataset.index = colIndex;
        
        const isSorted = state.sortCol === col;
        const sortIconChar = isSorted ? (state.sortDir === 'asc' ? '▲' : '▼') : '▲';
        const sortIconClass = isSorted ? 'th-sort-icon active' : 'th-sort-icon';
        const isFiltered = state.filters[col] && state.filters[col] instanceof Set && state.filters[col].size > 0;
        
        th.innerHTML = `
            <div class="th-content">
                <div class="th-title-group" title="Кликните для сортировки по столбцу">
                    <span class="th-col-name">${col}</span>
                    <span class="${sortIconClass}">${sortIconChar}</span>
                </div>
                <span class="th-filter-btn ${isFiltered ? 'filtered' : ''}" title="Фильтр значений столбца (Excel)">▼</span>
            </div>
        `;
        
        // Sorting click handler on title
        const titleGroup = th.querySelector('.th-title-group');
        titleGroup.addEventListener('click', (e) => {
            e.stopPropagation();
            if (state.sortCol === col) {
                if (state.sortDir === 'asc') {
                    state.sortDir = 'desc';
                } else if (state.sortDir === 'desc') {
                    state.sortCol = null;
                    state.sortDir = null;
                }
            } else {
                state.sortCol = col;
                state.sortDir = 'asc';
            }
            renderResultsGrid(headId, bodyId, state.columns, state.rows, emptyMsg, true);
        });
        
        // Filter button click handler
        const filterBtn = th.querySelector('.th-filter-btn');
        filterBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            showExcelColumnFilterMenu(filterBtn, col, headId, bodyId, emptyMsg);
        });
        
        // Drag and Drop handlers for column reordering
        th.addEventListener('dragstart', (e) => {
            draggedCol = col;
            th.classList.add('col-dragging');
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', col);
        });
        
        th.addEventListener('dragover', (e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            const rect = th.getBoundingClientRect();
            const midpoint = rect.left + rect.width / 2;
            if (e.clientX < midpoint) {
                th.classList.add('col-drag-over-left');
                th.classList.remove('col-drag-over-right');
            } else {
                th.classList.add('col-drag-over-right');
                th.classList.remove('col-drag-over-left');
            }
        });
        
        th.addEventListener('dragleave', () => {
            th.classList.remove('col-drag-over-left', 'col-drag-over-right');
        });
        
        th.addEventListener('drop', (e) => {
            e.preventDefault();
            th.classList.remove('col-drag-over-left', 'col-drag-over-right');
            const targetCol = col;
            if (!draggedCol || draggedCol === targetCol) return;
            
            const fromIdx = state.columns.indexOf(draggedCol);
            let toIdx = state.columns.indexOf(targetCol);
            if (fromIdx === -1 || toIdx === -1) return;
            
            const rect = th.getBoundingClientRect();
            const midpoint = rect.left + rect.width / 2;
            if (e.clientX >= midpoint && toIdx < state.columns.length - 1) {
                toIdx += 1;
            }
            
            state.columns.splice(fromIdx, 1);
            state.columns.splice(toIdx, 0, draggedCol);
            
            renderResultsGrid(headId, bodyId, state.columns, state.rows, emptyMsg, true);
        });
        
        th.addEventListener('dragend', () => {
            document.querySelectorAll('.draggable-col').forEach(el => {
                el.classList.remove('col-dragging', 'col-drag-over-left', 'col-drag-over-right');
            });
            draggedCol = null;
        });
        
        trHead.appendChild(th);
    });
    tableHead.appendChild(trHead);
    
    // Determine which slice of rows to render
    let displayRows = currentRows;
    if (headId === 'ide-table-head') {
        if (pagControls) {
            pagControls.classList.remove('hidden');
        }
        
        const page = window.currentIdePage || 1;
        const pageSize = window.currentIdePageSize || 1000;
        const totalPages = Math.ceil(currentRows.length / pageSize) || 1;
        
        const pageInfo = document.getElementById('ide-page-info');
        if (pageInfo) {
            pageInfo.textContent = `Страница ${page} из ${totalPages} (${currentRows.length} строк)`;
        }
        
        displayRows = currentRows.slice((page - 1) * pageSize, page * pageSize);
    } else {
        if (pagControls) {
            pagControls.classList.add('hidden');
        }
    }
    
    if (displayRows.length === 0) {
        tableBody.innerHTML = `<tr><td colspan="${state.columns.length}" style="text-align: center; padding: 30px; color: var(--text-muted); font-style: italic;">Нет записей, соответствующих выбранным фильтрам</td></tr>`;
        return;
    }
    
    // Render Rows
    displayRows.forEach(row => {
        const trRow = document.createElement('tr');
        state.columns.forEach(col => {
            const td = document.createElement('td');
            const val = row[col];
            if (val === null || val === undefined) {
                td.innerHTML = '<span style="color: var(--text-muted); font-style: italic; font-size: 10px;">NULL</span>';
            } else {
                td.textContent = val;
            }
            trRow.appendChild(td);
        });
        tableBody.appendChild(trRow);
    });
}

function showExcelColumnFilterMenu(anchorBtn, colName, headId, bodyId, emptyMsg) {
    // Remove existing popover
    const existing = document.querySelector('.excel-col-filter-popover');
    if (existing) existing.remove();
    
    const state = window.tableStates[headId];
    if (!state) return;
    
    // Compute distinct values and counts
    const valueCounts = new Map();
    state.rows.forEach(r => {
        const raw = r[colName];
        const key = raw === null || raw === undefined ? '(NULL)' : String(raw);
        valueCounts.set(key, (valueCounts.get(key) || 0) + 1);
    });
    
    const sortedValues = Array.from(valueCounts.keys()).sort((a, b) => {
        if (a === '(NULL)') return -1;
        if (b === '(NULL)') return 1;
        return a.localeCompare(b, 'ru', { numeric: true });
    });
    
    const currentSelected = state.filters[colName] ? new Set(state.filters[colName]) : new Set(sortedValues);
    
    const popover = document.createElement('div');
    popover.className = 'excel-col-filter-popover';
    
    const rect = anchorBtn.getBoundingClientRect();
    let top = rect.bottom + 4;
    let left = rect.left - 180;
    if (left < 10) left = 10;
    if (left + 260 > window.innerWidth) left = window.innerWidth - 270;
    if (top + 380 > window.innerHeight) top = rect.top - 380;
    
    popover.style.top = `${Math.max(10, top)}px`;
    popover.style.left = `${left}px`;
    
    popover.innerHTML = `
        <div class="excel-filter-sort-actions">
            <button class="excel-filter-sort-btn" id="btn-excel-sort-asc">
                <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m3 8 4-4 4 4"/><path d="M7 4v16"/><path d="M11 12h10"/><path d="M11 16h7"/><path d="M11 20h4"/></svg>
                <span>Сортировка от А к Я (0-9)</span>
            </button>
            <button class="excel-filter-sort-btn" id="btn-excel-sort-desc">
                <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m3 16 4 4 4-4"/><path d="M7 20V4"/><path d="M11 12h10"/><path d="M11 16h7"/><path d="M11 20h4"/></svg>
                <span>Сортировка от Я к А (9-0)</span>
            </button>
        </div>
        <input type="text" class="excel-filter-search-input" placeholder="Поиск по значениям..." />
        <div class="excel-filter-values-list">
            <label class="excel-filter-item select-all-item">
                <input type="checkbox" id="excel-select-all" ${currentSelected.size === sortedValues.length ? 'checked' : ''} />
                <span style="font-weight: 600;">(Выделить всё)</span>
            </label>
            <div id="excel-items-container" style="display: flex; flex-direction: column; gap: 2px;"></div>
        </div>
        <div class="excel-filter-footer">
            <button class="btn btn-secondary" id="btn-excel-clear-filter" style="padding: 3px 8px; font-size: 11px; height: auto;">Сбросить</button>
            <div style="display: flex; gap: 4px;">
                <button class="btn btn-primary" id="btn-excel-apply-filter" style="padding: 3px 10px; font-size: 11px; height: auto;">Применить</button>
            </div>
        </div>
    `;
    
    document.body.appendChild(popover);
    
    const itemsContainer = popover.querySelector('#excel-items-container');
    const searchInput = popover.querySelector('.excel-filter-search-input');
    const selectAllCb = popover.querySelector('#excel-select-all');
    
    function renderItems(filterText = '') {
        itemsContainer.innerHTML = '';
        const searchLower = filterText.toLowerCase();
        sortedValues.forEach(valKey => {
            if (filterText && !valKey.toLowerCase().includes(searchLower)) return;
            const count = valueCounts.get(valKey);
            const isChecked = currentSelected.has(valKey);
            const label = document.createElement('label');
            label.className = 'excel-filter-item';
            label.innerHTML = `
                <input type="checkbox" class="excel-val-cb" value="${valKey.replace(/"/g, '&quot;')}" ${isChecked ? 'checked' : ''} />
                <span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex-grow: 1;">${valKey}</span>
                <span style="color: var(--text-muted); font-size: 9px;">(${count})</span>
            `;
            const cb = label.querySelector('input');
            cb.addEventListener('change', (e) => {
                if (e.target.checked) {
                    currentSelected.add(valKey);
                } else {
                    currentSelected.delete(valKey);
                }
                selectAllCb.checked = currentSelected.size === sortedValues.length;
            });
            itemsContainer.appendChild(label);
        });
    }
    
    renderItems();
    
    searchInput.addEventListener('input', (e) => {
        renderItems(e.target.value.trim());
    });
    
    selectAllCb.addEventListener('change', (e) => {
        const checked = e.target.checked;
        const visibleCbs = itemsContainer.querySelectorAll('.excel-val-cb');
        visibleCbs.forEach(cb => {
            cb.checked = checked;
            if (checked) {
                currentSelected.add(cb.value);
            } else {
                currentSelected.delete(cb.value);
            }
        });
    });
    
    // Sort Asc button
    popover.querySelector('#btn-excel-sort-asc').addEventListener('click', () => {
        state.sortCol = colName;
        state.sortDir = 'asc';
        popover.remove();
        renderResultsGrid(headId, bodyId, state.columns, state.rows, emptyMsg, true);
    });
    
    // Sort Desc button
    popover.querySelector('#btn-excel-sort-desc').addEventListener('click', () => {
        state.sortCol = colName;
        state.sortDir = 'desc';
        popover.remove();
        renderResultsGrid(headId, bodyId, state.columns, state.rows, emptyMsg, true);
    });
    
    // Apply button
    popover.querySelector('#btn-excel-apply-filter').addEventListener('click', () => {
        if (currentSelected.size === sortedValues.length) {
            delete state.filters[colName];
        } else {
            state.filters[colName] = new Set(currentSelected);
        }
        popover.remove();
        renderResultsGrid(headId, bodyId, state.columns, state.rows, emptyMsg, true);
    });
    
    // Clear Filter button
    popover.querySelector('#btn-excel-clear-filter').addEventListener('click', () => {
        delete state.filters[colName];
        popover.remove();
        renderResultsGrid(headId, bodyId, state.columns, state.rows, emptyMsg, true);
    });
    
    // Close popover when clicking outside
    const outsideClickListener = (e) => {
        if (!popover.contains(e.target) && e.target !== anchorBtn && !anchorBtn.contains(e.target)) {
            popover.remove();
            document.removeEventListener('click', outsideClickListener);
        }
    };
    setTimeout(() => {
        document.addEventListener('click', outsideClickListener);
        searchInput.focus();
    }, 10);
}

// SQL IDE PAGINATION CONTROLS
function initIdePagination() {
    const btnFirst = document.getElementById('btn-ide-page-first');
    const btnPrev = document.getElementById('btn-ide-page-prev');
    const btnNext = document.getElementById('btn-ide-page-next');
    const btnLast = document.getElementById('btn-ide-page-last');
    const selectSize = document.getElementById('select-ide-page-size');
    
    window.currentIdePage = 1;
    window.currentIdePageSize = 1000;
    
    if (selectSize) {
        selectSize.addEventListener('change', (e) => {
            window.currentIdePageSize = parseInt(e.target.value) || 1000;
            window.currentIdePage = 1; // Сброс на первую страницу
            if (currentIdeResults && currentIdeResults.columns) {
                renderResultsGrid('ide-table-head', 'ide-table-body', currentIdeResults.columns, currentIdeResults.rows);
            }
        });
    }
    
    const changePage = (offset) => {
        if (!currentIdeResults || !currentIdeResults.rows) return;
        const totalRows = currentIdeResults.rows.length;
        const pageSize = window.currentIdePageSize || 1000;
        const totalPages = Math.ceil(totalRows / pageSize) || 1;
        
        let newPage = window.currentIdePage + offset;
        if (newPage < 1) newPage = 1;
        if (newPage > totalPages) newPage = totalPages;
        
        if (newPage !== window.currentIdePage) {
            window.currentIdePage = newPage;
            renderResultsGrid('ide-table-head', 'ide-table-body', currentIdeResults.columns, currentIdeResults.rows);
        }
    };
    
    if (btnFirst) {
        btnFirst.addEventListener('click', () => {
            if (window.currentIdePage !== 1) {
                window.currentIdePage = 1;
                if (currentIdeResults && currentIdeResults.columns) {
                    renderResultsGrid('ide-table-head', 'ide-table-body', currentIdeResults.columns, currentIdeResults.rows);
                }
            }
        });
    }
    
    if (btnPrev) {
        btnPrev.addEventListener('click', () => changePage(-1));
    }
    
    if (btnNext) {
        btnNext.addEventListener('click', () => changePage(1));
    }
    
    if (btnLast) {
        btnLast.addEventListener('click', () => {
            if (!currentIdeResults || !currentIdeResults.rows) return;
            const totalRows = currentIdeResults.rows.length;
            const pageSize = window.currentIdePageSize || 1000;
            const totalPages = Math.ceil(totalRows / pageSize) || 1;
            
            if (window.currentIdePage !== totalPages) {
                window.currentIdePage = totalPages;
                renderResultsGrid('ide-table-head', 'ide-table-body', currentIdeResults.columns, currentIdeResults.rows);
            }
        });
    }
}

// ----------------------------------------------------------------------------
// SQL IDE QUERY EXECUTION
// ----------------------------------------------------------------------------
async function executeIdeQuery() {
    const sql = window.ideEditor ? window.ideEditor.getValue().trim() : '';
    const tableBody = document.getElementById('ide-table-body');
    const rowCountLabel = document.getElementById('ide-row-count');
    const btnIdeExportCsv = document.getElementById('btn-ide-export-csv');
    
    if (!sql) {
        alert('Редактор SQL пустой. Напишите запрос.');
        return;
    }
    
    // Select the Results tab
    const tabIdeResults = document.getElementById('tab-ide-results');
    if (tabIdeResults) tabIdeResults.click();

    if (!activeConnectionString) {
        rowCountLabel.textContent = 'Ошибка';
        if (tableBody) {
            tableBody.innerHTML = `<tr><td style="text-align: center; padding: 40px; color: var(--danger); font-weight: 500;">
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="vertical-align: middle; margin-right: 6px;"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>
                Ошибка: База данных не подключена. Сначала подключитесь к базе данных на вкладке "Схема".
            </td></tr>`;
        }
        return;
    }
    
    rowCountLabel.textContent = 'Выполнение запроса...';
    if (btnIdeExportCsv) btnIdeExportCsv.classList.add('hidden');
    if (tableBody) {
        tableBody.innerHTML = `<tr><td style="text-align: center; padding: 40px;"><span class="spinner" style="border-color: var(--accent-indigo); border-top-color: transparent;"></span> Выполнение запроса...</td></tr>`;
    }
    
    try {
        const limitChk = document.getElementById('chk-ide-limit-rows');
        const response = await fetch('/api/ide-execute', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                connection_string: activeConnectionString,
                database_name: selectedDatabase || '',
                schema_name: selectedSchema || '',
                query_sql: sql,
                limit_rows: (limitChk && limitChk.checked) ? 10000 : null
            })
        });
        
        const data = await response.json();
        if (response.ok && data.success) {
            window.currentIdePage = 1;
            currentIdeResults = { columns: data.columns, rows: data.rows };
            renderResultsGrid('ide-table-head', 'ide-table-body', data.columns, data.rows);
            rowCountLabel.textContent = `Строк загружено: ${data.rows.length}`;
            if (btnIdeExportCsv && data.rows.length > 0) btnIdeExportCsv.classList.remove('hidden');
        } else {
            throw new Error(formatApiError(data, 'Не удалось выполнить запрос.'));
        }
    } catch (err) {
        rowCountLabel.textContent = 'Ошибка';
        if (tableBody) {
            tableBody.innerHTML = `<tr><td style="text-align: center; padding: 40px; color: var(--danger); font-weight: 500;">
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="vertical-align: middle; margin-right: 6px;"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>
                Ошибка: ${err.message}
            </td></tr>`;
        }
    }
}

// ----------------------------------------------------------------------------
// EXPLAIN QUERY PLAN & DIAGNOSTICS VISUALIZER
// ----------------------------------------------------------------------------
async function generateQueryPlan() {
    const sql = window.ideEditor ? window.ideEditor.getValue().trim() : '';
    const visPlaceholder = document.getElementById('ide-vis-plan-placeholder');
    const textPlanBlock = document.getElementById('ide-text-plan-block');
    const analysisPlaceholder = document.getElementById('ide-analysis-placeholder');
    const analysisContent = document.getElementById('ide-analysis-content');
    
    if (!sql) {
        alert('Введите SQL-запрос для построения плана.');
        return;
    }
    
    // Switch to visual plan tab initially
    const tabIdeVisPlan = document.getElementById('tab-ide-vis-plan');
    if (tabIdeVisPlan) tabIdeVisPlan.click();

    if (!activeConnectionString) {
        if (visPlaceholder) visPlaceholder.textContent = 'Ошибка: База данных не подключена. Сначала подключитесь к базе данных на вкладке "Схема".';
        if (textPlanBlock) textPlanBlock.textContent = 'Ошибка: База данных не подключена.';
        if (analysisPlaceholder) {
            analysisPlaceholder.textContent = 'Ошибка: База данных не подключена.';
            analysisPlaceholder.classList.remove('hidden');
        }
        return;
    }
    
    try {
        const response = await fetch('/api/query-plan', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                connection_string: activeConnectionString,
                database_name: selectedDatabase || '',
                schema_name: selectedSchema || '',
                query_sql: sql
            })
        });
        
        const data = await response.json();
        if (response.ok && data.success) {
            if (textPlanBlock) textPlanBlock.textContent = data.text_plan;
            
            // Build tree structures based on DB type
            let nodes = [];
            let edges = [];
            
            if (data.db_type === 'sqlite') {
                parseSqlitePlan(data.json_plan, nodes, edges);
            } else if (data.db_type === 'mssql') {
                parseMssqlPlan(data.xml_plan, nodes, edges);
            } else if (data.db_type === 'postgresql') {
                const parsedJson = typeof data.json_plan === 'string' ? JSON.parse(data.json_plan) : data.json_plan;
                if (parsedJson && parsedJson[0] && parsedJson[0].Plan) {
                    parsePgPlan(parsedJson[0].Plan, nodes, edges);
                }
            }
            
            // Render Visual Plan tree with Vis.js
            if (nodes.length > 0) {
                if (visPlaceholder) visPlaceholder.classList.add('hidden');
                drawVisPlanTree(nodes, edges);
                
                // Deep Diagnostics & Recommendations tab
                if (analysisPlaceholder) analysisPlaceholder.classList.add('hidden');
                if (analysisContent) {
                    analysisContent.classList.remove('hidden');
                    renderPlanDiagnostics(nodes, data.db_type);
                }
            } else {
                if (visPlaceholder) {
                    visPlaceholder.textContent = 'Не удалось построить интерактивное дерево (нет структурированных данных). Проверьте текстовую версию плана.';
                    visPlaceholder.classList.remove('hidden');
                }
                if (analysisPlaceholder) {
                    analysisPlaceholder.textContent = 'Диагностика недоступна (нет структурированных данных).';
                    analysisPlaceholder.classList.remove('hidden');
                }
            }
        } else {
            throw new Error(data.detail || 'Не удалось сгенерировать план запроса.');
        }
    } catch (err) {
        if (visPlaceholder) visPlaceholder.textContent = `Ошибка: ${err.message}`;
        if (textPlanBlock) textPlanBlock.textContent = `Ошибка построения плана: ${err.message}`;
        if (analysisPlaceholder) analysisPlaceholder.textContent = `Ошибка: ${err.message}`;
    }
}

// Plan Parsers
function parseSqlitePlan(jsonPlan, nodes, edges) {
    // Columns in EXPLAIN QUERY PLAN: id, parent, notused, detail
    jsonPlan.forEach(step => {
        const opId = `sqlite_${step.id}`;
        const detailLower = step.detail.toLowerCase();
        const isScan = detailLower.includes('scan');
        const isSearch = detailLower.includes('search');
        
        let label = `Шаг ${step.id}\n${step.detail}`;
        let shape = 'box';
        let colorBg = '#161b2a';
        let colorBorder = 'rgba(255,255,255,0.15)';
        const warnings = [];
        
        if (isScan) {
            shape = 'database';
            colorBg = 'rgba(245, 158, 11, 0.2)';
            colorBorder = '#f59e0b';
            warnings.push(`Сканирование таблицы (Scan): "${step.detail}". Требуется создание или использование индекса.`);
        } else if (isSearch) {
            shape = 'box';
            colorBg = '#064e3b'; // dark teal
            colorBorder = '#0d9488'; // teal
        } else {
            shape = 'ellipse';
            colorBg = '#18181b';
            colorBorder = '#a1a1aa';
        }
        
        nodes.push({
            id: opId,
            label: label,
            shape: shape,
            color: { background: colorBg, border: colorBorder, highlight: { background: '#252e45', border: 'var(--accent-indigo)' } },
            title: `<b>Шаг ${step.id}</b><br/>Детали: ${step.detail}`,
            warnings: warnings,
            cost: 0
        });
        
        // Edge linking to parent if parent is not 0
        if (step.parent > 0) {
            edges.push({
                from: opId,
                to: `sqlite_${step.parent}`,
                arrows: 'to'
            });
        }
    });
}

function parsePgPlan(planNode, nodes, edges, parentId = null) {
    const nodeType = planNode['Node Type'] || 'Operation';
    const relName = planNode['Relation Name'] || '';
    const rows = planNode['Plan Rows'] || planNode['Actual Rows'] || 0;
    const totalCost = planNode['Total Cost'] || 0;
    const startupCost = planNode['Startup Cost'] || 0;
    
    const opId = 'pgop_' + nodes.length;
    
    let label = `${nodeType}`;
    if (relName) label += `\nна ${relName}`;
    label += `\nCost: ${startupCost}..${totalCost}`;
    label += `\nRows: ${rows}`;
    
    let shape = 'box';
    let colorBg = '#161b2a';
    let colorBorder = 'rgba(255,255,255,0.15)';
    const warnings = [];
    
    const isTableScan = nodeType === 'Seq Scan';
    const isIndexOp = nodeType.includes('Index Scan') || nodeType.includes('Index Only Scan') || nodeType.includes('Bitmap Index Scan');
    const isJoinOp = nodeType.includes('Loop') || nodeType.includes('Join') || nodeType.includes('Merge');
    const isFilterOp = ['Filter', 'Sort', 'Hash', 'Aggregate', 'Group', 'Limit'].some(op => nodeType.includes(op));
    
    if (isTableScan) {
        shape = 'database';
        colorBg = 'rgba(245, 158, 11, 0.2)';
        colorBorder = '#f59e0b';
        warnings.push(`Последовательное сканирование (Seq Scan) таблицы "${relName}". Это сканирует всю таблицу, создайте индекс.`);
    } else if (isIndexOp) {
        shape = 'box';
        colorBg = '#064e3b'; // dark teal
        colorBorder = '#0d9488'; // teal
    } else if (isJoinOp) {
        shape = 'diamond';
        colorBg = '#3b0764'; // dark purple
        colorBorder = '#c084fc'; // purple
    } else if (isFilterOp) {
        shape = 'ellipse';
        colorBg = '#18181b'; // dark grey
        colorBorder = '#a1a1aa'; // grey
    } else if (relName) {
        shape = 'database';
        colorBg = '#1e1b4b'; // dark indigo
        colorBorder = '#6366f1'; // indigo
    }
    
    nodes.push({
        id: opId,
        label: label,
        shape: shape,
        color: { background: colorBg, border: colorBorder, highlight: { background: '#252e45', border: 'var(--accent-indigo)' } },
        title: `<b>${nodeType}</b><br/>Таблица: ${relName || 'N/A'}<br/>Стоимость: ${totalCost}<br/>Строк: ${rows}`,
        warnings: warnings,
        cost: totalCost
    });
    
    if (parentId) {
        edges.push({
            from: opId,
            to: parentId,
            label: `${rows} строк`
        });
    }
    
    if (planNode.Plans) {
        planNode.Plans.forEach(childPlan => {
            parsePgPlan(childPlan, nodes, edges, opId);
        });
    }
    
    // Post process high cost highlighting
    if (!parentId) {
        let maxCost = 0;
        nodes.forEach(n => { if (n.cost > maxCost) maxCost = n.cost; });
        if (maxCost > 0) {
            nodes.forEach(n => {
                const pct = (n.cost / maxCost) * 100;
                if (pct >= 40 && n.color.border !== '#f59e0b') {
                    n.color.background = 'rgba(239, 68, 68, 0.25)';
                    n.color.border = '#ef4444';
                    n.warnings.push(`Наиболее затратная операция: составляет ${pct.toFixed(1)}% от стоимости самого тяжелого узла.`);
                }
            });
        }
    }
}

function parseMssqlPlan(xmlString, nodes, edges) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlString, 'text/xml');
    
    const queryPlans = doc.getElementsByTagName('QueryPlan');
    if (queryPlans.length === 0) return;
    
    // Start recursive XML tree parser for all plans in batch
    for (let i = 0; i < queryPlans.length; i++) {
        parseMssqlXmlNode(queryPlans[i], nodes, edges);
    }
    
    // Highlight expensive nodes (cost > 40% of total CPU+IO sum)
    let totalSum = 0;
    nodes.forEach(n => totalSum += (n.cost || 0));
    if (totalSum > 0) {
        nodes.forEach(n => {
            const pct = (n.cost / totalSum) * 100;
            if (pct >= 40 && n.color.border !== '#f59e0b') {
                // If not already highlighted as index scan warnings
                n.color.background = 'rgba(239, 68, 68, 0.25)';
                n.color.border = '#ef4444';
                n.warnings.push(`Операция несет повышенную нагрузку: ${pct.toFixed(1)}% от суммарной стоимости узлов.`);
            }
        });
    }
}

function parseMssqlXmlNode(xmlNode, nodes, edges, parentId = null) {
    if (xmlNode.nodeName === 'RelOp') {
        const physicalOp = xmlNode.getAttribute('PhysicalOp') || xmlNode.getAttribute('LogicalOp') || 'Operator';
        const estRows = xmlNode.getAttribute('EstimateRows');
        const estCpu = parseFloat(xmlNode.getAttribute('EstimateCPU') || '0');
        const estIo = parseFloat(xmlNode.getAttribute('EstimateIO') || '0');
        const estCost = estCpu + estIo;
        
        let objName = '';
        const objNode = xmlNode.getElementsByTagName('Object')[0];
        if (objNode) {
            const tbl = objNode.getAttribute('Table') || '';
            const idx = objNode.getAttribute('Index') || '';
            objName = tbl + (idx ? ' (' + idx + ')' : '');
        }
        
        const opId = 'mssqlop_' + nodes.length;
        
        let label = `${physicalOp}`;
        if (objName) label += `\n${objName}`;
        label += `\nCost: ${estCost.toFixed(4)}`;
        label += `\nRows: ${estRows}`;
        
        let shape = 'box';
        let colorBg = '#161b2a';
        let colorBorder = 'rgba(255,255,255,0.15)';
        const warnings = [];
        
        const isTableOp = ['Table Scan', 'Clustered Index Seek', 'Clustered Index Scan', 'RID Lookup', 'Heap Scan'].some(op => physicalOp.includes(op));
        const isIndexOp = ['Index Seek', 'Index Scan'].some(op => physicalOp.includes(op)) && !isTableOp;
        const isJoinOp = ['Nested Loops', 'Hash Match', 'Merge Join', 'Join'].some(op => physicalOp.includes(op));
        const isFilterOp = ['Filter', 'Compute Scalar', 'Stream Aggregate', 'Hash Aggregate', 'Sort', 'Filter'].some(op => physicalOp.includes(op));
        
        if (isTableOp) {
            shape = 'database';
            colorBg = '#1e1b4b'; // dark indigo
            colorBorder = '#6366f1'; // indigo
        } else if (isIndexOp) {
            shape = 'box';
            colorBg = '#064e3b'; // dark teal
            colorBorder = '#0d9488'; // teal
        } else if (isJoinOp) {
            shape = 'diamond';
            colorBg = '#3b0764'; // dark purple
            colorBorder = '#c084fc'; // purple
        } else if (isFilterOp) {
            shape = 'ellipse';
            colorBg = '#18181b'; // dark grey
            colorBorder = '#a1a1aa'; // grey
        }
        
        // table scan checks
        if (physicalOp.includes('Scan') && !objName.includes('PK_') && !objName.includes('PrimaryKey')) {
            colorBg = 'rgba(245, 158, 11, 0.2)';
            colorBorder = '#f59e0b';
            warnings.push(`Сканирование (Scan) таблицы/индекса "${objName}". Замените на Seek с помощью создания индекса.`);
        }
        
        nodes.push({
            id: opId,
            label: label,
            shape: shape,
            color: { background: colorBg, border: colorBorder, highlight: { background: '#252e45', border: 'var(--accent-indigo)' } },
            title: `<b>${physicalOp}</b><br/>Объект: ${objName || 'N/A'}<br/>CPU Cost: ${estCpu}<br/>IO Cost: ${estIo}<br/>Строк: ${estRows}`,
            warnings: warnings,
            cost: estCost
        });
        
        if (parentId) {
            edges.push({
                from: opId,
                to: parentId,
                label: `${estRows} строк`
            });
        }
        
        // Find direct children RelOps recursively
        for (let i = 0; i < xmlNode.childNodes.length; i++) {
            parseMssqlXmlChildren(xmlNode.childNodes[i], nodes, edges, opId);
        }
    } else {
        for (let i = 0; i < xmlNode.childNodes.length; i++) {
            parseMssqlXmlNode(xmlNode.childNodes[i], nodes, edges, parentId);
        }
    }
}

function parseMssqlXmlChildren(xmlNode, nodes, edges, parentId) {
    if (xmlNode.nodeName === 'RelOp') {
        parseMssqlXmlNode(xmlNode, nodes, edges, parentId);
    } else {
        for (let i = 0; i < xmlNode.childNodes.length; i++) {
            parseMssqlXmlChildren(xmlNode.childNodes[i], nodes, edges, parentId);
        }
    }
}

// Draw Plan tree using Vis.js
function drawVisPlanTree(nodes, edges) {
    const container = document.getElementById('ide-vis-plan-canvas');
    if (!container) return;
    
    const graphData = { nodes: new vis.DataSet(nodes), edges: new vis.DataSet(edges) };
    const options = {
        layout: {
            hierarchical: {
                direction: 'UD',
                sortMethod: 'directed',
                nodeSpacing: 220,
                levelSeparation: 120
            }
        },
        physics: false,
        nodes: {
            shape: 'box',
            margin: 12,
            widthConstraint: {
                maximum: 200
            },
            font: {
                face: 'JetBrains Mono, monospace',
                size: 11,
                color: '#ffffff'
            },
            borderWidth: 1.5
        },
        edges: {
            arrows: {
                to: { enabled: true, scaleFactor: 0.75 }
            },
            color: { color: 'rgba(255,255,255,0.25)', highlight: 'var(--accent-indigo)' },
            font: {
                face: 'JetBrains Mono, monospace',
                size: 9,
                color: '#a5b4fc',
                strokeWidth: 0
            }
        },
        interaction: {
            hover: true,
            tooltipDelay: 100
        }
    };
    
    ideNetwork = new vis.Network(container, graphData, options);
}

// Diagnostics & Recommendations Rendering
function renderPlanDiagnostics(nodes, dbType) {
    const container = document.getElementById('ide-analysis-content');
    if (!container) return;
    
    container.innerHTML = '';
    
    // Collect all warnings
    const allWarnings = [];
    nodes.forEach(node => {
        if (node.warnings && node.warnings.length > 0) {
            node.warnings.forEach(warn => {
                allWarnings.push({
                    nodeLabel: node.label.split('\n')[0],
                    text: warn,
                    isHighCost: node.color.border === '#ef4444'
                });
            });
        }
    });
    
    if (allWarnings.length === 0) {
        container.innerHTML = `<div class="analysis-card info">
            <div class="analysis-card-title">
                <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="color: var(--accent-teal);"><circle cx="12" cy="12" r="10"></circle><polyline points="12 16 12 12 8 12"></polyline><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>
                Запрос хорошо оптимизирован
            </div>
            <div class="analysis-card-desc">
                В плане выполнения не обнаружено последовательных сканирований таблиц или критических перегрузок по стоимости. Все операции используют поиски по индексам.
            </div>
        </div>`;
        return;
    }
    
    // Sort so high cost warnings are first
    allWarnings.sort((a, b) => (b.isHighCost ? 1 : 0) - (a.isHighCost ? 1 : 0));
    
    allWarnings.forEach(warn => {
        const card = document.createElement('div');
        card.className = `analysis-card ${warn.isHighCost ? 'danger' : 'warning'}`;
        
        let titleIcon = '';
        if (warn.isHighCost) {
            titleIcon = `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="color: var(--danger);"><polygon points="7.86 2 16.14 2 22 7.86 22 16.14 16.14 22 7.86 22 2 16.14 2 7.86 7.86 2"></polygon><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>`;
        } else {
            titleIcon = `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="color: var(--warning);"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>`;
        }
        
        let recommendation = '';
        if (warn.text.toLowerCase().includes('scan') || warn.text.toLowerCase().includes('сканирование')) {
            recommendation = 'Рекомендация: Создайте индекс по столбцам, используемым в секции WHERE или JOIN данного запроса, чтобы СУБД выполняла операцию Index Seek вместо полного сканирования таблицы.';
        } else if (warn.isHighCost) {
            recommendation = 'Рекомендация: Пересмотрите состав полей выборки (SELECT) — уберите ненужные или тяжелые текстовые столбцы, а также проверьте условия фильтрации на предмет корректности типов данных.';
        }
        
        card.innerHTML = `
            <div class="analysis-card-title">
                ${titleIcon}
                <span>Операция "${warn.nodeLabel}" — ${warn.isHighCost ? 'Критическая стоимость' : 'Предупреждение'}</span>
            </div>
            <div class="analysis-card-desc">${warn.text}</div>
            ${recommendation ? `<div class="analysis-card-recommendation">${recommendation}</div>` : ''}
        `;
        
        container.appendChild(card);
    });
}

// ----------------------------------------------------------------------------
// ROUTINE & CUSTOM SCRIPT EXECUTION DIALOG MODAL HANDLERS
// ----------------------------------------------------------------------------
async function openProcExecutionDialog() {
    if (!selectedObjectName) return;
    runningExecutionObject = { name: selectedObjectName, type: selectedObjectType };
    
    // Clear results
    currentProcResults = null;
    document.getElementById('proc-exec-status').textContent = 'Извлечение параметров...';
    document.getElementById('btn-proc-exec-export').classList.add('hidden');
    renderResultsGrid('proc-exec-table-head', 'proc-exec-table-body', [], [], 'Параметры будут отправлены для выполнения. Результаты отобразятся здесь.');
    
    const title = document.getElementById('proc-exec-title');
    let typeRu = 'процедуры';
    if (runningExecutionObject.type === 'function') typeRu = 'функции';
    else if (runningExecutionObject.type === 'custom_script') typeRu = 'скрипта';
    if (title) title.textContent = `Запуск ${typeRu}: [${runningExecutionObject.name}]`;
    
    const paramsContainer = document.getElementById('proc-params-container');
    const paramsEmpty = document.getElementById('proc-params-empty');
    if (paramsContainer) paramsContainer.innerHTML = '';
    if (paramsEmpty) paramsEmpty.classList.add('hidden');
    
    // Show Modal
    const modal = document.getElementById('proc-exec-modal');
    if (modal) modal.classList.remove('hidden');
    
    try {
        let response;
        if (runningExecutionObject.type === 'custom_script') {
            const script = customScripts.find(s => s.name === runningExecutionObject.name);
            const sqlContent = script ? script.sql_content : '';
            response = await fetch('/api/custom-scripts/parameters', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    sql_content: sqlContent
                })
            });
        } else {
            response = await fetch('/api/object-parameters', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    connection_string: activeConnectionString,
                    database_name: selectedDatabase,
                    schema_name: selectedSchema,
                    object_name: runningExecutionObject.name,
                    object_type: runningExecutionObject.type
                })
            });
        }
        
        const data = await response.json();
        if (response.ok && data.success) {
            document.getElementById('proc-exec-status').textContent = 'Готов к выполнению';
            
            if (!data.parameters || data.parameters.length === 0) {
                if (paramsEmpty) paramsEmpty.classList.remove('hidden');
                updateProcScriptPreview();
            } else {
                data.parameters.forEach(p => {
                    const group = document.createElement('div');
                    group.className = 'param-input-group';
                    
                    const isRequired = !p.is_optional;
                    const cleanName = p.name;
                    const defaultVal = p.default_value !== undefined && p.default_value !== null ? p.default_value : '';
                    const isNullDefault = (String(defaultVal).trim().toUpperCase() === 'NULL');
                    
                    let inputHtml = '';
                    const lowerType = (p.type || '').toLowerCase();
                    const cleanNameLower = cleanName.toLowerCase();
                    const isNumeric = ['int', 'bigint', 'smallint', 'tinyint', 'decimal', 'numeric', 'float', 'real', 'bit', 'money'].some(t => lowerType.includes(t));
                    const isDateOrTime = ['date', 'time', 'datetime', 'timestamp', 'smalldatetime'].some(t => lowerType.includes(t)) ||
                        ['date', 'time', 'dt', 'from', 'to', 'start', 'end', 'since', 'until', 'period', 'backup'].some(k => cleanNameLower.includes(k));
                    
                    if (isDateOrTime) {
                        inputHtml = `<input type="text" class="form-input proc-param-value" data-param-name="${cleanName}" value="${isNullDefault ? '' : defaultVal}" placeholder="ГГГГ-ММ-ДД [ЧЧ:ММ:СС]" style="padding: 6px 12px; font-size: 12px; height: auto; font-family: var(--font-mono); width: 100%;">`;
                    } else if (isNumeric) {
                        inputHtml = `<input type="number" class="form-input proc-param-value" data-param-name="${cleanName}" value="${isNullDefault ? '' : defaultVal}" placeholder="Число" style="padding: 6px 12px; font-size: 12px; height: auto; width: 100%;">`;
                    } else {
                        inputHtml = `<input type="text" class="form-input proc-param-value" data-param-name="${cleanName}" value="${isNullDefault ? '' : defaultVal}" placeholder="Значение" style="padding: 6px 12px; font-size: 12px; height: auto; width: 100%;">`;
                    }
                    
                    group.innerHTML = `
                        <label style="display: flex; align-items: center; justify-content: space-between;">
                            <span>
                                ${cleanName}
                                ${isRequired ? '<span class="param-required" title="Обязательный параметр">*</span>' : ''}
                            </span>
                            <span class="param-type-badge">${p.type || 'TEXT'}</span>
                        </label>
                        <div class="param-input-wrapper" style="display: flex; flex-direction: column; gap: 6px; width: 100%;">
                            <div style="display: flex; align-items: center; gap: 8px; width: 100%;">
                                <div style="flex-grow: 1; min-width: 0;">
                                    ${inputHtml}
                                </div>
                                <div style="display: flex; align-items: center; gap: 4px; font-size: 10px; color: var(--text-secondary); white-space: nowrap; flex-shrink: 0;">
                                    <input type="checkbox" class="proc-param-null" data-param-name="${cleanName}" ${isNullDefault ? 'checked' : ''} style="cursor: pointer;">
                                    <span style="user-select: none;">NULL</span>
                                </div>
                            </div>
                            ${isDateOrTime ? `
                            <div class="date-quick-actions" style="display: flex; gap: 4px; align-items: center; padding-left: 2px;">
                                <span style="font-size: 9px; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.5px; margin-right: 2px;">Вставить:</span>
                                <button type="button" class="btn-quick-date" data-action="date" data-target="${cleanName}" style="padding: 1px 6px; font-size: 10px; border-radius: 3px; background: rgba(56, 189, 248, 0.12); border: 1px solid rgba(56, 189, 248, 0.3); color: #38bdf8; cursor: pointer; display: inline-flex; align-items: center; gap: 3px;" title="Вставить текущую дату (ГГГГ-ММ-ДД)">📅 Дата</button>
                                <button type="button" class="btn-quick-date" data-action="time" data-target="${cleanName}" style="padding: 1px 6px; font-size: 10px; border-radius: 3px; background: rgba(168, 85, 247, 0.12); border: 1px solid rgba(168, 85, 247, 0.3); color: #c084fc; cursor: pointer; display: inline-flex; align-items: center; gap: 3px;" title="Вставить текущее время (ЧЧ:ММ:СС)">🕒 Время</button>
                                <button type="button" class="btn-quick-date" data-action="now" data-target="${cleanName}" style="padding: 1px 6px; font-size: 10px; border-radius: 3px; background: rgba(16, 185, 129, 0.12); border: 1px solid rgba(16, 185, 129, 0.3); color: #34d399; cursor: pointer; display: inline-flex; align-items: center; gap: 3px;" title="Вставить дату и время (ГГГГ-ММ-ДД ЧЧ:ММ:СС)">📅🕒 Сейчас</button>
                            </div>` : ''}
                        </div>
                    `;
                    paramsContainer.appendChild(group);
                    
                    if (isNullDefault) {
                        const inp = group.querySelector(`.proc-param-value[data-param-name="${cleanName}"]`);
                        if (inp) {
                            inp.disabled = true;
                            inp.style.opacity = '0.5';
                        }
                    }
                });
                
                // Trigger initial call script preview update
                updateProcScriptPreview();
                
                // Bind input listeners to update preview dynamically
                const inputs = paramsContainer.querySelectorAll('.proc-param-value');
                inputs.forEach(input => {
                    input.addEventListener('input', updateProcScriptPreview);
                });
                
                const checkboxes = paramsContainer.querySelectorAll('.proc-param-null');
                checkboxes.forEach(chk => {
                    chk.addEventListener('change', (e) => {
                        const input = paramsContainer.querySelector(`.proc-param-value[data-param-name="${chk.dataset.paramName}"]`);
                        if (input) {
                            input.disabled = e.target.checked;
                            input.style.opacity = e.target.checked ? '0.5' : '1';
                        }
                        updateProcScriptPreview();
                    });
                });

                // Bind Quick Date/Time insertion buttons
                const quickBtns = paramsContainer.querySelectorAll('.btn-quick-date');
                quickBtns.forEach(btn => {
                    btn.addEventListener('click', (e) => {
                        e.preventDefault();
                        const targetName = btn.dataset.target;
                        const action = btn.dataset.action;
                        const input = paramsContainer.querySelector(`.proc-param-value[data-param-name="${targetName}"]`);
                        const nullCb = paramsContainer.querySelector(`.proc-param-null[data-param-name="${targetName}"]`);
                        if (input) {
                            if (nullCb && nullCb.checked) {
                                nullCb.checked = false;
                                input.disabled = false;
                                input.style.opacity = '1';
                            }
                            const now = new Date();
                            const yyyy = now.getFullYear();
                            const mm = String(now.getMonth() + 1).padStart(2, '0');
                            const dd = String(now.getDate()).padStart(2, '0');
                            const hh = String(now.getHours()).padStart(2, '0');
                            const min = String(now.getMinutes()).padStart(2, '0');
                            const ss = String(now.getSeconds()).padStart(2, '0');
                            
                            if (action === 'date') {
                                input.value = `${yyyy}-${mm}-${dd}`;
                            } else if (action === 'time') {
                                input.value = `${hh}:${min}:${ss}`;
                            } else if (action === 'now') {
                                input.value = `${yyyy}-${mm}-${dd} ${hh}:${min}:${ss}`;
                            }
                            updateProcScriptPreview();
                        }
                    });
                });
            }
        } else {
            throw new Error(data.detail || 'Не удалось загрузить параметры.');
        }
    } catch (err) {
        document.getElementById('proc-exec-status').textContent = 'Ошибка загрузки параметров';
        alert(`Не удалось загрузить параметры объекта: ${err.message}`);
        closeProcExecutionDialog();
    }
}

function closeProcExecutionDialog() {
    runningExecutionObject = null;
    const modal = document.getElementById('proc-exec-modal');
    if (modal) modal.classList.add('hidden');
}

async function executeProcOrFunc() {
    if (!runningExecutionObject) return;
    
    const statusLabel = document.getElementById('proc-exec-status');
    const tableBody = document.getElementById('proc-exec-table-body');
    const btnExport = document.getElementById('btn-proc-exec-export');
    
    // Gather and validate parameters
    const params = {};
    const inputFields = document.querySelectorAll('.proc-param-value');
    let validationFailed = false;
    
    inputFields.forEach(input => {
        const pName = input.dataset.paramName;
        const nullCheckbox = document.querySelector(`.proc-param-null[data-param-name="${pName}"]`);
        const isNullChecked = nullCheckbox ? nullCheckbox.checked : false;
        const parentGroup = input.closest('.param-input-group');
        const isRequired = parentGroup && parentGroup.querySelector('.param-required') !== null;
        
        let val = null;
        if (!isNullChecked) {
            val = input.value.trim();
            if (val === '' && isRequired) {
                input.style.borderColor = 'var(--danger)';
                validationFailed = true;
            } else {
                input.style.borderColor = '';
                // convert types if needed
                if (input.type === 'number' && val !== '') {
                    val = Number(val);
                }
            }
        }
        params[pName] = val;
    });
    
    if (validationFailed) {
        alert('Пожалуйста, заполните все обязательные параметры (отмечены красной звездочкой *).');
        return;
    }
    
    statusLabel.textContent = 'Выполнение...';
    btnExport.classList.add('hidden');
    if (tableBody) {
        tableBody.innerHTML = `<tr><td style="text-align: center; padding: 40px;"><span class="spinner" style="border-color: var(--accent-indigo); border-top-color: transparent;"></span> Выполнение на сервере...</td></tr>`;
    }
    
    try {
        let response;
        if (runningExecutionObject.type === 'custom_script') {
            const script = customScripts.find(s => s.name === runningExecutionObject.name);
            const sqlContent = script ? script.sql_content : '';
            response = await fetch('/api/custom-scripts/execute', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    connection_string: activeConnectionString,
                    database_name: selectedDatabase,
                    schema_name: selectedSchema,
                    sql_content: sqlContent,
                    parameters: params
                })
            });
        } else {
            response = await fetch('/api/execute-object', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    connection_string: activeConnectionString,
                    database_name: selectedDatabase,
                    schema_name: selectedSchema,
                    object_name: runningExecutionObject.name,
                    object_type: runningExecutionObject.type,
                    parameters: params
                })
            });
        }
        
        const data = await response.json();
        if (response.ok && data.success) {
            currentProcResults = { columns: data.columns, rows: data.rows };
            renderResultsGrid('proc-exec-table-head', 'proc-exec-table-body', data.columns, data.rows);
            statusLabel.textContent = `Выполнено. Возвращено строк: ${data.rows.length}`;
            if (data.rows.length > 0) btnExport.classList.remove('hidden');
        } else {
            throw new Error(data.detail || 'Не удалось запустить процедуру.');
        }
    } catch (err) {
        statusLabel.textContent = 'Ошибка выполнения';
        if (tableBody) {
            tableBody.innerHTML = `<tr><td style="text-align: center; padding: 40px; color: var(--danger); font-weight: 500;">
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="vertical-align: middle; margin-right: 6px;"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>
                Ошибка: ${err.message}
            </td></tr>`;
        }
    }
}

// ----------------------------------------------------------------------------
// EXPORTERS
// ----------------------------------------------------------------------------
function exportIdeToCSV() {
    if (!currentIdeResults || !currentIdeResults.columns || currentIdeResults.rows.length === 0) return;
    downloadCSV('ide_query_export.csv', currentIdeResults.columns, currentIdeResults.rows);
}

function exportProcToCSV() {
    if (!currentProcResults || !currentProcResults.columns || !runningExecutionObject) return;
    downloadCSV(`${runningExecutionObject.name}_execution_export.csv`, currentProcResults.columns, currentProcResults.rows);
}

function downloadCSV(filename, columns, rows) {
    const csvRows = [];
    csvRows.push(columns.join(','));
    rows.forEach(row => {
        const values = columns.map(col => {
            const val = row[col];
            if (val === null) return 'NULL';
            const str = String(val).replace(/"/g, '""');
            return `"${str}"`;
        });
        csvRows.push(values.join(','));
    });
    const csvContent = csvRows.join('\n');
    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}

// Dynamic Call Script Generators for Routine modal execution preview
function updateProcScriptPreview() {
    if (!runningExecutionObject) return;
    
    // Gather current values
    const params = {};
    const inputFields = document.querySelectorAll('.proc-param-value');
    inputFields.forEach(input => {
        const pName = input.dataset.paramName;
        const nullCheckbox = document.querySelector(`.proc-param-null[data-param-name="${pName}"]`);
        const isNullChecked = nullCheckbox ? nullCheckbox.checked : false;
        let val = null;
        if (!isNullChecked) {
            val = input.value.trim();
            if (input.type === 'number' && val !== '') {
                val = Number(val);
            }
        }
        params[pName] = val;
    });
    
    // Get DB type
    let dbType = 'sqlite';
    if (activeConnectionString) {
        if (activeConnectionString.includes('mssql')) dbType = 'mssql';
        else if (activeConnectionString.includes('postgresql') || activeConnectionString.includes('postgres')) dbType = 'postgresql';
    }
    
    const sql = generateCallScript(runningExecutionObject.name, runningExecutionObject.type, params, dbType);
    const codeBlock = document.getElementById('proc-script-preview-code');
    if (codeBlock) {
        codeBlock.textContent = sql;
    }
}

function generateCallScript(objName, objType, params, dbType) {
    if (objType === 'custom_script') {
        const script = customScripts.find(s => s.name === objName);
        if (script) {
            let sql = script.sql_content;
            if (params && Object.keys(params).length > 0) {
                for (const [k, v] of Object.entries(params)) {
                    if (v === undefined) continue;
                    const cleanKey = k.startsWith('@') || k.startsWith(':') ? k.substring(1) : k;
                    const strV = (v === null) ? 'NULL' : String(v).trim();
                    let formattedVal;
                    if (strV.toUpperCase() === 'NULL') {
                        formattedVal = 'NULL';
                    } else if (typeof v === 'number') {
                        formattedVal = v;
                    } else if (typeof v === 'boolean') {
                        formattedVal = v ? '1' : '0';
                    } else if (/^\d+$/.test(strV)) {
                        formattedVal = strV;
                    } else {
                        formattedVal = `'${strV.replace(/'/g, "''")}'`;
                    }
                    
                    // 1. Check DECLARE @Var Type = old_val;
                    const regWithVal = new RegExp('(DECLARE\\s+@' + cleanKey + '\\s+[a-zA-Z0-9_]+(?:\\s*\\([^)]*\\))?\\s*=\\s*)([^;\\r\\n]+?)(\\s*[;\\r\\n])', 'gi');
                    if (regWithVal.test(sql)) {
                        sql = sql.replace(regWithVal, `$1${formattedVal}$3`);
                        continue;
                    }

                    // 2. Check DECLARE @Var Type;
                    const regNoVal = new RegExp('(DECLARE\\s+@' + cleanKey + '\\s+[a-zA-Z0-9_]+(?:\\s*\\([^)]*\\))?)(\\s*[;\\r\\n])', 'gi');
                    if (regNoVal.test(sql)) {
                        sql = sql.replace(regNoVal, `$1 = ${formattedVal}$2`);
                        continue;
                    }

                    // 3. Check @Param = old_val (e.g. in EXEC Proc @Param = ...)
                    const regExecParam = new RegExp('(@' + cleanKey + '\\s*=\\s*)([^,;\\r\\n]+?)(\\s*(?:[,;\\r\\n]|$))', 'gi');
                    if (regExecParam.test(sql)) {
                        sql = sql.replace(regExecParam, `$1${formattedVal}$3`);
                        continue;
                    }

                    // 4. Bare parameter replacement in queries
                    const regBare = new RegExp('[@:]' + cleanKey + '(?![a-zA-Z0-9_])', 'g');
                    sql = sql.replace(regBare, formattedVal);
                }
            }
            return `-- Пользовательский скрипт: ${objName}\n${sql}`;
        }
        return `-- Пользовательский скрипт: ${objName}`;
    }

    const schema = selectedSchema || 'dbo';
    let sql = '';
    
    if (dbType === 'sqlite' || !dbType) {
        const paramAssignments = [];
        for (const [k, v] of Object.entries(params)) {
            const formattedVal = v === null ? 'NULL' : (typeof v === 'number' ? v : `'${v}'`);
            paramAssignments.push(`${k} = ${formattedVal}`);
        }
        if (objType === 'procedure') {
            sql = `-- SQLite Routine Call (Demo)\nEXEC ${objName} ${paramAssignments.join(', ')};`;
        } else {
            sql = `-- SQLite Routine Call (Demo)\nSELECT ${objName}(${Object.values(params).map(v => v === null ? 'NULL' : (typeof v === 'number' ? v : `'${v}'`)).join(', ')});`;
        }
    } else if (dbType === 'mssql') {
        const full_name = `[${schema}].[${objName}]`;
        const paramAssignments = [];
        for (const [k, v] of Object.entries(params)) {
            const formattedVal = v === null ? 'NULL' : (typeof v === 'number' ? v : `'${v}'`);
            paramAssignments.push(`${k} = ${formattedVal}`);
        }
        if (objType === 'procedure') {
            sql = `-- MS SQL Server Procedure Call\nEXEC ${full_name} ${paramAssignments.join(', ')};`;
        } else {
            sql = `-- MS SQL Server Function Call\nSELECT ${full_name}(${Object.values(params).map(v => v === null ? 'NULL' : (typeof v === 'number' ? v : `'${v}'`)).join(', ')});`;
        }
    } else if (dbType === 'postgresql') {
        const full_name = `"${schema}"."${objName}"`;
        const vals = Object.values(params).map(v => v === null ? 'NULL' : (typeof v === 'number' ? v : `'${v}'`)).join(', ');
        if (objType === 'procedure') {
            sql = `-- PostgreSQL Procedure Call\nCALL ${full_name}(${vals});`;
        } else {
            sql = `-- PostgreSQL Function Call\nSELECT * FROM ${full_name}(${vals});`;
        }
    }
    return sql;
}

function callObjectInSqlEditor(name, type) {
    if (type === 'custom_script') {
        const script = customScripts.find(s => s.name === name);
        if (script) {
            if (window.openCustomScriptInTab) {
                window.openCustomScriptInTab(script);
            } else if (window.openObjectDdlInTab) {
                window.openObjectDdlInTab(name, type, script.sql_content);
            } else if (window.ideEditor) {
                window.ideEditor.setValue(script.sql_content);
            }
            const btnWorkspaceIde = document.getElementById('btn-workspace-ide');
            if (btnWorkspaceIde) btnWorkspaceIde.click();
            return;
        }
    }

    let dbType = 'sqlite';
    if (activeConnectionString) {
        if (activeConnectionString.includes('mssql')) dbType = 'mssql';
        else if (activeConnectionString.includes('postgresql') || activeConnectionString.includes('postgres')) dbType = 'postgresql';
    }
    const schema = selectedSchema || 'dbo';
    
    if (type === 'procedure' || type === 'function') {
        // Fetch parameters and generate call script
        fetch('/api/object-parameters', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                connection_string: activeConnectionString,
                database_name: selectedDatabase,
                schema_name: selectedSchema,
                object_name: name,
                object_type: type
            })
        }).then(res => res.json()).then(data => {
            const params = {};
            if (data.success && data.parameters) {
                data.parameters.forEach(p => {
                    params[p.name] = null;
                });
            }
            const sql = generateCallScript(name, type, params, dbType);
            const tabName = `вызов_${name}`;
            if (window.openObjectDdlInTab) {
                window.openObjectDdlInTab(tabName, type, sql);
            } else if (window.ideEditor) {
                window.ideEditor.setValue(sql);
            }
            const btnWorkspaceIde = document.getElementById('btn-workspace-ide');
            if (btnWorkspaceIde) btnWorkspaceIde.click();
        }).catch(err => {
            const sql = generateCallScript(name, type, {}, dbType);
            const tabName = `вызов_${name}`;
            if (window.openObjectDdlInTab) {
                window.openObjectDdlInTab(tabName, type, sql);
            } else if (window.ideEditor) {
                window.ideEditor.setValue(sql);
            }
            const btnWorkspaceIde = document.getElementById('btn-workspace-ide');
            if (btnWorkspaceIde) btnWorkspaceIde.click();
        });
    } else if (type === 'view' || type === 'table') {
        let sql = '';
        if (dbType === 'sqlite') {
            sql = `SELECT * FROM ${name} LIMIT 100;`;
        } else if (dbType === 'mssql') {
            sql = `SELECT TOP 100 * FROM [${schema}].[${name}];`;
        } else if (dbType === 'postgresql') {
            sql = `SELECT * FROM "${schema}"."${name}" LIMIT 100;`;
        }
        const tabName = `выборка_${name}`;
        if (window.openObjectDdlInTab) {
            window.openObjectDdlInTab(tabName, type, sql);
        } else if (window.ideEditor) {
            window.ideEditor.setValue(sql);
        }
        const btnWorkspaceIde = document.getElementById('btn-workspace-ide');
        if (btnWorkspaceIde) btnWorkspaceIde.click();
    }
}

// ─── ЛОГ ДЕЙСТВИЙ (ИСТОРИЯ) ───
const btnAppHistory = document.getElementById('btn-app-history');
const appHistoryModal = document.getElementById('app-history-modal');
const appHistoryClose = document.getElementById('app-history-close');
const appHistoryCloseFooter = document.getElementById('app-history-close-footer');
const btnAppHistoryRefresh = document.getElementById('btn-app-history-refresh');
const appHistoryDbPath = document.getElementById('app-history-db-path');
const btnSelectHistoryDb = document.getElementById('btn-select-history-db');

const tabHistActions = document.getElementById('tab-hist-actions');
const tabHistSql = document.getElementById('tab-hist-sql');
const tabHistConn = document.getElementById('tab-hist-conn');

const tableHistActions = document.getElementById('table-hist-actions');
const tableHistSql = document.getElementById('table-hist-sql');
const tableHistConn = document.getElementById('table-hist-conn');

const bodyHistActions = document.getElementById('body-hist-actions');
const bodyHistSql = document.getElementById('body-hist-sql');
const bodyHistConn = document.getElementById('body-hist-conn');

if (btnAppHistory) {
    btnAppHistory.addEventListener('click', openAppHistoryModal);
}
if (appHistoryClose) {
    appHistoryClose.addEventListener('click', () => appHistoryModal.classList.add('hidden'));
}
if (appHistoryCloseFooter) {
    appHistoryCloseFooter.addEventListener('click', () => appHistoryModal.classList.add('hidden'));
}
if (btnAppHistoryRefresh) {
    btnAppHistoryRefresh.addEventListener('click', loadAppHistoryLogs);
}

if (tabHistActions && tabHistSql && tabHistConn) {
    tabHistActions.addEventListener('click', () => {
        switchHistTab(tabHistActions, tableHistActions);
    });
    tabHistSql.addEventListener('click', () => {
        switchHistTab(tabHistSql, tableHistSql);
    });
    tabHistConn.addEventListener('click', () => {
        switchHistTab(tabHistConn, tableHistConn);
    });
}

function switchHistTab(activeTab, activeTable) {
    [tabHistActions, tabHistSql, tabHistConn].forEach(t => t.classList.remove('active'));
    [tableHistActions, tableHistSql, tableHistConn].forEach(tbl => tbl.classList.add('hidden'));
    activeTab.classList.add('active');
    activeTable.classList.remove('hidden');
}

async function openAppHistoryModal() {
    if (!appHistoryModal) return;
    appHistoryModal.classList.remove('hidden');
    
    // Получаем путь к БД
    try {
        const res = await fetch('/api/history/settings');
        const data = await res.json();
        if (data.active_path) {
            appHistoryDbPath.value = data.active_path;
        }
    } catch(err) {
        console.error(err);
    }
    
    loadAppHistoryLogs();
}

async function loadAppHistoryLogs() {
    if (!bodyHistActions || !bodyHistSql || !bodyHistConn) return;
    
    bodyHistActions.innerHTML = '<tr><td colspan="4" style="text-align:center; padding:20px;">Загрузка...</td></tr>';
    bodyHistSql.innerHTML = '<tr><td colspan="6" style="text-align:center; padding:20px;">Загрузка...</td></tr>';
    bodyHistConn.innerHTML = '<tr><td colspan="5" style="text-align:center; padding:20px;">Загрузка...</td></tr>';
    
    try {
        const res = await fetch('/api/history/logs');
        const data = await res.json();
        if (data.success) {
            // Заполняем действия
            bodyHistActions.innerHTML = data.actions.length ? data.actions.map(a => `
                <tr>
                    <td style="padding: 8px; border-bottom: 1px solid var(--border-color); color: var(--text-muted);">${a.id}</td>
                    <td style="padding: 8px; border-bottom: 1px solid var(--border-color);">${a.timestamp}</td>
                    <td style="padding: 8px; border-bottom: 1px solid var(--border-color); font-weight: 600; color: var(--accent-indigo);">${a.action_type}</td>
                    <td style="padding: 8px; border-bottom: 1px solid var(--border-color); white-space: pre-wrap;">${a.details}</td>
                </tr>
            `).join('') : '<tr><td colspan="4" style="text-align:center; padding:20px; color:var(--text-muted);">Лог действий пуст</td></tr>';
            
            // Заполняем SQL
            bodyHistSql.innerHTML = data.sql_history.length ? data.sql_history.map(s => {
                const statusColor = s.status === 'success' ? '#10b981' : '#ef4444';
                const detailText = s.status === 'success' 
                    ? `Затронуто строк: ${s.rows_affected}` 
                    : `<span style="color:#ef4444">${s.error_message || ''}</span>`;
                return `
                    <tr>
                        <td style="padding: 8px; border-bottom: 1px solid var(--border-color); color: var(--text-muted);">${s.id}</td>
                        <td style="padding: 8px; border-bottom: 1px solid var(--border-color);">${s.timestamp}</td>
                        <td style="padding: 8px; border-bottom: 1px solid var(--border-color); max-width: 150px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="${s.connection_string}">${s.connection_string}</td>
                        <td style="padding: 8px; border-bottom: 1px solid var(--border-color); font-family: monospace; white-space: pre-wrap; font-size:11px; max-width: 300px; max-height: 80px; overflow-y: auto;">${s.query_sql}</td>
                        <td style="padding: 8px; border-bottom: 1px solid var(--border-color); font-weight: 600; color: ${statusColor};">${s.status}</td>
                        <td style="padding: 8px; border-bottom: 1px solid var(--border-color); font-size:11px;">${detailText}</td>
                    </tr>
                `;
            }).join('') : '<tr><td colspan="6" style="text-align:center; padding:20px; color:var(--text-muted);">История SQL запросов пуста</td></tr>';
            
            // Заполняем подключения
            bodyHistConn.innerHTML = data.connections.length ? data.connections.map(c => {
                const statusColor = c.status === 'success' ? '#10b981' : '#ef4444';
                return `
                    <tr>
                        <td style="padding: 8px; border-bottom: 1px solid var(--border-color); color: var(--text-muted);">${c.id}</td>
                        <td style="padding: 8px; border-bottom: 1px solid var(--border-color);">${c.timestamp}</td>
                        <td style="padding: 8px; border-bottom: 1px solid var(--border-color); font-weight: 600;">${c.db_type}</td>
                        <td style="padding: 8px; border-bottom: 1px solid var(--border-color); font-weight: 600; color: ${statusColor};">${c.status}</td>
                        <td style="padding: 8px; border-bottom: 1px solid var(--border-color); white-space: pre-wrap;">${c.connection_string}</td>
                    </tr>
                `;
            }).join('') : '<tr><td colspan="5" style="text-align:center; padding:20px; color:var(--text-muted);">Лог подключений пуст</td></tr>';
        } else {
            alert('Не удалось загрузить историю действий: ' + data.detail);
        }
    } catch(err) {
        console.error(err);
        alert('Ошибка запроса истории: ' + err.message);
    }
}

// ─── ФУНКЦИЯ ЗАПИСЬ ДАННЫХ (ИМПОРТ ИЗ EXCEL) ───
let parsedTablesData = {};
const writeDataModal = document.getElementById('write-data-modal');
const writeDataClose = document.getElementById('write-data-close');
const writeDataTabs = document.getElementById('write-data-tabs');
const writeDataTabContents = document.getElementById('write-data-tab-contents');
const btnWriteDataValidate = document.getElementById('btn-write-data-validate');
const btnWriteDataGenSql = document.getElementById('btn-write-data-gen-sql');
const btnWriteDataToIde = document.getElementById('btn-write-data-to-ide');
const btnWriteDataExecute = document.getElementById('btn-write-data-execute');
const writeDataSqlPreview = document.getElementById('write-data-sql-preview');
const writeDataSqlPreviewContainer = document.getElementById('write-data-sql-preview-container');

if (writeDataClose) {
    writeDataClose.addEventListener('click', () => {
        writeDataModal.classList.add('hidden');
        // Сбросить полноэкранный режим при закрытии
        const container = writeDataModal.querySelector('.modal-container');
        if (container) container.classList.remove('maximized');
        writeDataModal.classList.remove('maximized-overlay');
        const maxBtn = document.getElementById('write-data-max');
        if (maxBtn) {
            maxBtn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect></svg>`;
            maxBtn.title = "Развернуть на весь экран";
        }
    });
}

const writeDataMax = document.getElementById('write-data-max');
if (writeDataMax) {
    writeDataMax.addEventListener('click', () => {
        const container = writeDataModal.querySelector('.modal-container');
        if (container) {
            const isMaximized = container.classList.toggle('maximized');
            writeDataModal.classList.toggle('maximized-overlay', isMaximized);
            if (isMaximized) {
                writeDataMax.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3"/></svg>`;
                writeDataMax.title = "Восстановить размер";
            } else {
                writeDataMax.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect></svg>`;
                writeDataMax.title = "Развернуть на весь экран";
            }
            if (window.writeSqlEditor) {
                setTimeout(() => window.writeSqlEditor.refresh(), 50);
            }
        }
    });
}

const btnCloseValidationSummary = document.getElementById('btn-close-validation-summary');
if (btnCloseValidationSummary) {
    btnCloseValidationSummary.addEventListener('click', () => {
        document.getElementById('write-data-validation-summary').classList.add('hidden');
    });
}

const btnWritePreviewToIde = document.getElementById('btn-write-preview-to-ide');
if (btnWritePreviewToIde) {
    btnWritePreviewToIde.addEventListener('click', () => {
        const sql = window.writeSqlEditor ? window.writeSqlEditor.getValue() : '';
        if (sql) {
            // Переключиться на вкладку IDE
            const tabIde = document.getElementById('btn-workspace-ide');
            if (tabIde) tabIde.click();
            
            if (window.ideEditor) {
                window.ideEditor.setValue(sql);
                setTimeout(() => {
                    window.ideEditor.refresh();
                }, 50);
            }
            
            writeDataModal.classList.add('hidden');
            alert('Скрипт перенесен в редактор SQL IDE!');
        }
    });
}

const btnWritePreviewClose = document.getElementById('btn-write-preview-close');
if (btnWritePreviewClose) {
    btnWritePreviewClose.addEventListener('click', () => {
        writeDataSqlPreviewContainer.classList.add('hidden');
    });
}

let tableDelimiters = {};

function getDelimiterForTable(tblName) {
    const select = document.querySelector(`.write-delimiter-select[data-write-tab="${tblName}"]`);
    if (!select) return '\t';
    const val = select.value;
    if (val === 'tab') return '\t';
    if (val === 'semicolon') return ';';
    if (val === 'comma') return ',';
    if (val === 'pipe') return '|';
    if (val === 'custom') {
        const input = document.querySelector(`.write-custom-delimiter-input[data-write-tab="${tblName}"]`);
        return (input && input.value) ? input.value : '\t';
    }
    return '\t';
}

function changeDelimiterInTextarea(tblName, oldDelim, newDelim) {
    const textarea = document.getElementById(`write-excel-input-${tblName}`);
    if (!textarea) return;
    const val = textarea.value;
    if (!val) return;
    const lines = val.split('\n');
    const newLines = lines.map(line => line.split(oldDelim).join(newDelim));
    textarea.value = newLines.join('\n');
}

// Рекурсивно собирает зависимости родительских таблиц (по PK/FK)
function getDependencyChain(tblName, chain = []) {
    if (chain.includes(tblName)) return chain;
    chain.push(tblName);
    
    // Ищем внешние ключи, где tblName ссылается на кого-то
    const parents = relationships
        .filter(r => r.from_table === tblName)
        .map(r => r.to_table);
        
    parents.forEach(p => {
        getDependencyChain(p, chain);
    });
    return chain;
}

// Вспомогательная функция для получения первых 10 строк таблицы
async function fetchFirst10Rows(tableName) {
    const isMssql = activeDbType === 'mssql';
    const escapedTable = isMssql ? `[${tableName}]` : `"${tableName}"`;
    const query = isMssql 
        ? `SELECT TOP 10 * FROM ${escapedTable}` 
        : `SELECT * FROM ${escapedTable} LIMIT 10`;
        
    try {
        const response = await fetch('/api/query-data', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                connection_string: activeConnectionString,
                database_name: selectedDatabase,
                schema_name: selectedSchema,
                query_sql: query
            })
        });
        const data = await response.json();
        if (response.ok && data.success) {
            return {
                columns: data.columns || [],
                rows: data.rows || []
            };
        }
    } catch (e) {
        console.error('Error fetching template rows for ' + tableName, e);
    }
    return null;
}

window.openWriteDataDialog = async function(tableName) {
    if (!writeDataModal) return;
    
    parsedTablesData = {};
    tableDelimiters = {}; // Сброс разделителей таблиц
    
    if (writeDataSqlPreviewContainer) writeDataSqlPreviewContainer.classList.add('hidden');
    if (btnWriteDataToIde) btnWriteDataToIde.classList.add('hidden');
    if (btnWriteDataExecute) btnWriteDataExecute.classList.add('hidden');
    
    const summaryContainer = document.getElementById('write-data-validation-summary');
    if (summaryContainer) summaryContainer.classList.add('hidden');
    
    // Инициализация/Очистка редактора CodeMirror для предпросмотра SQL
    if (!window.writeSqlEditor && window.CodeMirror) {
        const host = document.getElementById('write-data-sql-preview-host');
        if (host) {
            window.writeSqlEditor = CodeMirror(host, {
                value: '',
                mode: 'text/x-sql',
                theme: 'default',
                lineNumbers: true,
                readOnly: true,
                lineWrapping: true
            });
        }
    }
    if (window.writeSqlEditor) {
        window.writeSqlEditor.setValue('');
        setTimeout(() => window.writeSqlEditor.refresh(), 100);
    }
    
    // 1. Строим список таблиц: Текущая, Исходящие связи, Входящие связи
    let tabsList = [];
    
    // Текущая
    tabsList.push({
        name: tableName,
        group: 'current',
        relationInfo: '',
        badgeBg: 'rgba(56, 189, 248, 0.15)',
        badgeColor: '#38bdf8',
        typeLabel: 'Основная'
    });
    
    // Исходящие связи (Родительские таблицы)
    const outgoingRels = relationships.filter(r => r.from_table === tableName);
    outgoingRels.forEach(r => {
        if (!tabsList.some(t => t.name === r.to_table)) {
            const relationInfo = `Fk: ${r.from_columns.join(', ')} → Pk: ${r.to_columns.join(', ')}`;
            tabsList.push({
                name: r.to_table,
                group: 'outgoing',
                relationInfo: relationInfo,
                badgeBg: 'rgba(168, 85, 247, 0.15)',
                badgeColor: '#a855f7',
                typeLabel: 'Родитель'
            });
        }
    });
    
    // Входящие связи (Дочерние таблицы)
    const incomingRels = relationships.filter(r => r.to_table === tableName);
    incomingRels.forEach(r => {
        if (!tabsList.some(t => t.name === r.from_table)) {
            const relationInfo = `Pk: ${r.to_columns.join(', ')} ← Fk: ${r.from_columns.join(', ')}`;
            tabsList.push({
                name: r.from_table,
                group: 'incoming',
                relationInfo: relationInfo,
                badgeBg: 'rgba(234, 179, 8, 0.15)',
                badgeColor: '#eab308',
                typeLabel: 'Дочерняя'
            });
        }
    });
    window.writeTabsList = tabsList;
    
    // 2. Генерируем HTML для вкладок в левой части
    let tabsHtml = '';
    const groups = ['current', 'outgoing', 'incoming'];
    const groupTitles = {
        'current': 'Текущая таблица',
        'outgoing': 'Исходящие связи (Родители)',
        'incoming': 'Входящие связи (Дочерние)'
    };
    
    groups.forEach(g => {
        const groupTabs = tabsList.filter(t => t.group === g);
        if (groupTabs.length === 0) return;
        
        tabsHtml += `
            <div style="font-size: 10px; font-weight: bold; color: var(--text-muted); text-transform: uppercase; margin-top: 10px; margin-bottom: 4px;">${groupTitles[g]}</div>
        `;
        
        groupTabs.forEach(t => {
            const isActive = (t.name === tableName);
            tabsHtml += `
                <button class="write-tab-item tab-btn ${isActive ? 'active' : ''}" data-write-tab="${t.name}" style="display: flex; flex-direction: column; gap: 4px; width: 100%; text-align: left; background: ${isActive ? 'rgba(99, 102, 241, 0.15)' : 'rgba(255,255,255,0.02)'}; border: 1px solid ${isActive ? 'var(--accent-indigo)' : 'var(--border-color)'}; border-radius: 6px; padding: 8px 12px; color: ${isActive ? '#fff' : 'var(--text-primary)'}; cursor: pointer; transition: all 0.2s; margin-bottom: 4px;" onmouseover="if(!this.classList.contains('active')) this.style.background='rgba(255,255,255,0.06)'" onmouseout="if(!this.classList.contains('active')) this.style.background='rgba(255,255,255,0.02)'">
                    <div style="display: flex; justify-content: space-between; align-items: center; width: 100%; gap: 6px;">
                        <span style="font-weight: 600; font-size: 11px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${t.name}">${t.name}</span>
                        <span style="font-size: 8px; padding: 1px 5px; border-radius: 10px; background: ${t.badgeBg}; color: ${t.badgeColor}; font-weight: 600; flex-shrink:0;">${t.typeLabel}</span>
                    </div>
                    ${t.relationInfo ? `<div style="font-size: 9px; color: var(--text-muted); word-break: break-all; font-family:var(--font-mono);">${t.relationInfo}</div>` : ''}
                </button>
            `;
        });
    });
    writeDataTabs.innerHTML = tabsHtml;
    
    // 3. Генерируем контент вкладок (правая часть)
    writeDataTabContents.innerHTML = tabsList.map((t, idx) => {
        const tbl = t.name;
        const tblMeta = tables.find(tb => tb.name === tbl);
        if (!tblMeta) return '';
        
        const isMain = (tbl === tableName);
        
        // ФК связи для заголовка вкладки
        const fks = relationships.filter(r => r.from_table === tbl);
        const fkInfoHtml = fks.length ? `
            <div style="font-size:11px; background:rgba(255,255,255,0.03); border:1px solid var(--border-color); border-radius:4px; padding:6px; color:var(--warning); display:flex; flex-direction:column; gap:2px; flex-shrink: 0;">
                <strong>Связи (Внешние ключи):</strong>
                ${fks.map(r => `• Поле <code>${r.from_columns.join(', ')}</code> ссылается на родительскую таблицу <code>${r.to_table} (${r.to_columns.join(', ')})</code>`).join('<br>')}
            </div>
        ` : '';
        
        return `
            <div class="write-tab-pane ${isMain ? '' : 'hidden'}" id="write-pane-${tbl}" style="display: flex; flex-direction: column; gap: 10px; flex-grow: 1; min-height: 0; height: 100%; overflow: hidden;">
                <div style="font-size: 12px; color: var(--text-muted); line-height: 1.4; display:flex; justify-content:space-between; align-items:center; flex-shrink: 0;">
                    <span>Вставьте данные из Excel или используйте сгенерированный шаблон ниже:</span>
                    <span class="badge badge-tbl">Таблица: ${tbl}</span>
                </div>
                
                ${fkInfoHtml}
                
                <!-- Delimiter selector -->
                <div style="display: flex; align-items: center; gap: 12px; flex-shrink: 0; background: rgba(255,255,255,0.02); border: 1px solid var(--border-color); border-radius: 6px; padding: 6px 12px;">
                    <span style="font-size: 11px; font-weight: 600; color: var(--text-secondary);">Разделитель колонок:</span>
                    <select class="form-select select-compact write-delimiter-select" data-write-tab="${tbl}" style="width: 160px; background:#0c0f17; border-color:var(--border-color); color:#fff; padding: 3px 6px; font-size:11px; border-radius:4px;">
                        <option value="tab" selected>Табуляция (Excel)</option>
                        <option value="semicolon">Точка с запятой (;)</option>
                        <option value="comma">Запятая (,)</option>
                        <option value="pipe">Вертикальная черта (|)</option>
                        <option value="custom">Другой (вручную)...</option>
                    </select>
                    <input type="text" class="form-control select-compact write-custom-delimiter-input hidden" data-write-tab="${tbl}" style="width: 45px; text-align: center; background:#0c0f17; border: 1px solid var(--border-color); color:#fff; padding: 3px 6px; font-size:11px; border-radius:4px;" maxLength="1" placeholder="?" />
                </div>
                
                <div class="input-group" style="display: flex; flex-direction: column; gap: 4px; flex-shrink: 0;">
                    <label for="write-excel-input-${tbl}" style="font-size:11px; color:var(--text-secondary); font-weight:600;">Данные (Шаблон с первыми 10 строками будет загружен):</label>
                    <textarea id="write-excel-input-${tbl}" rows="4" class="form-control" style="background:#090c15; border: 1px solid var(--border-color); color:#fff; font-family: monospace; font-size:11px; width:100%; border-radius:4px; padding:8px; box-sizing:border-box; resize:vertical;" placeholder="Ожидание загрузки шаблона..."></textarea>
                </div>
                
                <!-- Mapping Panel -->
                <div id="write-mapping-container-${tbl}" class="hidden" style="display: flex; flex-direction: column; gap: 8px; flex-shrink: 0; background:rgba(18,22,33,0.3); border:1px solid var(--border-color); border-radius:6px; padding:10px; max-height: 160px; overflow-y: auto;">
                    <span style="font-size: 10px; font-weight: bold; color: var(--accent-indigo); text-transform: uppercase;">Сопоставление колонок</span>
                    <div id="write-mapping-list-${tbl}" style="display: flex; flex-direction: column; gap: 6px;"></div>
                </div>
                
                <!-- Grid Preview -->
                <div id="write-preview-container-${tbl}" class="hidden" style="flex-grow: 1; overflow-y: auto; border: 1px solid var(--border-color); border-radius: 6px; background: rgba(9,12,21,0.5); min-height: 120px;">
                    <table class="grid-table" id="write-preview-table-${tbl}" style="width: 100%; border-collapse: collapse;">
                        <thead id="write-preview-thead-${tbl}" style="position: sticky; top:0; background:#0c0f17; z-index:5;"></thead>
                        <tbody id="write-preview-tbody-${tbl}"></tbody>
                    </table>
                </div>
            </div>
        `;
    }).join('');
    
    // Навешиваем листенеры на переключение вкладок
    const tabBtns = writeDataTabs.querySelectorAll('.write-tab-item');
    tabBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            tabBtns.forEach(b => {
                b.classList.remove('active');
                b.style.background = 'rgba(255,255,255,0.02)';
                b.style.borderColor = 'var(--border-color)';
                b.style.color = 'var(--text-primary)';
            });
            btn.classList.add('active');
            btn.style.background = 'rgba(99, 102, 241, 0.15)';
            btn.style.borderColor = 'var(--accent-indigo)';
            btn.style.color = '#fff';
            
            const targetTbl = btn.dataset.writeTab;
            writeDataTabContents.querySelectorAll('.write-tab-pane').forEach(p => p.classList.add('hidden'));
            const activePane = document.getElementById(`write-pane-${targetTbl}`);
            if (activePane) activePane.classList.remove('hidden');
        });
    });
    
    // Навешиваем обработчики вставки на текстовые области и селекторы разделителей каждой вкладки
    tabsList.forEach(t => {
        const tbl = t.name;
        const textarea = document.getElementById(`write-excel-input-${tbl}`);
        if (textarea) {
            textarea.addEventListener('input', () => handleExcelInput(tbl));
        }
        
        const delimSelect = document.querySelector(`.write-delimiter-select[data-write-tab="${tbl}"]`);
        const delimInput = document.querySelector(`.write-custom-delimiter-input[data-write-tab="${tbl}"]`);
        
        tableDelimiters[tbl] = '\t'; // По умолчанию табуляция
        
        if (delimSelect && delimInput) {
            delimSelect.addEventListener('change', (e) => {
                const val = e.target.value;
                if (val === 'custom') {
                    delimInput.classList.remove('hidden');
                } else {
                    delimInput.classList.add('hidden');
                }
                
                const oldDelim = tableDelimiters[tbl] || '\t';
                const newDelim = getDelimiterForTable(tbl);
                tableDelimiters[tbl] = newDelim;
                
                changeDelimiterInTextarea(tbl, oldDelim, newDelim);
                handleExcelInput(tbl);
            });
            
            delimInput.addEventListener('input', (e) => {
                const oldDelim = tableDelimiters[tbl] || '\t';
                const newDelim = e.target.value || '\t';
                tableDelimiters[tbl] = newDelim;
                
                changeDelimiterInTextarea(tbl, oldDelim, newDelim);
                handleExcelInput(tbl);
            });
        }
    });
    
    // Показываем окно
    writeDataModal.classList.remove('hidden');
    
    // 4. Для каждой таблицы в списке асинхронно запрашиваем первые 10 строк
    // и заполняем textarea шаблоном, форматированным по правилам валидации
    for (const t of tabsList) {
        const tbl = t.name;
        const tblMeta = tables.find(tb => tb.name === tbl);
        if (!tblMeta) continue;
        
        // Показываем индикатор загрузки в textarea
        const textarea = document.getElementById(`write-excel-input-${tbl}`);
        if (textarea) {
            textarea.placeholder = "Загрузка шаблона данных...";
        }
        
        // Запускаем асинхронную загрузку (не блокируя интерфейс)
        (async (tblName, meta) => {
            const dataResult = await fetchFirst10Rows(tblName);
            
            // Строим TSV
            const headers = meta.columns.map(c => c.name).join('\t');
            let tsv = headers;
            
            if (dataResult && dataResult.rows && dataResult.rows.length > 0) {
                const rowsTsv = dataResult.rows.map(row => 
                    meta.columns.map(c => {
                        const val = row[c.name];
                        if (val === null || val === undefined) {
                            return '';
                        }
                        
                        // Определяем тип колонки для соответствия правилам валидации
                        const dbType = c.type.toLowerCase();
                        const isBool = dbType.includes('bool') || dbType.includes('bit');
                        if (isBool) {
                            if (val === 1 || val === true || String(val).toLowerCase() === 'true' || String(val).toLowerCase() === '1') {
                                                return 'true';
                            }
                            return 'false';
                        }
                        
                        if (dbType.includes('date') || dbType.includes('time')) {
                            try {
                                const d = new Date(val);
                                if (!isNaN(d.getTime())) {
                                    const yyyy = d.getFullYear();
                                    const mm = String(d.getMonth() + 1).padStart(2, '0');
                                    const dd = String(d.getDate()).padStart(2, '0');
                                    const hh = String(d.getHours()).padStart(2, '0');
                                    const min = String(d.getMinutes()).padStart(2, '0');
                                    const ss = String(d.getSeconds()).padStart(2, '0');
                                    return `${yyyy}-${mm}-${dd} ${hh}:${min}:${ss}`;
                                }
                            } catch (e) {}
                        }
                        
                        return String(val);
                    }).join('\t')
                ).join('\n');
                tsv += '\n' + rowsTsv;
            }
            
            // Если выбран другой разделитель до завершения загрузки, переформатируем
            const currentDelim = getDelimiterForTable(tblName);
            if (currentDelim !== '\t') {
                tsv = tsv.split('\t').join(currentDelim);
            }
            
            const ta = document.getElementById(`write-excel-input-${tblName}`);
            if (ta) {
                ta.value = tsv;
                // Триггерим разбор и сопоставление
                handleExcelInput(tblName);
            }
        })(tbl, tblMeta);
    }
};

function handleExcelInput(tblName) {
    const textarea = document.getElementById(`write-excel-input-${tblName}`);
    const text = textarea.value.trim();
    
    const mappingContainer = document.getElementById(`write-mapping-container-${tblName}`);
    const previewContainer = document.getElementById(`write-preview-container-${tblName}`);
    
    if (!text) {
        mappingContainer.classList.add('hidden');
        previewContainer.classList.add('hidden');
        delete parsedTablesData[tblName];
        return;
    }
    
    const delimiter = getDelimiterForTable(tblName);
    const lines = text.split('\n');
    const excelRows = lines.map(line => line.split(delimiter).map(cell => cell.trim()));
    if (excelRows.length === 0 || excelRows[0].length === 0) return;
    
    const headers = excelRows[0];
    const dataRows = excelRows.slice(1);
    
    const tblMeta = tables.find(t => t.name === tblName);
    if (!tblMeta) return;
    
    // Инициализируем структуру данных
    parsedTablesData[tblName] = {
        columns: tblMeta.columns,
        rows: dataRows,
        excelHeaders: headers,
        mappedColumns: {},
        columnTypes: {}
    };
    
    // Генерируем маппинг
    const mappingList = document.getElementById(`write-mapping-list-${tblName}`);
    mappingList.innerHTML = '';
    
    headers.forEach((h, idx) => {
        // Пытаемся сопоставить имя автоматически
        let matchedDbCol = '';
        const normalizedExcel = h.toLowerCase().replace(/[^a-z0-9_]/g, '');
        
        tblMeta.columns.forEach(c => {
            const normalizedDb = c.name.toLowerCase().replace(/[^a-z0-9_]/g, '');
            if (normalizedExcel === normalizedDb || c.name.toLowerCase().includes(normalizedExcel) || normalizedExcel.includes(c.name.toLowerCase())) {
                matchedDbCol = c.name;
            }
        });
        
        // Если не нашли автосопоставление, но индекс совпадает с индексом колонки в БД, берем её
        if (!matchedDbCol && tblMeta.columns[idx]) {
            matchedDbCol = tblMeta.columns[idx].name;
        }
        
        parsedTablesData[tblName].mappedColumns[idx] = matchedDbCol;
        
        // Определяем тип данных по умолчанию из БД
        let defaultType = 'Text';
        if (matchedDbCol) {
            const dbCol = tblMeta.columns.find(c => c.name === matchedDbCol);
            if (dbCol) {
                const dbType = dbCol.type.toLowerCase();
                if (dbType.includes('int')) defaultType = 'Integer';
                else if (dbType.includes('float') || dbType.includes('double') || dbType.includes('real') || dbType.includes('num') || dbType.includes('dec')) defaultType = 'Float';
                else if (dbType.includes('date') || dbType.includes('time')) defaultType = 'DateTime';
                else if (dbType.includes('bool') || dbType.includes('bit')) defaultType = 'Boolean';
            }
        }
        parsedTablesData[tblName].columnTypes[idx] = defaultType;
        
        // Создаем HTML
        const item = document.createElement('div');
        item.style.display = 'flex';
        item.style.flexDirection = 'row';
        item.style.alignItems = 'center';
        item.style.justifyContent = 'space-between';
        item.style.gap = '12px';
        item.style.padding = '4px 8px';
        item.style.background = 'rgba(255, 255, 255, 0.01)';
        item.style.borderRadius = '4px';
        item.style.borderBottom = '1px solid rgba(255,255,255,0.03)';
        
        const dbColsOptions = tblMeta.columns.map(c => {
            const rel = relationships.find(r => r.from_table === tblName && r.from_columns.includes(c.name));
            const relText = rel ? ` → ${rel.to_table}(${rel.to_columns.join(', ')})` : '';
            return `
                <option value="${c.name}" ${c.name === matchedDbCol ? 'selected' : ''}>${c.name} (${c.type})${relText}</option>
            `;
        }).join('');
        
        item.innerHTML = `
            <div class="mapping-label" style="font-size:11px; font-weight:600; color:var(--text-secondary); max-width:240px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; flex-grow: 1;">Колонка ${idx+1}: "${h}"</div>
            <div style="display:flex; gap:6px; flex-shrink: 0; align-items: center;">
                <select class="form-select select-compact write-db-col-select" data-excel-idx="${idx}" style="width: 220px; background:#0c0f17; border-color:var(--border-color); color:#fff; padding: 2px 4px; font-size:11px; border-radius:4px;">
                    <option value="">-- Пропустить --</option>
                    ${dbColsOptions}
                </select>
                <select class="form-select select-compact write-type-select" data-excel-idx="${idx}" style="width:90px; background:#0c0f17; border-color:var(--border-color); color:#fff; padding: 2px 4px; font-size:11px; border-radius:4px;">
                    <option value="Text" ${defaultType === 'Text' ? 'selected' : ''}>Текст</option>
                    <option value="Integer" ${defaultType === 'Integer' ? 'selected' : ''}>Целое</option>
                    <option value="Float" ${defaultType === 'Float' ? 'selected' : ''}>Дробь</option>
                    <option value="DateTime" ${defaultType === 'DateTime' ? 'selected' : ''}>Дата</option>
                    <option value="Boolean" ${defaultType === 'Boolean' ? 'selected' : ''}>Булево</option>
                </select>
            </div>
        `;
        
        mappingList.appendChild(item);
        
        // Навешиваем динамический клик на лейбл, если колонка связана с другой таблицей
        const mappingLabel = item.querySelector('.mapping-label');
        const dbColSelect = item.querySelector('.write-db-col-select');
        
        const updateLabelRelationship = () => {
            const selectedCol = dbColSelect.value;
            const r = relationships.find(rel => rel.from_table === tblName && rel.from_columns.includes(selectedCol));
            if (r) {
                mappingLabel.style.cursor = 'pointer';
                mappingLabel.style.textDecoration = 'underline';
                mappingLabel.style.color = 'var(--accent-indigo)';
                mappingLabel.title = `Внешний ключ -> Таблица ${r.to_table}. Кликните для перехода.`;
                
                // Пересоздаем элемент, чтобы сбросить старый листенер
                const newLabel = mappingLabel.cloneNode(true);
                mappingLabel.parentNode.replaceChild(newLabel, mappingLabel);
                newLabel.addEventListener('click', () => {
                    const tabBtn = writeDataTabs.querySelector(`[data-write-tab="${r.to_table}"]`);
                    if (tabBtn) {
                        tabBtn.style.animation = 'none';
                        tabBtn.offsetHeight; // trigger reflow
                        tabBtn.style.animation = 'flash-sidebar-highlight 2s ease-out';
                    }
                });
            } else {
                mappingLabel.style.cursor = '';
                mappingLabel.style.textDecoration = '';
                mappingLabel.style.color = '';
                mappingLabel.title = '';
                const newLabel = mappingLabel.cloneNode(true);
                mappingLabel.parentNode.replaceChild(newLabel, mappingLabel);
            }
        };
        
        dbColSelect.addEventListener('change', updateLabelRelationship);
        updateLabelRelationship();
    });
    
    // Листенеры изменения маппинга
    mappingList.querySelectorAll('.write-db-col-select').forEach(select => {
        select.addEventListener('change', (e) => {
            const excelIdx = parseInt(e.target.dataset.excelIdx);
            parsedTablesData[tblName].mappedColumns[excelIdx] = e.target.value;
            
            // Обновляем тип по умолчанию
            const dbColName = e.target.value;
            if (dbColName) {
                const dbCol = tblMeta.columns.find(c => c.name === dbColName);
                if (dbCol) {
                    const dbType = dbCol.type.toLowerCase();
                    let newType = 'Text';
                    if (dbType.includes('int')) newType = 'Integer';
                    else if (dbType.includes('float') || dbType.includes('double') || dbType.includes('real') || dbType.includes('num') || dbType.includes('dec')) newType = 'Float';
                    else if (dbType.includes('date') || dbType.includes('time')) newType = 'DateTime';
                    else if (dbType.includes('bool') || dbType.includes('bit')) newType = 'Boolean';
                    
                    const typeSelect = mappingList.querySelector(`.write-type-select[data-excel-idx="${excelIdx}"]`);
                    if (typeSelect) {
                        typeSelect.value = newType;
                        parsedTablesData[tblName].columnTypes[excelIdx] = newType;
                    }
                }
            }
            
            renderWritePreviewTable(tblName);
        });
    });
    
    mappingList.querySelectorAll('.write-type-select').forEach(select => {
        select.addEventListener('change', (e) => {
            const excelIdx = parseInt(e.target.dataset.excelIdx);
            parsedTablesData[tblName].columnTypes[excelIdx] = e.target.value;
            renderWritePreviewTable(tblName);
        });
    });
    
    mappingContainer.classList.remove('hidden');
    previewContainer.classList.remove('hidden');
    
    renderWritePreviewTable(tblName);
}

function renderWritePreviewTable(tblName) {
    const data = parsedTablesData[tblName];
    if (!data) return;
    
    const thead = document.getElementById(`write-preview-thead-${tblName}`);
    const tbody = document.getElementById(`write-preview-tbody-${tblName}`);
    if (!thead || !tbody) return;
    
    // Рисуем заголовок
    const activeCols = [];
    data.excelHeaders.forEach((h, idx) => {
        const dbCol = data.mappedColumns[idx];
        if (dbCol) {
            activeCols.push({ excelIdx: idx, dbName: dbCol, type: data.columnTypes[idx] });
        }
    });
    
    if (activeCols.length === 0) {
        thead.innerHTML = '<tr><th style="padding:8px; color:var(--danger);">Нет сопоставленных колонок. Сопоставьте колонки выше.</th></tr>';
        tbody.innerHTML = '';
        return;
    }
    
    thead.innerHTML = `
        <tr>
            <th style="width:40px; padding:6px; text-align:left; border-bottom:1px solid var(--border-color); color:var(--text-muted);">#</th>
            ${activeCols.map(c => {
                const rel = relationships.find(r => r.from_table === tblName && r.from_columns.includes(c.dbName));
                const style = rel ? 'cursor: pointer; text-decoration: underline; color: var(--accent-indigo);' : '';
                const title = rel ? `Внешний ключ -> Таблица ${rel.to_table}. Кликните для перехода.` : '';
                return `
                    <th class="preview-th" data-col-name="${c.dbName}" style="padding:6px; text-align:left; border-bottom:1px solid var(--border-color); ${style}" title="${title}">
                        ${c.dbName}
                        <span style="font-size:9px; color:var(--text-muted); font-weight:normal; margin-left:6px;">(${c.type})</span>
                    </th>
                `;
            }).join('')}
        </tr>
    `;
    
    // Навешиваем клик на заголовки превью
    thead.querySelectorAll('.preview-th').forEach(th => {
        th.addEventListener('click', () => {
            const colName = th.dataset.colName;
            const rel = relationships.find(r => r.from_table === tblName && r.from_columns.includes(colName));
            if (rel) {
                const targetTbl = rel.to_table;
                const tabBtn = writeDataTabs.querySelector(`[data-write-tab="${targetTbl}"]`);
                if (tabBtn) {
                    tabBtn.style.animation = 'none';
                    tabBtn.offsetHeight; // trigger reflow
                    tabBtn.style.animation = 'flash-sidebar-highlight 2s ease-out';
                }
            }
        });
    });
    
    // Рисуем строки
    tbody.innerHTML = data.rows.map((row, rowIdx) => {
        const cellsHtml = activeCols.map(c => {
            const val = row[c.excelIdx] || '';
            const validation = validateCell(val, c.type);
            const bgStyle = validation.isValid ? '' : 'background: rgba(239, 68, 68, 0.15); border: 1px solid var(--danger);';
            return `
                <td data-row-idx="${rowIdx}" data-col-idx="${c.excelIdx}" style="padding:6px; border-bottom:1px solid var(--border-color); ${bgStyle}" title="${validation.error || ''}">${val}</td>
            `;
        }).join('');
        
        return `
            <tr>
                <td style="padding:6px; border-bottom:1px solid var(--border-color); color:var(--text-muted); font-size:10px;">${rowIdx + 1}</td>
                ${cellsHtml}
            </tr>
        `;
    }).join('');
}

function validateCell(val, type) {
    if (val === '' || val === null || val === undefined) {
        return { isValid: true };
    }
    
    if (type === 'Integer') {
        const num = parseInt(val);
        if (isNaN(num) || !/^-?\d+$/.test(val)) return { isValid: false, error: 'Должно быть целым числом' };
    } else if (type === 'Float') {
        const num = parseFloat(val.replace(',', '.'));
        if (isNaN(num)) return { isValid: false, error: 'Должно быть числом' };
    } else if (type === 'DateTime') {
        const timestamp = Date.parse(val);
        if (isNaN(timestamp)) return { isValid: false, error: 'Неверный формат даты' };
    } else if (type === 'Boolean') {
        const low = val.toLowerCase();
        if (!['true', 'false', '1', '0', 'да', 'нет', 't', 'f', 'y', 'n'].includes(low)) {
            return { isValid: false, error: 'Должно быть булевым (1/0, true/false)' };
        }
    }
    
    return { isValid: true };
}

window.goToValidationError = function(tblName, rowIdx, colIdx) {
    // 1. Переключаемся на нужную вкладку
    const tabBtn = writeDataTabs.querySelector(`[data-write-tab="${tblName}"]`);
    if (tabBtn) {
        tabBtn.click();
    }
    
    // 2. Ищем ячейку в таблице предпросмотра
    setTimeout(() => {
        const tbody = document.getElementById(`write-preview-tbody-${tblName}`);
        if (tbody) {
            const cell = tbody.querySelector(`td[data-row-idx="${rowIdx}"][data-col-idx="${colIdx}"]`);
            if (cell) {
                // Плавная прокрутка
                cell.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
                
                // Добавляем эффект мигающей подсветки
                cell.style.animation = 'none';
                cell.offsetHeight; // Триггер перерисовки
                cell.style.animation = 'flash-highlight 2s ease-out';
            }
        }
    }, 120);
};

if (btnWriteDataValidate) {
    btnWriteDataValidate.addEventListener('click', () => {
        let validationErrors = [];
        const tablesWithData = Object.keys(parsedTablesData);
        
        if (tablesWithData.length === 0) {
            alert('Нет вставленных данных для валидации.');
            return;
        }
        
        tablesWithData.forEach(tblName => {
            const data = parsedTablesData[tblName];
            const activeCols = [];
            data.excelHeaders.forEach((h, idx) => {
                const dbCol = data.mappedColumns[idx];
                if (dbCol) activeCols.push({ excelIdx: idx, dbName: dbCol, type: data.columnTypes[idx] });
            });
            
            data.rows.forEach((row, rowIdx) => {
                activeCols.forEach(c => {
                    const val = row[c.excelIdx];
                    const res = validateCell(val, c.type);
                    if (!res.isValid) {
                        validationErrors.push({
                            tblName: tblName,
                            rowIdx: rowIdx,
                            colIdx: c.excelIdx,
                            colName: c.dbName,
                            error: res.error,
                            val: val
                        });
                    }
                });
            });
        });
        
        const summaryContainer = document.getElementById('write-data-validation-summary');
        const listDiv = document.getElementById('write-data-validation-list');
        
        if (validationErrors.length > 0) {
            listDiv.innerHTML = validationErrors.map(err => `
                <div style="display: flex; justify-content: space-between; align-items: center; padding: 6px 10px; border-radius: 4px; background: rgba(239, 68, 68, 0.04); border-left: 4px solid var(--danger); gap: 10px;">
                    <span style="color: var(--text-primary); line-height: 1.4;">
                        Таблица <strong>${err.tblName}</strong>, строка ${err.rowIdx + 1}, колонка <code>${err.colName}</code>: 
                        <span style="color: var(--danger); font-weight:600;">${err.error}</span> (значение: <code>${err.val || '(пусто)'}</code>)
                    </span>
                    <button class="btn btn-secondary btn-compact" style="padding: 2px 8px; font-size: 10px; height: 22px; cursor: pointer; flex-shrink: 0;" onclick="goToValidationError('${err.tblName}', ${err.rowIdx}, ${err.colIdx})">Перейти</button>
                </div>
            `).join('');
            summaryContainer.classList.remove('hidden');
            alert(`Валидация не пройдена! Найдено ошибок: ${validationErrors.length}. Полный список ошибок отображен внизу панели.`);
        } else {
            listDiv.innerHTML = '';
            summaryContainer.classList.add('hidden');
            alert('Валидация успешно пройдена! Все типы данных соответствуют сопоставленным колонкам.');
        }
    });
}

if (btnWriteDataGenSql) {
    btnWriteDataGenSql.addEventListener('click', () => {
        const tablesWithData = Object.keys(parsedTablesData);
        if (tablesWithData.length === 0) {
            alert('Вставьте данные хотя бы в одну таблицу перед генерацией SQL.');
            return;
        }
        
        const genCurrent = document.getElementById('chk-gen-current')?.checked !== false;
        const genOutgoing = document.getElementById('chk-gen-outgoing')?.checked !== false;
        const genIncoming = document.getElementById('chk-gen-incoming')?.checked !== false;
        
        if (!genCurrent && !genOutgoing && !genIncoming) {
            alert('Выберите хотя бы один тип таблиц (текущая, родительские, дочерние) для генерации SQL.');
            return;
        }
        
        let fullSql = '';
        
        const tabBtns = writeDataTabs.querySelectorAll('.tab-btn');
        tabBtns.forEach(btn => {
            const tblName = btn.dataset.writeTab;
            const data = parsedTablesData[tblName];
            if (!data) return;
            
            // Фильтруем по группам
            const tabObj = window.writeTabsList ? window.writeTabsList.find(t => t.name === tblName) : null;
            if (tabObj) {
                if (tabObj.group === 'current' && !genCurrent) return;
                if (tabObj.group === 'outgoing' && !genOutgoing) return;
                if (tabObj.group === 'incoming' && !genIncoming) return;
            }
            
            const activeCols = [];
            data.excelHeaders.forEach((h, idx) => {
                const dbCol = data.mappedColumns[idx];
                if (dbCol) activeCols.push({ excelIdx: idx, dbName: dbCol, type: data.columnTypes[idx] });
            });
            
            if (activeCols.length === 0 || data.rows.length === 0) return;
            
            fullSql += `-- Запись в таблицу: ${tblName}\n`;
            
            // Перечисление колонок сверху, каждая с новой строки
            const colNamesList = activeCols.map(c => `    ${c.dbName}`).join(',\n');
            fullSql += `INSERT INTO ${tblName} (\n${colNamesList}\n)\nVALUES\n`;
            
            // Данные: каждая строка на отдельной строке
            const rowsSql = data.rows.map(row => {
                const values = activeCols.map(c => {
                    const val = row[c.excelIdx];
                    if (val === '' || val === null || val === undefined) {
                        return 'NULL';
                    }
                    
                    if (c.type === 'Integer') {
                        return val;
                    } else if (c.type === 'Float') {
                        return val.replace(',', '.');
                    } else if (c.type === 'Boolean') {
                        const low = val.toLowerCase();
                        if (['true', '1', 'да', 't', 'y'].includes(low)) return '1';
                        return '0';
                    } else {
                        return `'${val.replace(/'/g, "''")}'`;
                    }
                }).join(', ');
                
                return `(${values})`;
            }).join(',\n');
            
            fullSql += rowsSql + ';\n\n';
        });
        
        if (!fullSql) {
            alert('С учетом выбранных фильтров включения нет данных для генерации.');
            return;
        }
        
        if (window.writeSqlEditor) {
            window.writeSqlEditor.setValue(fullSql);
            setTimeout(() => window.writeSqlEditor.refresh(), 100);
        } else {
            writeDataSqlPreview.value = fullSql;
        }
        
        writeDataSqlPreviewContainer.classList.remove('hidden');
        if (btnWriteDataToIde) btnWriteDataToIde.classList.remove('hidden');
        if (btnWriteDataExecute) btnWriteDataExecute.classList.remove('hidden');
    });
}

if (btnWriteDataToIde) {
    btnWriteDataToIde.addEventListener('click', () => {
        const sql = window.writeSqlEditor ? window.writeSqlEditor.getValue() : writeDataSqlPreview.value;
        if (!sql) return;
        
        if (window.ideEditor) {
            window.ideEditor.setValue(sql);
        }
        
        const btnWorkspaceIde = document.getElementById('btn-workspace-ide');
        if (btnWorkspaceIde) btnWorkspaceIde.click();
        
        writeDataModal.classList.add('hidden');
        alert('Скрипт перенесен в редактор SQL IDE!');
    });
}

if (btnWriteDataExecute) {
    btnWriteDataExecute.addEventListener('click', async () => {
        const sql = window.writeSqlEditor ? window.writeSqlEditor.getValue() : writeDataSqlPreview.value;
        if (!sql) return;
        
        btnWriteDataExecute.disabled = true;
        btnWriteDataExecute.textContent = 'Запись...';
        
        try {
            const response = await fetch('/api/ide-execute', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    connection_string: activeConnectionString,
                    database_name: selectedDatabase,
                    schema_name: selectedSchema,
                    query_sql: sql
                })
            });
            
            const data = await response.json();
            if (response.ok && data.success) {
                alert('Данные успешно записаны в базу данных!');
                writeDataModal.classList.add('hidden');
                
                await scanScope();
            } else {
                alert('Ошибка записи данных:\n' + (data.detail || 'Не удалось выполнить скрипт.'));
            }
        } catch (err) {
            alert('Ошибка отправки запроса:\n' + err.message);
        } finally {
            btnWriteDataExecute.disabled = false;
            btnWriteDataExecute.textContent = 'Записать в БД';
        }
    });
}

let currentScanEventSource = null;

async function triggerFileScan() {
    const terminal = document.getElementById('fs-terminal');
    if (!terminal) return;
    
    if (!activeConnectionString) {
        terminal.innerHTML = 'Ошибка: Подключитесь к базе данных перед началом сканирования.\n';
        return;
    }
    
    // Close existing EventSource if active
    if (currentScanEventSource) {
        currentScanEventSource.close();
    }
    
    terminal.innerHTML = 'Подключение к потоку сканирования...\n';
    
    // Start SSE listener
    currentScanEventSource = new EventSource('/api/files/scan-progress');
    currentScanEventSource.onmessage = function(event) {
        if (event.data === 'ping') return;
        
        terminal.innerHTML += event.data + '\n';
        terminal.scrollTop = terminal.scrollHeight; // Auto-scroll
        
        if (event.data === 'Завершено!' || event.data.startsWith('Ошибка')) {
            currentScanEventSource.close();
            currentScanEventSource = null;
            
            // Re-fetch schema/modules and redraw graph
            if (event.data === 'Завершено!') {
                scanScope();
            }
        }
    };
    currentScanEventSource.onerror = function() {
        terminal.innerHTML += 'Ошибка соединения с сервером.\n';
        if (currentScanEventSource) {
            currentScanEventSource.close();
            currentScanEventSource = null;
        }
    };
    
    // Trigger scanning
    try {
        const res = await fetch('/api/files/scan-now', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                connection_string: activeConnectionString,
                database_name: selectedDatabase || 'default',
                schema_name: selectedSchema || ''
            })
        });
        const data = await res.json();
        if (!data.success) {
            terminal.innerHTML += 'Ошибка инициализации: ' + (data.detail || 'Неизвестная ошибка') + '\n';
            if (currentScanEventSource) {
                currentScanEventSource.close();
                currentScanEventSource = null;
            }
        }
    } catch(err) {
        terminal.innerHTML += 'Ошибка отправки запроса: ' + err.message + '\n';
        if (currentScanEventSource) {
            currentScanEventSource.close();
            currentScanEventSource = null;
        }
    }
}

async function openExplorerPath(path) {
    if (!path) return;
    try {
        const res = await fetch('/api/files/open-explorer', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ file_path: path })
        });
        const data = await res.json();
        if (!data.success) {
            alert('Ошибка открытия проводника: ' + (data.detail || 'Неизвестная ошибка'));
        }
    } catch(err) {
        alert('Ошибка при вызове проводника: ' + err.message);
    }
}
window.openExplorerPath = openExplorerPath;

// ────────────────────────────────────────────────────────────────────────────
// ERD (Entity Relationship Diagram) Logic
// ────────────────────────────────────────────────────────────────────────────
let erdZoom = 1;
let erdPanX = 150;
let erdPanY = 100;
let erdViewMode = 'detailed'; // 'detailed' or 'compact'
let erdCardPositions = {}; // Store { nodeId: { x, y } }
let erdSelectedCardId = null;
let erdFilterTablesChecked = true;
let erdFilterViewsChecked = true;
let erdDepth = 1;

function initERDDevelopments() {
    const erdDepthRange = document.getElementById('erd-depth-range');
    const erdDepthLabel = document.getElementById('erd-depth-label');
    const erdFilterTables = document.getElementById('erd-filter-tables');
    const erdFilterViews = document.getElementById('erd-filter-views');
    const erdFocusSelect = document.getElementById('erd-focus-select');

    const btnDetailed = document.getElementById('btn-erd-view-detailed');
    const btnCompact = document.getElementById('btn-erd-view-compact');

    const btnZoomIn = document.getElementById('btn-erd-zoom-in');
    const btnZoomOut = document.getElementById('btn-erd-zoom-out');
    const btnZoomReset = document.getElementById('btn-erd-zoom-reset');
    const btnZoomFit = document.getElementById('btn-erd-zoom-fit');

    // Toolbar Listeners
    if (erdDepthRange) {
        erdDepthRange.addEventListener('input', (e) => {
            erdDepth = parseInt(e.target.value);
            if (erdDepthLabel) erdDepthLabel.textContent = erdDepth;
            renderERD();
        });
    }

    if (erdFilterTables) {
        erdFilterTables.addEventListener('change', (e) => {
            erdFilterTablesChecked = e.target.checked;
            renderERD();
        });
    }

    if (erdFilterViews) {
        erdFilterViews.addEventListener('change', (e) => {
            erdFilterViewsChecked = e.target.checked;
            renderERD();
        });
    }

    if (btnDetailed && btnCompact) {
        btnDetailed.addEventListener('click', () => {
            btnDetailed.classList.add('active');
            btnCompact.classList.remove('active');
            erdViewMode = 'detailed';
            renderERD();
        });
        btnCompact.addEventListener('click', () => {
            btnCompact.classList.add('active');
            btnDetailed.classList.remove('active');
            erdViewMode = 'compact';
            renderERD();
        });
    }

    if (erdFocusSelect) {
        erdFocusSelect.addEventListener('change', (e) => {
            const val = e.target.value;
            if (val) {
                const parts = val.split(':');
                selectAndFocusObject(parts[1], parts[0]);
                renderERD();
            }
        });
    }

    // Zoom buttons
    if (btnZoomIn) btnZoomIn.addEventListener('click', () => { erdZoom = Math.min(3, erdZoom * 1.15); applyErdTransform(); });
    if (btnZoomOut) btnZoomOut.addEventListener('click', () => { erdZoom = Math.max(0.15, erdZoom / 1.15); applyErdTransform(); });
    if (btnZoomReset) btnZoomReset.addEventListener('click', () => { erdZoom = 1; erdPanX = 150; erdPanY = 100; applyErdTransform(); });
    if (btnZoomFit) btnZoomFit.addEventListener('click', fitErdToViewport);

    // Zoom/Pan mouse interaction
    initErdCanvasInteraction();
}

function populateErdFocusSelect() {
    try {
        const erdFocusSelect = document.getElementById('erd-focus-select');
        if (!erdFocusSelect) return;
        
        // Save current selection
        const prevVal = erdFocusSelect.value;
        
        erdFocusSelect.innerHTML = '<option value="">-- Выберите --</option>';
        
        // Add tables
        (tables || []).forEach(t => {
            if (!t || !t.name) return;
            if ((views || []).includes(t.name)) return;
            const opt = document.createElement('option');
            opt.value = `table:${t.name}`;
            opt.textContent = `Таблица: ${t.name.split('.').pop()}`;
            erdFocusSelect.appendChild(opt);
        });
        
        // Add views
        (views || []).forEach(v => {
            if (!v) return;
            const opt = document.createElement('option');
            opt.value = `view:${v}`;
            opt.textContent = `Вью: ${v.split('.').pop()}`;
            erdFocusSelect.appendChild(opt);
        });
        
        // Restore selection if valid
        if (prevVal) {
            erdFocusSelect.value = prevVal;
        } else if (selectedObjectName && selectedObjectType) {
            erdFocusSelect.value = `${selectedObjectType}:${selectedObjectName}`;
        }
    } catch (err) {
        console.error("ERD Focus Select Error:", err);
        alert("ERD Focus Select Error: " + err.message + "\nStack: " + err.stack);
    }
}

function initErdResizeObserver() {
    const container = document.getElementById('erd-canvas-container');
    if (!container) return;

    const observer = new ResizeObserver((entries) => {
        for (let entry of entries) {
            const { width, height } = entry.contentRect;
            if (width > 0 && height > 0) {
                logRemote(`ResizeObserver: #erd-canvas-container got non-zero size ${width}x${height}. Triggering fitErdToViewport.`);
                fitErdToViewport();
            }
        }
    });

    observer.observe(container);
}

function initErdCanvasInteraction() {
    const container = document.getElementById('erd-canvas-container');
    const board = document.getElementById('erd-board');
    if (!container || !board) return;

    let isPanning = false;
    let startX = 0, startY = 0;

    container.addEventListener('mousedown', (e) => {
        // Drag only if clicking container itself or overlays, not inside cards
        if (e.target.closest('.erd-card') || e.target.closest('button') || e.target.closest('select')) return;
        isPanning = true;
        container.style.cursor = 'grabbing';
        startX = e.clientX - erdPanX;
        startY = e.clientY - erdPanY;
    });

    window.addEventListener('mousemove', (e) => {
        if (!isPanning) return;
        erdPanX = e.clientX - startX;
        erdPanY = e.clientY - startY;
        applyErdTransform();
    });

    window.addEventListener('mouseup', () => {
        if (isPanning) {
            isPanning = false;
            container.style.cursor = 'grab';
        }
    });

    container.addEventListener('wheel', (e) => {
        e.preventDefault();
        const rect = container.getBoundingClientRect();
        const mouseX = e.clientX - rect.left;
        const mouseY = e.clientY - rect.top;

        // Coordinates before zoom change
        const boardX = (mouseX - erdPanX) / erdZoom;
        const boardY = (mouseY - erdPanY) / erdZoom;

        // Apply zoom
        const zoomFactor = e.deltaY < 0 ? 1.1 : 0.9;
        erdZoom = Math.max(0.15, Math.min(3, erdZoom * zoomFactor));

        // Adjust Pan to keep mouse point focused
        erdPanX = mouseX - boardX * erdZoom;
        erdPanY = mouseY - boardY * erdZoom;

        applyErdTransform();
    });

    initErdResizeObserver();
}

function applyErdTransform() {
    const board = document.getElementById('erd-board');
    if (board) {
        if (isNaN(erdPanX) || !isFinite(erdPanX)) erdPanX = 150;
        if (isNaN(erdPanY) || !isFinite(erdPanY)) erdPanY = 100;
        if (isNaN(erdZoom) || !isFinite(erdZoom)) erdZoom = 1;
        board.style.transform = `translate(${erdPanX}px, ${erdPanY}px) scale(${erdZoom})`;
    }
}

function renderERD() {
    try {
        logRemote(`renderERD called. selectedObjectName=${selectedObjectName}, selectedObjectType=${selectedObjectType}, tables.length=${tables.length}, allNodesMap.size=${allNodesMap.size}`);
        
        const board = document.getElementById('erd-board');
        if (!board) {
            logRemote("ERD RENDER ERROR: #erd-board is missing from DOM!", "ERROR");
            return;
        }

        if (tables.length === 0) {
            logRemote("ERD warning: tables.length is 0. Showing error message on canvas.", "WARNING");
            board.innerHTML = `<div style="position:absolute; left: 150px; top: 100px; color:#f87171; background:#111420; padding: 20px; border:1px solid #f87171; border-radius:8px;"><strong>ERD Ошибка:</strong> Нет данных о таблицах (tables.length = 0). Возможно, сканирование не вернуло таблицы.</div>`;
            return;
        }

        // Remove all existing erd-cards (keep only svg overlay)
        const cards = board.querySelectorAll('.erd-card');
        logRemote(`Clearing existing ${cards.length} ERD cards.`);
        cards.forEach(c => c.remove());

        const svg = document.getElementById('erd-svg-overlay');
        // Clear svg lines
        const paths = svg.querySelectorAll('path');
        logRemote(`Clearing existing ${paths.length} SVG paths.`);
        paths.forEach(p => p.remove());

        // 1. Determine the set of visible tables/views based on selectedObject & depth
        const visibleObjectIds = new Set();
        const startNodeId = selectedObjectName && selectedObjectType ? getPrefixedId(selectedObjectName, selectedObjectType) : null;
        logRemote(`Determined startNodeId: ${startNodeId}`);

        if (startNodeId && (selectedObjectType === 'table' || selectedObjectType === 'view')) {
            logRemote(`Starting BFS from startNodeId=${startNodeId} with depth=${erdDepth}`);
            // Run BFS on adjacencyList but only traverse and filter tables/views
            const queue = [{ id: startNodeId, d: 0 }];
            const visited = new Set();
            visited.add(startNodeId);

            while (queue.length > 0) {
                const current = queue.shift();
                const parts = current.id.split(':');
                const type = parts[0];
                
                if (type === 'table' || type === 'view') {
                    const isTable = (type === 'table');
                    if ((isTable && erdFilterTablesChecked) || (!isTable && erdFilterViewsChecked)) {
                        visibleObjectIds.add(current.id);
                    }
                }

                if (current.d < erdDepth) {
                    const neighbors = adjacencyList[current.id] || [];
                    neighbors.forEach(neighborId => {
                        if (!visited.has(neighborId)) {
                            visited.add(neighborId);
                            const nParts = neighborId.split(':');
                            const nType = nParts[0];
                            if (nType === 'table' || nType === 'view') {
                                queue.push({ id: neighborId, d: current.d + 1 });
                            }
                        }
                    });
                }
            }
            logRemote(`BFS completed. Found ${visibleObjectIds.size} visible tables/views.`);
        } else {
            logRemote("No valid start table/view selected or selected object is other type. Showing default tables.");
            // If no selection, show all tables/views (limited to first 20 to avoid visual clutter)
            let count = 0;
            for (const [id, node] of allNodesMap) {
                if (node.type === 'table' && erdFilterTablesChecked && count < 15) {
                    visibleObjectIds.add(id);
                    count++;
                } else if (node.type === 'view' && erdFilterViewsChecked && count < 15) {
                    visibleObjectIds.add(id);
                    count++;
                }
            }
            logRemote(`Default selection loaded. Found ${visibleObjectIds.size} visible tables/views.`);
        }

        if (visibleObjectIds.size === 0) {
            logRemote("visibleObjectIds is empty! Showing empty state card.", "WARNING");
            // Show empty message
            const msg = document.createElement('div');
            msg.className = 'erd-card';
            msg.style.left = '150px';
            msg.style.top = '100px';
            msg.innerHTML = '<div style="padding: 20px; color:var(--text-muted); font-size: 13px; text-align: center;">Нет выбранного объекта или объектов для отображения.<br/>Выберите таблицу или представление в списке справа или задайте фокус.<br/>' + `(Всего загружено таблиц: ${tables.length})` + '</div>';
            board.appendChild(msg);
            erdPanX = 150;
            erdPanY = 100;
            erdZoom = 1;
            applyErdTransform();
            return;
        }

        // 2. Lay out the cards in layers (BFS layers)
        const layers = [];
        const nodeToLayer = {};

        if (startNodeId && visibleObjectIds.has(startNodeId)) {
            // Arrange hierarchically starting from startNodeId
            const queue = [{ id: startNodeId, layer: 0 }];
            const visited = new Set();
            visited.add(startNodeId);

            while (queue.length > 0) {
                const current = queue.shift();
                
                if (visibleObjectIds.has(current.id)) {
                    if (!layers[current.layer]) layers[current.layer] = [];
                    layers[current.layer].push(current.id);
                    nodeToLayer[current.id] = current.layer;
                }

                const neighbors = adjacencyList[current.id] || [];
                neighbors.forEach(neighborId => {
                    if (!visited.has(neighborId) && visibleObjectIds.has(neighborId)) {
                        visited.add(neighborId);
                        queue.push({ id: neighborId, layer: current.layer + 1 });
                    }
                });
            }
        } else {
            // Just flat layout (single column/grid)
            layers[0] = Array.from(visibleObjectIds);
            layers[0].forEach(id => { nodeToLayer[id] = 0; });
        }

        logRemote(`Assigned layers: total layers count = ${layers.length}`);
        layers.forEach((layer, idx) => {
            logRemote(`  Layer ${idx}: ${layer ? layer.length : 0} nodes`);
        });

        // 3. Render and position each card
        const cardWidth = 260;
        const cardGapX = 180;
        const cardGapY = 50;
        const startXOffset = 150;
        const startYOffset = 100;

        const tempPositions = {};
        
        layers.forEach((layerNodes, layerIndex) => {
            if (!layerNodes) return;
            const colX = startXOffset + layerIndex * (cardWidth + cardGapX);
            
            layerNodes.forEach((nodeId, idx) => {
                if (erdCardPositions[nodeId]) {
                    tempPositions[nodeId] = erdCardPositions[nodeId];
                } else {
                    const cardHeight = erdViewMode === 'detailed' ? 240 : 50;
                    const colY = startYOffset + idx * (cardHeight + cardGapY);
                    tempPositions[nodeId] = { x: colX, y: colY };
                }
                
                createErdCard(nodeId, tempPositions[nodeId].x, tempPositions[nodeId].y);
            });
        });

        erdCardPositions = tempPositions;
        logRemote(`Created cards for all visible objects. Total card positions cached: ${Object.keys(erdCardPositions).length}`);

        // 4. Draw relationships (wires) between cards
        cacheAllPortOffsets();
        cacheActiveConnections(visibleObjectIds);
        drawErdConnections();
        svgHighlightIncomingOutgoing(selectedObjectName, true);
        logRemote("Drew wires/connections between cards.");
        
        // Auto-fit to viewport so the new graph is perfectly centered
        logRemote("Scheduling fitErdToViewport.");
        setTimeout(fitErdToViewport, 50);
    } catch (err) {
        logRemote(`ERD Render Exception: ${err.message}`, "ERROR");
        console.error("ERD Render Error:", err);
        alert("ERD Render Error: " + err.message + "\nStack: " + err.stack);
    }
}

function createErdCard(nodeId, x, y) {
    const board = document.getElementById('erd-board');
    if (!board) return;

    const parts = nodeId.split(':');
    const type = parts[0];
    const originalName = allNodesMap.get(nodeId)?.originalName || parts.slice(1).join(':');
    const shortName = originalName.split('.').pop();

    const card = document.createElement('div');
    card.className = `erd-card ${erdSelectedCardId === nodeId ? 'active' : ''}`;
    card.id = `erd-card-${nodeId}`;
    card.style.left = `${x}px`;
    card.style.top = `${y}px`;
    card.dataset.nodeId = nodeId;

    // Apply custom height if saved
    if (erdCardPositions[nodeId] && erdCardPositions[nodeId].height) {
        card.style.maxHeight = 'none';
        card.style.height = `${erdCardPositions[nodeId].height}px`;
    }

    // Header
    const header = document.createElement('div');
    header.className = 'erd-card-header';
    
    const iconSvg = type === 'table' 
        ? `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="color: #38bdf8; margin-right: 6px; flex-shrink: 0; vertical-align: middle;"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><line x1="9" y1="3" x2="9" y2="21"></line><line x1="15" y1="3" x2="15" y2="21"></line><line x1="9" y1="9" x2="21" y2="9"></line><line x1="9" y1="15" x2="21" y2="15"></line></svg>`
        : `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="color: #06b6d4; margin-right: 6px; flex-shrink: 0; vertical-align: middle;"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>`;

    header.innerHTML = `
        <div style="display: flex; align-items: center; min-width: 0; pointer-events: none;">
            ${iconSvg}
            <span class="erd-card-title" title="${originalName}">${shortName}</span>
        </div>
        <span class="erd-card-badge ${type === 'table' ? 'erd-badge-table' : 'erd-badge-view'}">${type === 'table' ? 'табл' : 'предст'}</span>
    `;
    card.appendChild(header);

    // Columns (only if detailed view mode)
    if (erdViewMode === 'detailed') {
        const columnsContainer = document.createElement('div');
        columnsContainer.className = 'erd-columns-list';

        // Find table columns data
        const tableData = tables.find(t => t.name === originalName);
        if (tableData && tableData.columns) {
            tableData.columns.forEach(col => {
                const row = document.createElement('div');
                row.className = 'erd-column-row';
                row.id = `erd-col-${nodeId}-${col.name}`;

                // Primary Key check
                let keyIcon = '';
                if (col.primary_key) {
                    keyIcon = `<span class="erd-key-pk" title="Первичный ключ"><svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"></path></svg></span> `;
                }

                // Foreign Key check
                const isFk = (relationships || []).some(r => r && r.from_table === originalName && r.from_columns && r.from_columns.includes(col.name));
                if (isFk) {
                    keyIcon += `<span class="erd-key-fk" title="Внешний ключ"><svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path></svg></span> `;
                }

                const typeClass = getColTypeClass(col.type);

                row.innerHTML = `
                    <div class="erd-col-name-container" style="pointer-events: none;">
                        ${keyIcon}
                        <span class="erd-col-name" style="${col.primary_key ? 'font-weight:600; color:#fbbf24;' : ''}">${col.name}</span>
                    </div>
                    <span class="erd-col-type ${typeClass}">${col.type}</span>
                    <div class="erd-port erd-port-left"></div>
                    <div class="erd-port erd-port-right"></div>
                `;

                // Column Click Handler
                row.addEventListener('click', (e) => {
                    e.preventDefault();
                    e.stopPropagation();

                    // Remove previous column popovers and highlights
                    const pop = document.getElementById('erd-popover');
                    if (pop) pop.remove();

                    board.querySelectorAll('.erd-column-row').forEach(r => {
                        r.classList.remove('highlight-active', 'highlight-target');
                    });
                    const svg = document.getElementById('erd-svg-overlay');
                    if (svg) {
                        svg.querySelectorAll('path').forEach(p => {
                            p.classList.remove('highlight-active');
                        });
                    }

                    // Highlight clicked row
                    row.classList.add('highlight-active');

                    // Determine relations
                    let relationText = '';
                    let relatedTable = '';
                    let isPk = col.primary_key;
                    let isFkColumn = false;

                    const rel = (relationships || []).find(r => r && (
                        (r.from_table === originalName && r.from_columns && r.from_columns.includes(col.name)) ||
                        (r.to_table === originalName && r.to_columns && r.to_columns.includes(col.name))
                    ));

                    if (rel) {
                        isFkColumn = rel.from_table === originalName && rel.from_columns.includes(col.name);
                        relatedTable = isFkColumn ? rel.to_table : rel.from_table;
                        const relatedCol = isFkColumn ? (rel.to_columns ? rel.to_columns[0] : '') : (rel.from_columns ? rel.from_columns[0] : '');

                        relationText = isFkColumn 
                            ? `Внешний ключ (FK): Связан с <strong>${relatedTable}.${relatedCol}</strong>`
                            : `Первичный ключ (PK): На него ссылается <strong>${relatedTable}.${relatedCol}</strong>`;

                        if (svg) {
                            const path = svg.querySelector(`path[data-from-table="${rel.from_table}"][data-to-table="${rel.to_table}"]`);
                            if (path) {
                                path.classList.add('highlight-active');
                            }
                        }

                        const targetNodeId = 'table:' + normalizeObjectName(relatedTable);
                        const targetColRow = document.getElementById(`erd-col-${targetNodeId}-${relatedCol}`);
                        if (targetColRow) {
                            targetColRow.classList.add('highlight-target');
                        }
                    }

                    // Render popover
                    const popover = document.createElement('div');
                    popover.id = 'erd-popover';
                    popover.className = 'erd-column-popover';

                    let relationLink = '';
                    if (relatedTable) {
                        relationLink = `
                            <div style="margin-top: 6px; border-top: 1px solid rgba(255,255,255,0.08); padding-top: 6px;">
                                <a href="#" style="color: var(--accent-indigo-hover); text-decoration: underline;" onclick="
                                    event.preventDefault();
                                    event.stopPropagation();
                                    const p = document.getElementById('erd-popover');
                                    if(p) p.remove();
                                    selectAndFocusObject('${relatedTable}', 'table');
                                ">Перейти к ${relatedTable.split('.').pop()} &rarr;</a>
                            </div>
                        `;
                    }

                    popover.innerHTML = `
                        <div style="font-weight: 700; color: var(--accent-teal); border-bottom: 1px solid rgba(255,255,255,0.08); padding-bottom: 4px; margin-bottom: 4px; display: flex; justify-content: space-between; align-items: center;">
                            <span>${col.name}</span>
                            <span style="font-size: 9px; cursor: pointer; color: var(--text-muted);" onclick="this.parentElement.parentElement.remove();">&times;</span>
                        </div>
                        <div><strong>Тип:</strong> <span style="font-family: var(--font-mono); color: #fbbf24;">${col.type}</span></div>
                        <div><strong>Ограничение:</strong> ${col.nullable ? 'NULL' : 'NOT NULL'}</div>
                        <div><strong>Ключ:</strong> ${isPk ? 'PRIMARY KEY' : (isFkColumn ? 'FOREIGN KEY' : 'Нет')}</div>
                        ${relationText ? `<div style="margin-top: 4px; color: var(--text-secondary); font-size: 10px;">${relationText}</div>` : ''}
                        ${relationLink}
                    `;

                    const rect = row.getBoundingClientRect();
                    const boardRect = board.getBoundingClientRect();
                    
                    const left = (rect.right - boardRect.left) / erdZoom;
                    const top = (rect.top - boardRect.top) / erdZoom;

                    popover.style.left = `${left + 10}px`;
                    popover.style.top = `${top - 5}px`;

                    board.appendChild(popover);
                });

                columnsContainer.appendChild(row);
            });
        } else {
            // View or no columns available
            const row = document.createElement('div');
            row.className = 'erd-column-row';
            row.id = `erd-col-${nodeId}-view`;
            row.innerHTML = `
                <span class="erd-col-name" style="color:var(--text-muted); font-style:italic;">Поля недоступны</span>
                <div class="erd-port erd-port-left"></div>
                <div class="erd-port erd-port-right"></div>
            `;
            columnsContainer.appendChild(row);
        }
        card.appendChild(columnsContainer);
    } else {
        // Compact View Mode - just add ports to header
        const portL = document.createElement('div');
        portL.className = 'erd-port erd-port-left';
        portL.id = `erd-col-${nodeId}-header-left`;
        header.appendChild(portL);

        const portR = document.createElement('div');
        portR.className = 'erd-port erd-port-right';
        portR.id = `erd-col-${nodeId}-header-right`;
        header.appendChild(portR);
    }

    // Card select/focus listener
    card.addEventListener('click', (e) => {
        if (card.dataset.hasDragged === "true") {
            card.dataset.hasDragged = "false";
            return;
        }

        const board = document.getElementById('erd-board');
        
        // Remove previous selected card highlights
        svgHighlightIncomingOutgoing(selectedObjectName, false);

        const previousActive = board.querySelector('.erd-card.active');
        if (previousActive) previousActive.classList.remove('active');
        card.classList.add('active');
        
        const oldSelected = selectedObjectName;
        erdSelectedCardId = nodeId;
        selectAndFocusObject(originalName, type);
        
        // If center table has changed, re-render
        if (oldSelected !== originalName) {
            renderERD();
        } else {
            // Re-highlight if selection didn't change
            svgHighlightIncomingOutgoing(originalName, true);
        }
    });

    // Hover listeners to glow incoming and outgoing links
    card.addEventListener('mouseenter', () => {
        svgHighlightIncomingOutgoing(originalName, true);
    });

    card.addEventListener('mouseleave', () => {
        if (selectedObjectName !== originalName) {
            svgHighlightIncomingOutgoing(originalName, false);
        }
    });

    // Right click menu listener
    card.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        
        const board = document.getElementById('erd-board');
        const previousActive = board.querySelector('.erd-card.active');
        if (previousActive) previousActive.classList.remove('active');
        card.classList.add('active');
        erdSelectedCardId = nodeId;
        selectAndFocusObject(originalName, type);
        
        showContextMenu(e.clientX, e.clientY, originalName, type);
    });

    // Double click header -> show DDL code modal
    header.addEventListener('dblclick', (e) => {
        e.preventDefault();
        e.stopPropagation();
        showCodeModal(originalName, type);
    });

    // Card resizer if detailed mode
    if (erdViewMode === 'detailed') {
        const resizer = document.createElement('div');
        resizer.className = 'erd-card-resizer';
        card.appendChild(resizer);

        resizer.addEventListener('mousedown', (e) => {
            e.preventDefault();
            e.stopPropagation();

            const startY = e.clientY;
            const startHeight = card.offsetHeight;

            function doResizeCard(resizeEvent) {
                const dy = (resizeEvent.clientY - startY) / erdZoom;
                const newHeight = Math.max(80, startHeight + dy);
                card.style.maxHeight = 'none';
                card.style.height = `${newHeight}px`;

                if (!erdCardPositions[nodeId]) {
                    erdCardPositions[nodeId] = { x: x, y: y };
                }
                erdCardPositions[nodeId].height = newHeight;

                card.dataset.hasDragged = "true";

                requestDrawErdConnections();
            }

            function stopResizeCard() {
                window.removeEventListener('mousemove', doResizeCard);
                window.removeEventListener('mouseup', stopResizeCard);
            }

            window.addEventListener('mousemove', doResizeCard);
            window.addEventListener('mouseup', stopResizeCard);
        });
    }

    // Card Drag logic
    makeCardDraggable(card);

    board.appendChild(card);
}

function getColTypeClass(type) {
    if (!type) return 'erd-type-other';
    const lower = type.toLowerCase();
    if (lower.includes('int') || lower.includes('bigint') || lower.includes('decimal') || lower.includes('numeric') || lower.includes('number')) {
        return 'erd-type-int';
    }
    if (lower.includes('char') || lower.includes('text') || lower.includes('string')) {
        return 'erd-type-text';
    }
    if (lower.includes('date') || lower.includes('time')) {
        return 'erd-type-date';
    }
    if (lower.includes('float') || lower.includes('double') || lower.includes('real')) {
        return 'erd-type-float';
    }
    return 'erd-type-other';
}

function makeCardDraggable(card) {
    const header = card.querySelector('.erd-card-header');
    if (!header) return;

    let startX = 0, startY = 0;
    const nodeId = card.dataset.nodeId;

    header.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        
        startX = e.clientX;
        startY = e.clientY;

        const currentLeft = parseInt(card.style.left);
        const currentTop = parseInt(card.style.top);

        card.dataset.hasDragged = "false";

        function doDragCard(dragEvent) {
            const dx = (dragEvent.clientX - startX) / erdZoom;
            const dy = (dragEvent.clientY - startY) / erdZoom;

            if (Math.abs(dragEvent.clientX - startX) > 2 || Math.abs(dragEvent.clientY - startY) > 2) {
                card.dataset.hasDragged = "true";
            }

            const newX = currentLeft + dx;
            const newY = currentTop + dy;

            card.style.left = `${newX}px`;
            card.style.top = `${newY}px`;

            if (!erdCardPositions[nodeId]) {
                erdCardPositions[nodeId] = { x: newX, y: newY };
            } else {
                erdCardPositions[nodeId].x = newX;
                erdCardPositions[nodeId].y = newY;
            }
            
            requestDrawErdConnections();
        }

        function stopDragCard() {
            window.removeEventListener('mousemove', doDragCard);
            window.removeEventListener('mouseup', stopDragCard);
        }

        window.addEventListener('mousemove', doDragCard);
        window.addEventListener('mouseup', stopDragCard);
    });
}

let erdPortOffsets = {};
let erdActiveConnections = [];

function cacheAllPortOffsets() {
    erdPortOffsets = {};
    const board = document.getElementById('erd-board');
    if (!board) return;

    const cards = board.querySelectorAll('.erd-card');
    cards.forEach(card => {
        const cardId = card.dataset.nodeId;
        const cardRect = card.getBoundingClientRect();
        
        const ports = card.querySelectorAll('.erd-port');
        ports.forEach(port => {
            const portRect = port.getBoundingClientRect();
            let side = 'left';
            if (port.classList.contains('erd-port-right') || port.id.endsWith('-right')) {
                side = 'right';
            }
            
            let key = '';
            const row = port.closest('.erd-column-row');
            if (row) {
                const rowId = row.id;
                const colName = rowId.replace(`erd-col-${cardId}-`, '');
                key = `${cardId}:${colName.toLowerCase()}:${side}`;
            } else {
                key = `${cardId}:header:${side}`;
            }
            
            erdPortOffsets[key] = {
                dx: (portRect.left + portRect.width / 2 - cardRect.left) / erdZoom,
                dy: (portRect.top + portRect.height / 2 - cardRect.top) / erdZoom
            };
        });
    });
}

function cacheActiveConnections(visibleObjectIds) {
    erdActiveConnections = [];

    // 1a. Table relationships (Foreign Keys)
    (relationships || []).forEach(rel => {
        if (!rel) return;
        const fromId = 'table:' + normalizeObjectName(rel.from_table);
        const toId = 'table:' + normalizeObjectName(rel.to_table);

        if (visibleObjectIds.has(fromId) && visibleObjectIds.has(toId)) {
            const fromCol = (rel.from_columns && rel.from_columns.length > 0) ? rel.from_columns[0] : '';
            const toCol = (rel.to_columns && rel.to_columns.length > 0) ? rel.to_columns[0] : '';
            erdActiveConnections.push({
                type: 'relationship',
                id: `rel:${rel.name || 'FK'}:${fromId}:${fromCol}:${toId}:${toCol}`,
                fromId,
                fromCol,
                toId,
                toCol,
                title: `${rel.name || 'FK'}: ${rel.from_table}(${fromCol}) -> ${rel.to_table}(${toCol})`,
                fromTable: rel.from_table,
                toTable: rel.to_table
            });
        }
    });

    // 1b. Object dependencies
    (dependencies || []).forEach(dep => {
        if (!dep) return;
        const fromId = getPrefixedId(dep.from, dep.from_type);
        const toId = getPrefixedId(dep.to, dep.to_type);
        const isFkLine = (relationships || []).some(r => r && ('table:' + normalizeObjectName(r.from_table)) === fromId && ('table:' + normalizeObjectName(r.to_table)) === toId);

        if (visibleObjectIds.has(fromId) && visibleObjectIds.has(toId) && !isFkLine) {
            erdActiveConnections.push({
                type: 'dependency',
                id: `dep:${fromId}:${toId}`,
                fromId,
                fromCol: 'view',
                toId,
                toCol: 'view',
                title: `Вью/Объект '${dep.from}' зависит от '${dep.to}'`,
                fromTable: dep.from,
                toTable: dep.to
            });
        }
    });
}

let drawErdConnectionsRequested = false;
function requestDrawErdConnections() {
    if (drawErdConnectionsRequested) return;
    drawErdConnectionsRequested = true;
    requestAnimationFrame(() => {
        drawErdConnections();
        drawErdConnectionsRequested = false;
    });
}

function drawErdConnections() {
    const svg = document.getElementById('erd-svg-overlay');
    if (!svg) return;

    const board = document.getElementById('erd-board');
    const boardRect = board.getBoundingClientRect();

    const getPortCoordsCached = (cardId, colName, side) => {
        const cardPos = erdCardPositions[cardId];
        if (!cardPos) return null;

        let colKey = colName ? colName.toLowerCase() : '';
        let offset = erdPortOffsets[`${cardId}:${colKey}:${side}`];
        if (!offset && colKey) {
            offset = erdPortOffsets[`${cardId}:header:${side}`];
        }
        if (!offset) {
            offset = erdPortOffsets[`${cardId}:view:${side}`];
        }

        // On-the-fly cache correction for safety (so we never lag on cache misses!)
        if (!offset) {
            const elem = document.getElementById(colName ? `erd-col-${cardId}-${colName}` : `erd-card-${cardId}`) || document.getElementById(`erd-card-${cardId}`);
            if (elem) {
                const elemRect = elem.getBoundingClientRect();
                const cardElem = document.getElementById(`erd-card-${cardId}`);
                if (cardElem) {
                    const cardRect = cardElem.getBoundingClientRect();
                    const port = elem.querySelector(`.erd-port-${side}`);
                    let dx = 0, dy = 0;
                    if (!port) {
                        dx = (side === 'left' ? elemRect.left : elemRect.right) - cardRect.left;
                        dy = elemRect.top + elemRect.height / 2 - cardRect.top;
                    } else {
                        const portRect = port.getBoundingClientRect();
                        dx = portRect.left + portRect.width / 2 - cardRect.left;
                        dy = portRect.top + portRect.height / 2 - cardRect.top;
                    }
                    offset = { dx: dx / erdZoom, dy: dy / erdZoom };
                    erdPortOffsets[`${cardId}:${colKey}:${side}`] = offset;
                }
            }
        }

        if (offset) {
            return {
                x: cardPos.x + offset.dx,
                y: cardPos.y + offset.dy
            };
        }

        // Hard fallback
        const elem = document.getElementById(colName ? `erd-col-${cardId}-${colName}` : `erd-card-${cardId}`) || document.getElementById(`erd-card-${cardId}`);
        if (!elem) return null;
        const port = elem.querySelector(`.erd-port-${side}`);
        if (!port) {
            const rect = elem.getBoundingClientRect();
            const x = (side === 'left' ? rect.left : rect.right) - boardRect.left;
            const y = rect.top + rect.height / 2 - boardRect.top;
            return { x: x / erdZoom, y: y / erdZoom };
        }
        const rect = port.getBoundingClientRect();
        const x = rect.left + rect.width / 2 - boardRect.left;
        const y = rect.top + rect.height / 2 - boardRect.top;
        return { x: x / erdZoom, y: y / erdZoom };
    };

    // 2. Get existing path elements in SVG
    const existingPaths = Array.from(svg.querySelectorAll('path'));
    const pathsById = {};
    existingPaths.forEach(p => {
        if (p.id) pathsById[p.id] = p;
    });

    const updatedIds = new Set();

    // 3. Draw or update each active connection (from cache!)
    erdActiveConnections.forEach(conn => {
        const cardFrom = document.getElementById(`erd-card-${conn.fromId}`);
        const cardTo = document.getElementById(`erd-card-${conn.toId}`);
        if (!cardFrom || !cardTo) return;

        // Calculate sides based on current positions
        const posFrom = erdCardPositions[conn.fromId];
        const posTo = erdCardPositions[conn.toId];
        if (!posFrom || !posTo) return;

        const x1 = posFrom.x;
        const x2 = posTo.x;
        const sideFrom = x1 < x2 ? 'right' : 'left';
        const sideTo = x1 < x2 ? 'left' : 'right';

        const p1 = getPortCoordsCached(conn.fromId, conn.fromCol, sideFrom);
        const p2 = getPortCoordsCached(conn.toId, conn.toCol, sideTo);

        if (p1 && p2) {
            const cpOffset = Math.max(50, Math.abs(p2.x - p1.x) * 0.4);
            const controlX1 = p1.x + (sideFrom === 'right' ? cpOffset : -cpOffset);
            const controlX2 = p2.x + (sideTo === 'right' ? cpOffset : -cpOffset);
            const d = `M ${p1.x} ${p1.y} C ${controlX1} ${p1.y}, ${controlX2} ${p2.y}, ${p2.x} ${p2.y}`;

            let path = pathsById[conn.id];
            if (!path) {
                path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
                path.id = conn.id;
                
                if (conn.type === 'relationship') {
                    path.setAttribute('class', 'relationship-line');
                    path.setAttribute('stroke', '#ec4899');
                    path.setAttribute('stroke-width', '1.5');
                    path.setAttribute('marker-end', 'url(#erd-crow)');
                    path.setAttribute('marker-start', 'url(#erd-one)');
                } else {
                    path.setAttribute('class', 'dependency-line relationship-line');
                    path.setAttribute('stroke', '#64748b');
                    path.setAttribute('stroke-width', '1.2');
                    path.setAttribute('stroke-dasharray', '4,4');
                    path.setAttribute('marker-end', 'url(#erd-arrow)');
                    path.setAttribute('marker-start', 'url(#erd-circle)');
                }

                path.setAttribute('data-from-table', conn.fromTable);
                path.setAttribute('data-from-col', conn.fromCol || '');
                path.setAttribute('data-to-table', conn.toTable);
                path.setAttribute('data-to-col', conn.toCol || '');

                // Hover Handlers
                path.addEventListener('mouseenter', () => {
                    path.classList.add('highlight-hover');
                    const fromNodeId = conn.fromId;
                    const fromColRow = document.getElementById(`erd-col-${fromNodeId}-${conn.fromCol}`);
                    if (fromColRow) fromColRow.classList.add('highlight-active');

                    const toNodeId = conn.toId;
                    const toColRow = document.getElementById(`erd-col-${toNodeId}-${conn.toCol}`);
                    if (toColRow) toColRow.classList.add('highlight-target');
                });

                path.addEventListener('mouseleave', () => {
                    path.classList.remove('highlight-hover');
                    const fromNodeId = conn.fromId;
                    const fromColRow = document.getElementById(`erd-col-${fromNodeId}-${conn.fromCol}`);
                    if (fromColRow) fromColRow.classList.remove('highlight-active');

                    const toNodeId = conn.toId;
                    const toColRow = document.getElementById(`erd-col-${toNodeId}-${conn.toCol}`);
                    if (toColRow) toColRow.classList.remove('highlight-target');
                });

                const title = document.createElementNS('http://www.w3.org/2000/svg', 'title');
                path.appendChild(title);
                svg.appendChild(path);
            }

            path.setAttribute('d', d);
            const titleElem = path.querySelector('title');
            if (titleElem) titleElem.textContent = conn.title;

            updatedIds.add(conn.id);
        }
    });

    // 4. Remove any paths that are no longer active
    existingPaths.forEach(p => {
        if (p.id && !updatedIds.has(p.id)) {
            p.remove();
        }
    });
}

function svgHighlightIncomingOutgoing(originalName, active) {
    const svg = document.getElementById('erd-svg-overlay');
    if (!svg) return;

    if (!originalName) return;
    const normName = normalizeObjectName(originalName);

    // Find all paths connected to this table
    const paths = svg.querySelectorAll('path');
    paths.forEach(path => {
        const fromTable = normalizeObjectName(path.getAttribute('data-from-table'));
        const toTable = normalizeObjectName(path.getAttribute('data-to-table'));

        if (fromTable === normName || toTable === normName) {
            if (active) {
                if (fromTable === normName) {
                    path.classList.add('highlight-outgoing');
                } else {
                    path.classList.add('highlight-incoming');
                }
            } else {
                path.classList.remove('highlight-outgoing', 'highlight-incoming');
            }
        }
    });
}

function fitErdToViewport() {
    const container = document.getElementById('erd-canvas-container');
    const board = document.getElementById('erd-board');
    if (!container || !board) {
        logRemote("fitErdToViewport aborted: container or board is missing", "WARNING");
        return;
    }

    const cards = board.querySelectorAll('.erd-card');
    if (cards.length === 0) {
        logRemote("fitErdToViewport: cards count is 0. Resetting transform.");
        erdPanX = 150;
        erdPanY = 100;
        erdZoom = 1;
        applyErdTransform();
        return;
    }

    const containerRect = container.getBoundingClientRect();
    const containerW = containerRect.width;
    const containerH = containerRect.height;

    // Debug ancestor styles to find the layout collapse point
    try {
        let cur = container;
        while (cur && cur.tagName) {
            const rect = cur.getBoundingClientRect();
            const style = window.getComputedStyle(cur);
            logRemote(`DEBUG Ancestor: <${cur.tagName.toLowerCase()} id="${cur.id || ''}" class="${cur.className || ''}"> - size: ${rect.width}x${rect.height}, display: ${style.display}, visibility: ${style.visibility}`, "INFO");
            cur = cur.parentElement;
        }
    } catch (e) {
        logRemote(`Debug ancestor error: ${e.message}`, "WARNING");
    }

    logRemote(`fitErdToViewport: cards count = ${cards.length}, containerW = ${containerW}, containerH = ${containerH}`);

    if (containerW <= 0 || containerH <= 0) {
        logRemote("fitErdToViewport: container size <= 0. Skipping layout calculation.", "WARNING");
        if (isNaN(erdPanX)) erdPanX = 150;
        if (isNaN(erdPanY)) erdPanY = 100;
        applyErdTransform();
        return;
    }

    let minX = Infinity, minY = Infinity;
    let maxX = -Infinity, maxY = -Infinity;

    cards.forEach(card => {
        let x = parseInt(card.style.left);
        let y = parseInt(card.style.top);
        if (isNaN(x)) x = 150;
        if (isNaN(y)) y = 100;
        
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x + 260);
        maxY = Math.max(maxY, y + (erdViewMode === 'detailed' ? 250 : 50));
    });
    
    if (minX === Infinity || isNaN(minX)) {
        minX = 150; minY = 100; maxX = 410; maxY = 350;
    }

    const graphWidth = maxX - minX;
    const graphHeight = maxY - minY;

    const padding = 60;
    let zoomX = containerW / (graphWidth + padding);
    let zoomY = containerH / (graphHeight + padding);
    if (isNaN(zoomX) || !isFinite(zoomX)) zoomX = 1;
    if (isNaN(zoomY) || !isFinite(zoomY)) zoomY = 1;
    
    erdZoom = Math.max(0.2, Math.min(1.5, Math.min(zoomX, zoomY)));

    const centerX = minX + graphWidth / 2;
    const centerY = minY + graphHeight / 2;

    erdPanX = containerW / 2 - centerX * erdZoom;
    erdPanY = containerH / 2 - centerY * erdZoom;
    
    if (isNaN(erdPanX) || !isFinite(erdPanX)) erdPanX = 150;
    if (isNaN(erdPanY) || !isFinite(erdPanY)) erdPanY = 100;

    logRemote(`fitErdToViewport calculated values: minX=${minX}, minY=${minY}, graphWidth=${graphWidth}, graphHeight=${graphHeight}. Applying transform: erdPanX=${erdPanX}, erdPanY=${erdPanY}, erdZoom=${erdZoom}`);
    applyErdTransform();
}

// ────────────────────────────────────────────────────────────────────────────
// Help Documentation Modal Logic
// ────────────────────────────────────────────────────────────────────────────
function initDocsModal() {
    const btnShowHelp = document.getElementById('btn-show-help');
    const docsModal = document.getElementById('docs-modal');
    const docsModalClose = document.getElementById('docs-modal-close');
    const docsTabs = document.querySelectorAll('.docs-tab');
    const docsPanels = document.querySelectorAll('.docs-panel');

    if (btnShowHelp && docsModal) {
        btnShowHelp.addEventListener('click', () => {
            docsModal.classList.remove('hidden');
        });
    }

    if (docsModalClose && docsModal) {
        docsModalClose.addEventListener('click', () => {
            docsModal.classList.add('hidden');
        });
    }

    if (docsModal) {
        docsModal.addEventListener('click', (e) => {
            if (e.target === docsModal) {
                docsModal.classList.add('hidden');
            }
        });
    }

    docsTabs.forEach(tab => {
        tab.addEventListener('click', () => {
            docsTabs.forEach(t => {
                t.classList.remove('active');
                t.style.background = 'transparent';
                t.style.borderColor = 'transparent';
                t.style.color = 'var(--text-muted)';
            });
            tab.classList.add('active');
            tab.style.background = 'rgba(139, 92, 246, 0.15)';
            tab.style.borderColor = 'rgba(139, 92, 246, 0.4)';
            tab.style.color = '#fff';

            const targetId = tab.dataset.target;
            docsPanels.forEach(panel => {
                if (panel.id === targetId) {
                    panel.classList.remove('hidden');
                } else {
                    panel.classList.add('hidden');
                }
            });
        });
    });

    const accordionHeaders = document.querySelectorAll('.docs-accordion .accordion-header');
    accordionHeaders.forEach(header => {
        header.addEventListener('click', () => {
            const item = header.parentElement;
            const content = item.querySelector('.accordion-content');
            
            const isOpen = item.classList.contains('open');
            
            document.querySelectorAll('.docs-accordion .accordion-item').forEach(i => {
                i.classList.remove('open');
                const c = i.querySelector('.accordion-content');
                if (c) c.style.display = 'none';
            });

            if (!isOpen) {
                item.classList.add('open');
                if (content) content.style.display = 'block';
            }
        });
    });

    // Global click listener to dismiss ERD column popovers & highlights
    document.addEventListener('click', (e) => {
        if (!e.target.closest('.erd-column-row') && !e.target.closest('.erd-column-popover')) {
            const popover = document.getElementById('erd-popover');
            if (popover) popover.remove();
            
            // Clear highlights
            document.querySelectorAll('.erd-column-row').forEach(r => {
                r.classList.remove('highlight-active', 'highlight-target');
            });
            const svg = document.getElementById('erd-svg-overlay');
            if (svg) {
                svg.querySelectorAll('path').forEach(p => {
                    p.classList.remove('highlight-active', 'highlight-hover', 'highlight-outgoing', 'highlight-incoming');
                });
            }
            // Re-apply active table incoming/outgoing highlights
            if (selectedObjectName) {
                svgHighlightIncomingOutgoing(selectedObjectName, true);
            }
        }
    });
}

