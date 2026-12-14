// Owner: DiGi.GLTF.WebAPI (DiGi.GLTF.WebAPI/wwwroot/js/gltf-edit-core.js). Edit this file ONLY here: every
// host receives a build-time copy (CopyGLTFViewerAssets target, DiGi.GLTF.WebAPI README.md), so an edit made
// in a copy is overwritten by the next build.
//
// DiGi.GLTF.WebAPI - the edit-mode engine of the 3D View (DiGi.GLTF.WebAPI#3). No host knowledge: a page passes
// a GltfViewer, its container, the six endpoint URLs and a CommandRegistry filled by gltf-edit-commands.js.
// - EditDocument: the View3D JSON (objects by Guid) with an undo/redo stack, one entry per committed command.
// - EditService: the server adapter (view3d/edit document, glb, create, move, rotate, boolean); every call is
//   reported in the status terminal with its elapsed time, refusals are read with http-refusal.js.
// - CommandRegistry: commands by name, alias or tool name; listTools() in the Anthropic tool format.
// - CommandRunner: the Rhino-like state machine - one active command, steps selectObjects | object | point |
//   points | number | option | workPlane; Enter / Esc / right-click; pre-selection; an empty Enter repeats
//   the last command; Ctrl+Z / Ctrl+Y; Delete; typing goes to the command line.
// - Point input: projection onto the work plane; typed x,y[,z] (work plane), w x,y,z (world), @dx,dy[,dz]
//   (relative), d<a (polar, degrees), a bare number (distance lock); Ortho (F8 or Shift); snaps End, Mid, Vertex
//   and Grid with a marker and label.
// - Work plane and document coordinate system: frames { origin, axisX, axisY, normal } drawn in the viewer
//   overlay as origin and X / Y / Z axes (red / green / blue) plus the grid of the active work plane.
// - createEditSession(...) returns the session: { listTools, runTool, document, runner, ... }; a host exposes it
//   (e.g. window.digiEdit) so tests and an agent drive the same code as the panels and the command line.
// World points and vectors are DiGi [x, y, z] arrays (Z up); angles are degrees.

import * as THREE from 'three';
import { reportStatus, updateLastStatus, formatElapsed, GltfStatusTerminal } from 'gltf-viewer-core';
import { refusalMessage } from 'http-refusal';

export const SNAP_KINDS = ['End', 'Mid', 'Vertex', 'Grid'];
const SNAP_RADIUS_PX = 12;
const GRID_LINES = 20;
const AXIS_COLORS = [0xe5484d, 0x30a46c, 0x3e63dd];
const PREVIEW_COLOR = 0xffc857;
const EPSILON = 1e-9;

export const TYPES = {
    View3D: 'DiGi.GLTF.Classes.View3D,DiGi.GLTF',
    View3DObject: 'DiGi.GLTF.Classes.View3DObject,DiGi.GLTF',
    View3DLighting: 'DiGi.GLTF.Classes.View3DLighting,DiGi.GLTF',
    View3DSettings: 'DiGi.GLTF.Classes.View3DSettings,DiGi.GLTF',
    GLTFCamera: 'DiGi.GLTF.Classes.GLTFCamera,DiGi.GLTF',
    Point3D: 'DiGi.Geometry.Spatial.Classes.Point3D,DiGi.Geometry',
    Vector3D: 'DiGi.Geometry.Spatial.Classes.Vector3D,DiGi.Geometry',
    Plane: 'DiGi.Geometry.Spatial.Classes.Plane,DiGi.Geometry',
    CoordinateSystem3D: 'DiGi.Geometry.Spatial.Classes.CoordinateSystem3D,DiGi.Geometry'
};

// Viewer defaults mirrored from DiGi.GLTF Constants.Default.
export const DEFAULTS = { azimuth: 144, altitude: 49, intensity: 2.4, ambientIntensity: 0.6, fog: 0.1, gridSpacing: 1 };

// ---- Vector math (double precision, arrays) -------------------------------------------------------

export const vec = {
    add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
    sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    scale: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
    length: (a) => Math.hypot(a[0], a[1], a[2]),
    distance: (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]),
    unit: (a) => {
        const length = Math.hypot(a[0], a[1], a[2]);
        return length > EPSILON ? [a[0] / length, a[1] / length, a[2] / length] : null;
    },
    lerp: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
    isPoint: (value) => Array.isArray(value) && value.length === 3 && value.every((x) => typeof x === 'number' && Number.isFinite(x))
};

// ---- Frames (work planes, coordinate systems) ------------------------------------------------------

// An orthonormal frame from an origin, an X direction and a direction in the plane; null when degenerate.
export function frame(origin, axisX, axisY) {
    const x = vec.unit(axisX ?? [1, 0, 0]);
    const normal = x ? vec.unit(vec.cross(x, axisY ?? [0, 1, 0])) : null;
    if (!x || !normal || !vec.isPoint(origin)) {
        return null;
    }
    return { origin: [...origin], axisX: x, axisY: vec.cross(normal, x), normal };
}

export const WORLD_XY = frame([0, 0, 0], [1, 0, 0], [0, 1, 0]);

// A frame at origin with the given normal; X is world X projected onto the plane (world Y when X is parallel
// to the normal), as the work plane picked from a face.
export function frameFromNormal(origin, normal) {
    const n = vec.unit(normal);
    if (!n) {
        return null;
    }
    let x = vec.sub([1, 0, 0], vec.scale(n, n[0]));
    if (vec.length(x) < 1e-6) {
        x = vec.sub([0, 1, 0], vec.scale(n, n[1]));
    }
    return frame(origin, x, vec.cross(n, x));
}

export function toLocal(f, point) {
    const d = vec.sub(point, f.origin);
    return [vec.dot(d, f.axisX), vec.dot(d, f.axisY), vec.dot(d, f.normal)];
}

export function fromLocal(f, local) {
    return vec.add(f.origin, vec.add(vec.scale(f.axisX, local[0]), vec.add(vec.scale(f.axisY, local[1]), vec.scale(f.normal, local[2] ?? 0))));
}

export function directionFromLocal(f, local) {
    return vec.add(vec.scale(f.axisX, local[0]), vec.add(vec.scale(f.axisY, local[1]), vec.scale(f.normal, local[2] ?? 0)));
}

// Intersection of a ray { origin, direction } with a frame's plane, or null (parallel or behind).
export function rayPlane(ray, f) {
    const denominator = vec.dot(ray.direction, f.normal);
    if (Math.abs(denominator) < EPSILON) {
        return null;
    }
    const t = vec.dot(vec.sub(f.origin, ray.origin), f.normal) / denominator;
    return t < 0 ? null : vec.add(ray.origin, vec.scale(ray.direction, t));
}

// Parameter t of the point of the line origin + t * direction (direction unit) closest to a ray.
export function rayLineParameter(ray, origin, direction) {
    const w = vec.sub(origin, ray.origin);
    const b = vec.dot(direction, ray.direction);
    const denominator = 1 - b * b;
    if (Math.abs(denominator) < EPSILON) {
        return null;
    }
    return (b * vec.dot(ray.direction, w) - vec.dot(direction, w)) / denominator;
}

export function framesEqual(a, b) {
    return !!a && !!b && vec.distance(a.origin, b.origin) < 1e-9 && vec.distance(a.axisX, b.axisX) < 1e-9 && vec.distance(a.normal, b.normal) < 1e-9;
}

// A frame from the tool-input form { origin, axisX, axisY } (agent input) or a frame; null when invalid.
export function frameOfInput(value) {
    if (!value) {
        return null;
    }
    return frame(value.origin, value.axisX, value.axisY ?? (value.normal ? vec.cross(value.normal, value.axisX) : null));
}

// The request form of a frame for view3d/edit/create.
export function planeRequest(f) {
    return f ? { Origin: f.origin, AxisX: f.axisX, AxisY: f.axisY } : undefined;
}

// ---- DiGi JSON ---------------------------------------------------------------------------------------

