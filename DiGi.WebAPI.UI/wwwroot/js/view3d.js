// digi.digiproject.uk - 3D View page (Views/View3D/Index.cshtml). Only this site's behaviour lives here: the Data
// panel (load, list, export, clear), the edit / view mode decision, the upload, and the General, Selection and Scene
// cards. The viewer, the shared panels and the edit framework come from DiGi.GLTF.WebAPI (gltf-viewer-core.js,
// gltf-viewer-panels.js, gltf-edit-*.js), copied at build.
//
// Modes (DiGi-Organization/DiGi.WebAPI.UI#4):
// - Edit mode: the page start and Clear open an empty View3D document. Loaded files go to view3d/edit/document; when
//   they are geometry only their objects join the document (a View3D file into an empty document also restores its
//   camera, lighting, settings and planes). Create and Modify panels and the command line are shown; every committed
//   command redraws the document through view3d/edit/glb in place.
// - View mode: files that are not geometry only (422 from view3d/edit/document) loaded into an empty document are
//   converted by view3d/glb as before; Create, Modify and the command line are hidden until Clear.
// The edit session is window.digiEdit (listTools, runTool) for browser tests and the agent.

import * as THREE from 'three';
import { GltfViewer, GltfStatusTerminal, reportStatus } from 'gltf-viewer-core';
import { initLightingPanel, fillProperties, fillSceneInfo, initSidePanels, initCardFolding, showJsonModal } from 'gltf-viewer-panels';
import { refusalMessage } from 'http-refusal';
import { EditService, EditError, createEditSession, emptyView3D, newGuid, typeName } from 'gltf-edit-core';
import { createEditRegistry } from 'gltf-edit-commands';
import { initEditPanels } from 'gltf-edit-panels';

const container = document.getElementById('gltf-viewer-container');
const fileInput = document.getElementById('view3d-files');
const loadButton = document.getElementById('view3d-load');
const exportButton = document.getElementById('view3d-export');
const clearButton = document.getElementById('view3d-clear');
const fileList = document.getElementById('view3d-file-list');
const message = document.getElementById('view3d-message');
const emptyState = document.getElementById('view3d-empty');
const loader = document.getElementById('gltf-loader');
const general = document.getElementById('view3d-general');
const generalDetails = document.getElementById('view3d-general-details');
const selectionCard = document.getElementById('view3d-selection-card');
const selectionCount = document.getElementById('view3d-selection-count');
const selectionDetails = document.getElementById('view3d-selection-details');
const selectionExport = document.getElementById('view3d-selection-export');
const editElements = ['view3d-create-card', 'view3d-modify-card', 'view3d-edit-controls'].map((id) => document.getElementById(id));

const postUrl = container.dataset.postUrl;
const summaryHeader = container.dataset.summaryHeader;

const lightingIds = {
    azimuthId: 'view3d-light-horizontal',
    altitudeId: 'view3d-light-vertical',
    intensityId: 'view3d-light-intensity',
    ambientId: 'view3d-ambient-intensity'
};

const EDIT_REFUSED = 'Only geometry can be added in edit mode - Clear first.';

// Loaded files in list order: { name, text, objectIds? }. In view mode the index is the document index of the scene
// references ("<index>:<pointer>"); in edit mode objectIds are the Guids the file added to the document.
let files = [];
let viewer = null;
let summary = null;
let selectedReferences = [];
let busy = false;
let mode = 'edit';
// The objects as they were last loaded into an empty document or exported as a whole.
let savedObjects = '[]';

const terminal = GltfStatusTerminal.attach(container, { commandLine: true });
const registry = createEditRegistry();
const session = createEditSession({ container, service: EditService.fromDataset(container), registry, terminal });
window.digiEdit = session;

initSidePanels();
initCardFolding();
initEditPanels({ createElementId: 'view3d-create', modifyElementId: 'view3d-modify', registry, runner: session.runner });

// --- Container events: registered once, dispatched to the current viewer. ---

container.addEventListener('gltf-ready', (event) => {
    loader.hidden = true;
    initLightingPanel(viewer, lightingIds);
    fillSceneCard(event.detail.referencePoint);
    fillGeneral();
    fillFileList();
});

container.addEventListener('gltf-error', (event) => {
    loader.hidden = true;
    showMessage(`The scene could not be displayed: ${event.detail?.error?.message ?? 'unknown error'}.`);
});

