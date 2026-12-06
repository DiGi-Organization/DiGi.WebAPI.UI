// Owner: DiGi.GLTF.WebAPI (DiGi.GLTF.WebAPI/wwwroot/js/gltf-viewer-panels.js). Edit this file ONLY here: every
// host receives a build-time copy (CopyGLTFViewerAssets target, DiGi.GLTF.WebAPI README.md), so an edit made in a
// copy is overwritten by the next build.
//
// DiGi.GLTF.WebAPI — the page glue every 3D viewer host shares around gltf-viewer-core.js: fetching a .glb
// that keeps the server's refusal message, the lighting sliders, the Properties JSON inspector, the scene
// information table, the side and left panel toggles and resizers, per-card folding and a JSON details modal.
// Generalized from DiGi.GIS.WebAPI.UI gltf-viewer.js: element ids, labels and storage keys are parameters, so
// every host keeps its own markup text. Module imports by import-map name: "json-tree" and "http-refusal"
// (owned by DiGi.WebAPI, CopyDiGiWebAssets target). Styles: gltf-viewer.css (this repository) on top of
// digi-web.css (DiGi.WebAPI).
//
// Markup contract (ids are the defaults; every function takes its own ids):
//   .gltf-layout                       flex row holding the panels and the viewer; state classes
//                                      gltf-panel-collapsed / gltf-left-panel-collapsed
//   aside#gltf-left-panel.gltf-left-panel, div#gltf-left-resizer.gltf-resizer
//   div#gltf-viewer-container          the viewer container; holds button#gltf-left-panel-toggle.gltf-left-panel-toggle
//                                      and button#gltf-panel-toggle.gltf-panel-toggle (an inline chevron svg each)
//   div#gltf-resizer.gltf-resizer, aside#gltf-side-panel.gltf-side-panel
//   .gis-card.gltf-card > h3.gltf-card-title + content   foldable cards (initCardFolding; data-expanded="true"
//                                      keeps a card open)
//   input[type=range] per lighting value, each with an optional "<input id>-value" element for its text
//   #gltf-properties.gltf-properties, #gltf-scene-info.gltf-properties, #gltf-settings (filled by the core)
// Lifetime: initSidePanels and initCardFolding once per page; initLightingPanel and fillProperties again for
// every new viewer (they release the previous viewer's handlers and keep one inspector per panel element).

import { JsonTree } from 'json-tree';
import { refusalMessage } from 'http-refusal';

export const DEFAULT_PROPERTIES_HINT = 'Click an object or drag a selection rectangle in the 3D view. Properties are displayed when exactly one object is selected.';

// Element by id, or the element itself.
function elementOf(value) {
    return typeof value === 'string' ? document.getElementById(value) : value ?? null;
}

/**
 * Fetches a binary glTF payload and keeps the server's refusal: a 4xx/5xx answer (413 above a limit, 422 for
 * input that cannot be drawn) carries a message the user needs. 204 or a network failure give no message.
 * @param {string} url The payload URL.
 * @param {RequestInit} [init] Optional fetch options, e.g. { method: 'POST', body: formData }.
 * @returns {Promise<{ buffer: ArrayBuffer | null, message: string | null, status: number }>} status 0 = network failure.
 */
export async function fetchGlb(url, init = undefined) {
    try {
        const response = await fetch(url, init);
        if (response.status === 204) {
            return { buffer: null, message: null, status: response.status };
        }
        if (response.ok) {
            const buffer = await response.arrayBuffer();
            return { buffer: buffer.byteLength > 0 ? buffer : null, message: null, status: response.status };
        }
        return { buffer: null, message: await refusalMessage(response), status: response.status };
    } catch {
        return { buffer: null, message: null, status: 0 };
    }
}

/**
 * Wires four range inputs to the viewer light: sun (or light) azimuth and altitude in degrees, its intensity
 * and the ambient intensity. The inputs start at the viewer's state; an element "<input id>-value" next to an
 * input shows its value (degrees get a ° sign). Calling it again for a new viewer replaces the old wiring.
 * @param {object} viewer The GltfViewer.
 * @param {{ azimuthId?: string, altitudeId?: string, intensityId?: string, ambientId?: string }} [ids] Input ids.
 * @returns {boolean} False when an input is missing (nothing is wired).
 */