export function pointOf(json) {
    return json && Number.isFinite(json.X) && Number.isFinite(json.Y) && Number.isFinite(json.Z) ? [json.X, json.Y, json.Z] : null;
}

export function pointJson(point) {
    return { _type: TYPES.Point3D, X: point[0], Y: point[1], Z: point[2] };
}

export function vectorJson(vector) {
    return { _type: TYPES.Vector3D, X: vector[0], Y: vector[1], Z: vector[2] };
}

// DiGi Plane JSON { Origin, AxisY, Normal } -> frame (X = Y x Normal).
export function frameOfPlaneJson(json) {
    const origin = pointOf(json?.Origin);
    const axisY = pointOf(json?.AxisY);
    const normal = pointOf(json?.Normal);
    return origin && axisY && normal ? frame(origin, vec.cross(axisY, normal), axisY) : null;
}

export function planeJson(f) {
    return { _type: TYPES.Plane, AxisY: vectorJson(f.axisY), Normal: vectorJson(f.normal), Origin: pointJson(f.origin) };
}

// DiGi CoordinateSystem3D JSON { Origin, AxisY, AxisZ } -> frame.
export function frameOfCoordinateSystemJson(json) {
    const origin = pointOf(json?.Origin);
    const axisY = pointOf(json?.AxisY);
    const axisZ = pointOf(json?.AxisZ);
    return origin && axisY && axisZ ? frame(origin, vec.cross(axisY, axisZ), axisY) : null;
}

export function coordinateSystemJson(f) {
    return { _type: TYPES.CoordinateSystem3D, AxisY: vectorJson(f.axisY), AxisZ: vectorJson(f.normal), Origin: pointJson(f.origin) };
}

// The short type name of a DiGi object ("DiGi.Geometry.Spatial.Classes.Point3D,DiGi.Geometry" -> "Point3D").
export function typeName(json) {
    const type = typeof json?._type === 'string' ? json._type : '';
    const name = type.split(',')[0];
    return name.substring(name.lastIndexOf('.') + 1);
}

// The plane of a planar geometry JSON: a Plane, a planar curve or face (Plane member) or an extrusion's surface.
export function geometryFrame(geometry) {
    if (!geometry) {
        return null;
    }
    if (typeName(geometry) === 'Plane') {
        return frameOfPlaneJson(geometry);
    }
    return frameOfPlaneJson(geometry.Plane) ?? frameOfPlaneJson(geometry.Surface?.Plane) ?? null;
}

export const SOLID_TYPES = ['PolygonalFaceExtrusion', 'Polyhedron'];
export const CLOSED_PLANAR_TYPES = ['Polygon3D', 'Rectangle3D', 'Triangle3D', 'PolygonalFace3D'];

export function newGuid() {
    if (globalThis.crypto?.randomUUID) {
        return crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = Math.random() * 16 | 0;
        return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
    });
}

// ---- EditDocument ------------------------------------------------------------------------------------

export function emptyView3D(name = null) {
    return { _type: TYPES.View3D, Name: name, Camera: null, Lighting: null, Settings: null, DocumentCoordinateSystem: null, WorkPlane: null, Objects: [] };
}

// The View3D JSON with its objects; one undo entry per commit (a snapshot of the objects). Events on the
// document: 'change' { label, added, removed, replaced } after a commit, undo or redo.
export class EditDocument extends EventTarget {
    constructor(view3D = null) {
        super();
        this.undoStack = [];
        this.redoStack = [];
        this.setView3D(view3D);
    }

    // Replaces the whole document (a load or a Clear); clears the undo history.
    setView3D(view3D) {
        const value = view3D ? structuredClone(view3D) : emptyView3D();
        value._type = value._type ?? TYPES.View3D;
        value.Objects = Array.isArray(value.Objects) ? value.Objects.filter((o) => o && o.Guid && o.Geometry) : [];
        this.view3D = value;
        this.undoStack = [];
        this.redoStack = [];
        this.dispatchEvent(new CustomEvent('change', { detail: { label: 'Load', added: value.Objects.map((o) => o.Guid), removed: [], replaced: [] } }));
    }

    getView3D() {
        return structuredClone(this.view3D);
    }

    get objects() {
        return this.view3D.Objects;
    }

    getObject(guid) {
        return this.view3D.Objects.find((o) => o.Guid === guid) ?? null;
    }

    getObjects(guids) {
        return (guids ?? []).map((guid) => this.getObject(guid)).filter((o) => o !== null);
    }

    // One committed change: { add: [View3DObject], replace: [View3DObject] (by Guid), remove: [Guid] }.
    apply({ add = [], replace = [], remove = [] } = {}, label = 'Edit') {
        this.undoStack.push({ label, objects: structuredClone(this.view3D.Objects) });
        this.redoStack = [];

        const removed = new Set(remove);
        const replacements = new Map(replace.map((o) => [o.Guid, o]));
        this.view3D.Objects = this.view3D.Objects
            .filter((o) => !removed.has(o.Guid))
            .map((o) => replacements.has(o.Guid) ? structuredClone(replacements.get(o.Guid)) : o);
        for (const object of add) {
            this.view3D.Objects.push(structuredClone(object));
        }

        this.dispatchEvent(new CustomEvent('change', { detail: { label, added: add.map((o) => o.Guid), removed: [...removed], replaced: [...replacements.keys()] } }));
    }

    get canUndo() {
        return this.undoStack.length > 0;
    }

    get canRedo() {
        return this.redoStack.length > 0;
    }

    undo() {
        return this.step(this.undoStack, this.redoStack, 'Undo');
    }

    redo() {
        return this.step(this.redoStack, this.undoStack, 'Redo');
    }

    step(from, to, verb) {
        const entry = from.pop();
        if (!entry) {
            return null;
        }
        to.push({ label: entry.label, objects: structuredClone(this.view3D.Objects) });
        this.view3D.Objects = entry.objects;
        this.dispatchEvent(new CustomEvent('change', { detail: { label: `${verb} ${entry.label}`, added: [], removed: [], replaced: [] } }));
        return entry.label;
    }
}

// ---- EditService -------------------------------------------------------------------------------------

export class EditError extends Error {
    constructor(message, status = 0) {
        super(message);
        this.name = 'EditError';
        this.status = status;
    }
}

// The server adapter. urls: { documentUrl, glbUrl, createUrl, moveUrl, rotateUrl, booleanUrl }, typically read
// from data-edit-*-url attributes of the viewer container (EditService.fromDataset).
export class EditService {
    // urls: { documentUrl, glbUrl, createUrl, moveUrl, rotateUrl, booleanUrl, summaryHeader? } - summaryHeader names
    // the response header carrying the conversion summary of glb.
    constructor(urls = {}) {
        this.urls = { ...urls };
        this.summaryHeader = urls.summaryHeader ?? 'DiGi-View3D-Summary';
    }

    static fromDataset(element) {
        const data = element?.dataset ?? {};
        return new EditService({
            documentUrl: data.editDocumentUrl,
            glbUrl: data.editGlbUrl,
            createUrl: data.editCreateUrl,
            moveUrl: data.editMoveUrl,
            rotateUrl: data.editRotateUrl,
            booleanUrl: data.editBooleanUrl,
            summaryHeader: data.summaryHeader
        });
    }

    async request(label, url, init, kind = 'json', quiet = false) {
        if (!url) {
            throw new EditError(`${label}: no endpoint URL configured.`);
        }
        const start = performance.now();
        if (!quiet) {
            reportStatus(`${label}...`);
        }

        let response;
        try {
            response = await fetch(url, init);
        } catch (error) {
            updateLastStatus(`${label} failed: ${error?.message ?? 'network error'}`);
            throw new EditError(`${label} failed: ${error?.message ?? 'network error'}`);
        }

        if (!response.ok) {
            const message = await refusalMessage(response);
            const text = `${label} refused (${response.status})${message ? `: ${message}` : ''}`;
            if (!quiet) {
                updateLastStatus(text);
            }
            throw new EditError(message || text, response.status);
        }

        const result = response.status === 204 ? null : (kind === 'binary' ? await response.arrayBuffer() : await response.json());
        if (!quiet) {
            updateLastStatus(`${label} (${formatElapsed(start)})`);
        }
        return { result, response };
    }