container.addEventListener('gltf-selectionchanged', (event) => {
    selectedReferences = event.detail?.references ?? [];
    fillProperties(viewer, selectedReferences, 'gltf-properties');
    selectionCard.hidden = selectedReferences.length === 0;
    selectionCount.textContent = `${selectedReferences.length} selected`;
});

// A committed command (or undo / redo) changes the document: the Data and General cards follow.
session.document.addEventListener('change', () => {
    clearButton.disabled = busy;
});

// Log out leaves the page and asks first while the drawing differs from what was loaded or exported (user.js). The
// objects are compared, not the undo history: an edit that was undone loses nothing, an exported one is still undoable.
digiUser.registerUnsavedWork(() => mode === 'edit' && JSON.stringify(session.document.objects) !== savedObjects);

function markSaved() {
    savedObjects = JSON.stringify(session.document.objects);
}

// --- Modes ---

function hasViewState(view3D) {
    return !!(view3D?.Camera || view3D?.Lighting || view3D?.Settings || view3D?.DocumentCoordinateSystem || view3D?.WorkPlane);
}

// Opens a View3D document in edit mode on a new viewer; a document with a view restores it, otherwise the camera
// frames the objects.
async function enterEditMode(view3D, reason) {
    disposeViewer();
    mode = 'edit';
    summary = null;
    viewer = new GltfViewer(container, null, null);
    session.attachViewer(viewer);
    session.document.setView3D(view3D);
    markSaved();
    applyMode();
    loader.hidden = view3D.Objects.length === 0;
    try {
        await session.render({ frame: true });
        if (hasViewState(view3D)) {
            session.applyViewState(view3D);
        } else {
            // A new document starts on World XY; snaps, Ortho and grid stay as the user set them.
            session.setDocumentCoordinateSystem(null);
            session.setWorkPlane(null);
        }
    } catch (error) {
        loader.hidden = true;
        showMessage(error?.message ?? String(error));
    }
    reportStatus(reason);
}

function enterViewMode(buffer) {
    disposeViewer();
    mode = 'view';
    viewer = new GltfViewer(container, null, buffer);
    applyMode();
}

function applyMode() {
    const editing = mode === 'edit';
    editElements.forEach((element) => {
        element.hidden = !editing;
    });
    terminal.setCommandLineVisible(editing);
    exportButton.hidden = !editing;
    selectionExport.hidden = editing;
    emptyState.hidden = editing || viewer !== null;
    closeExportMenu();
}

function disposeViewer() {
    session.detachViewer();
    viewer?.dispose();
    viewer = null;
    selectedReferences = [];
    selectionCard.hidden = true;
    fillProperties(null, [], 'gltf-properties');
}

// --- Data panel ---

loadButton.addEventListener('click', () => fileInput.click());

fileInput.addEventListener('change', async () => {
    const selected = Array.from(fileInput.files ?? []);
    fileInput.value = '';
    if (selected.length === 0 || busy) {
        return;
    }

    const added = await Promise.all(selected.map(async (file) => ({ name: file.name, text: await file.text() })));
    if (mode === 'edit') {
        await loadIntoDocument(added);
    } else {
        await convert([...files, ...added]);
    }
});

// Edit mode: the files become View3D objects through view3d/edit/document. Into an empty document they open as the
// document (one undo-free load); into a document with objects they are added as one undoable step. Files that are not
// geometry only switch an empty document to view mode and are refused otherwise.
async function loadIntoDocument(added) {
    session.runner.cancel(true);
    const empty = session.document.objects.length === 0 && files.length === 0;
    setBusy(true);
    hideMessage();

    let view3D;
    try {
        view3D = await session.service.document(added);
    } catch (error) {
        setBusy(false);
        if (error instanceof EditError && error.status === 422) {
            if (empty) {
                reportStatus(`View mode: ${error.message}`);
                await convert(added, error.message);
            } else {
                showMessage(`${EDIT_REFUSED} ${error.message}`.trim());
                reportStatus(EDIT_REFUSED);
            }
        } else {
            showMessage(error?.message ?? String(error));
        }
        return;
    }

    // Guids must stay unique: a file loaded twice (or a View3D sharing objects with the document) gets new ones.
    const existing = new Set(session.document.objects.map((o) => o.Guid));
    const objects = (view3D?.Objects ?? []).map((o) => (existing.has(o.Guid) ? { ...o, Guid: newGuid() } : o));
    const loaded = added.map((file) => ({ ...file, objectIds: [] }));
    loaded[0].objectIds = objects.map((o) => o.Guid);

    try {
        if (empty) {
            files = loaded;
            await enterEditMode({ ...view3D, Objects: objects }, `Edit mode: ${objects.length} object(s) from ${added.length} file(s)`);
        } else {
            files = [...files, ...loaded];
            await session.commit({ add: objects }, 'Load');
            reportStatus(`Added ${objects.length} object(s) from ${added.length} file(s)`);
        }
    } catch (error) {
        showMessage(error?.message ?? String(error));
    } finally {
        setBusy(false);
        fillFileList();
        fillGeneral();
    }
}