export function initLightingPanel(viewer, { azimuthId = 'gltf-sun-azimuth', altitudeId = 'gltf-sun-altitude', intensityId = 'gltf-sun-intensity', ambientId = 'gltf-ambient-intensity' } = {}) {
    const azimuthInput = document.getElementById(azimuthId);
    const altitudeInput = document.getElementById(altitudeId);
    const intensityInput = document.getElementById(intensityId);
    const ambientInput = document.getElementById(ambientId);
    const inputs = [azimuthInput, altitudeInput, intensityInput, ambientInput];
    if (!viewer || inputs.some((input) => !input)) {
        return false;
    }

    const sunState = viewer.getSunState();
    azimuthInput.value = Math.round(sunState.azimuth);
    altitudeInput.value = Math.round(sunState.altitude);
    intensityInput.value = sunState.intensity;
    ambientInput.value = sunState.ambientIntensity;

    const showValue = (input, suffix) => {
        const element = document.getElementById(`${input.id}-value`);
        if (element) {
            element.textContent = `${input.value}${suffix}`;
        }
    };

    const apply = () => {
        viewer.setSun(parseFloat(azimuthInput.value), parseFloat(altitudeInput.value));
        viewer.setSunIntensity(parseFloat(intensityInput.value));
        viewer.setAmbientIntensity(parseFloat(ambientInput.value));

        showValue(azimuthInput, '°');
        showValue(altitudeInput, '°');
        showValue(intensityInput, '');
        showValue(ambientInput, '');
    };

    for (const input of inputs) {
        if (input.gltfLightingHandler) {
            input.removeEventListener('input', input.gltfLightingHandler);
        }
        input.gltfLightingHandler = apply;
        input.addEventListener('input', apply);
    }

    apply();
    return true;
}

// One JSON inspector per Properties panel element, so expanded branches, search and view options carry over
// between selections (and between viewers of the same page).
const propertiesTrees = new WeakMap();

/**
 * Fills a Properties panel for a selection: exactly one reference shows the object's payload
 * (viewer.getUserData) in the JSON inspector; none or several show the hint.
 * @param {object} viewer The GltfViewer.
 * @param {string[]} references The selected references (gltf-selectionchanged detail.references).
 * @param {HTMLElement | string} panelElement The panel element or its id.
 * @param {string} [hint] The text shown without a single selection.
 */
export function fillProperties(viewer, references, panelElement, hint = DEFAULT_PROPERTIES_HINT) {
    const panel = elementOf(panelElement);
    if (!panel) {
        return;
    }

    if (!viewer || !references || references.length !== 1) {
        panel.classList.remove('gltf-properties-tree');
        const span = document.createElement('span');
        span.className = 'gltf-muted';
        span.textContent = hint;
        panel.replaceChildren(span);
        return;
    }

    const reference = references[0];
    const userData = viewer.getUserData(reference);

    let tree = propertiesTrees.get(panel);
    if (!tree) {
        tree = new JsonTree({ popOut: true });
        propertiesTrees.set(panel, tree);
    }
    if (userData === null || userData === undefined) {
        tree.setEmpty('No properties are attached to this object.', reference || null);
    } else {
        tree.setData(userData, reference || null);
    }

    panel.classList.add('gltf-properties-tree');
    if (tree.element.parentElement !== panel) {
        panel.replaceChildren(tree.element);
    }
}

// One key-value row; objects and arrays fold into a <details> with their JSON, DOM nodes are inserted as they are.
function appendRow(table, key, value) {
    const row = table.insertRow();
    row.insertCell().textContent = key;

    const cell = row.insertCell();
    if (value instanceof Node) {
        cell.appendChild(value);
    } else if (value !== null && typeof value === 'object') {
        const details = document.createElement('details');
        const summary = document.createElement('summary');
        summary.textContent = Array.isArray(value) ? `[${value.length}]` : '{…}';
        details.appendChild(summary);
        const pre = document.createElement('pre');
        pre.style.whiteSpace = 'pre-wrap';
        pre.style.margin = '4px 0 0 0';
        pre.textContent = JSON.stringify(value, null, 1);
        details.appendChild(pre);
        cell.appendChild(details);
    } else {
        cell.textContent = value === null || value === undefined ? '-' : String(value);
    }
}

/**
 * Replaces the content of a scene information panel with a key-value table and an optional note below it.
 * @param {HTMLElement | string} panelElement The panel element or its id.
 * @param {Array<[string, any]>} rows [key, value] pairs in display order; a value may be a DOM node.
 * @param {string | null} [note] Muted text under the table.
 * @returns {HTMLTableElement | null} The table, so a host can append its own controls after it.
 */
export function fillSceneInfo(panelElement, rows, note = null) {
    const panel = elementOf(panelElement);
    if (!panel) {
        return null;
    }

    const table = document.createElement('table');
    for (const [key, value] of rows ?? []) {
        appendRow(table, key, value);
    }
    panel.replaceChildren(table);

    if (note) {
        const element = document.createElement('div');
        element.className = 'gltf-muted';
        element.style.marginTop = '6px';
        element.textContent = note;
        panel.appendChild(element);
    }
    return table;
}