    json(body) {
        return { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
    }

    // files: [{ name, text }] or File objects -> View3D JSON; a 422 (not geometry-only) throws an EditError with status 422.
    async document(files) {
        const formData = new FormData();
        for (const file of files ?? []) {
            if (file instanceof Blob) {
                formData.append('files', file, file.name ?? 'file.json');
            } else {
                formData.append('files', new Blob([file.text], { type: 'application/json' }), file.name);
            }
        }
        return (await this.request(`Reading ${files?.length ?? 0} file(s)`, this.urls.documentUrl, { method: 'POST', body: formData })).result;
    }

    // View3D JSON -> { buffer (ArrayBuffer or null when nothing is drawable), summary (the parsed conversion
    // summary header, or null) }.
    async glb(view3D, quiet = false) {
        const { result, response } = await this.request('Drawing', this.urls.glbUrl, this.json(view3D), 'binary', quiet);
        let summary = null;
        try {
            summary = JSON.parse(response.headers.get(this.summaryHeader) ?? 'null');
        } catch {
            summary = null;
        }
        return { buffer: result && result.byteLength > 0 ? result : null, summary };
    }

    async create(request) {
        return (await this.request(`Creating ${request.Type}`, this.urls.createUrl, this.json(request))).result;
    }

    async move(objects, vector) {
        return (await this.request(`Moving ${objects.length} object(s)`, this.urls.moveUrl, this.json({ Objects: objects, Vector: vector }))).result?.Objects ?? [];
    }

    async rotate(objects, origin, axis, angle) {
        return (await this.request(`Rotating ${objects.length} object(s)`, this.urls.rotateUrl, this.json({ Objects: objects, Origin: origin, Axis: axis, Angle: angle }))).result?.Objects ?? [];
    }

    async boolean(operation, objects, objectsSecond = null) {
        const url = `${this.urls.booleanUrl}${this.urls.booleanUrl?.includes('?') ? '&' : '?'}operation=${encodeURIComponent(operation)}`;
        const body = objectsSecond ? { Objects: objects, Objects_Second: objectsSecond } : { Objects: objects };
        return (await this.request(`Boolean ${operation}`, url, this.json(body))).result ?? { Objects: [], Removed: [] };
    }
}

// ---- CommandRegistry ---------------------------------------------------------------------------------

// A command: { name, aliases[], toolName, group, panel ('Create' | 'Modify' | null), icon, label, description,
// inputSchema, steps[], execute(session, input) }. execute never touches the DOM; steps only collect input.
export class CommandRegistry {
    constructor() {
        this.commands = [];
        this.byName = new Map();
        this.byTool = new Map();
    }

    register(command) {
        if (!command?.name || typeof command.execute !== 'function') {
            throw new Error('A command needs a name and an execute function.');
        }
        const value = { aliases: [], steps: [], panel: null, ...command };
        for (const key of [value.name, ...value.aliases]) {
            const lower = key.toLowerCase();
            if (this.byName.has(lower)) {
                throw new Error(`Command name '${key}' is registered twice.`);
            }
            this.byName.set(lower, value);
        }
        if (value.toolName) {
            this.byTool.set(value.toolName, value);
        }
        this.commands.push(value);
        return value;
    }

    get(name) {
        return this.byName.get(String(name ?? '').toLowerCase()) ?? null;
    }

    getTool(toolName) {
        return this.byTool.get(toolName) ?? null;
    }

    list(panel = undefined) {
        return panel === undefined ? [...this.commands] : this.commands.filter((c) => c.panel === panel);
    }

    // Command names and aliases, for command-line completion.
    names() {
        return this.commands.flatMap((c) => [c.name, ...c.aliases]);
    }

    // Every command with a tool name, in the Anthropic tool format.
    listTools() {
        return this.commands
            .filter((c) => c.toolName)
            .map((c) => ({ name: c.toolName, description: c.description ?? c.label ?? c.name, input_schema: c.inputSchema ?? { type: 'object', properties: {} } }));
    }
}

// A point is declared as { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 }.
export function isPointSchema(schema) {
    return schema?.type === 'array' && schema.items?.type === 'number' && schema.minItems === 3 && schema.maxItems === 3;
}

// Minimal JSON-schema check of tool input: required members, types of the declared members, point arrays.
export function validateInput(schema, input) {
    const errors = [];
    const properties = schema?.properties ?? {};
    for (const key of schema?.required ?? []) {
        if (input[key] === undefined || input[key] === null) {
            errors.push(`'${key}' is required`);
        }
    }
    for (const [key, property] of Object.entries(properties)) {
        const value = input[key];
        if (value === undefined || value === null) {
            continue;
        }
        if (property.type === 'number' && !Number.isFinite(value)) {
            errors.push(`'${key}' must be a number`);
        } else if (property.type === 'string' && typeof value !== 'string') {
            errors.push(`'${key}' must be a string`);
        } else if (property.type === 'boolean' && typeof value !== 'boolean') {
            errors.push(`'${key}' must be a boolean`);
        } else if (property.type === 'array') {
            if (!Array.isArray(value)) {
                errors.push(`'${key}' must be an array`);
            } else if (isPointSchema(property) && !vec.isPoint(value)) {
                errors.push(`'${key}' must be [x, y, z]`);
            } else if (isPointSchema(property.items) && !value.every(vec.isPoint)) {
                errors.push(`'${key}' must be an array of [x, y, z]`);
            } else if (property.minItems && value.length < property.minItems) {
                errors.push(`'${key}' needs at least ${property.minItems} items`);
            }
        } else if (property.type === 'object' && (typeof value !== 'object' || Array.isArray(value))) {
            errors.push(`'${key}' must be an object`);
        }
    }
    return errors;
}

// ---- Typed input -------------------------------------------------------------------------------------

const NUMBER = '[-+]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][-+]?\\d+)?';
const COORDINATES = new RegExp(`^(${NUMBER}),(${NUMBER})(?:,(${NUMBER}))?$`);
const POLAR = new RegExp(`^(${NUMBER})<(${NUMBER})$`);
const BARE = new RegExp(`^(${NUMBER})$`);

// Parses typed point input: x,y[,z] in the work plane, w x,y,z in world coordinates, @ relative to the base,
// d<a polar from the base (angle in degrees in the work plane), a bare number = { distance } (distance lock).
// Returns { point } | { distance } | null.
export function parsePointInput(text, { plane = WORLD_XY, base = null } = {}) {
    let value = String(text ?? '').replace(/\s+/g, '');
    if (value === '') {
        return null;
    }
    let world = false;
    let relative = false;
    if (/^w/i.test(value)) {
        world = true;
        value = value.substring(1);
    }
    if (value.startsWith('@')) {
        relative = true;
        value = value.substring(1);
    }

    const polar = POLAR.exec(value);
    if (polar) {
        if (!base) {
            return null;
        }
        const distance = Number(polar[1]);
        const angle = Number(polar[2]) * Math.PI / 180;
        const axes = world ? WORLD_XY : plane;
        return { point: vec.add(base, directionFromLocal(axes, [distance * Math.cos(angle), distance * Math.sin(angle), 0])) };
    }

    const coordinates = COORDINATES.exec(value);
    if (coordinates) {
        const local = [Number(coordinates[1]), Number(coordinates[2]), coordinates[3] === undefined ? 0 : Number(coordinates[3])];
        if (relative) {
            if (!base) {
                return null;
            }
            return { point: vec.add(base, world ? local : directionFromLocal(plane, local)) };
        }
        return { point: world ? local : fromLocal(plane, local) };
    }

    const bare = BARE.exec(value);
    if (bare && !world && !relative) {
        return { distance: Number(bare[1]) };
    }
    return null;
}

export function parseNumber(text) {
    const value = String(text ?? '').trim();
    return BARE.test(value) ? Number(value) : null;
}

// ---- CommandRunner -----------------------------------------------------------------------------------

// Step kinds:
// - selectObjects { key, prompt, filter?(object), min?, clearSelection? }: the viewer's normal selection, Enter accepts.
// - object { key, prompt, filter?(object), hitKey? }: one click on an object (its Guid; the hit under hitKey).
// - point { key, prompt, base?(input), optional?, options? }: one point (click, snap or typed).
// - points { key, prompt, min, closed? }: points until Enter; option Undo removes the last one.
// - number { key, prompt, default?, axis?(input) -> { origin, direction }, onPoint?(point, input), options? }: typed;
//   with axis a click along the axis gives the signed distance; with onPoint a click is handed to the step.
// - option { key, prompt, options[], default }: a choice; Enter keeps the default.
// - workPlane { key, pickOnly? }: Work plane ( Document  Pick ); Enter = Document (the active work plane).
// Every step may declare when(input) to be skipped, preview(input, current, session) -> { lines: [[p...]...] },
// ghost(input, current, session) -> THREE.Matrix4 (world) for a Move/Rotate ghost of input.objectIds, and
// onOption(value, input, runner) for its own options (return true when handled).
export class CommandRunner extends EventTarget {
    constructor(session) {
        super();
        this.session = session;
        this.active = null;
        this.busy = false;
        this.lastCommand = null;
        this.tracked = null;
        this.shiftDown = false;
    }