function setBusy(value) {
    busy = value;
    loadButton.disabled = value;
    clearButton.disabled = value;
    exportButton.disabled = value;
}

clearButton.addEventListener('click', async () => {
    if (busy) {
        return;
    }
    files = [];
    hideMessage();
    fillFileList();
    await enterEditMode(emptyView3D(), 'Cleared - edit mode');
});

// View mode: posts every file as one scene. The new list is kept only when the server drew it, so a refused file can
// be removed by simply not loading it again. reason: why the files are not editable (shown with the scene).
async function convert(nextFiles, reason = null) {
    setBusy(true);
    hideMessage();
    emptyState.hidden = true;
    loader.hidden = false;
    reportStatus(`Converting ${nextFiles.length} file(s)`);

    const formData = new FormData();
    for (const file of nextFiles) {
        formData.append('files', new Blob([file.text], { type: 'application/json' }), file.name);
    }

    const startTime = performance.now();
    let result;
    try {
        result = await postFiles(formData);
    } finally {
        setBusy(false);
    }

    if (result.status === 200 && result.buffer) {
        files = nextFiles;
        summary = result.summary;
        enterViewMode(result.buffer);
        reportStatus(`Converted ${files.length} file(s) in ${Math.round(performance.now() - startTime)} ms`);
        if (reason) {
            showMessage(`View only: ${reason}`);
        }
    } else {
        loader.hidden = true;
        emptyState.hidden = viewer !== null;
        const text = result.status === 204
            ? 'Nothing drawable was found in the files.'
            : result.status === 0
                ? 'The server could not be reached.'
                : result.message ?? `The request failed (HTTP ${result.status}).`;
        showMessage(result.status === 204 ? `${text} ${describeNotDrawn(result.summary)}`.trim() : text);
        reportStatus(text);
    }

    clearButton.disabled = false;
    fillFileList();
    fillGeneral();
}

// The upload itself. fetchGlb (gltf-viewer-panels) keeps no response headers, and the conversion summary travels in one,
// so the request is made here; refusals read their text the same way (http-refusal).
async function postFiles(formData) {
    let response;
    try {
        response = await fetch(postUrl, { method: 'POST', body: formData });
    } catch {
        return { status: 0, buffer: null, message: null, summary: null };
    }

    let conversionSummary = null;
    const header = response.headers.get(summaryHeader);
    if (header) {
        try {
            conversionSummary = JSON.parse(header);
        } catch {
            conversionSummary = null;
        }
    }

    if (response.status === 200) {
        const buffer = await response.arrayBuffer();
        return { status: 200, buffer: buffer.byteLength > 0 ? buffer : null, message: null, summary: conversionSummary };
    }
    const text = response.status === 204 ? null : await refusalMessage(response);
    return { status: response.status, buffer: null, message: text, summary: conversionSummary };
}

function showMessage(text) {
    message.textContent = text;
    message.hidden = false;
}

function hideMessage() {
    message.textContent = '';
    message.hidden = true;
}

// --- Export (edit mode) ---

const EXPORTS = [
    { label: 'View3D (settings and attributes)', file: 'view3d.json', value: () => session.exportView3D() },
    { label: 'Geometry only', file: 'geometry.json', value: () => session.exportGeometry() },
    { label: 'Selection as View3D', file: 'selection-view3d.json', value: () => session.exportView3D({ selectionOnly: true }), selection: true },
    { label: 'Selection geometry only', file: 'selection-geometry.json', value: () => session.exportGeometry({ selectionOnly: true }), selection: true }
];

let exportMenu = null;

exportButton.addEventListener('click', () => (exportMenu ? closeExportMenu() : openExportMenu()));