// Fold/unfold toggle of one side panel: a layout class, the button's aria state and label.
function initPanelToggle(layout, toggle, collapsedClass, labels, onToggle) {
    toggle.addEventListener('click', () => {
        const collapsed = layout.classList.toggle(collapsedClass);
        const label = collapsed ? labels.show : labels.hide;
        toggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
        toggle.setAttribute('aria-label', label);
        toggle.title = label;
        onToggle?.();
    });
}

// Drag-resize of one side panel: the width is clamped, written as the panel's flex basis, restored from and
// saved to localStorage. side = 1 for a right panel (dragging left widens), -1 for a left one.
function initPanelResizer(resizer, panel, side, minimum, maximum, storageKey) {
    const saved = parseInt(localStorage.getItem(storageKey) ?? '', 10);
    if (saved >= minimum && saved <= maximum) {
        panel.style.flex = `0 0 ${saved}px`;
    }

    resizer.addEventListener('mousedown', (mouseDownEvent) => {
        mouseDownEvent.preventDefault();
        resizer.classList.add('is-dragging');

        const startX = mouseDownEvent.clientX;
        const startWidth = panel.getBoundingClientRect().width;

        const onMouseMove = (mouseMoveEvent) => {
            const width = Math.max(minimum, Math.min(maximum, startWidth - side * (mouseMoveEvent.clientX - startX)));
            panel.style.flex = `0 0 ${width}px`;
            // The viewer refits on its ResizeObserver; the event serves other listeners.
            window.dispatchEvent(new Event('resize'));
        };

        const onMouseUp = () => {
            resizer.classList.remove('is-dragging');
            document.removeEventListener('mousemove', onMouseMove);
            document.removeEventListener('mouseup', onMouseUp);
            localStorage.setItem(storageKey, String(panel.getBoundingClientRect().width));
            window.dispatchEvent(new Event('resize'));
        };

        document.addEventListener('mousemove', onMouseMove);
        document.addEventListener('mouseup', onMouseUp);
    });
}

/**
 * Wires the right and left side panels: fold toggles (layout classes gltf-panel-collapsed and
 * gltf-left-panel-collapsed, aria-expanded, labels) and drag resizers with clamped widths persisted in
 * localStorage. Either side is skipped when one of its elements is missing. Call once per page.
 * @param {object} [options] Element ids, the layout element (default: the closest .gltf-layout), toggle labels,
 * width clamps in px and the localStorage keys.
 * @returns {{ right: boolean, left: boolean }} Which sides were wired.
 */
export function initSidePanels({
    rightToggleId = 'gltf-panel-toggle',
    rightResizerId = 'gltf-resizer',
    rightPanelId = 'gltf-side-panel',
    leftToggleId = 'gltf-left-panel-toggle',
    leftResizerId = 'gltf-left-resizer',
    leftPanelId = 'gltf-left-panel',
    layout = null,
    rightLabels = { show: 'Show panel', hide: 'Hide panel' },
    leftLabels = { show: 'Show controls', hide: 'Hide controls' },
    rightMinWidth = 200,
    rightMaxWidth = 600,
    leftMinWidth = 150,
    leftMaxWidth = 500,
    rightStorageKey = 'gltf-side-panel-width',
    leftStorageKey = 'gltf-left-panel-width'
} = {}) {
    const rightToggle = document.getElementById(rightToggleId);
    const rightResizer = document.getElementById(rightResizerId);
    const rightPanel = document.getElementById(rightPanelId);
    const leftToggle = document.getElementById(leftToggleId);
    const leftResizer = document.getElementById(leftResizerId);
    const leftPanel = document.getElementById(leftPanelId);
    const layoutElement = elementOf(layout) ?? (rightPanel ?? leftPanel)?.closest('.gltf-layout') ?? document.querySelector('.gltf-layout');
    const result = { right: false, left: false };
    if (!layoutElement) {
        return result;
    }

    if (rightToggle && rightResizer && rightPanel) {
        initPanelToggle(layoutElement, rightToggle, 'gltf-panel-collapsed', rightLabels, null);
        initPanelResizer(rightResizer, rightPanel, 1, rightMinWidth, rightMaxWidth, rightStorageKey);
        result.right = true;
    }

    if (leftToggle && leftResizer && leftPanel) {
        initPanelToggle(layoutElement, leftToggle, 'gltf-left-panel-collapsed', leftLabels, () => window.dispatchEvent(new Event('resize')));
        initPanelResizer(leftResizer, leftPanel, -1, leftMinWidth, leftMaxWidth, leftStorageKey);
        result.left = true;
    }
    return result;
}