    get running() {
        return this.active !== null || this.busy;
    }

    get step() {
        return this.active ? this.active.steps[this.active.stepIndex] ?? null : null;
    }

    // Starts a command interactively (panel button, command line, Delete key).
    start(nameOrCommand) {
        const command = typeof nameOrCommand === 'string' ? this.session.registry.get(nameOrCommand) : nameOrCommand;
        if (!command) {
            reportStatus(`Unknown command: ${nameOrCommand}`);
            return false;
        }
        if (this.busy) {
            reportStatus(`${command.name}: wait for the running command to finish`);
            return false;
        }
        if (this.active) {
            this.cancel(true);
        }

        this.session.terminal?.echo(command.name);
        this.lastCommand = command;
        this.active = { command, steps: command.steps ?? [], stepIndex: -1, input: {}, points: [], ghost: null, preselected: false, lockDistance: null };
        this.dispatchEvent(new CustomEvent('commandstart', { detail: { name: command.name } }));
        this.session.refreshSnapCache();
        this.nextStep();
        return true;
    }

    nextStep() {
        const active = this.active;
        if (!active) {
            return;
        }
        this.clearTransient();
        do {
            active.stepIndex++;
        } while (active.stepIndex < active.steps.length && active.steps[active.stepIndex].when && !active.steps[active.stepIndex].when(active.input, this.session));

        if (active.stepIndex >= active.steps.length) {
            this.finish();
            return;
        }
        this.enterStep(this.step);
    }

    enterStep(step) {
        const active = this.active;
        active.points = [];
        active.lockDistance = null;
        const viewer = this.session.viewer;

        if (step.kind === 'selectObjects') {
            const isFirst = active.steps.findIndex((s) => s.kind === 'selectObjects' || s.kind === 'object') === active.stepIndex;
            const selection = this.session.getSelection().filter((guid) => this.accepts(step, guid));
            if (isFirst && !active.preselected && selection.length >= (step.min ?? 1)) {
                active.preselected = true;
                active.input[step.key] = selection;
                this.nextStep();
                return;
            }
            if (!isFirst) {
                viewer?.select([]);
            }
        } else if (step.kind === 'object') {
            const isFirst = active.steps.findIndex((s) => s.kind === 'selectObjects' || s.kind === 'object') === active.stepIndex;
            const selection = this.session.getSelection();
            if (isFirst && !active.preselected && selection.length === 1 && this.accepts(step, selection[0])) {
                active.preselected = true;
                active.input[step.key] = selection[0];
                this.nextStep();
                return;
            }
        }

        if (step.kind === 'workPlane' && step.pickOnly) {
            active.pickingPlane = true;
        }
        if (step.ghost && Array.isArray(active.input.objectIds) && viewer) {
            active.ghost = viewer.createObjectGhost(active.input.objectIds);
        }
        this.showPrompt();
    }

    accepts(step, guid) {
        const object = this.session.document.getObject(guid);
        return !!object && (!step.filter || step.filter(object));
    }

    showPrompt() {
        const step = this.step;
        if (!step) {
            this.session.terminal?.setPrompt('Command', []);
            this.dispatchEvent(new CustomEvent('prompt', { detail: { text: 'Command', options: [] } }));
            return;
        }

        const input = this.active.input;
        let text = typeof step.prompt === 'function' ? step.prompt(input, this.session) : (step.prompt ?? step.key);
        let options = typeof step.options === 'function' ? step.options(input, this.session) : [...(step.options ?? [])];
        switch (step.kind) {
            case 'points': {
                const count = this.active.points.length;
                text = `${text} (${count} point${count === 1 ? '' : 's'}${count >= (step.min ?? 1) ? ', Enter to finish' : ''})`;
                if (count > 0) {
                    options = ['Undo', ...options];
                }
                break;
            }
            case 'workPlane':
                text = step.pickOnly || this.active.pickingPlane ? 'Pick a planar face or a plane' : 'Work plane (Enter = Document)';
                options = step.pickOnly || this.active.pickingPlane ? [] : ['Document', 'Pick'];
                break;
            case 'option':
                options = (step.options ?? []).map((value) => ({ label: value, value, active: value === (input[step.key] ?? step.default) }));
                text = `${text} <${input[step.key] ?? step.default}>`;
                break;
            case 'number':
                if (step.default !== undefined) {
                    text = `${text} <${step.default}>`;
                }
                break;
            case 'selectObjects': {
                const count = this.session.getSelection().length;
                text = `${text}${count > 0 ? ` (${count} selected, Enter to accept)` : ''}`;
                break;
            }
            default:
                break;
        }
        if (this.session.settings.ortho) {
            text = `${text} [Ortho]`;
        }

        this.session.terminal?.setPrompt(text, options);
        this.dispatchEvent(new CustomEvent('prompt', { detail: { text, options } }));
    }

    // The plane points are projected on: the command's work plane, else the active work plane.
    plane() {
        return this.active?.input.workPlane ?? this.session.workPlane;
    }

    // The base point of the current step (rubber band, Ortho, relative and polar input).
    base() {
        const step = this.step;
        if (!step) {
            return null;
        }
        if (step.kind === 'points' && this.active.points.length > 0) {
            return this.active.points[this.active.points.length - 1];
        }
        return step.base ? step.base(this.active.input, this.session) ?? null : null;
    }

    // ---- Input sources -------------------------------------------------------------------------

    // Command-line input: { type: 'enter', text } | { type: 'escape' } | { type: 'option', value }.
    handleInput(item) {
        if (item.type === 'escape') {
            this.escape();
        } else if (item.type === 'option') {
            this.option(item.value);
        } else {
            this.text(item.text ?? '');
        }
    }

