// digi.digiproject.uk - 3D View page (Views/View3D/Index.cshtml). Only this site's behaviour lives here: the Data
// panel (load, list, clear), the upload, and the General, Selection and Scene cards. The viewer and the shared
// panels come from DiGi.GLTF.WebAPI (gltf-viewer-core.js, gltf-viewer-panels.js), copied at build.

import * as THREE from 'three';
import { GltfViewer, GltfStatusTerminal, reportStatus } from 'gltf-viewer-core';
import { initLightingPanel, fillProperties, fillSceneInfo, initSidePanels, initCardFolding, showJsonModal } from 'gltf-viewer-panels';
import { refusalMessage } from 'http-refusal';

const container = document.getElementById('gltf-viewer-container');
const fileInput = document.getElementById('view3d-files');
const loadButton = document.getElementById('view3d-load');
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

const postUrl = container.dataset.postUrl;
const summaryHeader = container.dataset.summaryHeader;

const lightingIds = {
    azimuthId: 'view3d-light-horizontal',
    altitudeId: 'view3d-light-vertical',
    intensityId: 'view3d-light-intensity',
    ambientId: 'view3d-ambient-intensity'
};

// Loaded files in list order: { name, text }. The index is the document index of the scene references ("<index>:<pointer>").
let files = [];
let viewer = null;
let summary = null;
let selectedReferences = [];
let busy = false;

GltfStatusTerminal.attach(container);
initSidePanels();
initCardFolding();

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

// --- Data panel ---

loadButton.addEventListener('click', () => fileInput.click());

fileInput.addEventListener('change', async () => {
    const selected = Array.from(fileInput.files ?? []);
    fileInput.value = '';
    if (selected.length === 0 || busy) {
        return;
    }

    const added = await Promise.all(selected.map(async (file) => ({ name: file.name, text: await file.text() })));
    await convert([...files, ...added]);
});

clearButton.addEventListener('click', () => {
    if (busy) {
        return;
    }
    disposeViewer();
    files = [];
    summary = null;
    clearButton.disabled = true;
    fillFileList();
    fillGeneral();
    fillSceneInfo('gltf-scene-info', [], 'No scene.');
    hideMessage();
    emptyState.hidden = false;
    reportStatus('Cleared');
});

// Posts every file as one scene. The new list is kept only when the server drew it, so a refused file can be removed
// by simply not loading it again.
async function convert(nextFiles) {
    busy = true;
    loadButton.disabled = true;
    clearButton.disabled = true;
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
        busy = false;
        loadButton.disabled = false;
    }

    if (result.status === 200 && result.buffer) {
        files = nextFiles;
        summary = result.summary;
        disposeViewer();
        selectedReferences = [];
        viewer = new GltfViewer(container, null, result.buffer);
        reportStatus(`Converted ${files.length} file(s) in ${Math.round(performance.now() - startTime)} ms`);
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

    clearButton.disabled = files.length === 0;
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

function disposeViewer() {
    viewer?.dispose();
    viewer = null;
    selectedReferences = [];
    selectionCard.hidden = true;
    fillProperties(null, [], 'gltf-properties');
}

function showMessage(text) {
    message.textContent = text;
    message.hidden = false;
}

function hideMessage() {
    message.textContent = '';
    message.hidden = true;
}

// --- Lists and cards ---

// Drawn objects per file, counted from the reference prefix "<file index>:".
function drawnPerFile() {
    const counts = new Array(files.length).fill(0);
    for (const object of viewer?.objects ?? []) {
        const index = parseInt(String(object.reference ?? '').split(':', 1)[0], 10);
        if (Number.isInteger(index) && index >= 0 && index < counts.length) {
            counts[index]++;
        }
    }
    return counts;
}

function fillFileList() {
    const counts = drawnPerFile();
    fileList.replaceChildren(...files.map((file, index) => {
        const item = document.createElement('li');
        const name = document.createElement('span');
        name.className = 'view3d-file-name';
        name.textContent = file.name;
        name.title = file.name;
        const count = document.createElement('span');
        count.className = 'gltf-muted';
        count.textContent = viewer ? `${counts[index]} drawn` : '';
        item.append(name, count);
        return item;
    }));
}

function fillGeneral() {
    generalDetails.disabled = files.length === 0;
    if (files.length === 0) {
        const span = document.createElement('span');
        span.className = 'gltf-muted';
        span.textContent = 'No files loaded.';
        general.replaceChildren(span);
        return;
    }

    const counts = drawnPerFile();
    const rows = files.map((file, index) => [file.name, viewer ? `${counts[index]} drawn` : '-']);
    rows.push(['Drawn', String(counts.reduce((a, b) => a + b, 0))]);
    fillSceneInfo(general, rows);
}

function fillSceneCard(referencePoint) {
    const rows = [];
    for (const [type, count] of sortedEntries(summary?.Drawn)) {
        rows.push([`Drawn: ${type}`, count]);
    }
    rows.push(['Hidden', summary?.Hidden ?? 0]);
    for (const [type, count] of sortedEntries(summary?.NotDrawn)) {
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

selectionExport.addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(selectedObjects(), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'selection.json';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
});
