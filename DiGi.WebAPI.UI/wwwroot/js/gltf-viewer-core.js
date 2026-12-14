// Owner: DiGi.GLTF.WebAPI (DiGi.GLTF.WebAPI/wwwroot/js/gltf-viewer-core.js). Edit this file ONLY here: every
// host receives a build-time copy (CopyGLTFViewerAssets target, DiGi.GLTF.WebAPI README.md), so an edit made
// in a copy is overwritten by the next build.
//
// DiGi.GLTF.WebAPI — generic, reusable 3D glTF viewer engine.
// Renders a GLTFScene payload (scene JSON + binary glTF) without any domain knowledge:
// - Rendering pipeline: WebGL canvas, ground plane + grid at world elevation Z = 0, shadows,
//   autoframing camera, frustum culling.
// - Batched payload support: geometry produced by the DiGi.GLTF batching pipeline arrives as one
//   merged mesh per alpha mode with per-vertex object ids (_OBJECTID) and an objectMap in the
//   scene extras. Individual objects are picked by decoding the id attribute at the raycast hit
//   and are highlighted by tinting their contiguous vertex color range - the whole scene renders
//   with one or two draw calls regardless of the object count.
// - Lines and points: the batched payload may add LINES and POINTS batches after the triangle
//   batches (node extras { batchIndex, kind, thickness | size }). WebGL ignores linewidth, so line
//   batches are drawn as screen-space quads (LineSegments2) of the batch thickness in CSS pixels;
//   point batches are round sprites of the batch size in CSS pixels, constant under zoom. Missing
//   or non-positive sizes use the defaults (lines 1 px, points 6 px). Both are unlit, show the
//   producer's colour bytes exactly, cast and receive no shade and are never in the BVH. One
//   selectable object may own several parts (objectMap entry ranges: a mesh, line sets and point
//   sets); hover, click, marquee, highlight, appearance and view-range culling treat all its
//   parts as the object. Lines pick within their thickness, points within their size (plus a
//   small tolerance); the nearest hit wins across meshes, lines and points. Lines and points are
//   drawn pulled towards the camera by their pixel width, so a line or point lying on a surface
//   (an edge set on its own faces, a point on the ground) is drawn whole instead of half hidden.
// - Legacy payload support: scenes with one glTF node per object keep working unchanged.
// - Revit-style navigation: middle mouse pans, Shift + middle mouse orbits, scroll wheel zooms.
// - Selection: left click selects a single object; left drag performs a directional marquee
//   (left-to-right = window selection of fully enclosed objects with a solid rectangle,
//   right-to-left = crossing selection of intersecting objects with a dashed rectangle).
//   While dragging, the objects the marquee would select are live-highlighted with the
//   selection tint; the preview updates on every pointer move for both directions.
// - Raycasting is accelerated with three-mesh-bvh when the optional module resolves; without it,
//   hover picking is throttled to keep the frame rate stable on large merged meshes.
// - ViewCube: a Revit-style navigation gizmo in the bottom-right corner. Its orientation mirrors
//   the main camera in real time; hovering highlights the face/edge/corner regions and clicking
//   one smoothly aligns the camera to that direction around the current orbit target.
// - Settings panel: built-in environment controls — "Show gizmo" and "Show ground" checkboxes
//   (both checked by default), a "Fog" slider (default 0.2) driving an exponential distance fog,
//   and a "View range" slider + numeric input (default 2000 m, or the scene-bound
//   data-view-range-min|max|default attributes of the container) that hides every object whose
//   center lies further from the scene center than the given radius (batched payloads are culled
//   by rebuilding the merged index buffer from the per-object contiguous index ranges; legacy
//   payloads toggle mesh visibility). The controls mount into a host-provided '#gltf-settings'
//   element when the page has one (the host owns the surrounding card/title/theming); otherwise
//   the engine creates its own collapsible panel docked to the left edge titled "Settings".
//   A host can withhold three settings with container attributes; each fixes its value as well:
//   data-terrain-setting="false" (no "Show terrain" row, terrain and ground always shown),
//   data-fog-setting="false" (no "Fog" slider, no fog at all) and data-view-range-setting="false"
//   (no "View range" control, the range is unlimited: nothing is culled by distance). The setters
//   (setTerrainVisible, setFog, setViewRange, also through a loaded View3D) keep those values.
// - Shade: the sun casts shadow-mapped shade from every object onto the ground plate and onto
//   the surrounding objects ("Show shade" checkbox, checked by default; setShadowsVisible()).
//   The shadow camera is an orthographic box fitted to the scene bounding sphere and anchored to
//   the scene center, so the depth map does not depend on the view camera: it is rendered on
//   change only (renderer.shadowMap.autoUpdate = false) and any mutation that alters caster
//   depth - sun angle, view-range/terrain culling, scope box planes, legacy mesh visibility -
//   must call requestShadowUpdate(). Navigation frames therefore pay nothing for the shade.
//   Payload meshes carry no NORMAL attribute, so the engine builds the shadow-bias normals itself
//   (prepareShadowNormals): per-face normals derived from the winding, averaged per vertex and
//   written once. The winding is consistent (DiGi.GLTF#1), so no per-sun re-orientation is needed;
//   the receiver shader normalises the vertex normal for its bias offset and the all-zero default
//   attribute would otherwise turn every shadow lookup into NaN.
// - Status terminal: a read-only task log docked to the bottom edge of the container, attached
//   by default for every view. One line (the most recent task) is visible; a snapping splitter
//   above the text area reveals earlier entries one full line per step, and a vertical scrollbar
//   appears once the area is expanded beyond three lines. Any code reports the current task via
//   the exported reportStatus(message) (or the 'gltf-status' document event); the boolean flag
//   data-status-terminal="false" on the container removes the text area and splitter entirely.
// - Scope box: a Revit-style manipulable clipping cuboid ("Scope Box" / "Scope Box visible"
//   checkboxes in the Settings panel). When enabled, six GPU clipping planes restrict rendering
//   to the box interior and geometry crossing the boundary is cut live (open cross-sections,
//   like a plain clipped view); context objects (surroundings) are clipped by the same planes.
//   Dragging an edge moves
//   the box, clicking an edge reveals per-face push/pull arrows and a rotate handle (rotation
//   is about the vertical axis, like Revit). Hiding the box (visible = false) keeps the
//   clipping and the caps active. The default box is centered on the scene; the container
//   attribute data-scope-box-size="halfX;halfY;zMin;zMax" (DiGi coordinates) overrides the
//   bounds-fit default per view; "halfX;halfY" fits the Z range to the buildings' elevation.
// Integration contract for consuming applications:
// - Events dispatched on the container element:
//   'gltf-ready'            detail: { objectCount }
//   'gltf-selectionchanged' detail: { references: string[] } (generic object identifiers)
//   'gltf-terminalresize'   detail: { height } (status terminal height in CSS pixels; 0 = hidden)
//   'gltf-scopeboxchanged'  detail: { enabled, visible, center, size, rotation } (DiGi coordinates)
// - Public API: frameScene(), frameSelection(), clearSelection(), getSunState(),
//   setSun(azimuth, altitude), setSunIntensity(value), setAmbientIntensity(value),
//   getUserData(reference), alignViewToDirection(direction), getEnvironmentState(),
//   setGizmoVisible(visible), setGroundVisible(visible), setShadowsVisible(visible), setFog(value),
//   setViewRange(meters), setScopeBoxEnabled(enabled), setScopeBoxVisible(visible), getScopeBoxState(),
//   setObjectAppearance(reference, { color, properties }), resetObjectAppearance(),
//   setUnlitColors(enabled), getUnlitColors(), dispose().
// - dispose() releases the viewer so the host can create a new one in the same container (e.g. on
//   every Load): it stops the render loop, removes the window/document listeners, the canvases,
//   the overlays and the Settings controls it created (a host '#gltf-settings' element is emptied,
//   not removed), and frees the GPU resources. The status terminal is left attached: the host owns
//   it (GltfStatusTerminal.attach). Listeners the host added to the container stay as well.
// - Unlit colours: setUnlitColors(true) makes every model material present its base colour with
//   no sun, ambient, shade or fog term (shade off, "Show shade" row locked) - an analysis result
//   then reads exactly its legend colour from every side; edge overlays, ground and context groups
//   keep their look. setUnlitColors(false) restores the lighting and the previous shade state.
// - Right-click context menu: built-in default behavior with "Fit view", "Fit selection"
//   (enabled only while objects are selected) and "Clear selection". Consuming applications may
//   extend the `contextMenuItems` array ({ label, action(), isEnabled() }) before the first open.
// - Edit hosts (DiGi.GLTF.WebAPI#3): loadGlb(buffer, { preserveView }) replaces the scene in place (a null
//   buffer shows an empty scene with ground, grid and lights); getCameraState() / setCameraState(state);
//   `overlay`, a THREE.Group outside every picking structure, with worldToScene(point) / sceneToWorld(vector),
//   worldMatrixToScene(matrix), getPointerRay(event), worldToScreen(point), pickSurface(event);
//   selectReferences(references) / getSelectedReferences() / getReferences() / getVisibleReferences();
//   getObjectSnapPoints(reference);
//   createObjectGhost(references) / setGhostTransform(ghost, matrix) / removeGhost(ghost);
//   setInteractionHandler(handler). World points are DiGi [x, y, z] arrays with the reference point applied.
// - Command line: GltfStatusTerminal.attach(container, { commandLine: true }) (or data-command-line="true")
//   adds a prompt row with option chips and an input box (setPrompt, onInput, setCompletions, echo, focusInput;
//   setCommandLineVisible hides it again, e.g. outside an edit mode).
// DiGi geometry is Z-up while three.js is Y-up: the loaded model is rotated -90deg
// around X, and any DiGi vector (x, y, z) maps to three.js world (x, z, -y).

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';

const LIGHT_TYPE = { UNDEFINED: 0, AMBIENT: 1, DIRECTIONAL: 2, POINT: 3 };

// Line thickness and point size in CSS pixels when the payload gives none (or a value <= 0), and
// the extra pick width in CSS pixels added to both, so a 1 px line can still be hovered and clicked.
const LINE_THICKNESS_DEFAULT = 1;
const POINT_SIZE_DEFAULT = 6;
const PICK_TOLERANCE_PX = 4;

// sRGB byte -> linear float. Line and point batches are unlit and present the producer's colour
// bytes exactly: the renderer encodes the linear value back to the same sRGB byte on output.
const SRGB_BYTE_TO_LINEAR = (() => {
    const table = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
        const value = i / 255;
        table[i] = value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
    }
    return table;
})();

const HOVER_TINT = { color: [96, 150, 255], strength: 0.35 };
const SELECTED_TINT = { color: [30, 107, 214], strength: 0.6 };
const HOVER_EMISSIVE = new THREE.Color(0x2c3e50);
const SELECTED_EMISSIVE = new THREE.Color(0x1e6bd6);

// Minimum pointer travel in pixels before a left drag becomes a marquee instead of a click.
const MARQUEE_THRESHOLD = 5;

// Edge overlays are skipped above this triangle count to avoid blocking the main thread.
const EDGES_TRIANGLE_LIMIT = 400000;

// Hover raycasts are throttled to this interval when BVH acceleration is unavailable.
const HOVER_THROTTLE_MS = 40;

// Default scope box margins in meters below and above the buildings' elevation range when the
// view preset leaves the Z range to the viewer ("halfX;halfY").
const SCOPE_BOX_Z_MARGIN_BOTTOM = 1;
const SCOPE_BOX_Z_MARGIN_TOP = 3;

// ViewCube gizmo: canvas size and viewport margin in CSS pixels, click-to-align tween duration,
// and the hover highlight (the marquee/selection accent so the whole viewer chrome matches).
const VIEW_CUBE_SIZE = 112;
const VIEW_CUBE_MARGIN = 12;
const VIEW_CUBE_ALIGN_MS = 600;
const VIEW_CUBE_HIGHLIGHT = 0x4d90fe;
const VIEW_CUBE_HOVER_OPACITY = 0.4;

// Ground plane at the DiGi world elevation Z = 0: a visible plate with the line grid and a
// transparent shadow catcher stacked above it. The small Y offsets prevent z-fighting with
// geometry that sits exactly on the ground. The plate color is a neutral dark gray kept clearly
// lighter than the scene background so the ground reads as a solid surface.
const GROUND_COLOR = 0x44464c;
const GROUND_OFFSET = 0.06;
const GROUND_SHADOW_OFFSET = 0.04;
const GROUND_GRID_OFFSET = 0.02;

// Shade (shadow mapping). The sun is a directional light whose orthographic shadow camera is
// fitted to the scene bounding sphere: a sphere of radius r projects to a disc of radius r from
// any light direction, so a half-extent of r covers every caster and every receiver inside the
// scene bounds; the margin only widens the strip of ground beyond the bounds that can still
// receive shade at low sun altitudes. The light sits SHADOW_LIGHT_DISTANCE scene radii from the
// center, and the depth range is clamped to the slab the sphere occupies along the light. The
// map is square with SHADOW_MAP_SIZE texels per side (2048 -> ~1 m per texel for a 500 m query
// radius whose terrain disc gives a ~900 m scene radius), filtered with the type below. Acne on
// the flat facade and terrain triangles is removed by a normal bias expressed in texels, so it
// follows the map resolution and the scene size: below ~2 texels the terrain stripes at low sun
// altitudes, a depth bias of the same effect peter-pans the wall bases instead (issue #43 sweep).
const SHADOW_MAP_SIZE = 2048;
const SHADOW_MAP_TYPE = THREE.PCFSoftShadowMap;
const SHADOW_EXTENT_FACTOR = 1.15;
const SHADOW_LIGHT_DISTANCE = 4;
const SHADOW_NORMAL_BIAS_TEXELS = 3;
const SHADOW_OPACITY = 0.35;

// Settings panel defaults. The view range hides objects whose center lies further from the
// scene center than the given radius in meters; fog is a normalized 0..1 slider value.
const VIEW_RANGE_DEFAULT = 2000;
const VIEW_RANGE_MIN = 100;
const VIEW_RANGE_MAX = 10000;
// The terrain clip radius of an unlimited view range: a finite float32, as GLSL ES need not handle
// an infinite uniform.
const TERRAIN_CLIP_UNLIMITED = 1e30;

// FogExp2 factor exp(-(density * depth)^2) falls under ~1% at density * depth ≈ 2.15, so a fog
// slider value of 1 places the fully fogged distance at the scene radius.
const FOG_FALLOFF = 2.15;
const FOG_DEFAULT = 0.1;

// Debounce for rebuilding the raycast BVH and edge overlays after a view-range change; the
// index rebuild itself is cheap and runs live while the slider moves.
const CULL_REBUILD_DELAY_MS = 300;

// Scope box: the Revit-style clipping cuboid. Cyan wireframe/handles, a screen-relative handle
// scale (fraction of the vertical view extent at the handle distance), a minimum face-to-face
// size in meters and the pick-proxy thickness of the edges as a fraction of the box diagonal.
const SCOPE_BOX_COLOR = 0x00e0e0;
const SCOPE_BOX_HANDLE_SIZE = 0.025;
const SCOPE_BOX_MIN_SIZE = 0.5;
const SCOPE_BOX_EDGE_PICK_RATIO = 0.015;

// The six box faces as [axis, sign] pairs in box-local coordinates (axis 0 = x, 1 = y, 2 = z).
// The order fixes the mapping between faces, clipping planes, handles and cap quads.
const SCOPE_BOX_FACES = [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]];

// Status terminal: height of one log line and of the splitter bar in CSS pixels, the visible
// line count above which the vertical scrollbar appears, the share of the container height the
// terminal may grow to, and the number of retained log entries.
const STATUS_LINE_HEIGHT = 20;
const STATUS_SPLITTER_HEIGHT = 6;
const STATUS_SCROLLBAR_LINES = 3;
const STATUS_MAX_HEIGHT_RATIO = 0.5;
const STATUS_HISTORY_LIMIT = 200;

export function readSceneData(elementId) {
    const element = document.getElementById(elementId);
    if (!element) {
        return null;
    }
    try {
        return JSON.parse(element.textContent);
    } catch {
        return null;
    }
}

// Fetches a binary glTF payload from a streamed endpoint. Preferred over embedded base64:
// the payload transfers as raw binary (no base64 overhead), can be cached by the browser
// and never touches the main thread for decoding.
export async function fetchGlbBytes(url) {
    if (!url) {
        return null;
    }
    try {
        const response = await fetch(url);
        if (!response.ok || response.status === 204) {
            return null;
        }
        const buffer = await response.arrayBuffer();
        return buffer.byteLength > 0 ? buffer : null;
    } catch {
        return null;
    }
}

// Decodes the embedded base64 GLB payload asynchronously: the browser's native data-URL fetch
// decoder avoids a blocking JavaScript character loop on multi-megabyte payloads.
export async function readGlbBytes(elementId) {
    const element = document.getElementById(elementId);
    if (!element) {
        return null;
    }
    const base64 = element.textContent.trim();
    if (!base64) {
        return null;
    }
    try {
        const response = await fetch('data:application/octet-stream;base64,' + base64);
        return await response.arrayBuffer();
    } catch {
        // Fallback: synchronous decode.
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i);
        }
        return bytes.buffer;
    }
}

// DiGi Z-up vector/point -> three.js Y-up world.
function toThree(value) {
    return new THREE.Vector3(value.X, value.Z, -value.Y);
}

function lightTypeOf(light) {
    const value = light.LightType;
    if (typeof value === 'string') {
        return LIGHT_TYPE[value.toUpperCase()] ?? LIGHT_TYPE.UNDEFINED;
    }
    return value ?? LIGHT_TYPE.UNDEFINED;
}

function lightColorOf(light) {
    const color = light.Color;
    if (!color) {
        return new THREE.Color(0xffffff);
    }
    return new THREE.Color(color.Red / 255, color.Green / 255, color.Blue / 255);
}

function objectIdAttributeOf(geometry) {
    return geometry.getAttribute('_objectid') ?? geometry.getAttribute('_OBJECTID') ?? null;
}

// RGBA bytes (4 per vertex) of a COLOR_0 attribute: the normalized unsigned byte array of the
// DiGi.GLTF payload as it is, any other layout converted; white when the attribute is missing.
function colorBytesOf(colorAttribute, vertexCount) {
    if (colorAttribute && colorAttribute.itemSize === 4 && colorAttribute.array instanceof Uint8Array && !colorAttribute.isInterleavedBufferAttribute) {
        return new Uint8Array(colorAttribute.array);
    }
    const bytes = new Uint8Array(vertexCount * 4).fill(255);
    if (!colorAttribute) {
        return bytes;
    }
    for (let v = 0; v < vertexCount; v++) {
        bytes[v * 4] = Math.round(colorAttribute.getX(v) * 255);
        bytes[v * 4 + 1] = Math.round(colorAttribute.getY(v) * 255);
        bytes[v * 4 + 2] = Math.round(colorAttribute.getZ(v) * 255);
        if (colorAttribute.itemSize === 4) {
            bytes[v * 4 + 3] = Math.round(colorAttribute.getW(v) * 255);
        }
    }
    return bytes;
}

// Tinted colour byte of a highlight, computed like the merged-mesh tint (truncated to a byte).
function tintByte(original, target, strength) {
    return (original + (target - original) * strength) | 0;
}

// Round point sprites: fragments outside the inscribed disc of the point square are discarded, so a
// point of size s px is a disc of diameter s px whatever its alpha.
function installRoundPoints(material) {
    addShaderPatch(material, 'roundPoints', (shader) => {
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (length(gl_PointCoord - vec2(0.5)) > 0.5) discard;');
        // A sprite has one depth, its centre's: on a surface seen at an angle the near half of the disc
        // falls behind that surface. The centre is pulled towards the camera by the disc diameter
        // (in world units at its depth), so the whole disc stays in front of the surface it sits on
        // for views down to about 27 degrees above it. The screen position does not change.
        shader.vertexShader = shader.vertexShader
            .replace('#include <project_vertex>', `#include <project_vertex>
{
    bool pointPerspective = projectionMatrix[2][3] == -1.0;
    if (!pointPerspective || mvPosition.z < 0.0) {
        float pointPull = size * (pointPerspective ? -mvPosition.z : 1.0) / (projectionMatrix[1][1] * scale);
        if (pointPerspective) {
            mvPosition.xyz *= max(0.0, 1.0 - pointPull / length(mvPosition.xyz));
        } else {
            mvPosition.z += pointPull;
        }
        gl_Position = projectionMatrix * mvPosition;
    }
}`);
    });
}

// Fat lines: the band of a line lying on a surface is half under that surface and z-fights with it
// (an object's edge set on its own faces). Both segment ends are pulled towards the camera by the
// line width (in world units at their depth); the screen position does not change.
function installLineDepthBias(material) {
    addShaderPatch(material, 'lineDepthBias', (shader) => {
        shader.vertexShader = shader.vertexShader
            .replace('vec4 end = modelViewMatrix * vec4( instanceEnd, 1.0 );', `vec4 end = modelViewMatrix * vec4( instanceEnd, 1.0 );
            {
                bool linePerspective = projectionMatrix[2][3] == -1.0;
                float linePull = 2.0 * linewidth / (projectionMatrix[1][1] * resolution.y);
                if (linePerspective) {
                    if (start.z < 0.0) start.xyz *= max(0.0, 1.0 - linePull * -start.z / length(start.xyz));
                    if (end.z < 0.0) end.xyz *= max(0.0, 1.0 - linePull * -end.z / length(end.xyz));
                } else {
                    start.z += linePull;
                    end.z += linePull;
                }
            }`);
    });
}

// Puts target in place of source (same parent, transform, name and userData) and frees source.
function replaceObject3D(source, target) {
    target.name = source.name;
    target.userData = source.userData;
    target.position.copy(source.position);
    target.quaternion.copy(source.quaternion);
    target.scale.copy(source.scale);
    source.parent?.add(target);
    source.removeFromParent();
    source.geometry?.dispose();
    for (const material of Array.isArray(source.material) ? source.material : [source.material]) {
        material?.dispose();
    }
}

// Frees the GPU resources of a scene graph: geometries (and their BVH), materials, their textures
// and light shadow maps.
function disposeObject3D(root) {
    root?.traverse((node) => {
        if (node.geometry) {
            if (node.geometry.boundsTree) {
                node.geometry.disposeBoundsTree?.();
            }
            node.geometry.dispose();
        }
        for (const material of Array.isArray(node.material) ? node.material : node.material ? [node.material] : []) {
            for (const value of Object.values(material)) {
                if (value?.isTexture) {
                    value.dispose();
                }
            }
            material.dispose();
        }
        if (node.isLight) {
            node.dispose?.();
        }
    });
}

// The DiGi.GLTF payload carries no NORMAL attribute (GLTFLoader switches the material to
// flatShading, so lighting comes from screen-space derivatives and never needs one). The shadow
// receiver path does need it: the vertex shader offsets the shadow lookup along the vertex normal
// (normalBias) and normalises it first, and normalising the all-zero default attribute yields NaN,
// which fails the shadow frustum test on every fragment - the scene then receives no shade at all,
// whatever the bias value. The winding is consistent (DiGi.GLTF#1), so the face normals derived
// from it are already oriented outward (buildings) or upward (terrain); they are averaged per
// vertex once here and written to the attribute. Lighting is unaffected because flatShading still
// wins in the fragment shader.
function prepareShadowNormals(mesh) {
    const geometry = mesh.geometry;
    if (geometry.getAttribute('normal') || !geometry.index) {
        return;
    }

    const position = geometry.getAttribute('position').array;
    const indices = geometry.index.array;
    const normal = new Float32Array(position.length);
    for (let i = 0; i < indices.length; i += 3) {
        const a = 3 * indices[i], b = 3 * indices[i + 1], c = 3 * indices[i + 2];
        const ux = position[b] - position[a], uy = position[b + 1] - position[a + 1], uz = position[b + 2] - position[a + 2];
        const vx = position[c] - position[a], vy = position[c + 1] - position[a + 1], vz = position[c + 2] - position[a + 2];
        const nx = uy * vz - uz * vy;
        const ny = uz * vx - ux * vz;
        const nz = ux * vy - uy * vx;
        for (let k = 0; k < 3; k++) {
            const v = 3 * indices[i + k];
            normal[v] += nx;
            normal[v + 1] += ny;
            normal[v + 2] += nz;
        }
    }

    for (let v = 0; v < normal.length; v += 3) {
        const length = Math.hypot(normal[v], normal[v + 1], normal[v + 2]);
        if (length > 0) {
            normal[v] /= length;
            normal[v + 1] /= length;
            normal[v + 2] /= length;
        }
    }

    geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
}