    text(value) {
        const text = String(value ?? '').trim();
        if (!this.active) {
            if (this.busy) {
                return;
            }
            if (text === '') {
                if (this.lastCommand) {
                    this.start(this.lastCommand);
                }
                return;
            }
            this.start(text);
            return;
        }

        const step = this.step;
        if (text !== '') {
            this.session.terminal?.echo(text);
        }
        if (text === '') {
            this.enter();
            return;
        }

        const options = typeof step.options === 'function' ? step.options(this.active.input, this.session) : (step.options ?? []);
        const choices = [...options.map((o) => typeof o === 'string' ? o : o.value), ...(step.kind === 'workPlane' ? ['Document', 'Pick'] : []), ...(step.kind === 'points' ? ['Undo'] : [])];
        const choice = choices.find((c) => String(c).toLowerCase() === text.toLowerCase());
        if (choice !== undefined) {
            this.option(choice);
            return;
        }

        if (step.kind === 'point' || step.kind === 'points') {
            const parsed = parsePointInput(text, { plane: this.plane(), base: this.base() });
            if (parsed?.point) {
                this.acceptPoint(parsed.point);
            } else if (parsed?.distance !== undefined && this.base()) {
                this.active.lockDistance = parsed.distance;
                reportStatus(`Distance locked to ${parsed.distance}`);
            } else {
                reportStatus(`Not a point: ${text}`);
            }
            return;
        }
        if (step.kind === 'number') {
            const number = parseNumber(text);
            if (number === null) {
                reportStatus(`Not a number: ${text}`);
                return;
            }
            this.active.input[step.key] = number;
            this.nextStep();
            return;
        }
        reportStatus(`Unexpected input: ${text}`);
    }

    // Enter (also right-click): finishes the step with its default.
    enter() {
        const active = this.active;
        if (!active) {
            this.text('');
            return;
        }
        const step = this.step;
        switch (step.kind) {
            case 'points':
                if (active.points.length >= (step.min ?? 1)) {
                    active.input[step.key] = [...active.points];
                    this.nextStep();
                } else {
                    reportStatus(`${active.command.name}: at least ${step.min ?? 1} points`);
                }
                return;
            case 'selectObjects': {
                const selection = this.session.getSelection().filter((guid) => this.accepts(step, guid));
                if (selection.length >= (step.min ?? 1)) {
                    active.input[step.key] = selection;
                    this.nextStep();
                } else {
                    reportStatus(`${active.command.name}: select at least ${step.min ?? 1} object(s)`);
                }
                return;
            }
            case 'workPlane':
                active.input[step.key] = this.session.workPlane;
                this.nextStep();
                return;
            case 'option':
                active.input[step.key] = active.input[step.key] ?? step.default;
                this.nextStep();
                return;
            case 'number':
                if (step.default !== undefined) {
                    active.input[step.key] = step.default;
                    this.nextStep();
                }
                return;
            case 'point':
                if (step.optional) {
                    active.input[step.key] = null;
                    this.nextStep();
                }
                return;
            default:
                return;
        }
    }

    option(value) {
        const active = this.active;
        const step = this.step;
        if (!active || !step) {
            return;
        }
        if (step.onOption && step.onOption(value, active.input, this) === true) {
            this.showPrompt();
            return;
        }
        if (step.kind === 'workPlane') {
            if (value === 'Pick') {
                active.pickingPlane = true;
                this.session.terminal?.setPrompt('Pick a planar face or a plane', []);
            } else {
                active.input[step.key] = this.session.workPlane;
                this.nextStep();
            }
            return;
        }
        if (step.kind === 'points' && value === 'Undo') {
            active.points.pop();
            this.updatePreview(this.tracked?.point ?? null);
            this.showPrompt();
            return;
        }
        if (step.kind === 'option') {
            active.input[step.key] = value;
            this.nextStep();
        }
    }

    escape() {
        if (this.active) {
            this.cancel();
        } else {
            this.session.viewer?.select([]);
        }
    }

    cancel(silent = false) {
        if (!this.active) {
            return;
        }
        const name = this.active.command.name;
        this.clearTransient();
        this.active = null;
        this.showPrompt();
        if (!silent) {
            reportStatus(`${name} cancelled`);
        }
        this.dispatchEvent(new CustomEvent('commandend', { detail: { name, cancelled: true } }));
    }

    acceptPoint(point) {
        const active = this.active;
        const step = this.step;
        if (step.kind === 'points') {
            active.points.push(point);
            active.lockDistance = null;
            this.session.addSnapPoint(point);
            if (step.max && active.points.length >= step.max) {
                active.input[step.key] = [...active.points];
                this.nextStep();
                return;
            }
            this.updatePreview(point);
            this.showPrompt();
            return;
        }
        if (step.kind === 'number' && step.axis) {
            const axis = step.axis(active.input, this.session);
            active.input[step.key] = vec.dot(vec.sub(point, axis.origin), axis.direction);
            this.nextStep();
            return;
        }
        if (step.kind === 'number' && step.onPoint) {
            // A click instead of a number: the step derives its value (or leaves it to a later step).
            const value = step.onPoint(point, active.input, this.session);
            if (value !== undefined) {
                active.input[step.key] = value;
            }
            this.session.addSnapPoint(point);
            this.nextStep();
            return;
        }
        active.input[step.key] = point;
        this.session.addSnapPoint(point);
        this.nextStep();
    }

    // ---- Pointer and keys (the viewer's interaction handler) -----------------------------------

    pointerMove(event) {
        this.shiftDown = event.shiftKey;
        const step = this.step;
        if (!step || this.busy) {
            return false;
        }
        if (step.kind === 'point' || step.kind === 'points' || (step.kind === 'number' && (step.axis || step.onPoint))) {
            this.tracked = this.trackPoint(event);
            this.session.showMarker(this.tracked);
            this.updatePreview(this.tracked?.point ?? null);
            return true;
        }
        return false;
    }

    pointerDown(event) {
        const step = this.step;
        if (!step || event.button !== 0) {
            return false;
        }
        return step.kind === 'point' || step.kind === 'points' || step.kind === 'object' || (step.kind === 'number' && !!(step.axis || step.onPoint)) || (step.kind === 'workPlane' && !!this.active.pickingPlane);
    }

    pointerUp(event) {
        const step = this.step;
        if (!step || event.button !== 0 || this.busy) {
            return false;
        }
        if (step.kind === 'point' || step.kind === 'points' || (step.kind === 'number' && (step.axis || step.onPoint))) {
            const tracked = this.trackPoint(event);
            if (tracked?.point) {
                this.acceptPoint(tracked.point);
            }
            return true;
        }
        if (step.kind === 'object') {
            const hit = this.session.viewer?.pickSurface(event);
            if (hit && this.accepts(step, hit.reference)) {
                this.active.input[step.key] = hit.reference;
                if (step.hitKey) {
                    this.active.input[step.hitKey] = hit;
                }
                this.nextStep();
            } else {
                reportStatus(hit ? 'That object cannot be used here' : 'Nothing picked');
            }
            return true;
        }
        if (step.kind === 'workPlane' && this.active.pickingPlane) {
            const plane = this.session.planeFromHit(this.session.viewer?.pickSurface(event));
            if (plane) {
                this.active.pickingPlane = false;
                this.active.input[step.key] = plane;
                this.nextStep();
            } else {
                reportStatus('Pick a planar face or a plane');
            }
            return true;
        }
        return false;
    }

    contextMenu() {
        if (!this.active) {
            return false;
        }
        this.enter();
        return true;
    }

    keyDown(event) {
        const key = event.key;
        const control = event.ctrlKey || event.metaKey;
        if (key === 'F8') {
            this.session.setOrtho(!this.session.settings.ortho);
            return true;
        }
        if (key === 'Enter') {
            this.enter();
            return true;
        }
        if (key === 'Escape') {
            this.escape();
            return !!this.active;
        }
        if (control && (key === 'z' || key === 'Z') && !this.running) {
            this.session.undo();
            return true;
        }
        if (control && (key === 'y' || key === 'Y') && !this.running) {
            this.session.redo();
            return true;
        }
        if (key === 'Delete' && !this.running && this.session.getSelection().length > 0) {
            this.start('Delete');
            return true;
        }
        // Typing anywhere in the view goes to the command line.
        if (key.length === 1 && !control && !event.altKey && this.session.terminal?.commandLineEnabled) {
            this.session.terminal.focusInput(key);
            return true;
        }
        return false;
    }

    // ---- Point tracking, previews -------------------------------------------------------------