// The menu reuses the edit flyout styles (gltf-viewer.css) and is placed in viewport coordinates below the button.
function openExportMenu() {
    const hasSelection = session.getSelection().length > 0;
    exportMenu = document.createElement('div');
    exportMenu.className = 'gltf-edit-flyout';
    exportMenu.setAttribute('role', 'menu');
    exportMenu.setAttribute('aria-label', 'Export');
    for (const item of EXPORTS) {
        const entry = document.createElement('button');
        entry.type = 'button';
        entry.className = 'gltf-edit-flyout-item';
        entry.setAttribute('role', 'menuitem');
        entry.textContent = item.label;
        entry.disabled = item.selection && !hasSelection;
        entry.title = entry.disabled ? 'Select objects first' : item.file;
        entry.addEventListener('click', () => {
            closeExportMenu();
            download(item.value(), item.file);
            if (!item.selection) {
                markSaved();
            }
            reportStatus(`Exported ${item.file}`);
        });
        exportMenu.appendChild(entry);
    }
    exportMenu.addEventListener('keydown', (event) => {
        const entries = [...exportMenu.querySelectorAll('button:not([disabled])')];
        const index = entries.indexOf(document.activeElement);
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            entries[(index + (event.key === 'ArrowDown' ? 1 : -1) + entries.length) % entries.length]?.focus();
        } else if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            closeExportMenu();
            exportButton.focus();
        }
    });
    document.body.appendChild(exportMenu);

    const rect = exportButton.getBoundingClientRect();
    const left = Math.max(4, Math.min(rect.left, window.innerWidth - exportMenu.offsetWidth - 4));
    const below = rect.bottom + 4;
    exportMenu.style.left = `${left}px`;
    exportMenu.style.top = `${below + exportMenu.offsetHeight > window.innerHeight - 4 ? Math.max(4, rect.top - exportMenu.offsetHeight - 4) : below}px`;
    exportButton.setAttribute('aria-expanded', 'true');
    exportMenu.querySelector('button:not([disabled])')?.focus();
}

function closeExportMenu() {
    exportMenu?.remove();
    exportMenu = null;
    exportButton.setAttribute('aria-expanded', 'false');
}

document.addEventListener('pointerdown', (event) => {
    if (exportMenu && !exportMenu.contains(event.target) && event.target !== exportButton) {
        closeExportMenu();
    }
}, true);
document.addEventListener('scroll', (event) => {
    if (exportMenu && !exportMenu.contains(event.target)) {
        closeExportMenu();
    }
}, true);
window.addEventListener('resize', closeExportMenu);

function download(value, fileName) {
    const blob = new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
}

// --- Lists and cards ---

// View mode: drawn objects per file, counted from the reference prefix "<file index>:". Edit mode: the objects each
// file added that are still in the document.
function countsPerFile() {
    if (mode === 'edit') {
        return files.map((file) => (file.objectIds ?? []).filter((guid) => session.document.getObject(guid) !== null).length);
    }
    const counts = new Array(files.length).fill(0);
    for (const object of viewer?.objects ?? []) {
        const index = parseInt(String(object.reference ?? '').split(':', 1)[0], 10);
        if (Number.isInteger(index) && index >= 0 && index < counts.length) {
            counts[index]++;
        }
    }
    return counts;
}

function countLabel() {
    return mode === 'edit' ? 'in document' : 'drawn';
}

function fillFileList() {
    const counts = countsPerFile();
    fileList.replaceChildren(...files.map((file, index) => {
        const item = document.createElement('li');
        const name = document.createElement('span');
        name.className = 'view3d-file-name';
        name.textContent = file.name;
        name.title = file.name;
        const count = document.createElement('span');
        count.className = 'gltf-muted';
        count.textContent = viewer ? `${counts[index]} ${countLabel()}` : '';
        item.append(name, count);
        return item;
    }));
}