// Extracts boundary edge line-segment indices for internal holes (e.g. building cutouts) in a terrain mesh.
// Triangles in terrain have boundary edges (count === 1). The loop with the largest 2D horizontal area (X-Z plane)
// represents the outer terrain perimeter. Internal loops are filtered against building bounding boxes to ensure
// only actual building cutout holes receive edge overlays, discarding stray terrain triangulation gaps / DTM defects.
function extractTerrainHoleIndices(positionAttribute, indexArray, indexStart = 0, indexCount = indexArray?.length ?? 0, buildingBoxes = null) {
    if (!positionAttribute || !indexArray || indexCount < 3) {
        return null;
    }

    // 1. Count occurrences of undirected edges across the specified index range
    const edgeMap = new Map();
    const end = indexStart + indexCount;
    for (let i = indexStart; i < end; i += 3) {
        const a = indexArray[i];
        const b = indexArray[i + 1];
        const c = indexArray[i + 2];

        const triEdges = [
            [a, b],
            [b, c],
            [c, a]
        ];

        for (let j = 0; j < 3; j++) {
            const u = triEdges[j][0];
            const v = triEdges[j][1];
            const min = u < v ? u : v;
            const max = u < v ? v : u;
            const key = `${min}_${max}`;
            const existing = edgeMap.get(key);
            if (existing) {
                existing.count++;
            } else {
                edgeMap.set(key, { u: min, v: max, count: 1 });
            }
        }
    }

    // 2. Filter boundary edges (count === 1)
    const boundaryEdges = [];
    for (const entry of edgeMap.values()) {
        if (entry.count === 1) {
            boundaryEdges.push(entry);
        }
    }

    if (boundaryEdges.length < 3) {
        return null;
    }

    // 3. Build adjacency graph: vertex -> [adjacent vertices]
    const adjacency = new Map();
    for (const { u, v } of boundaryEdges) {
        if (!adjacency.has(u)) adjacency.set(u, []);
        if (!adjacency.has(v)) adjacency.set(v, []);
        adjacency.get(u).push(v);
        adjacency.get(v).push(u);
    }

    // 4. Form closed loops
    const visitedEdges = new Set();
    const loops = [];

    for (const { u, v } of boundaryEdges) {
        const edgeKey = `${u}_${v}`;
        if (visitedEdges.has(edgeKey)) {
            continue;
        }

        const loop = [u];
        let curr = v;
        visitedEdges.add(edgeKey);

        while (curr !== u) {
            loop.push(curr);
            const neighbors = adjacency.get(curr);
            let next = null;
            if (neighbors) {
                for (const n of neighbors) {
                    const nextKey = `${Math.min(curr, n)}_${Math.max(curr, n)}`;
                    if (!visitedEdges.has(nextKey)) {
                        next = n;
                        visitedEdges.add(nextKey);
                        break;
                    }
                }
            }
            if (next === null) {
                break;
            }
            curr = next;
        }

        if (loop.length >= 3) {
            loops.push(loop);
        }
    }

    if (loops.length <= 1) {
        return null;
    }

    // 5. Compute 2D horizontal plane area (using X and Y plan coordinates) via shoelace formula
    const loopInfos = [];
    for (const loop of loops) {
        let area2D = 0;
        const n = loop.length;
        for (let i = 0; i < n; i++) {
            const idx1 = loop[i];
            const idx2 = loop[(i + 1) % n];
            const x1 = positionAttribute.getX(idx1);
            const y1 = positionAttribute.getY(idx1);
            const x2 = positionAttribute.getX(idx2);
            const y2 = positionAttribute.getY(idx2);
            area2D += (x1 * y2) - (x2 * y1);
        }
        area2D = Math.abs(area2D) * 0.5;
        loopInfos.push({ loop, area2D });
    }

    // 6. The loop with the largest 2D area is the outer terrain perimeter
    let maxArea = -1;
    let outerIndex = -1;
    for (let i = 0; i < loopInfos.length; i++) {
        if (loopInfos[i].area2D > maxArea) {
            maxArea = loopInfos[i].area2D;
            outerIndex = i;
        }
    }

    // 7. Collect segment index pairs only for loops that correspond to genuine building cutouts
    const segmentIndices = [];
    const maxAllowedDistToBuilding = 1.0; // meters (building footprint offset is 0.05m)

    for (let i = 0; i < loopInfos.length; i++) {
        if (i === outerIndex) {
            continue;
        }
        const loop = loopInfos[i].loop;
        const n = loop.length;

        // If building bounding boxes are provided, verify that this loop is a genuine building cutout
        // rather than an uncut terrain TIN boundary seam / T-junction phantom loop.
        // In a true building cutout, EVERY single vertex of the loop lies within ~0.05m (<= 1.0m)
        // of a building footprint. If any vertex extends into open ground (> 1.0m), the loop is a
        // T-junction triangulation seam on the bordering uncut terrain triangle.
        if (buildingBoxes && buildingBoxes.length > 0) {
            let isPhantom = false;
            for (let j = 0; j < n; j++) {
                const x = positionAttribute.getX(loop[j]);
                const y = positionAttribute.getY(loop[j]);

                let minDist = Infinity;
                for (let k = 0; k < buildingBoxes.length; k++) {
                    const b = buildingBoxes[k];
                    const dx = x < b.minX ? b.minX - x : x > b.maxX ? x - b.maxX : 0;
                    const dy = y < b.minY ? b.minY - y : y > b.maxY ? y - b.maxY : 0;
                    const dist = Math.hypot(dx, dy);
                    if (dist < minDist) {
                        minDist = dist;
                        if (minDist <= maxAllowedDistToBuilding) {
                            break;
                        }
                    }
                }

                if (minDist > maxAllowedDistToBuilding) {
                    isPhantom = true;
                    break;
                }
            }

            if (isPhantom) {
                continue;
            }
        }

        for (let j = 0; j < n; j++) {
            segmentIndices.push(loop[j], loop[(j + 1) % n]);
        }
    }

    return segmentIndices.length > 0 ? segmentIndices : null;
}

// Horizontal (three.js XZ) distance from center to the world-space centroid of every triangle in
// the index range - the per-triangle view-range key of a terrain object, which is one object
// spanning the whole scene and so cannot be culled by its bounding-box center.
function terrainTriangleDistances(mesh, indexArray, indexStart, indexCount, center) {
    const position = mesh.geometry.getAttribute('position');
    const distances = new Float32Array(Math.floor(indexCount / 3));
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    mesh.updateWorldMatrix(true, false);
    for (let t = 0; t < distances.length; t++) {
        const i = indexStart + t * 3;
        a.fromBufferAttribute(position, indexArray[i]).applyMatrix4(mesh.matrixWorld);
        b.fromBufferAttribute(position, indexArray[i + 1]).applyMatrix4(mesh.matrixWorld);
        c.fromBufferAttribute(position, indexArray[i + 2]).applyMatrix4(mesh.matrixWorld);
        // Nearest corner, so every triangle the view range circle touches is kept; the terrain
        // shader (see installTerrainClip) then cuts the exact circle out of those triangles.
        distances[t] = Math.min(
            Math.hypot(a.x - center.x, a.z - center.z),
            Math.hypot(b.x - center.x, b.z - center.z),
            Math.hypot(c.x - center.x, c.z - center.z));
    }
    return distances;
}

// Makes the terrain of a mesh follow the view range as an exact circle instead of a jagged
// triangle edge: a per-vertex aTerrain flag marks terrain vertices and the patched material
// discards terrain fragments further than clip.z from (clip.x, clip.y) in world XZ. clip is a
// shared uniform holder ({ value: Vector3 }) so a range change needs no shader rebuild.
function installTerrainClip(mesh, terrainVertexFlags, clip) {
    const geometry = mesh.geometry;
    geometry.setAttribute('aTerrain', new THREE.BufferAttribute(terrainVertexFlags, 1));
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) {
        addShaderPatch(material, 'terrainClip', (shader) => {
            shader.uniforms.uTerrainClip = clip;
            shader.vertexShader = shader.vertexShader
                .replace('void main() {', 'attribute float aTerrain;\nvarying float vTerrain;\nvarying vec2 vTerrainXZ;\nvoid main() {')
                .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTerrain = aTerrain;\nvTerrainXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
            shader.fragmentShader = shader.fragmentShader
                .replace('void main() {', 'uniform vec3 uTerrainClip;\nvarying float vTerrain;\nvarying vec2 vTerrainXZ;\nvoid main() {')
                .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (vTerrain > 0.5 && distance(vTerrainXZ, uTerrainClip.xy) > uTerrainClip.z) discard;');
        });
    }
}

// Composable shader patches. Several engine features patch the same model material (the terrain
// view-range clip, the unlit result colours) while three.js holds a single onBeforeCompile per
// material, so each patch is registered under a key - registering a key again replaces it - and
// all of them run in registration order. The program cache key joins the keys, so patched and
// unpatched programs never share a cache entry.
function addShaderPatch(material, key, patch) {
    if (!material.userData.shaderPatches) {
        material.userData.shaderPatches = new Map();
    }
    const patches = material.userData.shaderPatches;
    patches.set(key, patch);
    material.onBeforeCompile = (shader, renderer) => {
        for (const apply of patches.values()) {
            apply(shader, renderer);
        }
    };
    const cacheKey = [...patches.keys()].join('|');
    material.customProgramCacheKey = () => cacheKey;
    material.needsUpdate = true;
}

// Unlit colours: while flag.value is 1 the patched material outputs its base colour with no sun,
// ambient, shade or fog term, so a surface presents exactly its colour from every side and at any
// distance. The colour is written after the output encoding and the fog: the batched vertex colours
// carry the sRGB bytes of the producing application's colours, which are then the presented pixel
// as they are; a legacy material's diffuse colour is linear (three.js colour management) and is
// encoded like any other output. flag is a shared uniform holder ({ value: 0 | 1 }), so switching
// needs no shader rebuild.
function installUnlitColors(material, flag) {
    addShaderPatch(material, 'unlitColors', (shader) => {
        shader.uniforms.uUnlitColors = flag;
        shader.fragmentShader = shader.fragmentShader
            .replace('void main() {', 'uniform float uUnlitColors;\nvoid main() {')
            .replace('#include <fog_fragment>', '#include <fog_fragment>\nif (uUnlitColors > 0.5) {\n#if defined( USE_COLOR_ALPHA ) || defined( USE_COLOR )\ngl_FragColor.rgb = vColor.rgb;\n#else\ngl_FragColor.rgb = linearToOutputTexel(vec4(diffuse, 1.0)).rgb;\n#endif\n}');
    });
}

// '#rrggbb' to [r, g, b] bytes, without colour management: batched vertex colours store the bytes
// of the producing application's colours as they are. Null for anything else.
function hexBytes(color) {
    const match = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(color ?? '').trim());
    return match ? [parseInt(match[1], 16), parseInt(match[2], 16), parseInt(match[3], 16)] : null;
}

// Copies the triangles of an index range whose distance is within the range into target at
// offset; returns the number of indices written.
function copyTerrainIndicesInRange(indexArray, indexStart, distances, range, target, offset) {
    let written = 0;
    for (let t = 0; t < distances.length; t++) {
        if (distances[t] <= range) {
            const i = indexStart + t * 3;
            target[offset + written] = indexArray[i];
            target[offset + written + 1] = indexArray[i + 1];
            target[offset + written + 2] = indexArray[i + 2];
            written += 3;
        }
    }
    return written;
}

// Drops hole-outline segments whose world-space midpoint lies beyond the view range, so terrain
// trimmed by the range keeps no floating outlines.
function filterSegmentsInRange(mesh, segmentIndices, center, range) {
    if (!segmentIndices) {
        return null;
    }
    const position = mesh.geometry.getAttribute('position');
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const result = [];
    for (let i = 0; i < segmentIndices.length; i += 2) {
        a.fromBufferAttribute(position, segmentIndices[i]).applyMatrix4(mesh.matrixWorld);
        b.fromBufferAttribute(position, segmentIndices[i + 1]).applyMatrix4(mesh.matrixWorld);
        if (Math.hypot((a.x + b.x) / 2 - center.x, (a.z + b.z) / 2 - center.z) <= range) {
            result.push(segmentIndices[i], segmentIndices[i + 1]);
        }
    }
    return result.length > 0 ? result : null;
}

// ---------------------------------------------------------------------------------------------
// Status terminal: a generic, read-only task log docked to the bottom edge of the viewer
// container. Any code anywhere in the application reports the current or completed task through
// reportStatus(message) - or, without importing this module, by dispatching the 'gltf-status'
// CustomEvent on document - and every attached terminal appends the message as a new line,
// always keeping the most recent one in view. Messages reported before a terminal exists are
// buffered and replayed on attach, so early tasks (e.g. "Loading...") are never lost.
// ---------------------------------------------------------------------------------------------

const statusHistory = [];

export function reportStatus(message) {
    if (message === undefined || message === null || message === '') {
        return;
    }

    const entry = { time: new Date(), text: String(message) };
    statusHistory.push(entry);
    if (statusHistory.length > STATUS_HISTORY_LIMIT) {
        statusHistory.shift();
    }

    document.dispatchEvent(new CustomEvent('gltf-status', { detail: { message: entry.text, time: entry.time } }));
}

export function updateLastStatus(message) {
    if (message === undefined || message === null || message === '') {
        return;
    }

    const text = String(message);
    if (statusHistory.length > 0) {
        statusHistory[statusHistory.length - 1].text = text;
    }

    document.dispatchEvent(new CustomEvent('gltf-status-update', { detail: { message: text } }));
}

export function formatElapsed(startTime) {
    const elapsed = (performance.now() - startTime) / 1000;
    if (elapsed < 60) {
        return `${elapsed.toFixed(1)}s`;
    }
    const minutes = Math.floor(elapsed / 60);
    const seconds = Math.floor(elapsed % 60);
    return `${minutes}m ${seconds}s`;
}

export class GltfStatusTerminal {
    static listCounter = 0;

    // One terminal per container: repeated attach calls return the existing instance. The boolean
    // visibility flag disables the feature entirely - data-status-terminal="false" on the
    // container (or attach(container, { enabled: false })) yields no text area and no splitter.
    static attach(container, options = {}) {
        if (!container) {
            return null;
        }
        const commandLine = options.commandLine ?? (container.dataset.commandLine === 'true');
        if (container.gltfStatusTerminal !== undefined) {
            if (commandLine) {
                container.gltfStatusTerminal?.enableCommandLine();
            }
            return container.gltfStatusTerminal;
        }

        const enabled = options.enabled ?? (container.dataset.statusTerminal !== 'false');
        container.gltfStatusTerminal = enabled ? new GltfStatusTerminal(container) : null;
        if (commandLine) {
            container.gltfStatusTerminal?.enableCommandLine();
        }
        return container.gltfStatusTerminal;
    }

    constructor(container) {
        this.container = container;
        this.visibleLines = 1;
        this.hidden = false;

        this.wrapper = document.createElement('div');
        Object.assign(this.wrapper.style, {
            position: 'absolute', left: '0', right: '0', bottom: '0', zIndex: '9',
            display: 'flex', flexDirection: 'column'
        });

        // The splitter reveals earlier entries in whole-line steps (see the pointerdown handler).
        this.splitter = document.createElement('div');
        this.splitter.title = 'Drag up to show earlier entries; double-click to reset';
        Object.assign(this.splitter.style, {
            height: `${STATUS_SPLITTER_HEIGHT}px`, flex: '0 0 auto', cursor: 'row-resize',
            touchAction: 'none', background: 'rgba(255, 255, 255, 0.08)'
        });
        this.splitter.addEventListener('pointerenter', () => {
            this.splitter.style.background = 'rgba(77, 144, 254, 0.45)';
        });
        this.splitter.addEventListener('pointerleave', () => {
            if (!this.dragging) {
                this.splitter.style.background = 'rgba(255, 255, 255, 0.08)';
            }
        });
        this.wrapper.appendChild(this.splitter);

        this.textArea = document.createElement('div');
        this.textArea.setAttribute('role', 'log');
        this.textArea.setAttribute('aria-live', 'polite');
        Object.assign(this.textArea.style, {
            height: `${STATUS_LINE_HEIGHT}px`, overflowY: 'hidden', overflowX: 'hidden',
            padding: '2px 10px', background: 'rgba(20, 24, 32, 0.85)', color: '#e6e9ef',
            fontFamily: 'Consolas, "Cascadia Mono", "Courier New", monospace', fontSize: '0.75rem',
            lineHeight: `${STATUS_LINE_HEIGHT}px`, userSelect: 'text', cursor: 'default',
            scrollbarWidth: 'thin', scrollbarColor: 'rgba(255, 255, 255, 0.25) transparent'
        });
        this.wrapper.appendChild(this.textArea);

        this.container.appendChild(this.wrapper);

        this.initSplitterDrag();

        this.statusListener = (event) => this.appendLine({
            time: event.detail?.time ?? new Date(),
            text: event.detail?.message ?? ''
        });
        document.addEventListener('gltf-status', this.statusListener);

        this.statusUpdateListener = (event) => this.updateLastLine(event.detail?.message ?? '');
        document.addEventListener('gltf-status-update', this.statusUpdateListener);

        for (const entry of statusHistory) {
            this.appendLine(entry);
        }

        this.dispatchResize();
    }

    initSplitterDrag() {
        this.dragging = false;

        this.splitter.addEventListener('pointerdown', (event) => {
            event.preventDefault();
            try {
                this.splitter.setPointerCapture(event.pointerId);
            } catch {
                // Capture keeps the drag alive outside the window but is not required: the move
                // and up listeners live on document, so the drag works either way.
            }
            this.dragging = true;

            const startY = event.clientY;
            const startLines = this.visibleLines;

            const onPointerMove = (moveEvent) => {
                // Stepped resize: the height snaps to whole text lines instead of following the
                // pointer continuously - one full line is revealed or hidden per step.
                this.setVisibleLines(startLines + Math.round((startY - moveEvent.clientY) / STATUS_LINE_HEIGHT));
            };

            const onPointerUp = () => {
                this.dragging = false;
                this.splitter.style.background = 'rgba(255, 255, 255, 0.08)';
                document.removeEventListener('pointermove', onPointerMove);
                document.removeEventListener('pointerup', onPointerUp);
            };

            document.addEventListener('pointermove', onPointerMove);
            document.addEventListener('pointerup', onPointerUp);
        });

        this.splitter.addEventListener('dblclick', () => this.setVisibleLines(1));
    }

    // Appends one log line and keeps the most recent entry in view.
    appendLine(entry) {
        if (!entry.text) {
            return;
        }

        const line = document.createElement('div');
        line.title = entry.text;
        Object.assign(line.style, {
            height: `${STATUS_LINE_HEIGHT}px`, whiteSpace: 'nowrap',
            overflow: 'hidden', textOverflow: 'ellipsis'
        });

        const time = document.createElement('span');
        time.textContent = `${entry.time.toTimeString().slice(0, 8)}  `;
        time.style.color = '#5d6570';
        line.appendChild(time);

        const text = document.createElement('span');
        text.textContent = entry.text;
        line.appendChild(text);

        this.textArea.appendChild(line);
        while (this.textArea.childElementCount > STATUS_HISTORY_LIMIT) {
            this.textArea.removeChild(this.textArea.firstElementChild);
        }

        this.textArea.scrollTop = this.textArea.scrollHeight;
    }

    updateLastLine(text) {
        if (!text) {
            return;
        }

        const lastLine = this.textArea.lastElementChild;
        if (!lastLine) {
            this.appendLine({ time: new Date(), text });
            return;
        }

        const textSpan = lastLine.lastElementChild;
        if (textSpan) {
            textSpan.textContent = text;
        }
        lastLine.title = text;
    }

    // Reports a task status to this terminal only; reportStatus() broadcasts to all terminals.
    log(message) {
        if (message !== undefined && message !== null && message !== '') {
            this.appendLine({ time: new Date(), text: String(message) });
        }
    }

    setVisibleLines(value) {
        const maximum = Math.max(1, Math.floor((this.container.clientHeight * STATUS_MAX_HEIGHT_RATIO) / STATUS_LINE_HEIGHT));
        const lines = Math.max(1, Math.min(maximum, Math.round(value)));
        if (lines === this.visibleLines) {
            return;
        }

        this.visibleLines = lines;
        this.textArea.style.height = `${lines * STATUS_LINE_HEIGHT}px`;
        // The scrollbar appears on the right side once the area shows more than three lines;
        // below that the area stays pinned to the latest entry.
        this.textArea.style.overflowY = lines > STATUS_SCROLLBAR_LINES ? 'auto' : 'hidden';
        this.textArea.scrollTop = this.textArea.scrollHeight;
        this.dispatchResize();
    }

    // ---- Command line (DiGi.GLTF.WebAPI#3) --------------------------------------------------------
    // A Rhino-style input row under the log, off unless the host enables it (data-command-line="true" on
    // the container, attach(container, { commandLine: true }) or enableCommandLine()). The row shows the
    // current prompt, its options as clickable chips and an input box with autocomplete over the names
    // set by setCompletions, Up/Down history and Tab completion. Every input reaches the onInput callbacks
    // as { type: 'enter', text } (text trimmed, '' for a bare Enter), { type: 'escape' } or
    // { type: 'option', value }. The terminal interprets nothing itself.
    enableCommandLine() {
        if (this.commandRow) {
            return this;
        }

        this.inputCallbacks = [];
        this.inputHistory = [];
        this.historyIndex = -1;
        this.completions = [];

        this.commandRow = document.createElement('div');
        this.commandRow.className = 'gltf-command-line';
        Object.assign(this.commandRow.style, {
            display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 6px', minHeight: '24px',
            padding: '2px 10px', background: 'rgba(14, 17, 23, 0.95)', borderTop: '1px solid rgba(255, 255, 255, 0.08)',
            color: '#e6e9ef', fontFamily: 'Consolas, "Cascadia Mono", "Courier New", monospace', fontSize: '0.75rem'
        });

        this.promptLabel = document.createElement('span');
        this.promptLabel.className = 'gltf-command-prompt';
        this.promptLabel.style.color = '#9fc1ff';
        this.commandRow.appendChild(this.promptLabel);

        this.optionsBox = document.createElement('span');
        this.optionsBox.className = 'gltf-command-options';
        Object.assign(this.optionsBox.style, { display: 'inline-flex', flexWrap: 'wrap', gap: '4px' });
        this.commandRow.appendChild(this.optionsBox);

        const listId = `gltf-command-list-${++GltfStatusTerminal.listCounter}`;
        this.completionList = document.createElement('datalist');
        this.completionList.id = listId;
        this.commandRow.appendChild(this.completionList);

        this.commandInput = document.createElement('input');
        this.commandInput.type = 'text';
        this.commandInput.className = 'gltf-command-input';
        this.commandInput.placeholder = 'Command';
        this.commandInput.autocomplete = 'off';
        this.commandInput.spellcheck = false;
        this.commandInput.setAttribute('list', listId);
        this.commandInput.setAttribute('aria-label', 'Command line');
        Object.assign(this.commandInput.style, {
            flex: '1 1 120px', minWidth: '80px', background: 'transparent', border: 'none', outline: 'none',
            color: 'inherit', font: 'inherit', padding: '2px 0'
        });
        this.commandInput.addEventListener('keydown', (event) => this.onCommandKeyDown(event));
        this.commandRow.appendChild(this.commandInput);

        this.wrapper.appendChild(this.commandRow);
        this.setPrompt('Command', []);
        this.dispatchResize();
        return this;
    }

    // True while the command row exists and is shown.
    get commandLineEnabled() {
        return !!this.commandRow && this.commandRow.style.display !== 'none';
    }

    // Shows or hides the command row (a host switching between an edit and a view mode); the log stays.
    setCommandLineVisible(visible) {
        if (!this.commandRow) {
            return;
        }
        this.commandRow.style.display = visible ? 'flex' : 'none';
        this.dispatchResize();
    }

    onCommandKeyDown(event) {
        const input = this.commandInput;
        switch (event.key) {
            case 'Enter': {
                const text = input.value.trim();
                input.value = '';
                if (text !== '' && this.inputHistory[this.inputHistory.length - 1] !== text) {
                    this.inputHistory.push(text);
                    if (this.inputHistory.length > STATUS_HISTORY_LIMIT) {
                        this.inputHistory.shift();
                    }
                }
                this.historyIndex = -1;
                this.emitInput({ type: 'enter', text });
                break;
            }
            case 'Escape':
                input.value = '';
                this.historyIndex = -1;
                this.emitInput({ type: 'escape' });
                break;
            case 'ArrowUp':
                if (this.inputHistory.length === 0) {
                    return;
                }
                this.historyIndex = this.historyIndex < 0 ? this.inputHistory.length - 1 : Math.max(0, this.historyIndex - 1);
                input.value = this.inputHistory[this.historyIndex];
                break;
            case 'ArrowDown':
                if (this.historyIndex < 0) {
                    return;
                }
                this.historyIndex++;
                if (this.historyIndex >= this.inputHistory.length) {
                    this.historyIndex = -1;
                    input.value = '';
                } else {
                    input.value = this.inputHistory[this.historyIndex];
                }
                break;
            case 'Tab': {
                const text = input.value.trim().toLowerCase();
                const match = text === '' ? null : this.completions.find((name) => name.toLowerCase().startsWith(text));
                if (!match) {
                    return;
                }
                input.value = match;
                break;
            }
            default:
                return;
        }
        event.preventDefault();
        event.stopPropagation();
    }

    emitInput(input) {
        for (const callback of [...(this.inputCallbacks ?? [])]) {
            callback(input);
        }
    }

    // Registers an input callback; returns a function that removes it.
    onInput(callback) {
        this.enableCommandLine();
        this.inputCallbacks.push(callback);
        return () => {
            this.inputCallbacks = this.inputCallbacks.filter((item) => item !== callback);
        };
    }

    // Shows the prompt and its options. An option is a string or { label, value, title, active }; a click
    // sends { type: 'option', value } (value defaults to the label).
    setPrompt(text, options = []) {
        if (!this.commandRow) {
            return;
        }

        this.promptLabel.textContent = text ?? '';
        this.optionsBox.replaceChildren();
        for (const option of options ?? []) {
            const item = typeof option === 'string' ? { label: option, value: option } : option;
            const chip = document.createElement('button');
            chip.type = 'button';
            chip.className = 'gltf-command-option';
            chip.textContent = item.label;
            chip.title = item.title ?? item.label;
            Object.assign(chip.style, {
                padding: '0 6px', borderRadius: '3px', cursor: 'pointer', font: 'inherit', lineHeight: '18px',
                color: item.active ? '#ffffff' : '#c8d6f0',
                background: item.active ? 'rgba(77, 144, 254, 0.55)' : 'rgba(77, 144, 254, 0.18)',
                border: '1px solid rgba(77, 144, 254, 0.45)'
            });
            chip.addEventListener('click', () => {
                this.emitInput({ type: 'option', value: item.value ?? item.label });
                this.commandInput.focus();
            });
            this.optionsBox.appendChild(chip);
        }
        this.dispatchResize();
    }

    // The names the input completes (command names and aliases).
    setCompletions(names) {
        this.completions = [...new Set(names ?? [])].sort((a, b) => a.localeCompare(b));
        if (!this.completionList) {
            return;
        }
        this.completionList.replaceChildren(...this.completions.map((name) => {
            const option = document.createElement('option');
            option.value = name;
            return option;
        }));
    }

    // Writes a command-line echo into the log (this terminal only).
    echo(text) {
        if (text !== undefined && text !== null && text !== '') {
            this.appendLine({ time: new Date(), text: `> ${text}` });
        }
    }

    // Focuses the input, optionally appending text (typing into the viewer goes to the command line).
    focusInput(text = '') {
        if (!this.commandInput) {
            return;
        }
        if (text) {
            this.commandInput.value += text;
        }
        this.commandInput.focus();
    }

    // Runtime counterpart of the data-status-terminal flag: hides or shows the whole overlay.
    setVisible(visible) {
        this.hidden = !visible;
        this.wrapper.style.display = visible ? 'flex' : 'none';
        this.dispatchResize();
    }

    // Lets the viewer (and any other bottom-docked overlay owner) stay above the terminal.
    dispatchResize() {
        const height = this.hidden ? 0 : this.wrapper.getBoundingClientRect().height;
        this.container.dispatchEvent(new CustomEvent('gltf-terminalresize', { detail: { height } }));
    }