    // The point under the pointer: an object snap within SNAP_RADIUS_PX, else the work-plane projection with
    // Ortho and Grid applied; a number step with an axis tracks the closest point on that axis instead.
    trackPoint(event) {
        const viewer = this.session.viewer;
        if (!viewer) {
            return null;
        }
        const step = this.step;
        const settings = this.session.settings;
        const ray = viewer.getPointerRay(event);

        if (step.kind === 'number' && step.axis) {
            const axis = step.axis(this.active.input, this.session);
            const t = rayLineParameter(ray, axis.origin, axis.direction);
            return t === null ? null : { point: vec.add(axis.origin, vec.scale(axis.direction, t)), snap: null };
        }

        const base = this.base();
        const position = viewer.containerPosition(event);
        let best = null;
        for (const candidate of this.session.snapCandidates()) {
            const screen = viewer.worldToScreen(candidate.point);
            if (!screen) {
                continue;
            }
            const distance = Math.hypot(screen.x - position.x, screen.y - position.y);
            if (distance <= SNAP_RADIUS_PX && (!best || distance < best.distance)) {
                best = { ...candidate, distance };
            }
        }

        let point;
        let snap = null;
        if (best) {
            point = best.point;
            snap = best.kind;
        } else {
            const plane = this.plane();
            point = rayPlane(ray, plane);
            if (!point) {
                return null;
            }
            let local = toLocal(plane, point);
            if ((settings.ortho || this.shiftDown) && base) {
                const baseLocal = toLocal(plane, base);
                const du = local[0] - baseLocal[0];
                const dv = local[1] - baseLocal[1];
                local = Math.abs(du) >= Math.abs(dv) ? [local[0], baseLocal[1], baseLocal[2]] : [baseLocal[0], local[1], baseLocal[2]];
            }
            if (settings.snaps.has('Grid') && settings.gridSpacing > 0) {
                const spacing = settings.gridSpacing;
                local = [Math.round(local[0] / spacing) * spacing, Math.round(local[1] / spacing) * spacing, local[2]];
                snap = 'Grid';
            }
            point = fromLocal(plane, local);
        }

        if (this.active.lockDistance !== null && base) {
            const direction = vec.unit(vec.sub(point, base));
            if (direction) {
                point = vec.add(base, vec.scale(direction, this.active.lockDistance));
                snap = `Distance ${this.active.lockDistance}`;
            }
        }
        return { point, snap };
    }

    updatePreview(current) {
        const active = this.active;
        const step = this.step;
        const session = this.session;
        session.clearPreview();
        if (!active || !step) {
            return;
        }

        const lines = [];
        if (step.kind === 'points') {
            const points = current ? [...active.points, current] : [...active.points];
            if (points.length > 1) {
                lines.push(step.closed && points.length > 2 ? [...points, points[0]] : points);
            }
        }
        const preview = step.preview ? step.preview(active.input, current, session, active.points) : null;
        if (preview?.lines) {
            lines.push(...preview.lines.filter((line) => line && line.length > 1 && line.every(vec.isPoint)));
        }
        if (!current && step.kind !== 'points') {
            return;
        }
        if (step.kind !== 'points' && !preview) {
            const base = this.base();
            if (base && current) {
                lines.push([base, current]);
            }
        }
        session.drawPreview(lines);

        if (active.ghost && step.ghost) {
            session.viewer?.setGhostTransform(active.ghost, current ? step.ghost(active.input, current, session) : null);
        }
    }

    clearTransient() {
        this.session.clearPreview();
        this.session.showMarker(null);
        this.tracked = null;
        if (this.active?.ghost) {
            this.session.viewer?.removeGhost(this.active.ghost);
            this.active.ghost = null;
        }
        if (this.active) {
            this.active.pickingPlane = false;
        }
    }

    // ---- Execution -----------------------------------------------------------------------------

    async finish() {
        const active = this.active;
        this.clearTransient();
        this.active = null;
        this.showPrompt();
        try {
            await this.execute(active.command, active.input);
        } catch (error) {
            reportStatus(`${active.command.name}: ${error?.message ?? error}`);
        }
    }

    // Runs a command with complete input (the end of the interactive steps, or runTool).
    async execute(command, input) {
        this.busy = true;
        const start = performance.now();
        this.dispatchEvent(new CustomEvent('executestart', { detail: { name: command.name } }));
        try {
            const result = await command.execute(this.session, input);
            this.dispatchEvent(new CustomEvent('commandend', { detail: { name: command.name, cancelled: false, result } }));
            if (command.panel) {
                reportStatus(`${command.name} done (${formatElapsed(start)})`);
            }
            return result;
        } catch (error) {
            this.dispatchEvent(new CustomEvent('commandend', { detail: { name: command.name, cancelled: false, error: error?.message ?? String(error) } }));
            throw error;
        } finally {
            this.busy = false;
        }
    }
}

// ---- Session -----------------------------------------------------------------------------------------

// Creates the edit session for one viewer container. options: { viewer, container, service, registry,
// terminal?, document?, gridVisible? }. The session owns the interaction handler of the viewer, the command
// line callbacks and the overlay content (work plane, grid, previews, snap marker); attachViewer moves it to a
// new viewer when the host recreates one. Returns the session object (see the members below).
export function createEditSession({ viewer = null, container, service, registry, terminal = null, document: editDocument = null } = {}) {
    const session = new EditSession({ container, service, registry, terminal, document: editDocument });
    if (viewer) {
        session.attachViewer(viewer);
    }
    return session;
}

export class EditSession extends EventTarget {
    constructor({ container, service, registry, terminal, document: editDocument }) {
        super();
        this.container = container;
        this.service = service;
        this.registry = registry;
        this.terminal = terminal ?? GltfStatusTerminal.attach(container, { commandLine: true });
        this.document = editDocument ?? new EditDocument();
        this.viewer = null;
        this.documentFrame = WORLD_XY;
        this.workPlane = WORLD_XY;
        this.settings = { ortho: false, snaps: new Set(['End', 'Mid', 'Vertex']), gridVisible: true, gridSpacing: DEFAULTS.gridSpacing };
        this.runner = new CommandRunner(this);
        this.snapCache = null;
        this.extraSnaps = [];
        this.summary = null;
        this.renderState = { running: null, pending: false, frame: false };
        this.planeGroup = null;
        this.previewGroup = null;

        this.marker = document.createElement('div');
        this.marker.className = 'gltf-edit-marker';
        this.marker.hidden = true;
        this.markerLabel = document.createElement('span');
        this.marker.appendChild(this.markerLabel);
        container.appendChild(this.marker);

        this.unsubscribeInput = this.terminal?.onInput((item) => this.runner.handleInput(item)) ?? null;
        this.terminal?.setCompletions(registry.names());
        this.terminal?.setPrompt('Command', []);

        this.onReady = () => {
            this.snapCache = null;
            this.drawPlanes();
            this.dispatchEvent(new CustomEvent('rendered'));
        };
        this.onSelectionChanged = () => {
            if (this.runner.step?.kind === 'selectObjects') {
                this.runner.showPrompt();
            }
            this.dispatchEvent(new CustomEvent('selectionchanged', { detail: { objectIds: this.getSelection() } }));
        };
        container.addEventListener('gltf-ready', this.onReady);
        container.addEventListener('gltf-selectionchanged', this.onSelectionChanged);
    }

    // Binds the session to a (new) viewer: interaction handler, overlay content.
    attachViewer(viewer) {
        if (this.viewer && this.viewer !== viewer) {
            this.detachViewer();
        }
        this.viewer = viewer;
        if (!viewer) {
            return;
        }
        viewer.setInteractionHandler({
            pointerDown: (event) => this.runner.pointerDown(event),
            pointerMove: (event) => this.runner.pointerMove(event),
            pointerUp: (event) => this.runner.pointerUp(event),
            keyDown: (event) => this.runner.keyDown(event),
            contextMenu: (event) => this.runner.contextMenu(event)
        });
        this.drawPlanes();
    }