function fillGeneral() {
    if (mode === 'edit') {
        const objects = session.document.objects;
        const types = {};
        objects.forEach((o) => {
            const type = typeName(o.Geometry);
            types[type] = (types[type] ?? 0) + 1;
        });
        const rows = [['Mode', 'Edit']];
        for (const [type, count] of sortedEntries(types)) {
            rows.push([type, count]);
        }
        rows.push(['Objects', objects.length]);
        generalDetails.disabled = false;
        fillSceneInfo(general, rows);
        return;
    }

    generalDetails.disabled = files.length === 0;
    if (files.length === 0) {
        const span = document.createElement('span');
        span.className = 'gltf-muted';
        span.textContent = 'No files loaded.';
        general.replaceChildren(span);
        return;
    }

    const counts = countsPerFile();
    const rows = [['Mode', 'View']];
    rows.push(...files.map((file, index) => [file.name, viewer ? `${counts[index]} drawn` : '-']));
    rows.push(['Drawn', String(counts.reduce((a, b) => a + b, 0))]);
    fillSceneInfo(general, rows);
}

function fillSceneCard(referencePoint) {
    const conversionSummary = mode === 'edit' ? session.summary : summary;
    const rows = [];
    for (const [type, count] of sortedEntries(conversionSummary?.Drawn)) {
        rows.push([`Drawn: ${type}`, count]);
    }
    rows.push(['Hidden', conversionSummary?.Hidden ?? 0]);
    for (const [type, count] of sortedEntries(conversionSummary?.NotDrawn)) {
        rows.push([`Not drawn: ${type}`, count]);
    }

    const bounds = worldBounds(referencePoint);
    if (bounds) {
        rows.push(['Min (X, Y, Z)', formatPoint(bounds.min)]);
        rows.push(['Max (X, Y, Z)', formatPoint(bounds.max)]);
    }
    if (referencePoint) {
        rows.push(['Reference point (X, Y, Z)', formatPoint([referencePoint.X, referencePoint.Y, referencePoint.Z])]);
    }
    fillSceneInfo('gltf-scene-info', rows);
}

// The scene's bounding box in DiGi world coordinates. The viewer shows DiGi (x, y, z) as three.js (x, z, -y), shifted by
// the reference point, so three.js (a, b, c) is DiGi (a, -c, b) + the reference point.
function worldBounds(referencePoint) {
    if (!viewer?.root) {
        return null;
    }
    const box = new THREE.Box3().setFromObject(viewer.root);
    if (box.isEmpty()) {
        return null;
    }
    const x = referencePoint?.X ?? 0;
    const y = referencePoint?.Y ?? 0;
    const z = referencePoint?.Z ?? 0;
    return {
        min: [box.min.x + x, -box.max.z + y, box.min.y + z],
        max: [box.max.x + x, -box.min.z + y, box.max.y + z]
    };
}

function formatPoint(values) {
    // Rounding noise below the shown precision would print as "-0.000".
    return values.map((value) => (Math.abs(value) < 0.0005 ? 0 : Number(value)).toFixed(3)).join(', ');
}

function sortedEntries(dictionary) {
    return Object.entries(dictionary ?? {}).sort(([a], [b]) => a.localeCompare(b));
}

function describeNotDrawn(conversionSummary) {
    const parts = sortedEntries(conversionSummary?.NotDrawn).map(([type, count]) => `${count} ${type}`);
    const hidden = conversionSummary?.Hidden ?? 0;
    if (hidden > 0) {
        parts.push(`${hidden} hidden`);
    }
    return parts.length > 0 ? `Not drawn: ${parts.join(', ')}.` : '';
}

// --- Details and export ---

generalDetails.addEventListener('click', () => {
    if (mode === 'edit') {
        showJsonModal('View3D', session.exportView3D());
        return;
    }
    const documents = {};
    files.forEach((file, index) => {
        const key = `${index}: ${file.name}`;
        try {
            documents[key] = JSON.parse(file.text);
        } catch {
            documents[key] = file.text;
        }
    });
    showJsonModal(files.length === 1 ? files[0].name.replace(/\.json$/i, '') : 'files', files.length === 1 ? Object.values(documents)[0] : documents);
});

function selectedObjects() {
    return selectedReferences.map((reference) => {
        const userData = viewer?.getUserData(reference);
        if (typeof userData === 'string') {
            try {
                return JSON.parse(userData);
            } catch {
                return userData;
            }
        }
        return userData ?? null;
    });
}

selectionDetails.addEventListener('click', () => {
    const objects = selectedObjects();
    showJsonModal('selection', objects.length === 1 ? objects[0] : objects);
});

selectionExport.addEventListener('click', () => download(selectedObjects(), 'selection.json'));

// --- Start: an empty document in edit mode ---

enterEditMode(emptyView3D(), 'Edit mode - draw with Create, type a command, or Load DiGi geometry');