    dispose() {
        document.removeEventListener('gltf-status', this.statusListener);
        document.removeEventListener('gltf-status-update', this.statusUpdateListener);
        this.wrapper.remove();
        this.hidden = true;
        this.dispatchResize();
        delete this.container.gltfStatusTerminal;
    }
}

export class GltfViewer {
    constructor(container, sceneData, glbBuffer) {
        this.container = container;
        this.sceneData = sceneData ?? {};
        // The host's scene data, re-applied over the embedded configuration of every load.
        this.hostSceneData = { ...this.sceneData };
        this.glbBuffer = glbBuffer;
        this.loadStarted = false;
        this.loaded = false;
        this.loadToken = 0;
        this.bvhRequested = false;
        this.selectionCleared = false;
        this.pointLights = [];
        this.referenceIds = new Map();
        this.interactionHandler = null;

        // Unified selectable object model: one item per selectable object, its index is the
        // object id for batched payloads. { reference, name, properties, mesh, vertexStart, vertexCount, parts }
        // mesh/vertexStart/vertexCount describe the object's surface part (mesh null when it has
        // none); parts lists every part of a batched object ({ kind, batch, vertexStart, vertexCount,
        // segmentStart, segmentCount }), empty for legacy payloads.
        this.objects = [];
        this.batched = false;
        this.batchMeshes = [];                // triangle batches only (BVH, edge overlays, culling)
        this.batches = [];                    // glTF batch index -> batch descriptor (every kind)
        this.lineBatches = [];                // LINES batch descriptors (LineSegments2)
        this.pointBatches = [];               // POINTS batch descriptors (THREE.Points)
        this.batchByObject = new Map();       // three.js object -> batch descriptor
        this.pickTargets = [];                // raycast targets of a batched payload
        this.originalColors = new Map();      // mesh -> Uint8Array copy of COLOR_0
        this.meshObjects = new Map();         // legacy: mesh -> object index
        this.disposed = false;
        this.deferredTimer = null;

        this.hoveredId = null;
        this.selectedIds = new Set();
        this.center = new THREE.Vector3();
        this.radius = 10;
        this.sunState = { azimuth: 144, altitude: 49, intensity: 2.4, ambientIntensity: 0.6 };
        this.lastHoverTime = 0;
        this.bvh = null;

        // View range bounds: the host page may bind them to the scene through the
        // data-view-range-min|max|default attributes; otherwise the engine defaults apply.
        this.viewRangeBounds = this.readViewRangeBounds();

        // Settings the host withholds (data-*-setting="false"): no control, and the value is fixed -
        // terrain shown, no fog, an unlimited view range.
        this.settingsOffered = {
            terrain: this.container.dataset.terrainSetting !== 'false',
            fog: this.container.dataset.fogSetting !== 'false',
            viewRange: this.container.dataset.viewRangeSetting !== 'false'
        };
        const viewRange = this.settingsOffered.viewRange ? this.viewRangeBounds.default : Infinity;
        this.terrainClip = { value: new THREE.Vector3(0, 0, Math.min(viewRange, TERRAIN_CLIP_UNLIMITED)) };

        // Environment settings driven by the built-in Settings panel (and the public setters).
        this.environmentState = { gizmoVisible: true, terrainVisible: true, groundVisible: true, terminalVisible: true, shadowsVisible: true, fog: this.settingsOffered.fog ? FOG_DEFAULT : 0, viewRange, scopeBoxEnabled: false, scopeBoxVisible: true, surroundings: { visible: false, opacity: 0.5 } };
        // Context objects (surrounding elements): extra payloads kept in their own group per category,
        // outside this.objects and every picking structure, so they can never be selected.
        this.contextGroups = new Map();
        // Object appearance overrides (setObjectAppearance): object id -> the colour and properties it
        // had before its first change, so resetObjectAppearance restores them exactly.
        this.appearanceSnapshots = new Map();
        // Unlit colours (setUnlitColors): the shared uniform holder of the patched model materials, and
        // the shade state to restore when the unlit colours are switched off again.
        this.unlitColors = { value: 0 };
        this.unlitColorsInstalled = false;
        this.unlitShadowsVisible = null;
        this.groundGroup = null;
        this.hasTerrain = false;

        // Scope box: the six shared clipping planes are created once and mutated in place, so
        // every clipped material follows box drags without per-material updates. The box state
        // { center, halfExtents, quaternion } (three.js world space) is the single source of
        // truth for the visuals, the pick proxies, the caps and the planes; it stays null until
        // the first activation and survives disable/enable cycles.
        this.scopeBoxState = null;
        this.scopeBoxPlanes = [...Array(6)].map(() => new THREE.Plane());
        this.scopeBoxGroup = null;            // wireframe + handles + pick proxies (box transform)
        this.scopeBoxHandles = [];            // face push/pull arrow sprites
        this.scopeBoxRotateHandle = null;
        this.scopeBoxProxies = [];            // invisible raycast targets (edges, handle spheres)
        this.scopeBoxDrag = null;             // active drag descriptor, null when idle
        this.scopeBoxSelected = false;        // face/rotate gizmos revealed
        this.scopeBoxPending = false;         // enabled before the GLB finished loading
        this.hiddenIds = new Set();           // objects culled by the view range
        this.cullingReady = false;            // per-object centers/index ranges are computed
        this.cullRebuildTimer = null;
        this.originalIndices = new Map();     // mesh -> TypedArray copy of the full index buffer

        this.meshObjectIds = new Map();       // mesh -> object ids in index-buffer order (batched)
        this.edgeOverlays = [];               // [{ mesh, edges }] line segment edge overlays

        // Default right-click context menu; consuming applications may extend this array before
        // the first open. Item shape: { label, action(), isEnabled() } — isEnabled is evaluated
        // each time the menu opens.
        this.contextMenuItems = [
            { label: 'Fit view', action: () => this.frameScene(), isEnabled: () => true },
            { label: 'Fit selection', action: () => this.frameSelection(), isEnabled: () => this.selectedIds.size > 0 },
            { label: 'Clear selection', action: () => this.clearSelection(), isEnabled: () => true }
        ];

        this.initRenderer();
        this.initOverlays();
        this.initScene();
        this.initCameraAndControls();
        this.initContextMenu();
        // The edit host's interaction handler sees the canvas events first, then the scope box,
        // then picking: each may consume an event (stopImmediatePropagation) before the next.
        this.initInteraction();
        // Scope box listeners register before the picking listeners on the same canvas so a box
        // interaction can consume the event (stopImmediatePropagation) before picking sees it.
        this.initScopeBox();
        this.initPicking();
        this.initViewCube();
        this.initStatusTerminal();
        this.initSettingsPanel();
        this.loadGlb(this.glbBuffer);
        this.animate();
    }

    // Status terminal attached by default for every view; a host page opts out with
    // data-status-terminal="false" on the container, or reuses an instance it attached earlier
    // (e.g. to report statuses while the payload is still being fetched).
    initStatusTerminal() {
        this.onTerminalResize = (event) => {
            // Keep the other bottom-docked overlays above the terminal.
            const offset = Math.max(0, event.detail?.height ?? 0);
            this.hoverLabel.style.bottom = `${offset + 10}px`;
            this.viewCubeRenderer.domElement.style.bottom = `${offset + VIEW_CUBE_MARGIN}px`;
        };
        this.container.addEventListener('gltf-terminalresize', this.onTerminalResize);

        this.statusTerminal = GltfStatusTerminal.attach(this.container);
        this.statusTerminal?.dispatchResize();
    }

    initRenderer() {
        // Local clipping (scope box) is free while no material carries clipping planes.
        this.renderer = new THREE.WebGLRenderer({ antialias: true });
        this.renderer.localClippingEnabled = true;
        this.renderer.setPixelRatio(window.devicePixelRatio);
        this.renderer.setSize(this.container.clientWidth, this.container.clientHeight);
        // The shadow map is rendered on demand (requestShadowUpdate) rather than every frame: the
        // shadow camera never follows the view camera, so navigation leaves the depth map valid.
        this.renderer.shadowMap.enabled = this.environmentState.shadowsVisible;
        this.renderer.shadowMap.type = SHADOW_MAP_TYPE;
        this.renderer.shadowMap.autoUpdate = false;
        this.container.appendChild(this.renderer.domElement);

        this.resizeObserver = new ResizeObserver(() => this.onResize());
        this.resizeObserver.observe(this.container);
    }

    // The viewer creates its own overlay elements so consuming applications only provide a container.
    initOverlays() {
        this.hoverLabel = document.createElement('div');
        Object.assign(this.hoverLabel.style, {
            position: 'absolute', left: '10px', bottom: '10px', pointerEvents: 'none', zIndex: '6',
            padding: '3px 10px', borderRadius: '4px', background: 'rgba(20, 24, 32, 0.75)',
            color: '#e6e9ef', fontSize: '0.75rem', display: 'none', whiteSpace: 'nowrap'
        });
        this.container.appendChild(this.hoverLabel);

        this.marquee = document.createElement('div');
        Object.assign(this.marquee.style, {
            position: 'absolute', zIndex: '7', pointerEvents: 'none', display: 'none',
            border: '1px solid #4d90fe', background: 'rgba(77, 144, 254, 0.12)'
        });
        this.container.appendChild(this.marquee);

        this.marqueeStart = null;
        this.marqueeTouch = false;
        this.marqueeCurrent = null;
        this.marqueePreviewIds = new Set();
        this.marqueeBounds = null;
    }

    initScene() {
        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(0x171a21);

        // Edit-host overlay (previews, work planes, snap markers): outside this.root, so it is never
        // picked, measured, culled, clipped or replaced by a load.
        this.overlay = new THREE.Group();
        this.overlay.name = 'Overlay';
        this.scene.add(this.overlay);
    }

    initCameraAndControls() {
        const cameraData = this.sceneData.Camera ?? {};
        const fov = cameraData.FieldOfView ?? 50;

        this.camera = new THREE.PerspectiveCamera(fov, this.aspect(), 0.1, 100000);
        this.controls = new OrbitControls(this.camera, this.renderer.domElement);
        this.controls.enableDamping = true;
        this.controls.dampingFactor = 0.08;

        // Revit-style navigation: middle mouse pans, Shift + middle mouse orbits,
        // the scroll wheel zooms. The left button is reserved for selection.
        this.controls.mouseButtons = {
            LEFT: null,
            MIDDLE: THREE.MOUSE.PAN,
            RIGHT: null
        };

        // Window listeners are kept as fields so dispose() can remove them.
        this.onShiftKeyDown = (event) => {
            if (event.key === 'Shift') {
                this.controls.mouseButtons.MIDDLE = THREE.MOUSE.ROTATE;
            }
        };
        window.addEventListener('keydown', this.onShiftKeyDown);

        this.onShiftKeyUp = (event) => {
            if (event.key === 'Shift') {
                this.controls.mouseButtons.MIDDLE = THREE.MOUSE.PAN;
            }
        };
        window.addEventListener('keyup', this.onShiftKeyUp);

        // Prevent the browser autoscroll behavior on middle mouse drag.
        this.renderer.domElement.addEventListener('mousedown', (event) => {
            if (event.button === 1) {
                event.preventDefault();
            }
        });
    }

    // Built-in right-click context menu. The right mouse button is free (OrbitControls maps it to
    // null and picking only reacts to button 0), so the browser menu is replaced with the viewer
    // menu built from `contextMenuItems`. Styling is inline like the other overlays, so the menu
    // works in any host application without stylesheet support.
    initContextMenu() {
        this.contextMenu = document.createElement('div');
        Object.assign(this.contextMenu.style, {
            position: 'absolute', zIndex: '8', display: 'none', minWidth: '160px',
            padding: '4px 0', borderRadius: '6px', background: 'rgba(20, 24, 32, 0.95)',
            border: '1px solid rgba(255, 255, 255, 0.08)', boxShadow: '0 4px 16px rgba(0, 0, 0, 0.45)',
            color: '#e6e9ef', fontSize: '0.85rem', whiteSpace: 'nowrap', userSelect: 'none'
        });
        this.contextMenu.addEventListener('contextmenu', (event) => event.preventDefault());
        this.container.appendChild(this.contextMenu);

        this.renderer.domElement.addEventListener('contextmenu', (event) => {
            event.preventDefault();
            if (this.interactionHandler?.contextMenu?.(event) === true) {
                return;
            }
            this.openContextMenu(event);
        });

        // Any pointer press outside the menu closes it: left click, middle-mouse pan start, or a
        // right click elsewhere (which then reopens the menu at the new position).
        this.onDocumentPointerDown = (event) => {
            if (this.contextMenu.style.display !== 'none' && !this.contextMenu.contains(event.target)) {
                this.closeContextMenu();
            }
        };
        document.addEventListener('pointerdown', this.onDocumentPointerDown, true);

        this.onEscapeKeyDown = (event) => {
            if (event.key === 'Escape' && this.contextMenu.style.display !== 'none') {
                this.closeContextMenu();
            }
        };
        window.addEventListener('keydown', this.onEscapeKeyDown);

        // Wheel zoom is a camera interaction that bypasses pointerdown.
        this.renderer.domElement.addEventListener('wheel', () => this.closeContextMenu());
    }

    openContextMenu(event) {
        // Items are rebuilt on each open so the enabled state reflects the current selection.
        this.contextMenu.innerHTML = '';
        for (const item of this.contextMenuItems) {
            const element = document.createElement('div');
            element.textContent = item.label;
            Object.assign(element.style, { padding: '6px 14px' });

            if (item.isEnabled()) {
                element.style.cursor = 'pointer';
                element.addEventListener('pointerenter', () => {
                    element.style.background = 'rgba(77, 144, 254, 0.18)';
                });
                element.addEventListener('pointerleave', () => {
                    element.style.background = 'transparent';
                });
                element.addEventListener('click', () => {
                    this.closeContextMenu();
                    item.action();
                });
            } else {
                element.style.color = '#5d6570';
                element.style.cursor = 'default';
            }

            this.contextMenu.appendChild(element);
        }

        // Measure hidden, then clamp so the menu never overflows the container.
        const position = this.containerPosition(event);
        this.contextMenu.style.visibility = 'hidden';
        this.contextMenu.style.display = 'block';
        const left = Math.max(4, Math.min(position.x, this.container.clientWidth - this.contextMenu.offsetWidth - 4));
        const top = Math.max(4, Math.min(position.y, this.container.clientHeight - this.contextMenu.offsetHeight - 4));
        this.contextMenu.style.left = `${left}px`;
        this.contextMenu.style.top = `${top}px`;
        this.contextMenu.style.visibility = 'visible';
    }

    closeContextMenu() {
        this.contextMenu.style.display = 'none';
    }

    aspect() {
        return this.container.clientWidth / Math.max(1, this.container.clientHeight);
    }

    onResize() {
        if (this.disposed) {
            return;
        }
        this.camera.aspect = this.aspect();
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(this.container.clientWidth, this.container.clientHeight);
        // Fat lines convert their pixel width through the viewport resolution (LineSegments2 also
        // refreshes it before each draw; raycasts between a resize and the next frame need it here).
        for (const batch of this.lineBatches) {
            batch.object.material.resolution.set(this.container.clientWidth, this.container.clientHeight);
        }
    }

    // Loads a binary glTF. The constructor loads the payload it was given (a viewer created without one
    // stays empty until the host loads one); a host calls loadGlb(buffer, { preserveView }) to replace
    // the scene in place - the renderer, panels, listeners and environment settings stay. preserveView
    // keeps the camera, the lighting and the selection of the references that still exist; without it
    // the camera frames the new scene. A null buffer shows an empty scene (ground, grid and lights) and
    // still fires 'gltf-ready' with objectCount 0. A newer call supersedes a load still parsing. The promise
    // resolves after the scene is in place (references indexed), or when the load was superseded or failed.
    async loadGlb(buffer = this.glbBuffer, { preserveView = false } = {}) {
        const initial = !this.loadStarted;
        this.loadStarted = true;
        if (initial && !buffer) {
            return;
        }

        const token = ++this.loadToken;
        const view = preserveView && this.loaded
            ? { camera: this.getCameraState(), sun: { ...this.sunState }, references: this.getSelectedReferences() }
            : null;
        this.glbBuffer = buffer ?? null;

        // Optional raycast acceleration; the viewer works without it (throttled hover picking).
        if (buffer && !this.bvhRequested) {
            this.bvhRequested = true;
            try {
                this.bvh = await import('three-mesh-bvh');
                THREE.BufferGeometry.prototype.computeBoundsTree = this.bvh.computeBoundsTree;
                THREE.BufferGeometry.prototype.disposeBoundsTree = this.bvh.disposeBoundsTree;
                THREE.Mesh.prototype.raycast = this.bvh.acceleratedRaycast;
            } catch {
                this.bvh = null;
            }
        }

        if (this.disposed || token !== this.loadToken) {
            return;
        }

        if (!buffer) {
            this.clearModel();
            this.root = new THREE.Group();
            this.root.rotation.x = -Math.PI / 2;
            this.scene.add(this.root);
            this.root.updateMatrixWorld(true);
            this.finishLoad(view);
            return;
        }

        // Resolves once the scene is in place ('gltf-ready' fired), or dropped or failed ('gltf-error').
        await new Promise((resolve) => this.parseGlb(buffer, token, view, resolve));
    }

    parseGlb(buffer, token, view, resolve) {
        try {
            new GLTFLoader().parse(
                buffer,
                '',
                (gltf) => {
                    // Disposed, or superseded by a newer load, while the payload was parsing: drop it.
                    if (this.disposed || token !== this.loadToken) {
                        disposeObject3D(gltf.scene);
                        resolve();
                        return;
                    }
                    this.clearModel();
                    this.root = gltf.scene;
                    // DiGi geometry is Z-up; rotate to the three.js Y-up convention.
                    this.root.rotation.x = -Math.PI / 2;
                    this.scene.add(this.root);
                    this.root.updateMatrixWorld(true);

                    // Streamed payloads are fully self-describing: the scene configuration (reference
                    // point, lights, camera) travels in the scene extras. Values provided by the host
                    // page take precedence over the embedded configuration.
                    const configuration = gltf.scene?.userData?.sceneConfiguration;
                    if (configuration) {
                        this.sceneData = { ...configuration, ...this.hostSceneData };
                        const fov = this.sceneData.Camera?.FieldOfView;
                        if (fov) {
                            this.camera.fov = fov;
                            this.camera.updateProjectionMatrix();
                        }
                    }

                    try {
                        this.prepareMeshes(gltf);
                        this.finishLoad(view);
                    } finally {
                        resolve();
                    }
                },
                (error) => {
                    resolve();
                    if (this.disposed || token !== this.loadToken) {
                        return;
                    }
                    console.error('Error parsing glTF payload:', error);
                    this.container.dispatchEvent(new CustomEvent('gltf-error', {
                        detail: {
                            error: error || new Error('Failed to parse 3D scene data.')
                        }
                    }));
                }
            );
        } catch (error) {
            resolve();
            console.error('Exception parsing glTF payload:', error);
            this.container.dispatchEvent(new CustomEvent('gltf-error', {
                detail: {
                    error: error || new Error('Failed to load 3D scene data.')
                }
            }));
        }
    }

    // The common tail of every load: bounds, ground, lights, fog, camera, the per-load material patches
    // (unlit colours, scope box clipping), the restored selection, 'gltf-ready' and the deferred pass.
    finishLoad(view) {
        this.indexReferences();
        this.computeBounds();

        // The scope box was enabled before the payload arrived: the default box needs the
        // scene bounds, so the activation completes here.
        if (this.scopeBoxPending) {
            this.scopeBoxPending = false;
            this.setScopeBoxEnabled(true);
        }

        this.addGroundAndGrid();
        this.setupLights();
        if (view) {
            this.sunState = { ...view.sun };
            this.applySunState();
        }
        this.applyFog();
        if (!view || !this.setCameraState(view.camera)) {
            this.frameScene();
        }

        if (this.unlitColors.value === 1) {
            this.installUnlitColorsOnModel();
        }
        if (this.environmentState.scopeBoxEnabled) {
            this.applyScopeBoxClipping();
        }

        if (view && view.references.length > 0) {
            this.selectReferences(view.references);
        } else if (this.selectionCleared) {
            this.select([]);
        }
        this.selectionCleared = false;
        this.loaded = true;

        this.container.dispatchEvent(new CustomEvent('gltf-ready', {
            detail: {
                objectCount: this.objects.filter((o) => !o.isTerrain).length,
                referencePoint: this.sceneData.ReferencePoint ?? null,
                name: this.sceneData.Name ?? null
            }
        }));

        // Deferred heavy work: edge overlays and raycast acceleration structures are built
        // after the first frame is presented so the UI never freezes on load.
        this.deferredTimer = setTimeout(() => {
            this.deferredTimer = null;
            this.buildDeferredStructures();
        }, 0);
    }

    // Removes the loaded model, its ground and lights and every per-model structure before the next load.
    // The overlay, the context groups, the scope box state and the environment settings stay.
    clearModel() {
        clearTimeout(this.deferredTimer);
        clearTimeout(this.cullRebuildTimer);
        this.deferredTimer = null;
        this.cullRebuildTimer = null;

        for (const object of [this.root, this.groundGroup]) {
            if (object) {
                this.scene.remove(object);
                disposeObject3D(object);
            }
        }
        for (const light of [this.ambientLight, this.sunLight, ...this.pointLights]) {
            if (light) {
                this.scene.remove(light);
                light.dispose?.();
            }
        }
        if (this.sunLight) {
            this.scene.remove(this.sunLight.target);
        }

        this.selectionCleared = this.selectedIds.size > 0;
        this.root = null;
        this.groundGroup = null;
        this.ambientLight = null;
        this.sunLight = null;
        this.pointLights = [];
        this.objects = [];
        this.batched = false;
        this.batchMeshes = [];
        this.batches = [];
        this.lineBatches = [];
        this.pointBatches = [];
        this.pickTargets = [];
        this.batchByObject.clear();
        this.originalColors.clear();
        this.originalIndices.clear();
        this.meshObjects.clear();
        this.meshObjectIds.clear();
        this.appearanceSnapshots.clear();
        this.edgeOverlays = [];
        this.selectedIds = new Set();
        this.hiddenIds = new Set();
        this.referenceIds = new Map();
        this.hoveredId = null;
        this.hasTerrain = false;
        this.cullingReady = false;
        this.unlitColorsInstalled = false;
        this.marqueePreviewIds = new Set();
        this.marqueeBounds = null;
        this.hoverLabel.style.display = 'none';
        this.center.set(0, 0, 0);
        this.radius = 10;
        this.sceneData = { ...this.hostSceneData };
    }

    prepareMeshes(gltf) {
        const objectMap = gltf.scene?.userData?.objectMap ?? null;
        const meshes = [];
        const batchedObjects = [];
        this.root.traverse((object) => {
            if (object.isMesh) {
                meshes.push(object);
            }
            if ((object.isMesh || object.isLineSegments || object.isPoints) && objectIdAttributeOf(object.geometry) !== null) {
                batchedObjects.push(object);
            }
        });

        this.batched = objectMap !== null && batchedObjects.length > 0;

        if (this.batched) {
            // glTF batch index -> three.js object: the node extras carry the index (DiGi.GLTF#2);
            // older payloads have triangle batches only, in node order.
            batchedObjects.forEach((object, order) => {
                const batchIndex = Number.isInteger(object.userData?.batchIndex) ? object.userData.batchIndex : order;
                if (object.isMesh) {
                    this.batches[batchIndex] = { batchIndex, kind: 'mesh', object, positionAttribute: object.geometry.getAttribute('position') };
                } else if (object.isLineSegments) {
                    this.batches[batchIndex] = this.createLineBatch(object, batchIndex);
                } else {
                    this.batches[batchIndex] = this.createPointBatch(object, batchIndex);
                }
            });
            // The replaced line and point objects need their world matrices before any measuring.
            this.root.updateMatrixWorld(true);

            this.batchMeshes = batchedObjects.filter((object) => object.isMesh);
            for (const mesh of this.batchMeshes) {
                mesh.castShadow = true;
                mesh.receiveShadow = true;
                mesh.frustumCulled = true;
                this.registerShadowNormals(mesh);
                mesh.geometry.computeBoundingBox();
                mesh.geometry.computeBoundingSphere();

                // Original colors are kept so per-object highlight tints can be reverted exactly.
                const colorAttribute = mesh.geometry.getAttribute('color');
                if (colorAttribute) {
                    this.originalColors.set(mesh, new Uint8Array(colorAttribute.array));
                }
            }

            for (const batch of this.batches) {
                if (batch) {
                    this.batchByObject.set(batch.object, batch);
                }
            }
            this.pickTargets = [...this.batchMeshes, ...this.lineBatches.map((batch) => batch.object), ...this.pointBatches.map((batch) => batch.object)];

            for (const entry of objectMap) {
                const isTerrain = entry.name === 'Terrain';
                const parts = this.createParts(entry);
                const meshPart = parts.find((part) => part.kind === 'mesh') ?? null;
                this.objects.push({
                    reference: entry.reference ?? '',
                    name: entry.name ?? '',
                    properties: entry.properties ?? null,
                    mesh: meshPart?.batch.object ?? null,
                    vertexStart: meshPart?.vertexStart ?? 0,
                    vertexCount: meshPart?.vertexCount ?? 0,
                    parts: parts,
                    isTerrain: isTerrain,
                    // Culling metadata, filled by buildCullingData in the deferred pass.
                    center: null,
                    indexStart: 0,
                    indexCount: 0
                });
            }
            this.hasTerrain = this.objects.some((o) => o.isTerrain);
            return;
        }

        // Legacy payload: one glTF node per object.
        for (const mesh of meshes) {
            // Clone materials so highlighting one object does not affect others sharing the material.
            mesh.material = mesh.material.clone();
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            mesh.frustumCulled = true;
            this.registerShadowNormals(mesh);

            let userData = mesh.userData && Object.keys(mesh.userData).length > 0 ? mesh.userData : null;
            if (!userData && mesh.parent && mesh.parent.userData && Object.keys(mesh.parent.userData).length > 0) {
                userData = mesh.parent.userData;
            }

            const isTerrain = mesh.name === 'Terrain';
            this.meshObjects.set(mesh, this.objects.length);
            this.objects.push({
                reference: mesh.name || '',
                name: mesh.name || '',
                properties: userData,
                mesh: mesh,
                vertexStart: 0,
                vertexCount: mesh.geometry.getAttribute('position')?.count ?? 0,
                parts: [],
                isTerrain: isTerrain,
                center: null,
                indexStart: 0,
                indexCount: 0
            });
        }
        this.hasTerrain = this.objects.some((o) => o.isTerrain);
    }