    detachViewer() {
        this.runner.cancel(true);
        if (this.viewer && !this.viewer.disposed) {
            this.viewer.setInteractionHandler(null);
            this.clearPreview();
            this.disposeGroup('planeGroup');
        }
        this.planeGroup = null;
        this.previewGroup = null;
        this.viewer = null;
    }

    dispose() {
        this.detachViewer();
        this.unsubscribeInput?.();
        this.container.removeEventListener('gltf-ready', this.onReady);
        this.container.removeEventListener('gltf-selectionchanged', this.onSelectionChanged);
        this.marker.remove();
        this.terminal?.setPrompt('Command', []);
    }

    // ---- Tools ---------------------------------------------------------------------------------

    listTools() {
        return this.registry.listTools();
    }

    // Runs a tool without the UI: { ok: true, result } or { ok: false, error }. objectIds default to the
    // selection, workPlane to the active work plane ({ origin, axisX, axisY } in world coordinates).
    async runTool(name, input = {}) {
        const command = this.registry.getTool(name) ?? this.registry.get(name);
        if (!command) {
            return { ok: false, error: `Unknown tool '${name}'.` };
        }
        if (this.runner.busy) {
            return { ok: false, error: 'Another command is running.' };
        }
        this.runner.cancel(true);

        const prepared = { ...(input ?? {}) };
        const properties = command.inputSchema?.properties ?? {};
        if (properties.objectIds && (prepared.objectIds === undefined || prepared.objectIds === null)) {
            prepared.objectIds = this.getSelection();
        }
        const errors = validateInput(command.inputSchema, prepared);
        if (errors.length > 0) {
            return { ok: false, error: `${name}: ${errors.join('; ')}.` };
        }
        if (properties.workPlane) {
            const plane = prepared.workPlane ? frameOfInput(prepared.workPlane) : this.workPlane;
            if (!plane) {
                return { ok: false, error: `${name}: workPlane needs an origin and two non-parallel axes.` };
            }
            prepared.workPlane = plane;
        }

        try {
            const result = await this.runner.execute(command, prepared);
            return { ok: true, result: result ?? null };
        } catch (error) {
            return { ok: false, error: error?.message ?? String(error) };
        }
    }

    // ---- Document operations used by the commands ----------------------------------------------

    getSelection() {
        const references = this.viewer?.getSelectedReferences() ?? [];
        return references.filter((guid) => this.document.getObject(guid) !== null);
    }

    select(objectIds) {
        this.viewer?.selectReferences(objectIds ?? []);
        return this.getSelection();
    }

    // Commits a change to the document and redraws: { add, replace, remove }.
    async commit(change, label) {
        this.document.apply(change, label);
        await this.render();
    }

    async undo() {
        const label = this.document.undo();
        reportStatus(label ? `Undo ${label}` : 'Nothing to undo');
        if (label) {
            await this.render();
        }
        return label;
    }

    async redo() {
        const label = this.document.redo();
        reportStatus(label ? `Redo ${label}` : 'Nothing to redo');
        if (label) {
            await this.render();
        }
        return label;
    }

    // Redraws the document through view3d/edit/glb, keeping the view; renders requested while one is running
    // are coalesced into one more. session.summary holds the conversion summary of the last drawing.
    // frame: true frames the camera on the new scene (a first load) instead of keeping the view.
    async render({ frame = false } = {}) {
        this.renderState.frame = this.renderState.frame || frame;
        if (this.renderState.running) {
            this.renderState.pending = true;
            return this.renderState.running;
        }
        this.renderState.running = (async () => {
            try {
                do {
                    this.renderState.pending = false;
                    const { buffer, summary } = await this.service.glb(this.document.getView3D(), true);
                    this.summary = summary;
                    const preserveView = !this.renderState.frame;
                    this.renderState.frame = false;
                    if (this.viewer && !this.viewer.disposed) {
                        await this.viewer.loadGlb(buffer, { preserveView });
                    }
                } while (this.renderState.pending);
            } finally {
                this.renderState.running = null;
            }
        })();
        return this.renderState.running;
    }

    // ---- Planes --------------------------------------------------------------------------------

    // Sets the active work plane (a frame, or { origin, axisX, axisY }); null returns to the document plane.
    setWorkPlane(plane) {
        const value = plane ? (plane.normal ? plane : frameOfInput(plane)) : this.documentFrame;
        if (!value) {
            return false;
        }
        this.workPlane = value;
        this.drawPlanes();
        this.dispatchEvent(new CustomEvent('planechanged'));
        return true;
    }

    // Moves the document coordinate system; an active work plane that was the document plane follows it.
    setDocumentCoordinateSystem(plane) {
        const value = plane ? (plane.normal ? plane : frameOfInput(plane)) : WORLD_XY;
        if (!value) {
            return false;
        }
        const follows = framesEqual(this.workPlane, this.documentFrame);
        this.documentFrame = value;
        if (follows) {
            this.workPlane = value;
        }
        this.drawPlanes();
        this.dispatchEvent(new CustomEvent('planechanged'));
        return true;
    }

    // The frame of a pickSurface hit: a face gives the hit point and its normal; a Plane object (lines and points)
    // or any planar object gives its own plane.
    planeFromHit(hit) {
        if (!hit) {
            return null;
        }
        const object = this.document.getObject(hit.reference);
        if (object && (typeName(object.Geometry) === 'Plane' || !hit.normal)) {
            return geometryFrame(object.Geometry);
        }
        return hit.normal ? frameFromNormal(hit.point, hit.normal) : null;
    }

    setOrtho(enabled) {
        this.settings.ortho = !!enabled;
        reportStatus(`Ortho ${this.settings.ortho ? 'on' : 'off'}`);
        this.runner.showPrompt();
        this.dispatchEvent(new CustomEvent('settingschanged'));
    }

    setSnap(kind, enabled) {
        if (!SNAP_KINDS.includes(kind)) {
            return;
        }
        if (enabled) {
            this.settings.snaps.add(kind);
        } else {
            this.settings.snaps.delete(kind);
        }
        this.dispatchEvent(new CustomEvent('settingschanged'));
    }

    setGrid({ visible, spacing } = {}) {
        if (visible !== undefined) {
            this.settings.gridVisible = !!visible;
        }
        if (Number.isFinite(spacing) && spacing > 0) {
            this.settings.gridSpacing = spacing;
        }
        this.drawPlanes();
        this.dispatchEvent(new CustomEvent('settingschanged'));
    }

    // ---- Snaps ---------------------------------------------------------------------------------

    refreshSnapCache() {
        this.snapCache = null;
        this.extraSnaps = [];
    }

    addSnapPoint(point) {
        this.extraSnaps.push({ point, kind: 'End' });
    }

    snapCandidates() {
        const snaps = this.settings.snaps;
        if (!this.snapCache) {
            this.snapCache = [];
            for (const reference of this.viewer?.getReferences() ?? []) {
                const points = this.viewer.getObjectSnapPoints(reference);
                if (!points) {
                    continue;
                }
                points.ends.forEach((point) => this.snapCache.push({ point, kind: 'End' }));
                points.midpoints.forEach((point) => this.snapCache.push({ point, kind: 'Mid' }));
                points.vertices.forEach((point) => this.snapCache.push({ point, kind: 'Vertex' }));
            }
        }
        return [...this.snapCache, ...this.extraSnaps].filter((candidate) => snaps.has(candidate.kind));
    }

    // ---- Overlay -------------------------------------------------------------------------------

    disposeGroup(name) {
        const group = this[name];
        if (!group) {
            return;
        }
        group.parent?.remove(group);
        group.traverse((node) => {
            node.geometry?.dispose();
            node.material?.dispose();
        });
        this[name] = null;
    }