/**
 * Makes every .gltf-card with a .gltf-card-title inside the given panels foldable: the content after the title
 * moves into a .gltf-card-content wrapper (ids are kept), the title gets a chevron button, a click on the title
 * folds or unfolds (class gltf-card-collapsed). Cards start folded unless data-expanded="true". Call once.
 * @param {string} [panelSelector] The panels whose cards fold.
 */
export function initCardFolding(panelSelector = '.gltf-side-panel, .gltf-left-panel') {
    for (const panel of document.querySelectorAll(panelSelector)) {
        for (const card of panel.querySelectorAll('.gltf-card')) {
            const title = card.querySelector('.gltf-card-title');
            if (!title || card.querySelector(':scope > .gltf-card-content')) {
                continue;
            }

            const label = title.textContent.trim();

            const content = document.createElement('div');
            content.className = 'gltf-card-content';
            let node = title.nextSibling;
            while (node) {
                const next = node.nextSibling;
                content.appendChild(node);
                node = next;
            }
            card.appendChild(content);

            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'gltf-card-toggle';
            button.setAttribute('aria-label', 'Expand ' + label);
            button.setAttribute('aria-expanded', 'false');
            button.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>';
            title.appendChild(button);

            if (card.dataset.expanded !== 'true') {
                card.classList.add('gltf-card-collapsed');
            } else {
                button.setAttribute('aria-expanded', 'true');
                button.setAttribute('aria-label', 'Collapse ' + label);
            }

            const toggle = () => {
                const collapsed = card.classList.toggle('gltf-card-collapsed');
                button.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
                button.setAttribute('aria-label', (collapsed ? 'Expand ' : 'Collapse ') + label);
            };

            // The whole title is the click target; the button stops propagation so it toggles once.
            title.addEventListener('click', toggle);
            button.addEventListener('click', (event) => {
                event.stopPropagation();
                toggle();
            });
        }
    }
}

// The JSON details modal: one per page, built on first use (the json-tree pop-out window classes).
let jsonModal = null;

// File name of a download: the title without characters Windows rejects, '.json' appended.
function jsonFileName(title) {
    const name = String(title ?? '').replace(/[\\/:*?"<>|]+/g, '_').trim();
    return `${name || 'data'}.json`;
}

/**
 * Shows a value in a modal JSON inspector with a Download button (saves it as "<title>.json") and Close
 * (also Escape or a click outside). Used for Details and Export previews.
 * @param {string} title The modal title and the download file name.
 * @param {any} value The JSON value.
 */
export function showJsonModal(title, value) {
    if (!jsonModal) {
        const overlay = document.createElement('div');
        overlay.className = 'gis-modal-overlay jt-window-overlay gltf-json-modal';
        overlay.hidden = true;

        const card = document.createElement('div');
        card.className = 'gis-card gis-modal gis-modal-wide jt-window';
        card.setAttribute('role', 'dialog');
        card.setAttribute('aria-modal', 'true');

        const header = document.createElement('div');
        header.className = 'jt-window-title';
        const heading = document.createElement('h3');
        heading.className = 'gltf-card-title';
        const actions = document.createElement('div');
        actions.className = 'gltf-json-modal-actions';
        const download = document.createElement('button');
        download.type = 'button';
        download.className = 'gis-button';
        download.textContent = 'Download';
        const close = document.createElement('button');
        close.type = 'button';
        close.className = 'gis-button';
        close.textContent = 'Close';
        actions.append(download, close);
        header.append(heading, actions);

        const tree = new JsonTree();
        card.append(header, tree.element);
        overlay.appendChild(card);
        document.body.appendChild(overlay);

        jsonModal = { overlay, card, heading, tree, title: '', value: null };

        const hide = () => {
            overlay.hidden = true;
        };
        close.addEventListener('click', hide);
        overlay.addEventListener('mousedown', (event) => {
            if (event.target === overlay) {
                hide();
            }
        });
        document.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && !overlay.hidden) {
                hide();
            }
        });
        download.addEventListener('click', () => {
            const blob = new Blob([JSON.stringify(jsonModal.value, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = jsonFileName(jsonModal.title);
            document.body.appendChild(link);
            link.click();
            link.remove();
            setTimeout(() => URL.revokeObjectURL(url), 0);
        });
    }

    jsonModal.title = title ?? '';
    jsonModal.value = value;
    jsonModal.heading.textContent = jsonModal.title;
    jsonModal.card.setAttribute('aria-label', jsonModal.title);
    jsonModal.tree.setData(value, null);
    jsonModal.overlay.hidden = false;
}