    // The parts of one objectMap entry: its ranges (DiGi.GLTF#2), or the single legacy range of
    // older payloads. A line part also gets its segment range (each segment is two vertices of the
    // batch; the segments of one part are contiguous). Parts of unknown batches are dropped.
    createParts(entry) {
        const ranges = Array.isArray(entry.ranges) && entry.ranges.length > 0
            ? entry.ranges
            : [{ batchIndex: entry.batchIndex, vertexStart: entry.vertexStart, vertexCount: entry.vertexCount }];

        const parts = [];
        for (const range of ranges) {
            const batch = this.batches[range.batchIndex];
            const vertexStart = range.vertexStart ?? 0;
            const vertexCount = range.vertexCount ?? 0;
            if (!batch || vertexCount <= 0) {
                continue;
            }

            const part = { kind: batch.kind, batch, vertexStart, vertexCount, segmentStart: 0, segmentCount: 0 };
            if (batch.kind === 'lines') {
                let first = -1;
                let last = -1;
                const end = Math.min(vertexStart + vertexCount, batch.segmentOfVertex.length);
                for (let v = vertexStart; v < end; v++) {
                    const segment = batch.segmentOfVertex[v];
                    if (segment >= 0) {
                        first = first < 0 ? segment : Math.min(first, segment);
                        last = Math.max(last, segment);
                    }
                }
                if (first < 0) {
                    continue;
                }
                part.segmentStart = first;
                part.segmentCount = last - first + 1;
            }
            parts.push(part);
        }
        return parts;
    }

    // Replaces a loaded LINES batch with fat lines: WebGL ignores linewidth, so LineSegments2 draws
    // every segment as a screen-space quad whose width is the batch thickness in CSS pixels. The
    // per-segment instance colours are linear values of the producer's sRGB bytes (exact on screen);
    // the original bytes, positions and the segment <-> vertex maps stay in the descriptor for
    // picking, highlighting, measuring and hiding. A blended batch uses its mean vertex alpha as
    // the opacity (fat-line colours carry no alpha).
    createLineBatch(source, batchIndex) {
        const geometry = source.geometry;
        const position = geometry.getAttribute('position');
        const index = geometry.index;
        const vertexCount = position.count;
        const segmentCount = Math.floor((index ? index.count : vertexCount) / 2);
        const originalColors = colorBytesOf(geometry.getAttribute('color'), vertexCount);

        const segmentVertices = new Uint32Array(segmentCount * 2);
        const segmentOfVertex = new Int32Array(vertexCount).fill(-1);
        const positions = new Float32Array(segmentCount * 6);
        const colors = new Float32Array(segmentCount * 6);
        let alphaSum = 0;
        for (let i = 0; i < segmentCount * 2; i++) {
            const v = index ? index.getX(i) : i;
            segmentVertices[i] = v;
            if (i % 2 === 0) {
                segmentOfVertex[v] = i / 2;
            }
            positions[i * 3] = position.getX(v);
            positions[i * 3 + 1] = position.getY(v);
            positions[i * 3 + 2] = position.getZ(v);
            colors[i * 3] = SRGB_BYTE_TO_LINEAR[originalColors[v * 4]];
            colors[i * 3 + 1] = SRGB_BYTE_TO_LINEAR[originalColors[v * 4 + 1]];
            colors[i * 3 + 2] = SRGB_BYTE_TO_LINEAR[originalColors[v * 4 + 2]];
            alphaSum += originalColors[v * 4 + 3];
        }

        const thickness = Number(source.userData?.thickness ?? geometry.userData?.thickness);
        const blended = !!source.material?.transparent;
        const lineGeometry = new LineSegmentsGeometry();
        lineGeometry.setPositions(positions);
        lineGeometry.setColors(colors);
        const material = new LineMaterial({
            linewidth: thickness > 0 ? thickness : LINE_THICKNESS_DEFAULT,
            vertexColors: true,
            worldUnits: false,
            transparent: blended,
            opacity: blended && segmentCount > 0 ? alphaSum / (segmentCount * 2 * 255) : 1,
            depthWrite: !blended,
            fog: true
        });
        material.resolution.set(this.container.clientWidth, this.container.clientHeight);
        installLineDepthBias(material);

        const line = new LineSegments2(lineGeometry, material);
        line.castShadow = false;
        line.receiveShadow = false;
        line.frustumCulled = true;
        replaceObject3D(source, line);

        const batch = {
            batchIndex,
            kind: 'lines',
            object: line,
            positionAttribute: position,
            idAttribute: objectIdAttributeOf(geometry),
            originalColors,
            segmentVertices,
            segmentOfVertex,
            renderPositions: positions,
            originalPositions: positions.slice(),
            positionBuffer: lineGeometry.getAttribute('instanceStart').data,
            colors,
            colorBuffer: lineGeometry.getAttribute('instanceColorStart').data,
            screenPad: material.linewidth / 2
        };
        this.lineBatches.push(batch);
        return batch;
    }

    // Replaces the material and colours of a loaded POINTS batch: round sprites of the batch size in
    // CSS pixels (sizeAttenuation off, so the size is constant under zoom), linear vertex colours of
    // the producer's sRGB bytes with their alpha, and a screen-space raycast within the size.
    // Rendering uses its own position copy, so hiding a point (NaN) never touches the measured one.
    createPointBatch(source, batchIndex) {
        const geometry = source.geometry;
        const position = geometry.getAttribute('position');
        const vertexCount = position.count;
        const originalColors = colorBytesOf(geometry.getAttribute('color'), vertexCount);

        const positions = new Float32Array(vertexCount * 3);
        const colors = new Float32Array(vertexCount * 4);
        for (let v = 0; v < vertexCount; v++) {
            positions[v * 3] = position.getX(v);
            positions[v * 3 + 1] = position.getY(v);
            positions[v * 3 + 2] = position.getZ(v);
            colors[v * 4] = SRGB_BYTE_TO_LINEAR[originalColors[v * 4]];
            colors[v * 4 + 1] = SRGB_BYTE_TO_LINEAR[originalColors[v * 4 + 1]];
            colors[v * 4 + 2] = SRGB_BYTE_TO_LINEAR[originalColors[v * 4 + 2]];
            colors[v * 4 + 3] = originalColors[v * 4 + 3] / 255;
        }

        const pointGeometry = new THREE.BufferGeometry();
        pointGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        pointGeometry.setAttribute('color', new THREE.BufferAttribute(colors, 4));
        pointGeometry.computeBoundingBox();
        pointGeometry.computeBoundingSphere();

        const size = Number(source.userData?.size ?? geometry.userData?.size);
        const blended = !!source.material?.transparent;
        const material = new THREE.PointsMaterial({
            size: size > 0 ? size : POINT_SIZE_DEFAULT,
            sizeAttenuation: false,
            vertexColors: true,
            transparent: blended,
            depthWrite: !blended
        });
        installRoundPoints(material);

        const points = new THREE.Points(pointGeometry, material);
        points.castShadow = false;
        points.receiveShadow = false;
        points.frustumCulled = true;
        points.raycast = (raycaster, intersects) => this.raycastPoints(points, raycaster, intersects);
        replaceObject3D(source, points);

        const batch = {
            batchIndex,
            kind: 'points',
            object: points,
            positionAttribute: position,
            idAttribute: objectIdAttributeOf(geometry),
            originalColors,
            renderPositions: positions,
            originalPositions: positions.slice(),
            positionBuffer: pointGeometry.getAttribute('position'),
            colors,
            colorBuffer: pointGeometry.getAttribute('color'),
            screenPad: material.size / 2
        };
        this.pointBatches.push(batch);
        return batch;
    }

    // Screen-space raycast of a point batch: a point is hit when the pointer lies within its drawn
    // disc (size / 2) plus the pick tolerance. Hidden points (NaN) never hit. The intersection
    // carries the point itself and its distance from the ray origin, so it sorts against the mesh
    // and line hits of the same raycast.
    raycastPoints(points, raycaster, intersects) {
        const camera = raycaster.camera;
        if (!camera) {
            return;
        }

        const width = this.container.clientWidth;
        const height = this.container.clientHeight;
        const radius = (points.material.size + PICK_TOLERANCE_PX) / 2;

        const pointer = raycaster.ray.at(1, new THREE.Vector3()).project(camera);
        const pointerX = (pointer.x + 1) / 2 * width;
        const pointerY = (-pointer.y + 1) / 2 * height;

        const position = points.geometry.getAttribute('position');
        const world = new THREE.Vector3();
        const projected = new THREE.Vector3();
        for (let i = 0; i < position.count; i++) {
            world.fromBufferAttribute(position, i).applyMatrix4(points.matrixWorld);
            projected.copy(world).project(camera);
            if (!(projected.z >= -1 && projected.z <= 1)) {
                continue;
            }
            const dx = (projected.x + 1) / 2 * width - pointerX;
            const dy = (-projected.y + 1) / 2 * height - pointerY;
            if (dx * dx + dy * dy <= radius * radius) {
                intersects.push({
                    distance: raycaster.ray.origin.distanceTo(world),
                    point: world.clone(),
                    index: i,
                    face: null,
                    object: points
                });
            }
        }
    }

    // Object id at a raycast hit of a batched payload, or null: triangle hits read _OBJECTID at the
    // hit face, line hits at the first vertex of the hit segment, point hits at the hit point.
    objectIdAt(intersection) {
        const batch = this.batchByObject.get(intersection.object);
        if (!batch) {
            return null;
        }
        let vertex = null;
        let idAttribute = batch.idAttribute;
        if (batch.kind === 'lines') {
            const segment = intersection.faceIndex;
            vertex = Number.isInteger(segment) && segment * 2 < batch.segmentVertices.length ? batch.segmentVertices[segment * 2] : null;
        } else if (batch.kind === 'points') {
            vertex = Number.isInteger(intersection.index) ? intersection.index : null;
        } else {
            idAttribute = objectIdAttributeOf(intersection.object.geometry);
            vertex = intersection.face ? intersection.face.a : null;
        }
        return idAttribute && vertex !== null ? Math.round(idAttribute.getX(vertex)) : null;
    }

    // Shows or hides the line and point parts of the objects by their hiddenIds membership: a
    // hidden part's rendered positions become NaN (no fragment, no raycast hit), a visible part's
    // are restored from the stored originals. Triangle batches are culled through their index.
    applyPartVisibility() {
        const batches = [...this.lineBatches, ...this.pointBatches];
        if (batches.length === 0) {
            return;
        }
        for (const batch of batches) {
            batch.renderPositions.set(batch.originalPositions);
        }
        for (const id of this.hiddenIds) {
            for (const part of this.objects[id]?.parts ?? []) {
                if (part.kind === 'lines') {
                    part.batch.renderPositions.fill(NaN, part.segmentStart * 6, (part.segmentStart + part.segmentCount) * 6);
                } else if (part.kind === 'points') {
                    part.batch.renderPositions.fill(NaN, part.vertexStart * 3, (part.vertexStart + part.vertexCount) * 3);
                }
            }
        }
        for (const batch of batches) {
            batch.positionBuffer.needsUpdate = true;
        }
    }

    // The vertex ranges that make up an object, each with the three.js object whose matrixWorld
    // places it and the screen padding of its kind (half the line thickness or point size). Batched
    // objects list their parts; a legacy object its whole mesh.
    objectRanges(object) {
        if (!object) {
            return [];
        }
        if (this.batched && object.parts?.length > 0) {
            return object.parts.map((part) => ({
                target: part.batch.object,
                position: part.batch.positionAttribute,
                start: part.vertexStart,
                count: part.vertexCount,
                pad: part.batch.screenPad ?? 0
            }));
        }
        if (object.mesh) {
            return [{ target: object.mesh, position: object.mesh.geometry?.getAttribute('position'), start: object.vertexStart, count: object.vertexCount, pad: 0 }];
        }
        return [];
    }

    // Deferred heavy work after the first presented frame: culling metadata, the initial view
    // range application, then the raycast BVH and edge overlays (built last so they reflect the
    // culled index buffers).
    buildDeferredStructures() {
        this.buildCullingData();
        this.applyCulling();
        this.rebuildAcceleration();
    }

    // Precomputes the per-object view-range culling metadata: the world-space center of every
    // object (its bounding-box middle) and, for batched payloads, the contiguous index-buffer
    // range of every object plus a copy of the full index buffer to rebuild filtered indices from.
    buildCullingData() {
        if (this.batched) {
            for (const mesh of this.batchMeshes) {
                const index = mesh.geometry.index;
                const idAttribute = objectIdAttributeOf(mesh.geometry);
                if (!index || !idAttribute) {
                    continue;
                }

                this.originalIndices.set(mesh, index.array.slice());

                // Objects occupy contiguous index ranges, so one pass over the triangles collecting
                // the id runs yields every object's index range in buffer order.
                const ids = [];
                const array = index.array;
                let runId = -1;
                for (let i = 0; i < array.length; i += 3) {
                    const id = Math.round(idAttribute.getX(array[i]));
                    const object = this.objects[id];
                    if (!object) {
                        runId = -1;
                        continue;
                    }
                    if (id !== runId) {
                        ids.push(id);
                        object.indexStart = i;
                        object.indexCount = 0;
                        runId = id;
                    }
                    object.indexCount += 3;
                }
                this.meshObjectIds.set(mesh, ids);
            }
        }

        for (const object of this.objects) {
            const mesh = object.mesh;
            // Objects made of lines and points only have no mesh but are culled by their center too.
            if (!mesh && !(object.parts?.length > 0)) {
                continue;
            }

            const box = this.expandByObjectBounds(new THREE.Box3(), object);
            if (box.isEmpty()) {
                continue;
            }
            object.center = box.getCenter(new THREE.Vector3());

            // Terrain is trimmed per triangle rather than hidden as a whole (see applyCulling).
            if (object.isTerrain && mesh) {
                let indexArray = null;
                let indexStart = 0;
                let indexCount = 0;
                if (this.batched) {
                    indexArray = this.originalIndices.get(mesh) ?? null;
                    indexStart = object.indexStart;
                    indexCount = object.indexCount;
                } else if (mesh.geometry.index) {
                    indexArray = mesh.geometry.index.array.slice();
                    this.originalIndices.set(mesh, indexArray);
                    indexCount = indexArray.length;
                }
                if (indexArray && indexCount > 0) {
                    object.triangleDistances = terrainTriangleDistances(mesh, indexArray, indexStart, indexCount, this.center);
                    object.visibleIndexCount = indexCount;
                }
            }
        }

        this.terrainClip.value.set(this.center.x, this.center.z, Math.min(this.environmentState.viewRange, TERRAIN_CLIP_UNLIMITED));
        const terrainMeshes = new Map();
        for (const object of this.objects) {
            if (object.isTerrain && object.mesh) {
                terrainMeshes.set(object.mesh, true);
            }
        }
        for (const mesh of terrainMeshes.keys()) {
            const vertexCount = mesh.geometry.getAttribute('position').count;
            const flags = new Float32Array(vertexCount);
            const original = this.originalIndices.get(mesh);
            if (this.batched && original) {
                for (const object of this.objects) {
                    if (object.isTerrain && object.mesh === mesh) {
                        for (let i = object.indexStart; i < object.indexStart + object.indexCount; i++) {
                            flags[original[i]] = 1;
                        }
                    }
                }
            } else {
                flags.fill(1);
            }
            installTerrainClip(mesh, flags, this.terrainClip);
        }

        this.cullingReady = true;
    }

    // Applies the current view range: objects whose center lies further from the scene center
    // than the range (horizontal distance — DiGi XY maps to three.js XZ) are hidden. Batched
    // meshes are culled by rebuilding their index buffer from the visible objects' contiguous
    // index ranges; legacy meshes simply toggle visibility. Hidden objects leave the selection
    // and lose their hover state. Terrain spans the whole scene, so it is trimmed per triangle
    // (triangle centroid distance) instead, and hidden only when no triangle is in range.
    // Returns whether the rendered set changed.
    applyCulling() {
        if (!this.cullingReady) {
            return false;
        }

        const range = this.environmentState.viewRange;
        const hidden = new Set();
        let terrainChanged = false;
        for (let id = 0; id < this.objects.length; id++) {
            const object = this.objects[id];
            if (object.isTerrain && !this.environmentState.terrainVisible) {
                hidden.add(id);
                continue;
            }
            if (object.isTerrain && object.triangleDistances) {
                let visibleIndexCount = 0;
                for (const distance of object.triangleDistances) {
                    if (distance <= range) {
                        visibleIndexCount += 3;
                    }
                }
                if (visibleIndexCount !== object.visibleIndexCount) {
                    object.visibleIndexCount = visibleIndexCount;
                    terrainChanged = true;
                }
                if (visibleIndexCount === 0) {
                    hidden.add(id);
                }
                continue;
            }
            const center = object.center;
            if (center && Math.hypot(center.x - this.center.x, center.z - this.center.z) > range) {
                hidden.add(id);
            }
        }

        let changed = terrainChanged || hidden.size !== this.hiddenIds.size;
        if (!changed) {
            for (const id of hidden) {
                if (!this.hiddenIds.has(id)) {
                    changed = true;
                    break;
                }
            }
        }
        if (!changed) {
            return false;
        }

        this.hiddenIds = hidden;

        if (this.hoveredId !== null && hidden.has(this.hoveredId)) {
            this.applyHighlight(this.hoveredId);
            this.hoveredId = null;
            this.hoverLabel.style.display = 'none';
        }

        if (this.batched) {
            for (const mesh of this.batchMeshes) {
                this.rebuildBatchIndex(mesh);
            }
            this.applyPartVisibility();
        } else {
            for (let id = 0; id < this.objects.length; id++) {
                const object = this.objects[id];
                const mesh = object.mesh;
                if (mesh) {
                    mesh.visible = !hidden.has(id);
                }
                const original = mesh ? this.originalIndices.get(mesh) : null;
                if (object.triangleDistances && original && mesh.visible) {
                    const filtered = new original.constructor(object.visibleIndexCount);
                    copyTerrainIndicesInRange(original, 0, object.triangleDistances, range, filtered, 0);
                    mesh.geometry.setIndex(new THREE.BufferAttribute(filtered, 1));
                    if (mesh.geometry.boundsTree) {
                        mesh.geometry.disposeBoundsTree();
                    }
                }
            }
        }

        if ([...this.selectedIds].some((id) => hidden.has(id))) {
            this.select([...this.selectedIds].filter((id) => !hidden.has(id)));
        }

        // Culled objects must stop casting shade as well.
        this.requestShadowUpdate();
        return true;
    }

    // Rebuilds the merged index buffer of one batched mesh so it only contains the triangles of
    // visible objects. The stale BVH is dropped immediately (the accelerated raycast falls back
    // to the plain path until rebuildAcceleration recomputes it).
    rebuildBatchIndex(mesh) {
        const original = this.originalIndices.get(mesh);
        const ids = this.meshObjectIds.get(mesh);
        if (!original || !ids) {
            return;
        }

        let count = 0;
        for (const id of ids) {
            if (!this.hiddenIds.has(id)) {
                const object = this.objects[id];
                count += object.triangleDistances ? object.visibleIndexCount : object.indexCount;
            }
        }

        const range = this.environmentState.viewRange;
        const filtered = new original.constructor(count);
        let offset = 0;
        for (const id of ids) {
            if (this.hiddenIds.has(id)) {
                continue;
            }
            const object = this.objects[id];
            if (object.triangleDistances) {
                offset += copyTerrainIndicesInRange(original, object.indexStart, object.triangleDistances, range, filtered, offset);
                continue;
            }
            filtered.set(original.subarray(object.indexStart, object.indexStart + object.indexCount), offset);
            offset += object.indexCount;
        }

        mesh.geometry.setIndex(new THREE.BufferAttribute(filtered, 1));
        if (mesh.geometry.boundsTree) {
            mesh.geometry.disposeBoundsTree();
        }
    }

    // (Re)builds the raycast BVH and the edge overlays from the current (possibly culled) index
    // buffers. Runs deferred after load and debounced after view-range changes.
    rebuildAcceleration() {
        const pickables = this.batched ? this.batchMeshes : this.objects.map((o) => o.mesh);

        // Raycast acceleration (BVH) for large merged meshes.
        if (this.bvh) {
            for (const mesh of pickables) {
                if (mesh?.geometry && !mesh.geometry.boundsTree) {
                    mesh.geometry.computeBoundsTree();
                }
            }
        }

        this.buildEdgeOverlays(pickables);
    }

    // Edge overlays for visual quality, skipped for extreme triangle counts and terrain ground surfaces.
    // Existing overlays are disposed first so the edges always match the current index buffers.
    buildEdgeOverlays(meshes) {
        for (const { mesh, edges } of this.edgeOverlays) {
            mesh.remove(edges);
            edges.geometry.dispose();
            edges.material.dispose();
        }
        this.edgeOverlays = [];

        let totalTriangles = 0;
        for (const mesh of meshes) {
            if (this.batched) {
                const ids = this.meshObjectIds.get(mesh);
                if (ids) {
                    for (const id of ids) {
                        if (!this.hiddenIds.has(id) && !this.objects[id]?.isTerrain) {
                            totalTriangles += this.objects[id].indexCount / 3;
                        }
                    }
                } else if (mesh?.geometry?.index) {
                    totalTriangles += mesh.geometry.index.count / 3;
                }
            } else {
                const id = this.meshObjects.get(mesh);
                if (id !== undefined && this.objects[id]?.isTerrain) {
                    continue;
                }
                if (mesh?.name === 'Terrain') {
                    continue;
                }
                if (mesh?.geometry?.index) {
                    totalTriangles += mesh.geometry.index.count / 3;
                }
            }
        }
        if (totalTriangles > EDGES_TRIANGLE_LIMIT) {
            return;
        }

        const addOverlay = (mesh, edges) => {
            edges.raycast = () => { };
            mesh.add(edges);
            this.edgeOverlays.push({ mesh, edges });
        };

        const createTerrainHoleOverlay = (mesh, holeIndices) => {
            const holeGeometry = new THREE.BufferGeometry();
            holeGeometry.setAttribute('position', mesh.geometry.getAttribute('position'));
            holeGeometry.setIndex(new THREE.BufferAttribute(new Uint32Array(holeIndices), 1));
            const holeEdges = new THREE.LineSegments(
                holeGeometry,
                new THREE.LineBasicMaterial({ color: 0x11141b, transparent: true, opacity: 0.55 })
            );
            addOverlay(mesh, holeEdges);
        };

        // Collect 2D horizontal plan view (X, Y) bounding boxes of visible buildings in geometry buffer coordinates
        // to discriminate genuine building cutout holes from uncut terrain triangle T-junction seams.
        const buildingBoxes = [];
        for (let id = 0; id < this.objects.length; id++) {
            const obj = this.objects[id];
            if (obj.isTerrain || this.hiddenIds.has(id)) {
                continue;
            }
            const pos = obj.mesh?.geometry?.getAttribute('position');
            if (!pos) {
                continue;
            }

            let minX = Infinity;
            let maxX = -Infinity;
            let minY = Infinity;
            let maxY = -Infinity;

            const start = this.batched ? obj.vertexStart : 0;
            const end = this.batched ? start + obj.vertexCount : pos.count;
            for (let i = start; i < end; i++) {
                const x = pos.getX(i);
                const y = pos.getY(i);
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
            }

            if (minX <= maxX) {
                buildingBoxes.push({ minX, maxX, minY, maxY });
            }
        }

        for (const mesh of meshes) {
            if (!mesh?.geometry) {
                continue;
            }

            let geometryForEdges = mesh.geometry;
            let tempGeometry = null;

            if (this.batched) {
                const ids = this.meshObjectIds.get(mesh);
                const hasTerrain = ids && ids.some((id) => this.objects[id]?.isTerrain);
                if (hasTerrain) {
                    const original = this.originalIndices.get(mesh);
                    if (original) {
                        let count = 0;
                        for (const id of ids) {
                            if (!this.hiddenIds.has(id) && !this.objects[id]?.isTerrain) {
                                count += this.objects[id].indexCount;
                            }
                        }

                        if (count > 0) {
                            const filtered = new original.constructor(count);
                            let offset = 0;
                            for (const id of ids) {
                                if (this.hiddenIds.has(id) || this.objects[id]?.isTerrain) {
                                    continue;
                                }
                                const object = this.objects[id];
                                filtered.set(original.subarray(object.indexStart, object.indexStart + object.indexCount), offset);
                                offset += object.indexCount;
                            }

                            tempGeometry = new THREE.BufferGeometry();
                            tempGeometry.setAttribute('position', mesh.geometry.getAttribute('position'));
                            tempGeometry.setIndex(new THREE.BufferAttribute(filtered, 1));
                            geometryForEdges = tempGeometry;
                        } else {
                            geometryForEdges = null;
                        }

                        // Generate internal hole boundary edges for visible terrain objects in the batch
                        for (const id of ids) {
                            if (this.hiddenIds.has(id) || !this.objects[id]?.isTerrain) {
                                continue;
                            }
                            const object = this.objects[id];
                            // Outlines come from the untrimmed terrain (the range cut is no hole),
                            // then lose the segments beyond the view range.
                            const holeIndices = filterSegmentsInRange(mesh, extractTerrainHoleIndices(
                                mesh.geometry.getAttribute('position'),
                                original,
                                object.indexStart,
                                object.indexCount,
                                buildingBoxes
                            ), this.center, this.environmentState.viewRange);
                            if (holeIndices) {
                                createTerrainHoleOverlay(mesh, holeIndices);
                            }
                        }
                    }
                }
            } else {
                const id = this.meshObjects.get(mesh);
                const isTerrain = (id !== undefined && this.objects[id]?.isTerrain) || mesh.name === 'Terrain';
                if (isTerrain) {
                    if (id === undefined || !this.hiddenIds.has(id)) {
                        const indexArray = this.originalIndices.get(mesh) ?? (mesh.geometry.index ? mesh.geometry.index.array : null);
                        if (indexArray) {
                            const holeIndices = filterSegmentsInRange(mesh, extractTerrainHoleIndices(
                                mesh.geometry.getAttribute('position'),
                                indexArray,
                                0,
                                indexArray.length,
                                buildingBoxes
                            ), this.center, this.environmentState.viewRange);
                            if (holeIndices) {
                                createTerrainHoleOverlay(mesh, holeIndices);
                            }
                        }
                    }
                    geometryForEdges = null;
                }
            }

            if (geometryForEdges) {
                const edges = new THREE.LineSegments(
                    new THREE.EdgesGeometry(geometryForEdges, 25),
                    new THREE.LineBasicMaterial({ color: 0x11141b, transparent: true, opacity: 0.55 }));
                addOverlay(mesh, edges);
            }

            if (tempGeometry) {
                tempGeometry.dispose();
            }
        }

        // Overlays are rebuilt after view-range changes; the fresh line materials must pick up
        // the current scope box clipping state (a no-op null assignment when disabled).
        this.applyScopeBoxClipping();
    }