    lineSegments(points, color, { opacity = 1, depthTest = false } = {}) {
        const viewer = this.viewer;
        const positions = [];
        for (const point of points) {
            const scene = viewer.worldToScene(point);
            positions.push(scene.x, scene.y, scene.z);
        }
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        const material = new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity, depthTest, depthWrite: false, fog: false });
        const lines = new THREE.LineSegments(geometry, material);
        lines.renderOrder = 20;
        lines.frustumCulled = false;
        return lines;
    }

    // The active work plane (axes and grid) and, when it differs, the document coordinate system (axes).
    drawPlanes() {
        const viewer = this.viewer;
        if (!viewer || viewer.disposed) {
            return;
        }
        this.disposeGroup('planeGroup');
        const group = new THREE.Group();
        group.name = 'EditPlanes';

        const spacing = this.settings.gridSpacing;
        const axisLength = Math.max(1, spacing * 3);
        const addAxes = (f, opacity) => {
            [f.axisX, f.axisY, f.normal].forEach((axis, i) => {
                group.add(this.lineSegments([f.origin, vec.add(f.origin, vec.scale(axis, axisLength))], AXIS_COLORS[i], { opacity }));
            });
        };

        if (this.settings.gridVisible) {
            const extent = GRID_LINES * spacing;
            const points = [];
            for (let i = -GRID_LINES; i <= GRID_LINES; i++) {
                points.push(fromLocal(this.workPlane, [i * spacing, -extent, 0]), fromLocal(this.workPlane, [i * spacing, extent, 0]));
                points.push(fromLocal(this.workPlane, [-extent, i * spacing, 0]), fromLocal(this.workPlane, [extent, i * spacing, 0]));
            }
            const grid = this.lineSegments(points, 0x6f7d96, { opacity: 0.28, depthTest: true });
            grid.renderOrder = 1;
            group.add(grid);
        }
        addAxes(this.workPlane, 1);
        if (!framesEqual(this.workPlane, this.documentFrame)) {
            addAxes(this.documentFrame, 0.55);
        }

        viewer.overlay.add(group);
        this.planeGroup = group;
    }

    drawPreview(lines) {
        this.clearPreview();
        const viewer = this.viewer;
        if (!viewer || lines.length === 0) {
            return;
        }
        const points = [];
        for (const line of lines) {
            for (let i = 0; i + 1 < line.length; i++) {
                points.push(line[i], line[i + 1]);
            }
        }
        this.previewGroup = this.lineSegments(points, PREVIEW_COLOR);
        viewer.overlay.add(this.previewGroup);
    }

    clearPreview() {
        this.disposeGroup('previewGroup');
    }

    // Shows the tracked point as a marker with its snap label; null hides it.
    showMarker(tracked) {
        const screen = tracked?.point ? this.viewer?.worldToScreen(tracked.point) : null;
        if (!screen) {
            this.marker.hidden = true;
            return;
        }
        this.marker.hidden = false;
        this.marker.style.left = `${screen.x}px`;
        this.marker.style.top = `${screen.y}px`;
        this.marker.classList.toggle('gltf-edit-marker-snap', !!tracked.snap && tracked.snap !== 'Grid');
        this.markerLabel.textContent = tracked.snap ?? '';
    }

    // ---- View state ----------------------------------------------------------------------------

    // The view parts of a View3D from the viewer and the session (camera, lighting, settings, planes).
    getViewState() {
        const viewer = this.viewer;
        const camera = viewer?.getCameraState();
        const sun = viewer?.getSunState() ?? { azimuth: DEFAULTS.azimuth, altitude: DEFAULTS.altitude, intensity: DEFAULTS.intensity, ambientIntensity: DEFAULTS.ambientIntensity };
        const environment = viewer?.getEnvironmentState() ?? {};
        return {
            Camera: camera ? { _type: TYPES.GLTFCamera, Name: null, Position: pointJson(camera.position), Target: pointJson(camera.target), FieldOfView: camera.fieldOfView, AutoFrame: false } : null,
            Lighting: { _type: TYPES.View3DLighting, Azimuth: sun.azimuth, Altitude: sun.altitude, Intensity: sun.intensity, AmbientIntensity: sun.ambientIntensity },
            Settings: {
                _type: TYPES.View3DSettings,
                GizmoVisible: environment.gizmoVisible ?? true,
                TerrainVisible: environment.terrainVisible ?? true,
                GroundVisible: environment.groundVisible ?? true,
                TerminalVisible: environment.terminalVisible ?? true,
                ShadowsVisible: environment.shadowsVisible ?? true,
                Fog: environment.fog ?? DEFAULTS.fog,
                ViewRange: Number.isFinite(environment.viewRange) ? environment.viewRange : 'NaN',
                UnlitColors: viewer?.getUnlitColors() ?? false,
                GridVisible: this.settings.gridVisible,
                GridSpacing: this.settings.gridSpacing,
                Snaps: SNAP_KINDS.filter((kind) => this.settings.snaps.has(kind)),
                Ortho: this.settings.ortho
            },
            DocumentCoordinateSystem: framesEqual(this.documentFrame, WORLD_XY) ? null : coordinateSystemJson(this.documentFrame),
            WorkPlane: framesEqual(this.workPlane, this.documentFrame) ? null : planeJson(this.workPlane)
        };
    }

    // Applies the view parts of a View3D (missing parts keep the current state).
    applyViewState(view3D) {
        const viewer = this.viewer;
        const camera = view3D?.Camera;
        if (viewer && camera && camera.AutoFrame === false) {
            const position = pointOf(camera.Position);
            const target = pointOf(camera.Target);
            if (position && target) {
                viewer.setCameraState({ position, target, fieldOfView: camera.FieldOfView });
            }
        }

        const lighting = view3D?.Lighting;
        if (viewer && lighting) {
            viewer.setSun(lighting.Azimuth ?? DEFAULTS.azimuth, lighting.Altitude ?? DEFAULTS.altitude);
            viewer.setSunIntensity(lighting.Intensity ?? DEFAULTS.intensity);
            viewer.setAmbientIntensity(lighting.AmbientIntensity ?? DEFAULTS.ambientIntensity);
        }

        const settings = view3D?.Settings;
        if (settings) {
            if (viewer) {
                viewer.setGizmoVisible(settings.GizmoVisible ?? true);
                viewer.setTerrainVisible(settings.TerrainVisible ?? true);
                viewer.setShadowsVisible(settings.ShadowsVisible ?? true);
                viewer.setFog(settings.Fog ?? DEFAULTS.fog);
                if (Number.isFinite(Number(settings.ViewRange))) {
                    viewer.setViewRange(Number(settings.ViewRange));
                }
                viewer.setUnlitColors(!!settings.UnlitColors);
                viewer.statusTerminal?.setVisible(settings.TerminalVisible ?? true);
            }
            this.settings.gridVisible = settings.GridVisible ?? true;
            this.settings.gridSpacing = Number(settings.GridSpacing) > 0 ? Number(settings.GridSpacing) : DEFAULTS.gridSpacing;
            if (Array.isArray(settings.Snaps)) {
                this.settings.snaps = new Set(settings.Snaps.filter((kind) => SNAP_KINDS.includes(kind)));
            }
            this.settings.ortho = !!settings.Ortho;
        }

        this.documentFrame = frameOfCoordinateSystemJson(view3D?.DocumentCoordinateSystem) ?? WORLD_XY;
        this.workPlane = frameOfPlaneJson(view3D?.WorkPlane) ?? this.documentFrame;
        this.drawPlanes();
        this.dispatchEvent(new CustomEvent('settingschanged'));
    }

    // The document as a View3D with the current view state; selectionOnly keeps the selected objects only.
    exportView3D({ selectionOnly = false } = {}) {
        const view3D = { ...this.document.getView3D(), ...this.getViewState() };
        if (selectionOnly) {
            const selection = new Set(this.getSelection());
            view3D.Objects = view3D.Objects.filter((o) => selection.has(o.Guid));
        }
        return view3D;
    }

    // The bare geometries of the document (or of the selection), for a geometry-only export.
    exportGeometry({ selectionOnly = false } = {}) {
        const selection = selectionOnly ? new Set(this.getSelection()) : null;
        return this.document.objects.filter((o) => !selection || selection.has(o.Guid)).map((o) => structuredClone(o.Geometry));
    }
}