    computeBounds() {
        const box = new THREE.Box3().setFromObject(this.root);
        if (box.isEmpty()) {
            return;
        }
        box.getCenter(this.center);
        this.radius = Math.max(1, box.getSize(new THREE.Vector3()).length() / 2);
    }

    // Ground group at the DiGi world elevation Z = 0: a visible ground plate, the line grid and a
    // transparent shadow catcher. The scene is translated by the reference point and rotated to
    // Y-up, so world Z = 0 sits at three.js y = -ReferencePoint.Z. Everything lives in one group
    // toggled by the "Show terrain" setting; suppressed when a 3D terrain mesh is present in the scene.
    addGroundAndGrid() {
        const size = this.radius * 8;
        const elevation = -(this.sceneData.ReferencePoint?.Z ?? 0);

        this.groundGroup = new THREE.Group();
        this.groundGroup.visible = !this.hasTerrain && this.environmentState.terrainVisible;

        const ground = new THREE.Mesh(
            new THREE.PlaneGeometry(size, size),
            new THREE.MeshLambertMaterial({ color: GROUND_COLOR }));
        ground.rotation.x = -Math.PI / 2;
        ground.position.set(this.center.x, elevation - GROUND_OFFSET, this.center.z);
        ground.receiveShadow = true;
        this.groundGroup.add(ground);

        const grid = new THREE.GridHelper(size, 40, 0x39404f, 0x232833);
        grid.position.set(this.center.x, elevation - GROUND_GRID_OFFSET, this.center.z);
        this.groundGroup.add(grid);

        const shadowCatcher = new THREE.Mesh(
            new THREE.PlaneGeometry(size, size),
            new THREE.ShadowMaterial({ opacity: SHADOW_OPACITY }));
        shadowCatcher.rotation.x = -Math.PI / 2;
        shadowCatcher.position.set(this.center.x, elevation - GROUND_SHADOW_OFFSET, this.center.z);
        shadowCatcher.receiveShadow = true;
        this.groundGroup.add(shadowCatcher);

        this.scene.add(this.groundGroup);
    }

    setupLights() {
        const lights = this.sceneData.Lights ?? [];

        let sunDirection = new THREE.Vector3(-0.5, -1, 0.7).normalize();
        let sunColor = new THREE.Color(0xffffff);
        let ambientColor = new THREE.Color(0xffffff);

        for (const light of lights) {
            const type = lightTypeOf(light);
            if (type === LIGHT_TYPE.AMBIENT) {
                this.sunState.ambientIntensity = light.Intensity ?? this.sunState.ambientIntensity;
                ambientColor = lightColorOf(light);
            } else if (type === LIGHT_TYPE.DIRECTIONAL) {
                this.sunState.intensity = light.Intensity ?? this.sunState.intensity;
                sunColor = lightColorOf(light);
                if (light.Direction) {
                    sunDirection = toThree(light.Direction).normalize();
                }
            } else if (type === LIGHT_TYPE.POINT) {
                const pointLight = new THREE.PointLight(lightColorOf(light), light.Intensity ?? 1);
                if (light.Position) {
                    pointLight.position.copy(toThree(light.Position));
                }
                this.scene.add(pointLight);
                this.pointLights.push(pointLight);
            }
        }

        this.ambientLight = new THREE.AmbientLight(ambientColor, this.sunState.ambientIntensity);
        this.scene.add(this.ambientLight);

        this.sunLight = new THREE.DirectionalLight(sunColor, this.sunState.intensity);
        this.sunLight.castShadow = this.environmentState.shadowsVisible;
        // Bounding-sphere fit (see SHADOW_EXTENT_FACTOR): the light orbits the scene center at a
        // fixed distance, so the depth slab the sphere occupies along the light is fixed too.
        const shadowExtent = this.radius * SHADOW_EXTENT_FACTOR;
        const lightDistance = this.radius * SHADOW_LIGHT_DISTANCE;
        this.sunLight.shadow.camera.left = -shadowExtent;
        this.sunLight.shadow.camera.right = shadowExtent;
        this.sunLight.shadow.camera.top = shadowExtent;
        this.sunLight.shadow.camera.bottom = -shadowExtent;
        this.sunLight.shadow.camera.near = lightDistance - shadowExtent;
        this.sunLight.shadow.camera.far = lightDistance + shadowExtent;
        this.sunLight.shadow.mapSize.set(SHADOW_MAP_SIZE, SHADOW_MAP_SIZE);
        this.sunLight.shadow.normalBias = SHADOW_NORMAL_BIAS_TEXELS * (2 * shadowExtent / SHADOW_MAP_SIZE);
        this.sunLight.target.position.copy(this.center);
        this.scene.add(this.sunLight);
        this.scene.add(this.sunLight.target);

        // Derive the initial azimuth/altitude from the scene sun direction (from-sun vector).
        const toSun = sunDirection.clone().multiplyScalar(-1);
        this.sunState.altitude = Math.max(2, THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(toSun.y, -1, 1))));
        let azimuth = THREE.MathUtils.radToDeg(Math.atan2(toSun.x, toSun.z));
        if (azimuth < 0) {
            azimuth += 360;
        }
        this.sunState.azimuth = azimuth;

        this.applySunState();
    }

    // The sun position is driven by azimuth/altitude so it can later follow the real
    // sun path during the day (solar simulation): both values map directly to a solar position.
    applySunState() {
        if (!this.sunLight) {
            return;
        }

        const azimuthRad = THREE.MathUtils.degToRad(this.sunState.azimuth);
        const altitudeRad = THREE.MathUtils.degToRad(this.sunState.altitude);

        const distance = this.radius * SHADOW_LIGHT_DISTANCE;
        this.sunLight.position.set(
            this.center.x + distance * Math.cos(altitudeRad) * Math.sin(azimuthRad),
            this.center.y + distance * Math.sin(altitudeRad),
            this.center.z + distance * Math.cos(altitudeRad) * Math.cos(azimuthRad));
        this.sunLight.target.position.copy(this.center);
        this.sunLight.intensity = this.sunState.intensity;
        this.ambientLight.intensity = this.sunState.ambientIntensity;
        this.requestShadowUpdate();
    }

    // The winding is consistent (DiGi.GLTF#1), so the shadow normals are computed once from it
    // and never need re-orienting on a sun change.
    registerShadowNormals(mesh) {
        prepareShadowNormals(mesh);
    }

    // Schedules one shadow depth pass for the next frame. The map is otherwise never re-rendered
    // (renderer.shadowMap.autoUpdate = false), so every mutation that changes what casts shade
    // - sun angle, culling, scope box planes, legacy mesh visibility - has to come through here.
    requestShadowUpdate() {
        if (this.renderer.shadowMap.enabled) {
            this.renderer.shadowMap.needsUpdate = true;
        }
    }

    // Shade on/off. Disabling both the renderer pass and the light's castShadow flag drops the
    // shadow sampling from every receiving material through the lights-state hash (three.js
    // re-links the programs itself), so the per-mesh castShadow/receiveShadow flags stay untouched.
    setShadowsVisible(visible) {
        this.environmentState.shadowsVisible = !!visible;
        this.renderer.shadowMap.enabled = this.environmentState.shadowsVisible;
        if (this.sunLight) {
            this.sunLight.castShadow = this.environmentState.shadowsVisible;
        }
        if (this.shadowsInput) {
            this.shadowsInput.checked = this.environmentState.shadowsVisible;
        }
        this.requestShadowUpdate();
    }

    getSunState() {
        return { ...this.sunState };
    }

    setSun(azimuth, altitude) {
        this.sunState.azimuth = azimuth;
        this.sunState.altitude = altitude;
        this.applySunState();
    }

    setSunIntensity(intensity) {
        this.sunState.intensity = intensity;
        this.applySunState();
    }

    setAmbientIntensity(intensity) {
        this.sunState.ambientIntensity = intensity;
        this.applySunState();
    }

    getEnvironmentState() {
        return { ...this.environmentState };
    }

    setGizmoVisible(visible) {
        this.environmentState.gizmoVisible = !!visible;
        if (this.viewCubeRenderer) {
            this.viewCubeRenderer.domElement.style.display = this.environmentState.gizmoVisible ? 'block' : 'none';
        }
    }

    setTerrainVisible(visible) {
        // A withheld terrain setting keeps the terrain shown.
        const value = !!visible || !this.settingsOffered.terrain;
        this.environmentState.terrainVisible = value;
        this.environmentState.groundVisible = value;
        if (this.groundGroup) {
            this.groundGroup.visible = !this.hasTerrain && this.environmentState.terrainVisible;
        }
        this.applyCulling();
    }

    setGroundVisible(visible) {
        this.setTerrainVisible(visible);
    }

    // Normalized fog control: 0 disables the fog, 1 places the fully fogged distance at the
    // scene radius. The fog color matches the scene background so distant areas dissolve into it.
    setFog(value) {
        // A withheld fog setting keeps the fog off.
        this.environmentState.fog = this.settingsOffered.fog ? THREE.MathUtils.clamp(Number(value) || 0, 0, 1) : 0;
        this.applyFog();
    }

    applyFog() {
        const value = this.environmentState.fog;
        this.scene.fog = value > 0
            ? new THREE.FogExp2(0x171a21, value * FOG_FALLOFF / Math.max(this.radius, 1))
            : null;
    }

    // Reads the optional per-scene view range from data-view-range-min|max|default on the
    // container. Valid only when all three are finite with 0 < min <= default <= max; anything
    // else falls back to the engine constants (bound = false keeps the numeric input unclamped).
    readViewRangeBounds() {
        const min = parseFloat(this.container.dataset.viewRangeMin);
        const max = parseFloat(this.container.dataset.viewRangeMax);
        const value = parseFloat(this.container.dataset.viewRangeDefault);
        if (isFinite(min) && isFinite(max) && isFinite(value) && min > 0 && min <= value && value <= max) {
            return { min, max, default: value, bound: true };
        }
        return { min: VIEW_RANGE_MIN, max: VIEW_RANGE_MAX, default: VIEW_RANGE_DEFAULT, bound: false };
    }

    // View range in meters (default 2000 unless the host binds it to the scene): objects whose center lies further from the scene
    // center than the range are not rendered; terrain is trimmed per triangle. The index rebuild
    // runs immediately; the expensive BVH/edge-overlay rebuild is debounced so slider drags stay
    // responsive.
    setViewRange(range) {
        const value = Number(range);
        // A withheld view range stays unlimited.
        if (!this.settingsOffered.viewRange || !isFinite(value) || value <= 0) {
            return;
        }

        this.environmentState.viewRange = value;
        this.terrainClip.value.z = value;
        for (const group of this.contextGroups.values()) {
            this.applyContextRange(group);
        }
        if (this.applyCulling()) {
            clearTimeout(this.cullRebuildTimer);
            this.cullRebuildTimer = setTimeout(() => this.rebuildAcceleration(), CULL_REBUILD_DELAY_MS);
        }
    }

    frameScene() {
        const cameraData = this.sceneData.Camera ?? {};

        if (cameraData.AutoFrame === false && cameraData.Position && cameraData.Target) {
            this.camera.position.copy(toThree(cameraData.Position));
            this.controls.target.copy(toThree(cameraData.Target));
            this.controls.update();
            return;
        }

        this.frameBounds(this.center, this.radius);
    }

    // Places the camera so the bounding sphere (center, radius) fits the view with 1.25 padding.
    // The optional direction keeps a caller-chosen viewing angle; the default is the canonical
    // scene-framing direction.
    frameBounds(center, radius, direction = new THREE.Vector3(1, 0.65, 1).normalize()) {
        const fovRad = THREE.MathUtils.degToRad(this.camera.fov);
        const distance = (radius / Math.tan(fovRad / 2)) * 0.75;

        this.camera.position.copy(center.clone().add(direction.clone().multiplyScalar(distance)));
        this.camera.near = Math.max(0.01, distance / 1000);
        this.camera.far = distance * 100;
        this.camera.updateProjectionMatrix();
        this.controls.target.copy(center);
        this.controls.update();
    }

    // Fits the camera to the currently selected objects, preserving the current viewing angle so
    // the view zooms/pans to the selection without swinging around it. No-op when nothing is
    // selected or the selection has no geometry.
    frameSelection() {
        const box = this.selectionBounds();
        if (!box) {
            return;
        }

        const center = box.getCenter(new THREE.Vector3());
        const radius = Math.max(0.5, box.getSize(new THREE.Vector3()).length() / 2);
        const direction = this.camera.position.clone().sub(this.controls.target);
        this.frameBounds(center, radius, direction.lengthSq() > 1e-6 ? direction.normalize() : undefined);
    }

    // Expands box by the world-space bounds of one object and returns it. Batched objects share one
    // merged mesh, so their geometry is the contiguous vertex sub-range
    // [vertexStart, vertexStart + vertexCount) — Box3.setFromObject would measure the whole batch.
    // A multi-part object (mesh, line sets, point sets) is measured over all its parts.
    expandByObjectBounds(box, object) {
        if (!object) {
            return box;
        }

        if (this.batched) {
            const vertex = new THREE.Vector3();
            for (const range of this.objectRanges(object)) {
                if (!range.position || range.count === 0) {
                    continue;
                }
                range.target.updateWorldMatrix(true, false);
                const end = Math.min(range.position.count, range.start + range.count);
                for (let i = range.start; i < end; i++) {
                    box.expandByPoint(vertex.fromBufferAttribute(range.position, i).applyMatrix4(range.target.matrixWorld));
                }
            }
        } else if (object.mesh) {
            box.expandByObject(object.mesh);
        }

        return box;
    }

    // Union world-space bounding box over the selected objects, or null when empty.
    selectionBounds() {
        const box = new THREE.Box3();
        for (const id of this.selectedIds) {
            this.expandByObjectBounds(box, this.objects[id]);
        }
        return box.isEmpty() ? null : box;
    }

    clearSelection() {
        this.select([]);
    }

    // Returns the opaque payload (glTF extras / batched objectMap properties) attached by the
    // producing application for the object with the given reference, or null when not available.
    getUserData(reference) {
        const object = this.objects.find((o) => o.reference === reference);
        return object ? object.properties : null;
    }

    // Recolours the object with the given reference in place and, unless properties is undefined,
    // replaces its opaque payload (what getUserData returns). color is a '#rrggbb' string, or null to
    // keep the colour. The first change of an object snapshots its colour and payload for
    // resetObjectAppearance(). Batched payloads write both the vertex colour range and the original
    // colours the hover/selection tints revert to, so highlighting keeps working on top of the new
    // colour; legacy payloads set the material colour. Returns false for an unknown reference.
    setObjectAppearance(reference, { color = null, properties = undefined } = {}) {
        const id = this.objects.findIndex((o) => o.reference === reference);
        const object = id < 0 ? null : this.objects[id];
        // Batched objects are recoloured over all their parts (mesh, lines, points).
        const parts = this.batched ? object?.parts ?? [] : [];
        if (!object || object.isTerrain || (!object.mesh && parts.length === 0)) {
            return false;
        }

        const bytes = color === null ? null : hexBytes(color);

        if (!this.appearanceSnapshots.has(id)) {
            this.appearanceSnapshots.set(id, {
                colors: parts.map((part) => {
                    const original = this.partOriginalColors(part);
                    return original ? original.slice(part.vertexStart * 4, (part.vertexStart + part.vertexCount) * 4) : null;
                }),
                color: !this.batched && object.mesh.material?.color ? object.mesh.material.color.clone() : null,
                properties: object.properties
            });
        }

        if (bytes) {
            for (const part of parts) {
                const original = this.partOriginalColors(part);
                if (!original) {
                    continue;
                }
                const end = (part.vertexStart + part.vertexCount) * 4;
                for (let i = part.vertexStart * 4; i < end; i += 4) {
                    original[i] = bytes[0];
                    original[i + 1] = bytes[1];
                    original[i + 2] = bytes[2];
                }
            }
            if (!this.batched && object.mesh.material?.color) {
                object.mesh.material.color.set(color);
            }
            this.applyHighlight(id, id === this.hoveredId && !this.selectedIds.has(id) ? HOVER_TINT : null);
        }

        if (properties !== undefined) {
            object.properties = properties;
        }
        return true;
    }

    // The original colour bytes (RGBA per vertex) a part's highlight tints revert to.
    partOriginalColors(part) {
        return part.kind === 'mesh' ? this.originalColors.get(part.batch.object) ?? null : part.batch.originalColors;
    }

    // Restores the colour and payload of every object changed through setObjectAppearance.
    resetObjectAppearance() {
        for (const [id, snapshot] of this.appearanceSnapshots) {
            const object = this.objects[id];
            if (this.batched) {
                (object.parts ?? []).forEach((part, index) => {
                    const original = this.partOriginalColors(part);
                    if (original && snapshot.colors?.[index]) {
                        original.set(snapshot.colors[index], part.vertexStart * 4);
                    }
                });
            } else if (snapshot.color && object.mesh.material?.color) {
                object.mesh.material.color.copy(snapshot.color);
            }
            object.properties = snapshot.properties;
            this.applyHighlight(id, id === this.hoveredId && !this.selectedIds.has(id) ? HOVER_TINT : null);
        }
        this.appearanceSnapshots.clear();
    }

    // Unlit colours on/off. On: every model material presents its base colour with no lighting term
    // (see installUnlitColors) and the shade is switched off, its row locked; edge overlays, the
    // ground and context groups are unaffected. Off: the lit materials return and the shade state from
    // before is restored. The materials are patched once, on the first switch; later switches flip a
    // shared uniform only.
    setUnlitColors(enabled) {
        const value = enabled ? 1 : 0;
        if (!this.root || this.unlitColors.value === value) {
            return;
        }

        this.installUnlitColorsOnModel();

        this.unlitColors.value = value;
        if (value === 1) {
            this.unlitShadowsVisible = this.environmentState.shadowsVisible;
            this.setShadowsVisible(false);
        } else if (this.unlitShadowsVisible !== null) {
            this.setShadowsVisible(this.unlitShadowsVisible);
            this.unlitShadowsVisible = null;
        }

        if (this.shadowsInput) {
            this.shadowsInput.disabled = value === 1;
            this.shadowsInput.parentElement.style.opacity = value === 1 ? '0.45' : '1';
            this.shadowsInput.parentElement.title = value === 1 ? 'Shade is off while unlit colours are shown' : '';
        }
    }

    getUnlitColors() {
        return this.unlitColors.value === 1;
    }

    // Patches the model materials with the shared unlit-colour uniform once per loaded model.
    installUnlitColorsOnModel() {
        if (this.unlitColorsInstalled || !this.root) {
            return;
        }
        this.root.traverse((node) => {
            // Fat lines (a Mesh subclass) and points are unlit already.
            if (!node.isMesh || node.isLineSegments2) {
                return;
            }
            for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
                installUnlitColors(material, this.unlitColors);
            }
        });
        this.unlitColorsInstalled = true;
    }

    initPicking() {
        this.raycaster = new THREE.Raycaster();
        // LineSegments2 hits within half its linewidth plus half this threshold (CSS pixels).
        this.raycaster.params.Line2 = { threshold: PICK_TOLERANCE_PX };
        this.pointer = new THREE.Vector2();

        const dom = this.renderer.domElement;

        dom.addEventListener('pointermove', (event) => {
            // Scope box drags own the pointer (their handlers registered first and stop
            // propagation); the guard keeps picking inert even if an event slips through.
            if (this.scopeBoxDrag) {
                return;
            }
            if (this.marqueeStart) {
                // A finger drag is camera navigation (OrbitControls: one finger orbits, two pinch):
                // no marquee is drawn for it, and pointerup below leaves the selection alone.
                if (!this.marqueeTouch) {
                    this.updateMarquee(event);
                }
                return;
            }
            this.updatePointer(event);
            this.updateHover(event);
        });

        dom.addEventListener('pointerdown', (event) => {
            if (event.button !== 0 || this.scopeBoxDrag) {
                return;
            }
            // Touch has no spare button for navigation, so the same finger that taps to select also
            // drags to orbit. Only a tap selects; a second finger down means a pinch, which is
            // never a selection - dropping the start makes both fingers' pointerup inert.
            if (event.pointerType === 'touch' && this.marqueeStart) {
                this.marqueeStart = null;
                return;
            }
            this.marqueeTouch = event.pointerType === 'touch';
            this.marqueeStart = this.containerPosition(event);
            this.marqueeCurrent = null;
            this.marqueeBounds = null;
            // Keep receiving pointer events when the drag leaves the canvas; capture can be
            // unavailable for some pointer types, in which case the drag still works within the canvas.
            try {
                dom.setPointerCapture(event.pointerId);
            } catch {
                // Ignored: pointer capture is an enhancement, not a requirement.
            }
        });

        dom.addEventListener('pointerup', (event) => {
            if (event.button !== 0 || !this.marqueeStart || this.scopeBoxDrag) {
                return;
            }

            try {
                dom.releasePointerCapture(event.pointerId);
            } catch {
                // Ignored: the pointer may not have been captured.
            }

            const start = this.marqueeStart;
            const end = this.containerPosition(event);
            this.marqueeStart = null;
            this.hideMarquee();

            if (Math.hypot(end.x - start.x, end.y - start.y) <= MARQUEE_THRESHOLD) {
                // Plain click: single selection via raycasting.
                this.updateMarqueePreview([]);
                this.marqueeBounds = null;
                this.updatePointer(event);
                const id = this.pick();
                this.select(id === null ? [] : [id]);
                return;
            }

            if (this.marqueeTouch) {
                // A finger drag orbited the camera; it must not also replace the selection.
                this.updateMarqueePreview([]);
                this.marqueeBounds = null;
                return;
            }

            const ids = this.marqueeSelect(start, end);
            this.updateMarqueePreview([]);
            this.marqueeBounds = null;
            this.select(ids);
        });

        // Zooming with the wheel mid-drag moves the camera, which invalidates the screen-space
        // bounds cached for the active marquee.
        this.controls.addEventListener('change', () => {
            this.marqueeBounds = null;
        });
    }

    containerPosition(event) {
        const rect = this.renderer.domElement.getBoundingClientRect();
        return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    }

    updateMarquee(event) {
        this.marqueeCurrent = this.containerPosition(event);

        const start = this.marqueeStart;
        const current = this.marqueeCurrent;

        if (Math.hypot(current.x - start.x, current.y - start.y) <= MARQUEE_THRESHOLD) {
            this.updateMarqueePreview([]);
            return;
        }

        // Right-to-left drags perform a crossing selection and are drawn with a dashed rectangle.
        const crossing = current.x < start.x;
        this.marquee.style.borderStyle = crossing ? 'dashed' : 'solid';
        this.marquee.style.borderColor = crossing ? '#58c07a' : '#4d90fe';
        this.marquee.style.background = crossing ? 'rgba(88, 192, 122, 0.12)' : 'rgba(77, 144, 254, 0.12)';
        this.marquee.style.display = 'block';
        this.marquee.style.left = `${Math.min(start.x, current.x)}px`;
        this.marquee.style.top = `${Math.min(start.y, current.y)}px`;
        this.marquee.style.width = `${Math.abs(current.x - start.x)}px`;
        this.marquee.style.height = `${Math.abs(current.y - start.y)}px`;

        // Live preview: highlight the objects the marquee would select on release.
        this.updateMarqueePreview(this.marqueeSelect(start, current));
    }

    // Retints the objects the active marquee would select so the selection is visible while
    // dragging. Only the difference against the previous preview is retinted, keeping pointer
    // moves cheap. Passing an empty list clears the preview.
    updateMarqueePreview(ids) {
        const previewIds = new Set(ids);

        for (const id of this.marqueePreviewIds) {
            if (!previewIds.has(id)) {
                this.applyHighlight(id);
            }
        }

        for (const id of previewIds) {
            if (!this.marqueePreviewIds.has(id)) {
                this.applyHighlight(id, SELECTED_TINT);
            }
        }

        this.marqueePreviewIds = previewIds;
    }

    hideMarquee() {
        this.marquee.style.display = 'none';
    }

    // Directional marquee selection over the unified object model: every object projects its own
    // contiguous vertex range (batched) or its whole geometry (legacy) to screen space.
    // - Window (left-to-right): only objects completely inside the rectangle.
    // - Crossing (right-to-left): objects whose screen-space bounding box intersects the rectangle.
    // The projected bounds only depend on the camera, which cannot orbit during a left drag, so
    // they are computed once per drag and reused for every live preview rectangle test.
    marqueeSelect(start, end) {
        if (!this.marqueeBounds) {
            this.marqueeBounds = this.computeScreenBounds();
        }

        const crossing = end.x < start.x;

        const minX = Math.min(start.x, end.x);
        const maxX = Math.max(start.x, end.x);
        const minY = Math.min(start.y, end.y);
        const maxY = Math.max(start.y, end.y);

        const selected = [];
        for (let id = 0; id < this.marqueeBounds.length; id++) {
            const bounds = this.marqueeBounds[id];
            if (!bounds) {
                continue;
            }

            if (crossing) {
                if (bounds.minX <= maxX && bounds.maxX >= minX && bounds.minY <= maxY && bounds.maxY >= minY) {
                    selected.push(id);
                }
            } else {
                if (bounds.allInFront && bounds.minX >= minX && bounds.maxX <= maxX && bounds.minY >= minY && bounds.maxY <= maxY) {
                    selected.push(id);
                }
            }
        }

        // With an active scope box, objects whose center lies outside the box are not marquee
        // selectable (boundary-straddling objects with an outside center are a documented
        // approximation; click picking still reaches their visible interior parts).
        if (this.environmentState.scopeBoxEnabled && this.scopeBoxState !== null && this.cullingReady) {
            return selected.filter((id) => {
                const center = this.objects[id]?.center;
                return center && this.scopeBoxContains(center);
            });
        }

        return selected;
    }

    // Projects every object's vertex ranges (all parts of a multi-part object) to screen space and
    // returns its 2D bounding box, or null for objects without projectable geometry (missing
    // positions, fully behind the camera). Line and point vertices widen the box by half their
    // drawn thickness or size, so the box is what the user sees.
    computeScreenBounds() {
        const width = this.container.clientWidth;
        const height = this.container.clientHeight;
        const vertex = new THREE.Vector3();
        const viewMatrix = this.camera.matrixWorldInverse;
        const projectionMatrix = this.camera.projectionMatrix;

        const screenBounds = new Array(this.objects.length).fill(null);
        for (let id = 0; id < this.objects.length; id++) {
            if (this.hiddenIds.has(id) || this.objects[id].isTerrain) {
                continue;
            }
            const object = this.objects[id];

            let pMinX = Infinity;
            let pMinY = Infinity;
            let pMaxX = -Infinity;
            let pMaxY = -Infinity;
            let anyInFront = false;
            let allInFront = true;

            for (const range of this.objectRanges(object)) {
                const positionAttribute = range.position;
                if (!positionAttribute || range.count === 0) {
                    continue;
                }

                range.target.updateWorldMatrix(true, false);
                const matrixWorld = range.target.matrixWorld;
                const pad = range.pad;

                const endIndex = range.start + range.count;
                for (let i = range.start; i < endIndex; i++) {
                    vertex.fromBufferAttribute(positionAttribute, i);
                    vertex.applyMatrix4(matrixWorld);
                    vertex.applyMatrix4(viewMatrix);

                    // The camera looks along -Z in camera space; vertices behind it cannot be projected.
                    if (vertex.z >= 0) {
                        allInFront = false;
                        continue;
                    }
                    anyInFront = true;

                    vertex.applyMatrix4(projectionMatrix);

                    const screenX = (vertex.x + 1) / 2 * width;
                    const screenY = (-vertex.y + 1) / 2 * height;

                    if (screenX - pad < pMinX) pMinX = screenX - pad;
                    if (screenY - pad < pMinY) pMinY = screenY - pad;
                    if (screenX + pad > pMaxX) pMaxX = screenX + pad;
                    if (screenY + pad > pMaxY) pMaxY = screenY + pad;
                }
            }

            if (!anyInFront) {
                continue;
            }

            screenBounds[id] = { minX: pMinX, minY: pMinY, maxX: pMaxX, maxY: pMaxY, allInFront };
        }

        return screenBounds;
    }

    updatePointer(event) {
        const rect = this.renderer.domElement.getBoundingClientRect();
        this.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
        this.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    }

    // Picks the object id under the pointer. For batched payloads the id is decoded from the
    // _OBJECTID vertex attribute at the raycast hit (triangle face, line segment or point); the
    // intersections of meshes, lines and points are sorted by distance, so the nearest wins. With
    // an active scope box the raycast walks all hits and takes the first one inside the box: a
    // first-hit-only BVH result could be a clipped-away fragment in front of the visible geometry.
    pick() {
        const scopeBoxActive = this.environmentState.scopeBoxEnabled && this.scopeBoxState !== null;
        this.raycaster.firstHitOnly = !!this.bvh && !scopeBoxActive;

        const pickables = this.batched ? this.pickTargets : this.objects.map((o) => o.mesh);
        this.raycaster.setFromCamera(this.pointer, this.camera);
        const intersections = this.raycaster.intersectObjects(pickables, false);

        for (const intersection of intersections) {
            if (scopeBoxActive && !this.scopeBoxContains(intersection.point)) {
                continue;
            }

            if (!this.batched) {
                const id = this.meshObjects.get(intersection.object);
                // The raycaster does not honor mesh visibility, so view-range hidden objects are
                // filtered here.
                return id === undefined || this.hiddenIds.has(id) || this.objects[id]?.isTerrain ? null : id;
            }

            const id = this.objectIdAt(intersection);
            if (id === null) {
                return null;
            }

            // Culled triangles are absent from the rebuilt index, but a stale BVH can still report
            // them between an index rebuild and the debounced BVH rebuild.
            return this.hiddenIds.has(id) || this.objects[id]?.isTerrain ? null : id;
        }

        return null;
    }

    updateHover(event) {
        // Without BVH acceleration, hover raycasts against large merged meshes are throttled.
        if (!this.bvh) {
            const now = performance.now();
            if (now - this.lastHoverTime < HOVER_THROTTLE_MS) {
                return;
            }
            this.lastHoverTime = now;
        }

        const id = this.pick();

        if (this.hoveredId !== null && this.hoveredId !== id) {
            this.applyHighlight(this.hoveredId);
        }

        this.hoveredId = id;

        if (id !== null) {
            this.applyHighlight(id, this.selectedIds.has(id) ? SELECTED_TINT : HOVER_TINT);
            this.renderer.domElement.style.cursor = 'pointer';
            this.hoverLabel.style.display = 'block';
            this.hoverLabel.textContent = this.objects[id].name || 'Object';
        } else {
            this.renderer.domElement.style.cursor = 'default';
            this.hoverLabel.style.display = 'none';
        }
    }

    // Applies (or clears, when tint is null) the highlight of a single object.
    // Batched payloads tint the object's contiguous vertex color ranges in place - every part of a
    // multi-part object; legacy payloads use the material emissive channel.
    applyHighlight(id, tint = null) {
        const object = this.objects[id];
        if (!object || (!object.mesh && !(object.parts?.length > 0))) {
            return;
        }

        if (tint === null && this.selectedIds.has(id)) {
            tint = SELECTED_TINT;
        }

        if (!this.batched) {
            const emissive = tint === SELECTED_TINT ? SELECTED_EMISSIVE : tint === HOVER_TINT ? HOVER_EMISSIVE : null;
            object.mesh.material.emissive = emissive ? emissive.clone() : new THREE.Color(0x000000);
            return;
        }

        for (const part of object.parts) {
            if (part.kind === 'lines') {
                this.tintLinePart(part, tint);
            } else if (part.kind === 'points') {
                this.tintPointPart(part, tint);
            } else {
                this.tintMeshPart(part, tint);
            }
        }
    }

    // Line part: re-derives the per-segment instance colours (start and end vertex) of the part's
    // segment range from the original bytes, tinted or as they are, and uploads that range only.
    tintLinePart(part, tint) {
        const batch = part.batch;
        const original = batch.originalColors;
        const colors = batch.colors;
        const end = part.segmentStart + part.segmentCount;
        for (let s = part.segmentStart; s < end; s++) {
            for (let k = 0; k < 2; k++) {
                const o = batch.segmentVertices[s * 2 + k] * 4;
                const c = (s * 2 + k) * 3;
                for (let j = 0; j < 3; j++) {
                    const value = tint === null ? original[o + j] : tintByte(original[o + j], tint.color[j], tint.strength);
                    colors[c + j] = SRGB_BYTE_TO_LINEAR[value];
                }
            }
        }
        batch.colorBuffer.addUpdateRange(part.segmentStart * 6, part.segmentCount * 6);
        batch.colorBuffer.needsUpdate = true;
    }

    // Point part: re-derives the linear vertex colours of the part's vertex range (alpha untouched).
    tintPointPart(part, tint) {
        const batch = part.batch;
        const original = batch.originalColors;
        const colors = batch.colors;
        const end = part.vertexStart + part.vertexCount;
        for (let v = part.vertexStart; v < end; v++) {
            for (let j = 0; j < 3; j++) {
                const value = tint === null ? original[v * 4 + j] : tintByte(original[v * 4 + j], tint.color[j], tint.strength);
                colors[v * 4 + j] = SRGB_BYTE_TO_LINEAR[value];
            }
        }
        batch.colorBuffer.addUpdateRange(part.vertexStart * 4, part.vertexCount * 4);
        batch.colorBuffer.needsUpdate = true;
    }

    // Mesh part: tints the COLOR_0 bytes of the part's vertex range in place.
    tintMeshPart(part, tint) {
        const mesh = part.batch.object;
        const colorAttribute = mesh.geometry.getAttribute('color');
        const original = this.originalColors.get(mesh);
        if (!colorAttribute || !original) {
            return;
        }

        const colors = colorAttribute.array;
        const start = part.vertexStart * 4;
        const count = part.vertexCount * 4;

        if (tint === null) {
            // Restore the exact original colors.
            colors.set(original.subarray(start, start + count), start);
        } else {
            const [tr, tg, tb] = tint.color;
            const strength = tint.strength;
            for (let i = start; i < start + count; i += 4) {
                colors[i] = original[i] + (tr - original[i]) * strength;
                colors[i + 1] = original[i + 1] + (tg - original[i + 1]) * strength;
                colors[i + 2] = original[i + 2] + (tb - original[i + 2]) * strength;
                // Alpha stays untouched.
            }
        }

        // Upload only the touched range to the GPU.
        colorAttribute.addUpdateRange(start, count);
        colorAttribute.needsUpdate = true;
    }

    select(ids) {
        for (const id of this.selectedIds) {
            this.selectedIds.delete(id);
            this.applyHighlight(id);
        }

        this.selectedIds = new Set(ids ?? []);

        for (const id of this.selectedIds) {
            this.applyHighlight(id, SELECTED_TINT);
        }

        // Broadcast the generic identifiers of the selected objects; consuming applications
        // decide how to present them (for example a domain-specific properties panel).
        const references = [...this.selectedIds].map((id) => this.objects[id]?.reference ?? '');
        this.container.dispatchEvent(new CustomEvent('gltf-selectionchanged', { detail: { references } }));
    }

    // ------------------------------------------------------------------------------------------
    // ViewCube: a Revit-style navigation gizmo in the bottom-right corner of the viewport.
    // The cube stays axis-aligned in its own miniature scene while the gizmo camera mirrors the
    // main camera orientation each frame, so the cube visually orbits with the scene and every
    // pick zone's outward direction is directly the world-space direction to align the camera to.
    // Rendered through its own small transparent renderer instead of a scissor pass on the main
    // canvas: the gizmo canvas captures its own pointer events, so a left press on the cube can
    // never start a marquee selection on the main canvas underneath.
    // ------------------------------------------------------------------------------------------
    initViewCube() {
        this.viewCubeAnimation = null;
        this.viewCubeHovered = null;
        this.viewCubePointerDown = null;

        this.viewCubeRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        this.viewCubeRenderer.setPixelRatio(window.devicePixelRatio);
        this.viewCubeRenderer.setSize(VIEW_CUBE_SIZE, VIEW_CUBE_SIZE);
        Object.assign(this.viewCubeRenderer.domElement.style, {
            position: 'absolute', right: `${VIEW_CUBE_MARGIN}px`, bottom: `${VIEW_CUBE_MARGIN}px`,
            zIndex: '6', cursor: 'default', touchAction: 'none'
        });
        this.container.appendChild(this.viewCubeRenderer.domElement);

        this.viewCubeScene = new THREE.Scene();
        this.viewCubeCamera = new THREE.PerspectiveCamera(45, 1, 0.1, 20);

        // Hemisphere + directional lighting gives the Lambert faces enough shading contrast to
        // read the cube's 3D orientation without washing out the labels.
        this.viewCubeScene.add(new THREE.HemisphereLight(0xffffff, 0xb9c0c8, 1.1));
        const light = new THREE.DirectionalLight(0xffffff, 0.5);
        light.position.set(2, 3, 4);
        this.viewCubeScene.add(light);

        // Labeled unit cube. BoxGeometry material order: +X, -X, +Y, -Y, +Z, -Z. DiGi scenes are
        // Z-up rotated to Y-up, so three.js +Y is the DiGi up axis: TOP/BOTTOM sit on +-Y.
        const labels = ['RIGHT', 'LEFT', 'TOP', 'BOTTOM', 'FRONT', 'BACK'];
        this.viewCubeScene.add(new THREE.Mesh(
            new THREE.BoxGeometry(1, 1, 1),
            labels.map((label) => new THREE.MeshLambertMaterial({ map: this.viewCubeFaceTexture(label) }))));

        this.viewCubeScene.add(new THREE.LineSegments(
            new THREE.EdgesGeometry(new THREE.BoxGeometry(1.002, 1.002, 1.002)),
            new THREE.LineBasicMaterial({ color: 0x7a8494, transparent: true, opacity: 0.85 })));

        this.viewCubeZones = this.createViewCubeZones();
        this.viewCubeRaycaster = new THREE.Raycaster();

        const dom = this.viewCubeRenderer.domElement;

        dom.addEventListener('pointermove', (event) => {
            const zone = this.pickViewCubeZone(event);
            this.setViewCubeHovered(zone);
            dom.style.cursor = zone ? 'pointer' : 'default';
        });

        dom.addEventListener('pointerleave', () => {
            this.setViewCubeHovered(null);
            dom.style.cursor = 'default';
        });

        dom.addEventListener('pointerdown', (event) => {
            if (event.button === 0) {
                this.viewCubePointerDown = { x: event.clientX, y: event.clientY };
            }
        });

        dom.addEventListener('click', (event) => {
            // Ignore clicks that ended a drag gesture on the gizmo.
            const down = this.viewCubePointerDown;
            this.viewCubePointerDown = null;
            if (down && Math.hypot(event.clientX - down.x, event.clientY - down.y) > 4) {
                return;
            }

            const zone = this.pickViewCubeZone(event);
            if (zone) {
                this.alignViewToDirection(zone.userData.viewCubeDirection);
            }
        });

        dom.addEventListener('contextmenu', (event) => event.preventDefault());

        // A user interaction with the main view takes over the camera immediately.
        this.controls.addEventListener('start', () => {
            this.viewCubeAnimation = null;
        });
    }

    // Flat light face plate with a centered label and a subtle inset border.
    viewCubeFaceTexture(label) {
        const canvas = document.createElement('canvas');
        canvas.width = 128;
        canvas.height = 128;

        const context = canvas.getContext('2d');
        context.fillStyle = '#f2f5f8';
        context.fillRect(0, 0, 128, 128);
        context.strokeStyle = '#c4cdd8';
        context.lineWidth = 2;
        context.strokeRect(1, 1, 126, 126);
        context.fillStyle = '#3d4653';
        context.font = '600 21px "Segoe UI", system-ui, sans-serif';
        context.textAlign = 'center';
        context.textBaseline = 'middle';
        context.fillText(label, 64, 64);

        const texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        return texture;
    }

    // 26 pick zones tile the cube surface like Revit: 6 face centers, 12 edge bands, 8 corner
    // cubelets. Each zone doubles as its own hover highlight (opacity 0 until hovered) and
    // carries the world direction the camera moves to when clicked. Zones straddle the surface
    // (half inside, half outside), so an edge/corner highlight wraps both adjacent faces while
    // the inner half stays hidden by the opaque cube.
    createViewCubeZones() {
        const zones = [];
        const faceSize = 0.7;                    // central face region of the unit cube
        const bandSize = (1 - faceSize) / 2;     // edge/corner band width

        for (let x = -1; x <= 1; x++) {
            for (let y = -1; y <= 1; y++) {
                for (let z = -1; z <= 1; z++) {
                    if (x === 0 && y === 0 && z === 0) {
                        continue;
                    }

                    const signs = [x, y, z];
                    const zone = new THREE.Mesh(
                        new THREE.BoxGeometry(
                            ...signs.map((sign) => (sign === 0 ? faceSize : bandSize * 2))),
                        new THREE.MeshBasicMaterial({
                            color: VIEW_CUBE_HIGHLIGHT, transparent: true, opacity: 0, depthWrite: false
                        }));
                    zone.position.set(x * 0.5, y * 0.5, z * 0.5);
                    zone.userData.viewCubeDirection = new THREE.Vector3(x, y, z).normalize();

                    this.viewCubeScene.add(zone);
                    zones.push(zone);
                }
            }
        }

        return zones;
    }

    pickViewCubeZone(event) {
        const rect = this.viewCubeRenderer.domElement.getBoundingClientRect();
        const pointer = new THREE.Vector2(
            ((event.clientX - rect.left) / rect.width) * 2 - 1,
            -((event.clientY - rect.top) / rect.height) * 2 + 1);

        this.viewCubeRaycaster.setFromCamera(pointer, this.viewCubeCamera);
        const intersections = this.viewCubeRaycaster.intersectObjects(this.viewCubeZones, false);
        return intersections.length > 0 ? intersections[0].object : null;
    }

    setViewCubeHovered(zone) {
        if (this.viewCubeHovered === zone) {
            return;
        }
        if (this.viewCubeHovered) {
            this.viewCubeHovered.material.opacity = 0;
        }
        this.viewCubeHovered = zone;
        if (zone) {
            zone.material.opacity = VIEW_CUBE_HOVER_OPACITY;
        }
    }

    // Smoothly rotates the camera around the current orbit target until the view axis matches
    // the given world direction (camera placed on the +direction side, looking back at the
    // target). Distance and target are preserved; the sweep is a quaternion slerp so the camera
    // travels the great-circle arc instead of cutting through the scene.
    alignViewToDirection(direction) {
        const offset = this.camera.position.clone().sub(this.controls.target);
        const distance = Math.max(offset.length(), 1e-6);
        const from = offset.lengthSq() > 1e-12 ? offset.normalize() : new THREE.Vector3(0, 0, 1);
        const to = direction.clone().normalize();

        // A perfect top/bottom view is parallel to the camera up axis, which degenerates the
        // OrbitControls azimuth. Nudge toward the current horizontal heading (visually still a
        // perfect plan view), so the arrival keeps the heading and the view stays orbitable.
        if (Math.abs(to.y) > 0.9999) {
            const horizontal = new THREE.Vector3(from.x, 0, from.z);
            const hint = horizontal.lengthSq() > 1e-8 ? horizontal.normalize() : new THREE.Vector3(0, 0, 1);
            to.addScaledVector(hint, 0.001).normalize();
        }

        this.viewCubeAnimation = {
            from,
            distance,
            rotation: new THREE.Quaternion().setFromUnitVectors(from, to),
            start: performance.now()
        };
    }

    // Advances a pending click-to-align tween by moving the main camera along the great-circle
    // arc. Runs before controls.update() so OrbitControls sees the tweened position as the
    // authoritative camera state for the frame.
    updateViewCubeAnimation() {
        const animation = this.viewCubeAnimation;
        if (!animation) {
            return;
        }

        const t = Math.min(1, (performance.now() - animation.start) / VIEW_CUBE_ALIGN_MS);
        const eased = t * t * (3 - 2 * t); // smoothstep ease-in-out
        const rotation = new THREE.Quaternion().slerpQuaternions(new THREE.Quaternion(), animation.rotation, eased);
        const direction = animation.from.clone().applyQuaternion(rotation);
        this.camera.position.copy(this.controls.target).addScaledVector(direction, animation.distance);

        if (t >= 1) {
            this.viewCubeAnimation = null;
        }
    }

    // Mirrors the final main camera orientation of the frame onto the gizmo camera (the cube
    // itself stays axis aligned) and renders the gizmo scene. Runs after the main render so the
    // gizmo never lags the damped camera by a frame.
    updateViewCube() {
        const direction = this.camera.position.clone().sub(this.controls.target);
        if (direction.lengthSq() < 1e-12) {
            direction.set(0, 0, 1);
        }
        this.viewCubeCamera.position.copy(direction.normalize().multiplyScalar(2.4));
        this.viewCubeCamera.up.copy(this.camera.up);
        this.viewCubeCamera.lookAt(0, 0, 0);

        this.viewCubeRenderer.render(this.viewCubeScene, this.viewCubeCamera);
    }

    // ------------------------------------------------------------------------------------------
    // Scope box: a Revit-style clipping cuboid. Six world-space clipping planes (shared Plane
    // instances mutated in place, so every clipped material follows drags for free) restrict
    // rendering to the box interior; geometry crossing the boundary is cut open, exactly like a
    // plain clipped view. The visuals live in scopeBoxGroup: the cyan wireframe, the push/pull
    // and rotate handle sprites and the invisible raycast proxies (box transform, hidden by
    // "Scope Box visible" while the clipping stays active).
    // Interactions: press-drag an edge moves the box on a camera-facing plane, a click on an
    // edge toggles the gizmos, dragging a face arrow pushes/pulls that face along its normal
    // (opposite face fixed) and the rotate handle spins the box about the vertical axis.
    // ------------------------------------------------------------------------------------------
    initScopeBox() {
        this.scopeBoxRaycaster = new THREE.Raycaster();

        const dom = this.renderer.domElement;

        dom.addEventListener('pointerdown', (event) => {
            if (event.button !== 0 || !this.scopeBoxInteractive()) {
                return;
            }
            const hit = this.pickScopeBoxPart(event);
            if (!hit) {
                // Clicking empty space or model geometry hides the gizmos; the event continues
                // to the picking handlers so object selection keeps working.
                this.setScopeBoxSelected(false);
                return;
            }
            event.stopImmediatePropagation();
            this.startScopeBoxDrag(hit, event);
        });

        dom.addEventListener('pointermove', (event) => {
            if (this.scopeBoxDrag) {
                event.stopImmediatePropagation();
                this.updateScopeBoxDrag(event);
                return;
            }
            // Hover feedback only while no marquee is active (the marquee owns the pointer).
            if (!this.scopeBoxInteractive() || this.marqueeStart) {
                return;
            }
            const hit = this.pickScopeBoxPart(event);
            if (hit) {
                event.stopImmediatePropagation();
                dom.style.cursor = hit.part.type === 'edge' ? 'move' : 'pointer';
                this.hoverLabel.style.display = 'none';
            }
        });

        dom.addEventListener('pointerup', (event) => {
            if (event.button !== 0 || !this.scopeBoxDrag) {
                return;
            }
            event.stopImmediatePropagation();
            this.endScopeBoxDrag(event);
        });
    }

    scopeBoxInteractive() {
        return this.environmentState.scopeBoxEnabled && this.scopeBoxState !== null
            && this.scopeBoxGroup !== null && this.scopeBoxGroup.visible;
    }

    // In local scene coordinates, world elevations Z are preserved relative to ReferencePoint.Z,
    // so y = 0 corresponds directly to the scene datum.
    scopeBoxElevation() {
        return 0;
    }

    setScopeBoxEnabled(enabled) {
        const value = !!enabled;
        this.environmentState.scopeBoxEnabled = value;

        if (value && !this.root) {
            // The GLB has not been parsed yet; the default box needs the scene bounds, so the
            // activation completes in loadGlb.
            this.scopeBoxPending = true;
            this.dispatchScopeBoxChanged();
            return;
        }
        this.scopeBoxPending = false;

        if (value) {
            if (!this.scopeBoxState) {
                this.initializeScopeBoxDefaults();
            }
            this.ensureScopeBoxGroup();
            this.updateScopeBoxVisuals();
        } else {
            this.setScopeBoxSelected(false);
            this.scopeBoxDrag = null;
        }

        if (this.scopeBoxGroup) {
            this.scopeBoxGroup.visible = value && this.environmentState.scopeBoxVisible;
        }
        this.applyScopeBoxClipping();
        this.dispatchScopeBoxChanged();
    }

    // Hides only the box visuals (wireframe, handles); the clipping planes stay active.
    setScopeBoxVisible(visible) {
        this.environmentState.scopeBoxVisible = !!visible;
        if (this.scopeBoxGroup) {
            this.scopeBoxGroup.visible = this.environmentState.scopeBoxEnabled && this.environmentState.scopeBoxVisible;
            if (!this.scopeBoxGroup.visible) {
                this.setScopeBoxSelected(false);
            }
        }
        this.dispatchScopeBoxChanged();
    }

    // Reports the box in DiGi Z-up coordinates: three.js world (x, y, z) -> DiGi
    // (x, -z, y); the rotation about the vertical axis carries over sign-identically.
    getScopeBoxState() {
        const { scopeBoxEnabled, scopeBoxVisible } = this.environmentState;
        if (!this.scopeBoxState) {
            return { enabled: scopeBoxEnabled, visible: scopeBoxVisible, center: null, size: null, rotation: 0 };
        }

        const { center, halfExtents, quaternion } = this.scopeBoxState;
        return {
            enabled: scopeBoxEnabled,
            visible: scopeBoxVisible,
            center: { X: center.x, Y: -center.z, Z: center.y },
            size: { X: halfExtents.x * 2, Y: halfExtents.z * 2, Z: halfExtents.y * 2 },
            rotation: THREE.MathUtils.radToDeg(2 * Math.atan2(quaternion.y, quaternion.w))
        };
    }

    dispatchScopeBoxChanged() {
        this.container.dispatchEvent(new CustomEvent('gltf-scopeboxchanged', { detail: this.getScopeBoxState() }));
    }

    // "halfX;halfY;zMin;zMax" or "halfX;halfY" in DiGi coordinates from data-scope-box-size, or
    // null when the attribute is missing or malformed (the bounds-fit default applies then).
    // The two-part form leaves zMin/zMax null: the Z range is fitted to the loaded buildings.
    parseScopeBoxPreset(text) {
        const parts = (text ?? '').split(';').map(Number);
        if ((parts.length !== 2 && parts.length !== 4) || parts.some((part) => !isFinite(part)) || parts[0] <= 0 || parts[1] <= 0) {
            return null;
        }
        if (parts.length === 2) {
            return { halfX: parts[0], halfY: parts[1], zMin: null, zMax: null };
        }
        if (parts[3] <= parts[2]) {
            return null;
        }
        return { halfX: parts[0], halfY: parts[1], zMin: parts[2], zMax: parts[3] };
    }

    // World-space bounds of every non-terrain object (the terrain would stretch the box far past
    // the buildings), or null when the scene holds nothing but terrain.
    buildingBounds() {
        const box = new THREE.Box3();
        for (const object of this.objects) {
            if (!object.isTerrain) {
                this.expandByObjectBounds(box, object);
            }
        }
        return box.isEmpty() ? null : box;
    }

    // First-activation default: the per-view preset centered on the scene (DiGi X half extent ->
    // three x, DiGi Y -> three z, DiGi Z range -> three y above the local datum), with the Z
    // range fitted to the buildings' elevation when the preset omits it; or a bounds fit of the
    // loaded buildings (terrain excluded) with a small margin.
    initializeScopeBoxDefaults() {
        const preset = this.parseScopeBoxPreset(this.container.dataset.scopeBoxSize);
        const buildingBox = this.buildingBounds();
        if (preset) {
            let zMin = preset.zMin;
            let zMax = preset.zMax;
            if (zMin === null) {
                const box = buildingBox ?? new THREE.Box3().setFromObject(this.root);
                if (box.isEmpty()) {
                    box.setFromCenterAndSize(this.center, new THREE.Vector3(this.radius, this.radius, this.radius));
                }
                zMin = box.min.y - SCOPE_BOX_Z_MARGIN_BOTTOM;
                zMax = box.max.y + SCOPE_BOX_Z_MARGIN_TOP;
            }
            const halfHeight = (zMax - zMin) / 2;
            this.scopeBoxState = {
                center: new THREE.Vector3(this.center.x, zMin + halfHeight, this.center.z),
                halfExtents: new THREE.Vector3(preset.halfX, halfHeight, preset.halfY),
                quaternion: new THREE.Quaternion()
            };
            return;
        }

        const box = buildingBox ?? new THREE.Box3().setFromObject(this.root);
        if (box.isEmpty()) {
            box.setFromCenterAndSize(this.center, new THREE.Vector3(this.radius, this.radius, this.radius));
        }
        box.expandByScalar(Math.max(1, this.radius * 0.02));
        this.scopeBoxState = {
            center: box.getCenter(new THREE.Vector3()),
            halfExtents: box.getSize(new THREE.Vector3()).multiplyScalar(0.5),
            quaternion: new THREE.Quaternion()
        };
    }

    // Cyan handle glyphs drawn on canvas (same idiom as the ViewCube face textures): a paired
    // double arrow for the face push/pull handles (sprite rotation aligns it with the projected
    // face normal) and a circular arrow for the rotate handle.
    scopeBoxGlyphTexture(kind) {
        const canvas = document.createElement('canvas');
        canvas.width = 96;
        canvas.height = 96;

        const context = canvas.getContext('2d');
        context.fillStyle = '#00e0e0';
        context.strokeStyle = '#00e0e0';

        if (kind === 'arrow') {
            context.beginPath();
            context.moveTo(56, 32);
            context.lineTo(56, 64);
            context.lineTo(88, 48);
            context.closePath();
            context.fill();
            context.beginPath();
            context.moveTo(40, 32);
            context.lineTo(40, 64);
            context.lineTo(8, 48);
            context.closePath();
            context.fill();
        } else {
            context.lineWidth = 9;
            context.beginPath();
            context.arc(48, 48, 28, -Math.PI * 0.85, Math.PI * 0.55);
            context.stroke();
            const tipAngle = Math.PI * 0.55;
            const tipX = 48 + 28 * Math.cos(tipAngle);
            const tipY = 48 + 28 * Math.sin(tipAngle);
            context.beginPath();
            context.moveTo(tipX + 14, tipY + 2);
            context.lineTo(tipX - 8, tipY + 12);
            context.lineTo(tipX - 2, tipY - 12);
            context.closePath();
            context.fill();
        }

        const texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        return texture;
    }

    // Lazily builds the two scope box groups on the first activation.
    ensureScopeBoxGroup() {
        if (this.scopeBoxGroup) {
            return;
        }

        this.scopeBoxGroup = new THREE.Group();
        this.scopeBoxGroup.visible = false;

        const edgesGeometry = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1));
        this.scopeBoxWireframe = new THREE.LineSegments(edgesGeometry,
            new THREE.LineBasicMaterial({ color: SCOPE_BOX_COLOR }));
        this.scopeBoxWireframe.raycast = () => { };
        this.scopeBoxGroup.add(this.scopeBoxWireframe);

        // Faint depth-ignoring silhouette so the box outline reads through geometry.
        this.scopeBoxSilhouette = new THREE.LineSegments(edgesGeometry,
            new THREE.LineBasicMaterial({ color: SCOPE_BOX_COLOR, transparent: true, opacity: 0.25, depthTest: false }));
        this.scopeBoxSilhouette.raycast = () => { };
        this.scopeBoxSilhouette.renderOrder = 20;
        this.scopeBoxGroup.add(this.scopeBoxSilhouette);

        const arrowTexture = this.scopeBoxGlyphTexture('arrow');
        for (let i = 0; i < SCOPE_BOX_FACES.length; i++) {
            const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: arrowTexture, depthTest: false, transparent: true }));
            sprite.renderOrder = 21;
            sprite.visible = false;
            this.scopeBoxGroup.add(sprite);
            this.scopeBoxHandles.push(sprite);
        }

        this.scopeBoxRotateHandle = new THREE.Sprite(
            new THREE.SpriteMaterial({ map: this.scopeBoxGlyphTexture('rotate'), depthTest: false, transparent: true }));
        this.scopeBoxRotateHandle.renderOrder = 21;
        this.scopeBoxRotateHandle.visible = false;
        this.scopeBoxGroup.add(this.scopeBoxRotateHandle);

        // Invisible raycast targets; Mesh.raycast ignores material visibility, so the proxies
        // pick without ever rendering. Edges are always interactive (move/select); the face and
        // rotate spheres only react while the gizmos are revealed.
        const proxyMaterial = new THREE.MeshBasicMaterial({ visible: false });
        for (let axis = 0; axis < 3; axis++) {
            for (const signB of [-1, 1]) {
                for (const signC of [-1, 1]) {
                    const proxy = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), proxyMaterial);
                    proxy.userData.scopeBoxPart = { type: 'edge', axis, signB, signC };
                    this.scopeBoxGroup.add(proxy);
                    this.scopeBoxProxies.push(proxy);
                }
            }
        }
        for (let i = 0; i < SCOPE_BOX_FACES.length; i++) {
            const proxy = new THREE.Mesh(new THREE.SphereGeometry(0.75, 8, 8), proxyMaterial);
            proxy.userData.scopeBoxPart = { type: 'face', face: i };
            this.scopeBoxGroup.add(proxy);
            this.scopeBoxProxies.push(proxy);
        }
        const rotateProxy = new THREE.Mesh(new THREE.SphereGeometry(0.75, 8, 8), proxyMaterial);
        rotateProxy.userData.scopeBoxPart = { type: 'rotate' };
        this.scopeBoxGroup.add(rotateProxy);
        this.scopeBoxProxies.push(rotateProxy);

        this.scene.add(this.scopeBoxGroup);
    }

    // Local position of the rotate handle: floating just outside the +X top edge of the box, so
    // it rotates with the box and stays reachable from above.
    scopeBoxRotateHandlePosition() {
        const halfExtents = this.scopeBoxState.halfExtents;
        return new THREE.Vector3(halfExtents.x * 1.15, halfExtents.y, 0);
    }

    // Re-derives every visual from the box state: group transform, wireframe scale, handle and
    // proxy placements, then the clipping planes.
    updateScopeBoxVisuals() {
        if (!this.scopeBoxGroup || !this.scopeBoxState) {
            return;
        }

        const { center, halfExtents, quaternion } = this.scopeBoxState;
        const extents = [halfExtents.x, halfExtents.y, halfExtents.z];

        this.scopeBoxGroup.position.copy(center);
        this.scopeBoxGroup.quaternion.copy(quaternion);

        this.scopeBoxWireframe.scale.set(extents[0] * 2, extents[1] * 2, extents[2] * 2);
        this.scopeBoxSilhouette.scale.copy(this.scopeBoxWireframe.scale);

        const thickness = Math.max(0.05, 2 * halfExtents.length() * SCOPE_BOX_EDGE_PICK_RATIO);
        for (const proxy of this.scopeBoxProxies) {
            const part = proxy.userData.scopeBoxPart;
            if (part.type === 'edge') {
                const axisB = (part.axis + 1) % 3;
                const axisC = (part.axis + 2) % 3;
                const position = [0, 0, 0];
                position[axisB] = part.signB * extents[axisB];
                position[axisC] = part.signC * extents[axisC];
                proxy.position.set(...position);
                const scale = [0, 0, 0];
                scale[part.axis] = extents[part.axis] * 2 + thickness;
                scale[axisB] = thickness;
                scale[axisC] = thickness;
                proxy.scale.set(...scale);
            } else if (part.type === 'face') {
                const [axis, sign] = SCOPE_BOX_FACES[part.face];
                const position = [0, 0, 0];
                position[axis] = sign * extents[axis];
                proxy.position.set(...position);
            } else {
                proxy.position.copy(this.scopeBoxRotateHandlePosition());
            }
        }

        for (let i = 0; i < this.scopeBoxHandles.length; i++) {
            const [axis, sign] = SCOPE_BOX_FACES[i];
            const position = [0, 0, 0];
            position[axis] = sign * extents[axis];
            this.scopeBoxHandles[i].position.set(...position);
        }
        this.scopeBoxRotateHandle.position.copy(this.scopeBoxRotateHandlePosition());

        this.updateScopeBoxPlanes();
    }

    // Recomputes the six world-space clipping planes from the box state, mutating the shared
    // Plane instances in place. three.js keeps fragments on the positive side of every plane,
    // so the normals point inward.
    updateScopeBoxPlanes() {
        const { center, halfExtents, quaternion } = this.scopeBoxState;
        const extents = [halfExtents.x, halfExtents.y, halfExtents.z];

        for (let i = 0; i < SCOPE_BOX_FACES.length; i++) {
            const [axis, sign] = SCOPE_BOX_FACES[i];
            const outward = new THREE.Vector3().setComponent(axis, sign).applyQuaternion(quaternion);
            const faceCenter = center.clone().addScaledVector(outward, extents[axis]);
            this.scopeBoxPlanes[i].setFromNormalAndCoplanarPoint(outward.negate(), faceCenter);
        }

        // Casters are clipped by the same planes (clipShadows), so the shade follows the box.
        this.requestShadowUpdate();
    }

    forEachModelMaterial(callback) {
        this.root?.traverse((object) => {
            const material = object.material;
            if (!material) {
                return;
            }
            for (const item of Array.isArray(material) ? material : [material]) {
                callback(item);
            }
        });
    }

    // Assigns (or clears) the shared clipping planes on every model material - batched meshes,
    // legacy cloned materials and the edge overlay lines (mesh children) alike - and on the
    // context objects (surroundings), which sit outside this.root but are clipped like the
    // buildings of the scene. Ground, grid, ViewCube and the scope box visuals are never clipped.
    applyScopeBoxClipping() {
        if (!this.root) {
            return;
        }

        const planes = this.environmentState.scopeBoxEnabled && this.scopeBoxState !== null ? this.scopeBoxPlanes : null;
        const apply = (material) => {
            if (material.clippingPlanes === planes) {
                return;
            }
            material.clippingPlanes = planes;
            material.clipShadows = planes !== null;
            // The clipping plane count is part of the shader program key.
            material.needsUpdate = true;
        };
        this.forEachModelMaterial(apply);
        for (const group of this.contextGroups.values()) {
            group.traverse((node) => {
                if (node.isMesh) {
                    apply(node.material);
                }
            });
        }
        this.requestShadowUpdate();
    }

    // Box containment with a small tolerance, in box-local coordinates.
    scopeBoxContains(worldPoint) {
        const { center, halfExtents, quaternion } = this.scopeBoxState;
        const local = worldPoint.clone().sub(center).applyQuaternion(quaternion.clone().invert());
        const epsilon = 1e-4;
        return Math.abs(local.x) <= halfExtents.x + epsilon
            && Math.abs(local.y) <= halfExtents.y + epsilon
            && Math.abs(local.z) <= halfExtents.z + epsilon;
    }

    setScopeBoxSelected(selected) {
        this.scopeBoxSelected = !!selected;
        for (const handle of this.scopeBoxHandles) {
            handle.visible = this.scopeBoxSelected;
        }
        if (this.scopeBoxRotateHandle) {
            this.scopeBoxRotateHandle.visible = this.scopeBoxSelected;
        }
    }

    // Raycasts the invisible proxies. Face/rotate parts only react while the gizmos are
    // revealed; edges are always interactive.
    pickScopeBoxPart(event) {
        this.updatePointer(event);
        this.scopeBoxRaycaster.setFromCamera(this.pointer, this.camera);
        const intersections = this.scopeBoxRaycaster.intersectObjects(this.scopeBoxProxies, false);
        for (const intersection of intersections) {
            const part = intersection.object.userData.scopeBoxPart;
            if (part.type === 'edge' || this.scopeBoxSelected) {
                return { part, point: intersection.point.clone() };
            }
        }
        return null;
    }

    // Intersection of the pointer ray with a plane, or null when parallel.
    scopeBoxRayPlanePoint(event, plane) {
        this.updatePointer(event);
        this.scopeBoxRaycaster.setFromCamera(this.pointer, this.camera);
        const point = new THREE.Vector3();
        return this.scopeBoxRaycaster.ray.intersectPlane(plane, point) ? point : null;
    }

    // Parameter t of the point on the line origin + direction * t closest to the pointer ray
    // (closest-point-between-lines with both directions normalized), or null when parallel.
    scopeBoxAxisParameter(event, origin, direction) {
        this.updatePointer(event);
        this.scopeBoxRaycaster.setFromCamera(this.pointer, this.camera);
        const ray = this.scopeBoxRaycaster.ray;

        const w = origin.clone().sub(ray.origin);
        const b = direction.dot(ray.direction);
        const d = direction.dot(w);
        const e = ray.direction.dot(w);
        const denominator = 1 - b * b;
        return Math.abs(denominator) < 1e-8 ? null : (b * e - d) / denominator;
    }

    startScopeBoxDrag(hit, event) {
        const dom = this.renderer.domElement;
        try {
            dom.setPointerCapture(event.pointerId);
        } catch {
            // Ignored: pointer capture is an enhancement, not a requirement.
        }
        this.controls.enabled = false;

        const { center, halfExtents, quaternion } = this.scopeBoxState;
        const drag = {
            part: hit.part,
            start: this.containerPosition(event),
            moved: false,
            grabPoint: hit.point,
            startCenter: center.clone(),
            startHalfExtents: halfExtents.clone(),
            startQuaternion: quaternion.clone()
        };

        if (hit.part.type === 'edge') {
            // Translation: the box follows the pointer on a camera-facing plane through the
            // grab point, giving full 3D movement that tracks the cursor.
            const normal = this.camera.getWorldDirection(new THREE.Vector3());
            drag.plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, hit.point);
        } else if (hit.part.type === 'face') {
            const [axis, sign] = SCOPE_BOX_FACES[hit.part.face];
            drag.axis = axis;
            drag.outward = new THREE.Vector3().setComponent(axis, sign).applyQuaternion(quaternion);
            drag.origin = hit.point.clone();
            drag.startT = this.scopeBoxAxisParameter(event, drag.origin, drag.outward) ?? 0;
        } else {
            // Rotation on the horizontal plane through the box center.
            drag.plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -center.y);
            const point = this.scopeBoxRayPlanePoint(event, drag.plane) ?? hit.point;
            drag.startAngle = Math.atan2(point.z - center.z, point.x - center.x);
        }

        this.scopeBoxDrag = drag;
    }

    updateScopeBoxDrag(event) {
        const drag = this.scopeBoxDrag;
        const state = this.scopeBoxState;

        const position = this.containerPosition(event);
        if (Math.hypot(position.x - drag.start.x, position.y - drag.start.y) > MARQUEE_THRESHOLD) {
            drag.moved = true;
        }

        if (drag.part.type === 'edge') {
            const point = this.scopeBoxRayPlanePoint(event, drag.plane);
            if (point) {
                state.center.copy(drag.startCenter).add(point.sub(drag.grabPoint));
            }
        } else if (drag.part.type === 'face') {
            const t = this.scopeBoxAxisParameter(event, drag.origin, drag.outward);
            if (t !== null) {
                const startHalf = drag.startHalfExtents.getComponent(drag.axis);
                const half = Math.max(SCOPE_BOX_MIN_SIZE / 2, startHalf + (t - drag.startT) / 2);
                state.halfExtents.setComponent(drag.axis, half);
                // The opposite face stays fixed: the center follows the dragged face by half
                // the growth.
                state.center.copy(drag.startCenter).addScaledVector(drag.outward, half - startHalf);
            }
        } else {
            const point = this.scopeBoxRayPlanePoint(event, drag.plane);
            if (point) {
                // atan2(z, x) angles shrink under a positive Y rotation, hence startAngle - angle.
                const angle = Math.atan2(point.z - drag.startCenter.z, point.x - drag.startCenter.x);
                const rotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), drag.startAngle - angle);
                state.quaternion.copy(rotation.multiply(drag.startQuaternion));
            }
        }

        this.updateScopeBoxVisuals();
    }

    endScopeBoxDrag(event) {
        const dom = this.renderer.domElement;
        try {
            dom.releasePointerCapture(event.pointerId);
        } catch {
            // Ignored: the pointer may not have been captured.
        }
        this.controls.enabled = true;

        const drag = this.scopeBoxDrag;
        this.scopeBoxDrag = null;

        // A press without movement on an edge is a click: toggle the face/rotate gizmos.
        if (!drag.moved && drag.part.type === 'edge') {
            this.setScopeBoxSelected(!this.scopeBoxSelected);
        }

        this.dispatchScopeBoxChanged();
    }

    // Per-frame upkeep: constant screen-size handles (and matching pick spheres) plus the
    // screen-space orientation of the face push/pull arrows.
    updateScopeBoxFrame() {
        if (!this.scopeBoxInteractive()) {
            return;
        }

        const fovScale = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * SCOPE_BOX_HANDLE_SIZE * 2;
        const worldPosition = new THREE.Vector3();

        for (const sprite of [...this.scopeBoxHandles, this.scopeBoxRotateHandle]) {
            sprite.getWorldPosition(worldPosition);
            const size = worldPosition.distanceTo(this.camera.position) * fovScale;
            sprite.scale.set(size, size, 1);
        }

        for (const proxy of this.scopeBoxProxies) {
            const type = proxy.userData.scopeBoxPart.type;
            if (type === 'face' || type === 'rotate') {
                proxy.getWorldPosition(worldPosition);
                const size = worldPosition.distanceTo(this.camera.position) * fovScale;
                proxy.scale.set(size, size, size);
            }
        }

        if (!this.scopeBoxSelected) {
            return;
        }

        const { quaternion } = this.scopeBoxState;
        for (let i = 0; i < this.scopeBoxHandles.length; i++) {
            const sprite = this.scopeBoxHandles[i];
            const [axis, sign] = SCOPE_BOX_FACES[i];
            const outward = new THREE.Vector3().setComponent(axis, sign).applyQuaternion(quaternion);

            sprite.getWorldPosition(worldPosition);
            const projectedBase = worldPosition.clone().project(this.camera);
            const projectedTip = worldPosition.clone().add(outward).project(this.camera);
            const dx = (projectedTip.x - projectedBase.x) * this.aspect();
            const dy = projectedTip.y - projectedBase.y;
            if (dx * dx + dy * dy > 1e-12) {
                sprite.material.rotation = Math.atan2(dy, dx);
            }
        }
    }

    // ------------------------------------------------------------------------------------------
    // Settings panel with the environment controls (gizmo/ground/shade visibility, fog, view range).
    // When the host page provides an element with id 'gltf-settings' (typically inside its own
    // left side panel card), the controls mount there and inherit the host theme. Without one,
    // the engine creates its own collapsible panel docked to the left edge of the viewport with
    // inline styling like the other overlays, so every consuming application gets the settings
    // by default without stylesheet support; hosts may reposition it through `this.settingsPanel`.
    // ------------------------------------------------------------------------------------------
    initSettingsPanel() {
        const hostElement = document.getElementById('gltf-settings');
        const floating = !hostElement;
        // dispose() empties a host element but removes a floating panel.
        this.settingsHosted = !floating;
        let content;

        if (floating) {
            this.settingsPanel = document.createElement('div');
            Object.assign(this.settingsPanel.style, {
                // Offset below the top-left corner so host-owned buttons (panel toggles) stay reachable.
                position: 'absolute', left: '12px', top: '54px', zIndex: '6', width: '200px',
                borderRadius: '6px', background: 'rgba(20, 24, 32, 0.92)',
                border: '1px solid rgba(255, 255, 255, 0.08)', boxShadow: '0 4px 16px rgba(0, 0, 0, 0.45)',
                color: '#e6e9ef', fontSize: '0.8rem', userSelect: 'none'
            });
            this.container.appendChild(this.settingsPanel);

            const header = document.createElement('div');
            Object.assign(header.style, {
                display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                padding: '8px 12px', fontWeight: '600', cursor: 'pointer',
                borderBottom: '1px solid rgba(255, 255, 255, 0.08)'
            });
            const title = document.createElement('span');
            title.textContent = 'Settings';
            const chevron = document.createElement('span');
            chevron.textContent = '▾';
            chevron.style.opacity = '0.7';
            header.appendChild(title);
            header.appendChild(chevron);
            this.settingsPanel.appendChild(header);

            content = document.createElement('div');
            Object.assign(content.style, {
                display: 'flex', flexDirection: 'column', gap: '10px', padding: '10px 12px'
            });
            this.settingsPanel.appendChild(content);

            header.addEventListener('click', () => {
                const collapsed = content.style.display === 'none';
                content.style.display = collapsed ? 'flex' : 'none';
                chevron.textContent = collapsed ? '▾' : '▸';
                header.style.borderBottom = collapsed ? '1px solid rgba(255, 255, 255, 0.08)' : 'none';
            });
        } else {
            this.settingsPanel = hostElement;
            content = hostElement;
            Object.assign(content.style, { display: 'flex', flexDirection: 'column', gap: '10px' });
        }

        const checkboxRow = (label, checked, onChange) => {
            const row = document.createElement('label');
            Object.assign(row.style, { display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' });
            const input = document.createElement('input');
            input.type = 'checkbox';
            input.checked = checked;
            input.style.accentColor = '#4d90fe';
            input.addEventListener('change', () => onChange(input.checked));
            row.appendChild(input);
            row.appendChild(document.createTextNode(label));
            content.appendChild(row);
            return input;
        };

        const sliderLabel = (label) => {
            const wrapper = document.createElement('label');
            // Generic class hook so a themed host styles the rows like its own slider labels.
            wrapper.className = 'gltf-slider-label';
            Object.assign(wrapper.style, { display: 'flex', flexDirection: 'column', gap: '4px' });
            const caption = document.createElement('span');
            caption.textContent = label;
            wrapper.appendChild(caption);
            content.appendChild(wrapper);
            return wrapper;
        };

        const terrainLocked = this.container.dataset.terrainLocked === 'true';
        checkboxRow('Show gizmo', this.environmentState.gizmoVisible, (checked) => this.setGizmoVisible(checked));
        const terrainCheckbox = this.settingsOffered.terrain
            ? checkboxRow('Show terrain', this.environmentState.terrainVisible, (checked) => this.setTerrainVisible(checked))
            : null;
        if (terrainLocked && terrainCheckbox) {
            terrainCheckbox.disabled = true;
            terrainCheckbox.parentElement.style.opacity = '0.6';
            terrainCheckbox.parentElement.style.cursor = 'not-allowed';
            terrainCheckbox.parentElement.title = 'Terrain is locked for this view';
        }
        checkboxRow('Show terminal', this.environmentState.terminalVisible, (checked) => {
            this.environmentState.terminalVisible = checked;
            this.statusTerminal?.setVisible(checked);
        });
        // Kept so setShadowsVisible and setUnlitColors keep the row in step with the state.
        this.shadowsInput = checkboxRow('Show shade', this.environmentState.shadowsVisible, (checked) => this.setShadowsVisible(checked));

        // Scope box rows: the visibility toggle only applies while the box is enabled, so it is
        // disabled and grayed whenever the primary checkbox is unchecked.
        let scopeBoxVisibleInput = null;
        const syncScopeBoxVisibleRow = () => {
            const enabled = this.environmentState.scopeBoxEnabled;
            scopeBoxVisibleInput.disabled = !enabled;
            scopeBoxVisibleInput.parentElement.style.opacity = enabled ? '1' : '0.45';
            scopeBoxVisibleInput.parentElement.style.cursor = enabled ? 'pointer' : 'default';
        };
        checkboxRow('Scope Box', this.environmentState.scopeBoxEnabled, (checked) => {
            this.setScopeBoxEnabled(checked);
            syncScopeBoxVisibleRow();
        });
        scopeBoxVisibleInput = checkboxRow('Scope Box visible', this.environmentState.scopeBoxVisible,
            (checked) => this.setScopeBoxVisible(checked));
        syncScopeBoxVisibleRow();

        // Surrounding elements: offered only when the host page provides the payload URL. The payload
        // is fetched on the first check, never at start-up, so the main scene's load is unchanged.
        const surroundingsUrl = this.container.dataset.surroundingsGlbUrl;
        if (surroundingsUrl) {
            let surroundingsLoading = false;
            let surroundingsInput = null;
            let opacityInput = null;
            const syncSurroundingsOpacityRow = () => {
                const enabled = this.contextVisible('surroundings');
                opacityInput.disabled = !enabled;
                opacityInput.parentElement.style.opacity = enabled ? '1' : '0.45';
            };
            surroundingsInput = checkboxRow('Show surrounding elements', this.contextVisible('surroundings'), async (checked) => {
                if (!checked) {
                    this.setContextVisible('surroundings', false);
                    syncSurroundingsOpacityRow();
                    return;
                }
                if (surroundingsLoading) {
                    return;
                }
                surroundingsLoading = true;
                surroundingsInput.disabled = true;
                try {
                    if (!this.contextGroups.has('surroundings')) {
                        reportStatus('Loading surrounding elements...');
                        await this.loadContextGlb(surroundingsUrl, 'surroundings');
                        reportStatus('Surrounding elements loaded.');
                    }
                    this.setContextVisible('surroundings', true);
                } catch (error) {
                    reportStatus(`Surrounding elements could not be loaded: ${error?.message ?? error}`);
                    this.setContextVisible('surroundings', false);
                    surroundingsInput.checked = false;
                } finally {
                    surroundingsLoading = false;
                    surroundingsInput.disabled = false;
                    syncSurroundingsOpacityRow();
                }
            });

            const opacityWrapper = sliderLabel('Transparency');
            opacityInput = document.createElement('input');
            opacityInput.type = 'range';
            opacityInput.min = '0';
            opacityInput.max = '1';
            opacityInput.step = '0.05';
            opacityInput.value = String(this.contextOpacity('surroundings'));
            opacityInput.style.width = '100%';
            opacityInput.addEventListener('input', () => this.setContextOpacity('surroundings', parseFloat(opacityInput.value)));
            opacityWrapper.appendChild(opacityInput);
            syncSurroundingsOpacityRow();
        }

        if (this.settingsOffered.fog) {
            this.addFogSetting(sliderLabel);
        }

        if (this.settingsOffered.viewRange) {
            this.addViewRangeSetting(sliderLabel, floating);
        }
    }

    // The "Fog" slider of the Settings panel.
    addFogSetting(sliderLabel) {
        const fogWrapper = sliderLabel('Fog');
        const fogInput = document.createElement('input');
        fogInput.type = 'range';
        fogInput.min = '0';
        fogInput.max = '1';
        fogInput.step = '0.01';
        fogInput.value = String(this.environmentState.fog);
        fogInput.style.width = '100%';
        fogInput.addEventListener('input', () => this.setFog(parseFloat(fogInput.value)));
        fogWrapper.appendChild(fogInput);
    }

    // The "View range" slider and numeric input of the Settings panel.
    addViewRangeSetting(sliderLabel, floating) {
        const rangeWrapper = sliderLabel('View range');
        const rangeSlider = document.createElement('input');
        rangeSlider.type = 'range';
        const rangeBounds = this.viewRangeBounds;
        rangeSlider.min = String(rangeBounds.min);
        rangeSlider.max = String(rangeBounds.max);
        rangeSlider.step = rangeBounds.bound ? String(Math.max(1, Math.round((rangeBounds.max - rangeBounds.min) / 100))) : '50';
        rangeSlider.value = String(this.environmentState.viewRange);
        rangeSlider.style.width = '100%';
        rangeWrapper.appendChild(rangeSlider);

        const rangeRow = document.createElement('div');
        Object.assign(rangeRow.style, { display: 'flex', alignItems: 'center', gap: '6px' });
        const rangeNumber = document.createElement('input');
        rangeNumber.type = 'number';
        rangeNumber.min = '1';
        rangeNumber.step = rangeSlider.step;
        if (rangeBounds.bound) {
            rangeNumber.min = String(rangeBounds.min);
            rangeNumber.max = String(rangeBounds.max);
        }
        rangeNumber.value = String(this.environmentState.viewRange);
        Object.assign(rangeNumber.style, { width: '80px', padding: '2px 6px', borderRadius: '4px' });
        if (floating) {
            // Dark chrome colors only for the engine-owned panel; hosted mode inherits the host theme.
            Object.assign(rangeNumber.style, {
                border: '1px solid rgba(255, 255, 255, 0.15)', background: 'rgba(255, 255, 255, 0.06)',
                color: '#e6e9ef', fontSize: '0.8rem'
            });
        }
        const rangeUnit = document.createElement('span');
        rangeUnit.textContent = 'm';
        rangeUnit.style.opacity = '0.7';
        rangeRow.appendChild(rangeNumber);
        rangeRow.appendChild(rangeUnit);
        rangeWrapper.appendChild(rangeRow);

        rangeSlider.addEventListener('input', () => {
            rangeNumber.value = rangeSlider.value;
            this.setViewRange(parseFloat(rangeSlider.value));
        });

        // Unbound scenes: the numeric input accepts values beyond the slider bounds and the slider
        // just clamps its thumb. Scenes bound to their radius clamp the input to the range too.
        rangeNumber.addEventListener('change', () => {
            let value = parseFloat(rangeNumber.value);
            if (!isFinite(value) || value <= 0) {
                rangeNumber.value = String(this.environmentState.viewRange);
                return;
            }
            if (rangeBounds.bound) {
                value = THREE.MathUtils.clamp(value, rangeBounds.min, rangeBounds.max);
                rangeNumber.value = String(value);
            }
            rangeSlider.value = String(THREE.MathUtils.clamp(value, rangeBounds.min, rangeBounds.max));
            this.setViewRange(value);
        });
    }

    // ------------------------------------------------------------------------------------------
    // Context objects (non-selectable surroundings). A context payload is a second .glb (same local
    // origin as the scene, see the ReferencePoint alignment below) loaded lazily into its own group.
    // It is deliberately kept out of this.objects, the raycast structures, the edge overlays and the
    // object count, so it can never be hovered, picked, marquee-selected or listed. Each category
    // ('surroundings' today) has its own visibility and opacity in environmentState, so a new object
    // type only needs a new category name and a loadContextGlb call.
    // ------------------------------------------------------------------------------------------
    async loadContextGlb(url, category) {
        if (!url || !category) {
            return false;
        }
        const existing = this.contextGroups.get(category);
        if (existing) {
            return true;
        }

        const response = await fetch(url);
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        if (response.status === 204) {
            throw new Error('nothing to show');
        }
        const buffer = await response.arrayBuffer();
        if (!buffer || buffer.byteLength === 0) {
            throw new Error('nothing to show');
        }

        const gltf = await new Promise((resolve, reject) => new GLTFLoader().parse(buffer, '', resolve, reject));
        const group = gltf.scene;
        if (this.disposed) {
            disposeObject3D(group);
            return false;
        }
        // Same Z-up to Y-up rotation as the main scene root.
        group.rotation.x = -Math.PI / 2;

        // Both payloads are translated to a local origin; when the two reference points differ, shift
        // the context group by the difference (Z-up vector, mapped to three.js Y-up by the rotation).
        const main = this.sceneData.ReferencePoint;
        const other = group.userData?.sceneConfiguration?.ReferencePoint;
        if (main && other) {
            group.position.set(other.X - main.X, other.Z - main.Z, -(other.Y - main.Y));
        }

        const opacity = this.contextOpacity(category);
        group.traverse((node) => {
            if (!node.isMesh) {
                return;
            }
            // Cloned material: the payload's own material is never shared with the scene's objects.
            node.material = node.material.clone();
            node.castShadow = false;
            node.receiveShadow = false;
            node.frustumCulled = true;
            node.renderOrder = 10;
            node.raycast = () => { };
        });

        group.userData.contextCategory = category;
        group.updateMatrixWorld(true);
        this.prepareContextRange(group);
        this.contextGroups.set(category, group);
        this.applyContextRange(group);
        this.applyContextOpacity(category, opacity);
        // The scope box may already be active; its planes clip the context objects as well.
        this.applyScopeBoxClipping();
        group.visible = this.contextVisible(category);
        this.scene.add(group);
        group.updateMatrixWorld(true);
        return true;
    }

    // View range for a context group. A context object is shown only when it lies entirely within
    // the range: a building is a group of objects sharing one reference (or a single object without
    // one), and if any vertex of it is further from the scene center than the range (horizontal
    // distance - DiGi XY maps to three.js XZ) the whole building is left out, never cut through.
    // The per-building extents are measured once; every range change then only rebuilds the
    // index buffers from the triangles of the buildings that fit.
    prepareContextRange(group) {
        const objectMap = group.userData?.objectMap ?? null;
        const keyById = new Map();
        if (objectMap) {
            objectMap.forEach((entry, id) => keyById.set(id, entry.reference ? `r:${entry.reference}` : `o:${id}`));
        }

        const extents = new Map();
        const meshes = [];
        const vertex = new THREE.Vector3();
        group.traverse((node) => {
            const index = node.isMesh ? node.geometry.index : null;
            const idAttribute = node.isMesh ? objectIdAttributeOf(node.geometry) : null;
            if (!index) {
                return;
            }

            const position = node.geometry.getAttribute('position');
            const triangleKeys = new Array(index.count / 3);
            for (let i = 0; i < index.count; i += 3) {
                const id = idAttribute ? Math.round(idAttribute.getX(index.array[i])) : 0;
                const key = keyById.get(id) ?? `m:${node.id}:${id}`;
                triangleKeys[i / 3] = key;

                let extent = extents.get(key) ?? 0;
                for (let k = 0; k < 3; k++) {
                    vertex.fromBufferAttribute(position, index.array[i + k]).applyMatrix4(node.matrixWorld);
                    extent = Math.max(extent, Math.hypot(vertex.x - this.center.x, vertex.z - this.center.z));
                }
                extents.set(key, extent);
            }
            meshes.push({ mesh: node, original: index.array.slice(), triangleKeys });
        });

        group.userData.contextRange = { extents, meshes, shown: null };
    }

    applyContextRange(group) {
        const state = group.userData?.contextRange;
        if (!state) {
            return;
        }

        const range = this.environmentState.viewRange;
        const shown = new Set();
        for (const [key, extent] of state.extents) {
            if (extent <= range) {
                shown.add(key);
            }
        }

        if (state.shown && state.shown.size === shown.size && [...shown].every((key) => state.shown.has(key))) {
            return;
        }
        state.shown = shown;

        for (const { mesh, original, triangleKeys } of state.meshes) {
            let count = 0;
            for (const key of triangleKeys) {
                if (shown.has(key)) {
                    count += 3;
                }
            }
            const filtered = new original.constructor(count);
            let offset = 0;
            for (let t = 0; t < triangleKeys.length; t++) {
                if (shown.has(triangleKeys[t])) {
                    filtered.set(original.subarray(t * 3, t * 3 + 3), offset);
                    offset += 3;
                }
            }
            mesh.geometry.setIndex(new THREE.BufferAttribute(filtered, 1));
        }
    }

    contextState(category) {
        return this.environmentState[category] ?? null;
    }

    contextVisible(category) {
        return !!this.contextState(category)?.visible;
    }

    contextOpacity(category) {
        return this.contextState(category)?.opacity ?? 0.5;
    }

    setContextVisible(category, visible) {
        const state = this.contextState(category);
        if (!state) {
            return;
        }
        state.visible = !!visible;
        const group = this.contextGroups.get(category);
        if (group) {
            group.visible = state.visible;
        }
    }

    setContextOpacity(category, value) {
        const state = this.contextState(category);
        if (!state) {
            return;
        }
        state.opacity = THREE.MathUtils.clamp(Number(value) || 0, 0, 1);
        this.applyContextOpacity(category, state.opacity);
    }

    applyContextOpacity(category, opacity) {
        const group = this.contextGroups.get(category);
        if (!group) {
            return;
        }
        group.traverse((node) => {
            if (!node.isMesh) {
                return;
            }
            node.material.transparent = true;
            node.material.opacity = opacity;
            // A translucent surface must not write depth, or it would hide what stands behind it.
            node.material.depthWrite = opacity >= 1;
            node.material.needsUpdate = true;
        });
    }

    // Releases the viewer so a new one can be created in the same container: stops the render loop
    // and the pending timers, removes every window/document/container listener, the canvases, the
    // overlays and the Settings controls this instance created (a host '#gltf-settings' element is
    // emptied, a floating panel removed), and frees geometries, materials, textures, shadow maps and
    // both WebGL contexts. The status terminal is kept: the host owns it. Idempotent.
    // ------------------------------------------------------------------------------------------
    // Edit-host API (DiGi.GLTF.WebAPI#3): world/scene conversion, camera state, the overlay group,
    // surface picking, selection by reference, snap points, ghosts and the interaction handler.
    // World points and directions are DiGi [x, y, z] arrays (Z up, reference point applied, double
    // precision); scene vectors are three.js world space (Y up, relative to the reference point).
    // ------------------------------------------------------------------------------------------

    // The reference point of the loaded scene as [x, y, z]; the scene geometry is relative to it.
    referencePoint() {
        const point = this.sceneData.ReferencePoint;
        return [point?.X ?? 0, point?.Y ?? 0, point?.Z ?? 0];
    }

    worldToScene(point) {
        const [rx, ry, rz] = this.referencePoint();
        return new THREE.Vector3(point[0] - rx, point[2] - rz, -(point[1] - ry));
    }

    sceneToWorld(vector) {
        const [rx, ry, rz] = this.referencePoint();
        return [vector.x + rx, -vector.z + ry, vector.y + rz];
    }

    directionToScene(direction) {
        return new THREE.Vector3(direction[0], direction[2], -direction[1]);
    }

    directionToWorld(vector) {
        return [vector.x, -vector.z, vector.y];
    }

    // The matrix mapping world points to scene points (translation by the reference point, then Z up -> Y up).
    worldToSceneMatrix() {
        const [rx, ry, rz] = this.referencePoint();
        return new THREE.Matrix4().set(
            1, 0, 0, -rx,
            0, 0, 1, -rz,
            0, -1, 0, ry,
            0, 0, 0, 1);
    }

    // A transformation given in world coordinates (THREE.Matrix4) expressed in scene coordinates.
    worldMatrixToScene(matrix) {
        const toScene = this.worldToSceneMatrix();
        return toScene.clone().multiply(matrix).multiply(toScene.invert());
    }

    // Camera position and target in world coordinates, so the state survives a reload whose scene
    // has another reference point.
    getCameraState() {
        return {
            position: this.sceneToWorld(this.camera.position),
            target: this.sceneToWorld(this.controls.target),
            fieldOfView: this.camera.fov
        };
    }

    setCameraState(state) {
        if (!Array.isArray(state?.position) || !Array.isArray(state?.target)) {
            return false;
        }

        const position = this.worldToScene(state.position);
        const target = this.worldToScene(state.target);
        if (Number.isFinite(state.fieldOfView) && state.fieldOfView > 0) {
            this.camera.fov = state.fieldOfView;
        }

        const distance = Math.max(0.01, position.distanceTo(target));
        this.camera.position.copy(position);
        this.camera.near = Math.max(0.01, distance / 1000);
        this.camera.far = Math.max(distance, this.radius) * 100;
        this.camera.updateProjectionMatrix();
        this.controls.target.copy(target);
        this.controls.update();
        return true;
    }

    // The pick ray under the pointer in world coordinates: { origin, direction } (direction unit length).
    getPointerRay(event) {
        this.updatePointer(event);
        this.raycaster.setFromCamera(this.pointer, this.camera);
        return {
            origin: this.sceneToWorld(this.raycaster.ray.origin),
            direction: this.directionToWorld(this.raycaster.ray.direction)
        };
    }

    // Container pixel position of a world point, or null when it lies behind the camera.
    worldToScreen(point) {
        const scenePoint = this.worldToScene(point);
        if (scenePoint.clone().applyMatrix4(this.camera.matrixWorldInverse).z > -this.camera.near) {
            return null;
        }
        const projected = scenePoint.project(this.camera);
        return {
            x: (projected.x + 1) / 2 * this.container.clientWidth,
            y: (1 - projected.y) / 2 * this.container.clientHeight
        };
    }

    // The nearest object hit under the pointer: { reference, point, normal, kind } in world coordinates,
    // or null. normal is the unit normal of the hit triangle turned towards the viewer (null for line and
    // point hits); kind is 'mesh', 'lines' or 'points'. Hidden objects, terrain and geometry clipped by an
    // active scope box are skipped.
    pickSurface(event) {
        if (!this.root) {
            return null;
        }

        this.updatePointer(event);
        const scopeBoxActive = this.environmentState.scopeBoxEnabled && this.scopeBoxState !== null;
        this.raycaster.firstHitOnly = false;
        this.raycaster.setFromCamera(this.pointer, this.camera);

        const pickables = this.batched ? this.pickTargets : this.objects.map((o) => o.mesh).filter((mesh) => !!mesh);
        for (const intersection of this.raycaster.intersectObjects(pickables, false)) {
            if (scopeBoxActive && !this.scopeBoxContains(intersection.point)) {
                continue;
            }

            const id = this.batched ? this.objectIdAt(intersection) : this.meshObjects.get(intersection.object);
            if (id === null || id === undefined || this.hiddenIds.has(id) || this.objects[id]?.isTerrain) {
                continue;
            }

            const batch = this.batchByObject.get(intersection.object);
            const kind = batch?.kind ?? 'mesh';
            let normal = null;
            if (kind === 'mesh' && intersection.face) {
                const sceneNormal = intersection.face.normal.clone().transformDirection(intersection.object.matrixWorld);
                if (sceneNormal.dot(this.raycaster.ray.direction) > 0) {
                    sceneNormal.negate();
                }
                normal = this.directionToWorld(sceneNormal);
            }

            return { reference: this.objects[id].reference, point: this.sceneToWorld(intersection.point), normal, kind };
        }

        return null;
    }

    // Reference -> object id of the loaded scene (first object of a reference; terrain excluded).
    indexReferences() {
        this.referenceIds = new Map();
        this.objects.forEach((object, id) => {
            if (object.reference && !object.isTerrain && !this.referenceIds.has(object.reference)) {
                this.referenceIds.set(object.reference, id);
            }
        });
    }

    // Selects the objects of the given references (unknown ones are ignored) and returns how many were found.
    selectReferences(references) {
        const ids = [];
        for (const reference of references ?? []) {
            const id = this.referenceIds.get(String(reference));
            if (id !== undefined) {
                ids.push(id);
            }
        }
        this.select(ids);
        return ids.length;
    }

    getSelectedReferences() {
        return [...this.selectedIds].map((id) => this.objects[id]?.reference ?? '').filter((reference) => reference !== '');
    }

    getReferences() {
        return [...this.referenceIds.keys()];
    }

    // The references of the drawn objects not hidden by the view range (or the terrain toggle).
    getVisibleReferences() {
        return [...this.referenceIds].filter(([, id]) => !this.hiddenIds.has(id)).map(([reference]) => reference);
    }

    // The snap candidates of one object in world coordinates: { ends, midpoints, vertices }. ends and
    // midpoints come from its line segments (curve ends and middles); vertices are the distinct vertices of
    // its surfaces and points (mesh triangle edges are not edges of the object, so they give no midpoints).
    // null for an unknown reference.
    getObjectSnapPoints(reference) {
        const id = this.referenceIds.get(String(reference));
        if (id === undefined) {
            return null;
        }

        const result = { ends: [], midpoints: [], vertices: [] };
        const seen = new Set();
        const vertex = new THREE.Vector3();
        const other = new THREE.Vector3();
        // Each list keeps distinct points only (a polyline vertex is the end of two segments).
        const add = (name, vector) => {
            const point = this.sceneToWorld(vector);
            const key = `${name}:${point.map((value) => value.toFixed(6)).join(';')}`;
            if (!seen.has(key)) {
                seen.add(key);
                result[name].push(point);
            }
        };

        const object = this.objects[id];
        const parts = this.batched && object.parts?.length > 0
            ? object.parts
            : (object.mesh ? [{ kind: 'mesh', batch: { object: object.mesh, positionAttribute: object.mesh.geometry?.getAttribute('position') }, vertexStart: object.vertexStart, vertexCount: object.vertexCount }] : []);
        for (const part of parts) {
            const batch = part.batch;
            const position = batch.positionAttribute;
            if (!position) {
                continue;
            }
            batch.object.updateWorldMatrix(true, false);
            const matrix = batch.object.matrixWorld;
            if (part.kind === 'lines') {
                for (let segment = part.segmentStart; segment < part.segmentStart + part.segmentCount; segment++) {
                    vertex.fromBufferAttribute(position, batch.segmentVertices[segment * 2]).applyMatrix4(matrix);
                    other.fromBufferAttribute(position, batch.segmentVertices[segment * 2 + 1]).applyMatrix4(matrix);
                    add('ends', vertex);
                    add('ends', other);
                    add('midpoints', vertex.clone().add(other).multiplyScalar(0.5));
                }
                continue;
            }
            const end = Math.min(position.count, part.vertexStart + part.vertexCount);
            for (let i = part.vertexStart; i < end; i++) {
                add('vertices', vertex.fromBufferAttribute(position, i).applyMatrix4(matrix));
            }
        }

        return result;
    }

    // A translucent copy of the drawn objects (surfaces, lines and points) added to the overlay, for Move and
    // Rotate previews. Its matrix is set by setGhostTransform; remove it with removeGhost.
    createObjectGhost(references, { color = 0x9fc1ff, opacity = 0.35 } = {}) {
        const ghost = new THREE.Group();
        ghost.matrixAutoUpdate = false;
        const triangles = [];
        const segments = [];
        const points = [];
        const vertex = new THREE.Vector3();
        const push = (target, attribute, index, matrix) => {
            vertex.fromBufferAttribute(attribute, index).applyMatrix4(matrix);
            target.push(vertex.x, vertex.y, vertex.z);
        };

        for (const reference of references ?? []) {
            const id = this.referenceIds.get(String(reference));
            const object = id === undefined ? null : this.objects[id];
            if (!object) {
                continue;
            }

            const parts = this.batched && object.parts?.length > 0
                ? object.parts
                : (object.mesh ? [{ kind: 'mesh', batch: { object: object.mesh }, vertexStart: object.vertexStart, vertexCount: object.vertexCount }] : []);
            for (const part of parts) {
                const target = part.batch.object;
                target.updateWorldMatrix(true, false);
                const matrix = target.matrixWorld;
                const start = part.vertexStart;
                const end = start + part.vertexCount;
                if (part.kind === 'mesh') {
                    const geometry = target.geometry;
                    const position = geometry.getAttribute('position');
                    const index = this.originalIndices.get(target) ?? geometry.index?.array ?? null;
                    if (index) {
                        for (let i = 0; i + 2 < index.length; i += 3) {
                            if (index[i] >= start && index[i] < end) {
                                push(triangles, position, index[i], matrix);
                                push(triangles, position, index[i + 1], matrix);
                                push(triangles, position, index[i + 2], matrix);
                            }
                        }
                    } else {
                        for (let i = start; i + 2 < end; i += 3) {
                            push(triangles, position, i, matrix);
                            push(triangles, position, i + 1, matrix);
                            push(triangles, position, i + 2, matrix);
                        }
                    }
                } else if (part.kind === 'lines') {
                    const batch = part.batch;
                    for (let segment = part.segmentStart; segment < part.segmentStart + part.segmentCount; segment++) {
                        push(segments, batch.positionAttribute, batch.segmentVertices[segment * 2], matrix);
                        push(segments, batch.positionAttribute, batch.segmentVertices[segment * 2 + 1], matrix);
                    }
                } else if (part.kind === 'points') {
                    for (let i = start; i < end; i++) {
                        push(points, part.batch.positionAttribute, i, matrix);
                    }
                }
            }
        }

        const geometryOf = (values) => {
            const geometry = new THREE.BufferGeometry();
            geometry.setAttribute('position', new THREE.Float32BufferAttribute(values, 3));
            return geometry;
        };
        if (triangles.length > 0) {
            ghost.add(new THREE.Mesh(geometryOf(triangles), new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false, fog: false })));
        }
        if (segments.length > 0) {
            ghost.add(new THREE.LineSegments(geometryOf(segments), new THREE.LineBasicMaterial({ color, fog: false })));
        }
        if (points.length > 0) {
            ghost.add(new THREE.Points(geometryOf(points), new THREE.PointsMaterial({ color, size: POINT_SIZE_DEFAULT, sizeAttenuation: false, fog: false })));
        }
        for (const child of ghost.children) {
            child.renderOrder = 10;
            child.frustumCulled = false;
        }

        this.overlay.add(ghost);
        return ghost;
    }

    // Places a ghost by a transformation in world coordinates (THREE.Matrix4); null resets it.
    setGhostTransform(ghost, matrix) {
        if (!ghost) {
            return;
        }
        ghost.matrix.copy(matrix ? this.worldMatrixToScene(matrix) : new THREE.Matrix4());
        ghost.matrixWorldNeedsUpdate = true;
    }

    removeGhost(ghost) {
        if (!ghost) {
            return;
        }
        this.overlay.remove(ghost);
        disposeObject3D(ghost);
    }

    // Lets an edit host receive the input first. handler: { pointerDown(event), pointerMove(event),
    // pointerUp(event), keyDown(event), contextMenu(event) }, each optional; returning true consumes the
    // event (the viewer's selection, marquee, scope box, context menu or key handling then never see it).
    // Pointer down/up are forwarded for the left and right buttons only, so navigation (middle button,
    // wheel) always stays with the viewer; keys are forwarded unless an editable element has the focus.
    // null removes the handler.
    setInteractionHandler(handler) {
        this.interactionHandler = handler ?? null;
    }

    initInteraction() {
        const dom = this.renderer.domElement;
        const forward = (name) => (event) => {
            const handler = this.interactionHandler;
            if (!handler || typeof handler[name] !== 'function') {
                return;
            }
            if (name !== 'pointerMove' && event.button !== 0 && event.button !== 2) {
                return;
            }
            if (handler[name](event) === true) {
                event.stopImmediatePropagation();
            }
        };
        dom.addEventListener('pointerdown', forward('pointerDown'));
        dom.addEventListener('pointermove', forward('pointerMove'));
        dom.addEventListener('pointerup', forward('pointerUp'));

        this.onInteractionKeyDown = (event) => {
            const handler = this.interactionHandler;
            if (!handler || typeof handler.keyDown !== 'function') {
                return;
            }
            const target = event.target;
            if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName ?? ''))) {
                return;
            }
            if (handler.keyDown(event) === true) {
                event.preventDefault();
                event.stopImmediatePropagation();
            }
        };
        window.addEventListener('keydown', this.onInteractionKeyDown);
    }

    dispose() {
        if (this.disposed) {
            return;
        }
        this.disposed = true;
        this.loadToken++;
        this.interactionHandler = null;

        this.renderer.setAnimationLoop(null);
        this.resizeObserver?.disconnect();
        clearTimeout(this.cullRebuildTimer);
        clearTimeout(this.deferredTimer);
        this.cullRebuildTimer = null;
        this.deferredTimer = null;

        window.removeEventListener('keydown', this.onShiftKeyDown);
        window.removeEventListener('keyup', this.onShiftKeyUp);
        window.removeEventListener('keydown', this.onEscapeKeyDown);
        window.removeEventListener('keydown', this.onInteractionKeyDown);
        document.removeEventListener('pointerdown', this.onDocumentPointerDown, true);
        this.container.removeEventListener('gltf-terminalresize', this.onTerminalResize);
        this.controls.dispose();

        for (const element of [this.renderer.domElement, this.viewCubeRenderer?.domElement, this.hoverLabel, this.marquee, this.contextMenu]) {
            element?.remove();
        }
        if (this.settingsPanel) {
            if (this.settingsHosted) {
                this.settingsPanel.replaceChildren();
            } else {
                this.settingsPanel.remove();
            }
        }

        disposeObject3D(this.scene);
        disposeObject3D(this.viewCubeScene);
        this.renderer.dispose();
        this.renderer.forceContextLoss();
        this.viewCubeRenderer?.dispose();
        this.viewCubeRenderer?.forceContextLoss();

        this.objects = [];
        this.batchMeshes = [];
        this.batches = [];
        this.lineBatches = [];
        this.pointBatches = [];
        this.pickTargets = [];
        this.batchByObject.clear();
        this.originalColors.clear();
        this.originalIndices.clear();
        this.meshObjects.clear();
        this.meshObjectIds.clear();
        this.appearanceSnapshots.clear();
        this.contextGroups.clear();
        this.edgeOverlays = [];
        this.selectedIds = new Set();
        this.hiddenIds = new Set();
        this.hoveredId = null;
        this.referenceIds = new Map();
        this.pointLights = [];
        this.root = null;
        this.glbBuffer = null;
    }

    animate() {
        this.renderer.setAnimationLoop(() => {
            this.updateViewCubeAnimation();
            this.controls.update();
            this.updateScopeBoxFrame();
            this.renderer.render(this.scene, this.camera);
            this.updateViewCube();
        });
    }
}
