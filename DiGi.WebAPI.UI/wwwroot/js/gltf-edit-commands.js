// Owner: DiGi.GLTF.WebAPI (DiGi.GLTF.WebAPI/wwwroot/js/gltf-edit-commands.js). Edit this file ONLY here: every
// host receives a build-time copy (CopyGLTFViewerAssets target, DiGi.GLTF.WebAPI README.md), so an edit made
// in a copy is overwritten by the next build.
//
// DiGi.GLTF.WebAPI - every command of the 3D View edit mode (DiGi.GLTF.WebAPI#3): the Create and Modify panel
// commands and the query/view commands of the command line and the agent. Each command is
// { name, aliases[], toolName, group, panel, icon, label, description, inputSchema, steps[], execute(session, input) };
// execute never touches the DOM and is what runTool calls, the steps only collect its input interactively.
// The create commands map onto view3d/edit/create (DiGi.GLTF Create.Geometry3D, Constants.Geometry3DType names).

import * as THREE from 'three';
import {
    vec, frame, fromLocal, toLocal, geometryFrame, planeRequest, typeName, frameOfInput, WORLD_XY, newGuid,
    SOLID_TYPES, CLOSED_PLANAR_TYPES, CommandRegistry, EditError
} from 'gltf-edit-core';

// ---- Schemas -----------------------------------------------------------------------------------------

const point = (description) => ({ type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3, description });
const points = (description, minItems) => ({ type: 'array', items: point('[x, y, z]'), minItems, description });
const objectIds = (description = 'Guids of the objects; omitted = the current selection') => ({ type: 'array', items: { type: 'string' }, description });
const workPlane = {
    type: 'object',
    description: 'Work plane { origin, axisX, axisY } in world coordinates; omitted = the active work plane',
    properties: { origin: point('Origin'), axisX: point('X direction'), axisY: point('A direction in the plane') },
    required: ['origin', 'axisX', 'axisY']
};
const attributes = {
    name: { type: 'string', description: 'Name of the new object' },
    layer: { type: 'string', description: 'Layer of the new object' }
};
const schema = (properties, required = []) => ({ type: 'object', properties: { ...properties }, required });

// ---- Shared steps and helpers ------------------------------------------------------------------------

const workPlaneStep = { kind: 'workPlane', key: 'workPlane' };
const planeOf = (input, session) => input.workPlane ?? session.workPlane;

// The four corners of the rectangle spanned by two corners on a plane (projected onto it).
function rectangleCorners(plane, corner1, corner2) {
    const a = toLocal(plane, corner1);
    const b = toLocal(plane, corner2);
    return [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]].map(([u, v]) => fromLocal(plane, [u, v, 0]));
}

// Box edges (bottom loop, top loop, verticals) of a rectangle extruded by a vector.
function boxLines(corners, vector) {
    const top = corners.map((p) => vec.add(p, vector));
    return [[...corners, corners[0]], [...top, top[0]], ...corners.map((p, i) => [p, top[i]])];
}

function axesLines(f, length = 1) {
    return [[f.origin, vec.add(f.origin, vec.scale(f.axisX, length))], [f.origin, vec.add(f.origin, vec.scale(f.axisY, length))], [f.origin, vec.add(f.origin, vec.scale(f.normal, length))]];
}

// Signed angle in degrees from a to b about the normal (both measured from the center).
function angleAbout(center, a, b, normal) {
    const u = vec.sub(a, center);
    const v = vec.sub(b, center);
    return Math.atan2(vec.dot(vec.cross(u, v), normal), vec.dot(u, v)) * 180 / Math.PI;
}

function translation(vector) {
    return new THREE.Matrix4().makeTranslation(vector[0], vector[1], vector[2]);
}

function rotation(center, axis, degrees) {
    const unit = vec.unit(axis);
    if (!unit) {
        return new THREE.Matrix4();
    }
    return new THREE.Matrix4().makeTranslation(center[0], center[1], center[2])
        .multiply(new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(...unit), degrees * Math.PI / 180))
        .multiply(new THREE.Matrix4().makeTranslation(-center[0], -center[1], -center[2]));
}

function requireObjects(session, ids, label) {
    const objects = session.document.getObjects(ids ?? []);
    if (objects.length === 0) {
        throw new EditError(`${label}: no objects (select some or pass objectIds).`);
    }
    if (objects.length !== (ids ?? []).length) {
        throw new EditError(`${label}: ${(ids ?? []).length - objects.length} of the objectIds are not in the document.`);
    }
    return objects;
}

function requireObject(session, id, label, filter = null, expected = 'object') {
    const object = session.document.getObject(id);
    if (!object) {
        throw new EditError(`${label}: object ${id} is not in the document.`);
    }
    if (filter && !filter(object)) {
        throw new EditError(`${label}: ${typeName(object.Geometry)} is not ${expected}.`);
    }
    return object;
}

async function createObject(session, request, input) {
    const object = await session.service.create({ ...request, Name: input.name ?? undefined, Layer: input.layer ?? undefined });
    await session.commit({ add: [object] }, `${request.Type}`);
    return { objectIds: [object.Guid], type: typeName(object.Geometry) };
}

const isSolid = (object) => SOLID_TYPES.includes(typeName(object.Geometry));
const isPlanarSource = (object) => !!geometryFrame(object.Geometry);
const isClosedPlanar = (object) => CLOSED_PLANAR_TYPES.includes(typeName(object.Geometry));
const isExtrudable = (object) => CLOSED_PLANAR_TYPES.includes(typeName(object.Geometry));

// ---- Create ------------------------------------------------------------------------------------------

const createCommands = [
    {
        name: 'Point', toolName: 'create_point3d', group: 'Point3D', panel: 'Create', icon: 'point', label: 'Point',
        description: 'Creates a Point3D at a point.',
        inputSchema: schema({ point: point('Location'), ...attributes }, ['point']),
        steps: [{ kind: 'point', key: 'point', prompt: 'Location of point' }],
        execute: (session, input) => createObject(session, { Type: 'Point3D', Points: [input.point] }, input)
    },
    {
        name: 'Segment', aliases: ['Line2Pt'], toolName: 'create_segment3d', group: 'Segment3D', panel: 'Create', icon: 'segment', label: 'Segment',
        description: 'Creates a Segment3D from its start and end points.',
        inputSchema: schema({ start: point('Start point'), end: point('End point'), ...attributes }, ['start', 'end']),
        steps: [
            { kind: 'point', key: 'start', prompt: 'Start of segment' },
            { kind: 'point', key: 'end', prompt: 'End of segment', base: (input) => input.start }
        ],
        execute: (session, input) => createObject(session, { Type: 'Segment3D', Points: [input.start, input.end] }, input)
    },
    {
        name: 'SegmentFromMidpoint', toolName: 'create_segment3d_from_midpoint', group: 'Segment3D', panel: 'Create', icon: 'segmentMidpoint', label: 'Segment from midpoint',
        description: 'Creates a Segment3D from its midpoint and one end point.',
        inputSchema: schema({ midpoint: point('Midpoint'), end: point('End point'), ...attributes }, ['midpoint', 'end']),
        steps: [
            { kind: 'point', key: 'midpoint', prompt: 'Middle of segment' },
            {
                kind: 'point', key: 'end', prompt: 'End of segment', base: (input) => input.midpoint,
                preview: (input, current) => current ? { lines: [[vec.sub(vec.scale(input.midpoint, 2), current), current]] } : null
            }
        ],
        execute: (session, input) => createObject(session, { Type: 'Segment3DFromMidpoint', Points: [input.midpoint, input.end] }, input)
    },
    {
        name: 'Line', aliases: ['InfiniteLine'], toolName: 'create_line3d', group: 'Segment3D', panel: 'Create', icon: 'line', label: 'Line (infinite)',
        description: 'Creates an infinite Line3D through an origin along a direction.',
        inputSchema: schema({ origin: point('A point on the line'), direction: point('Direction vector'), ...attributes }, ['origin', 'direction']),
        steps: [
            { kind: 'point', key: 'origin', prompt: 'Point on line' },
            {
                kind: 'point', key: 'through', prompt: 'Direction of line', base: (input) => input.origin,
                preview: (input, current) => {
                    const direction = current ? vec.sub(current, input.origin) : null;
                    return direction && vec.length(direction) > 0 ? { lines: [[vec.sub(input.origin, vec.scale(direction, 10)), vec.add(input.origin, vec.scale(direction, 10))]] } : null;
                }
            }
        ],
        execute: (session, input) => {
            const direction = input.direction ?? (input.through ? vec.sub(input.through, input.origin) : null);
            return createObject(session, { Type: 'Line3D', Points: [input.origin], Vector: direction }, input);
        }
    },
    {
        name: 'Polyline', toolName: 'create_polyline3d', group: 'Polyline3D', panel: 'Create', icon: 'polyline', label: 'Polyline',
        description: 'Creates an open Polyline3D through two or more points.',
        inputSchema: schema({ points: points('Vertices in order', 2), ...attributes }, ['points']),
        steps: [{ kind: 'points', key: 'points', prompt: 'Next point of polyline', min: 2 }],
        execute: (session, input) => createObject(session, { Type: 'Polyline3D', Points: input.points }, input)
    },
    {
        name: 'Polygon', toolName: 'create_polygon3d', group: 'Polyline3D', panel: 'Create', icon: 'polygon', label: 'Polygon',
        description: 'Creates a closed Polygon3D through three or more coplanar points.',
        inputSchema: schema({ points: points('Vertices in order (coplanar)', 3), workPlane, ...attributes }, ['points']),
        steps: [workPlaneStep, { kind: 'points', key: 'points', prompt: 'Next point of polygon', min: 3, closed: true }],
        execute: (session, input) => createObject(session, { Type: 'Polygon3D', Points: input.points }, input)
    },
    {
        name: 'Rectangle', toolName: 'create_rectangle3d', group: 'Polyline3D', panel: 'Create', icon: 'rectangle', label: 'Rectangle',
        description: 'Creates a Rectangle3D on a work plane from two opposite corners.',
        inputSchema: schema({ workPlane, corner1: point('First corner'), corner2: point('Opposite corner'), ...attributes }, ['corner1', 'corner2']),
        steps: [
            workPlaneStep,
            { kind: 'point', key: 'corner1', prompt: 'First corner of rectangle' },
            {
                kind: 'point', key: 'corner2', prompt: 'Other corner', base: (input) => input.corner1,
                preview: (input, current, session) => current ? { lines: [[...rectangleCorners(planeOf(input, session), input.corner1, current), rectangleCorners(planeOf(input, session), input.corner1, current)[0]]] } : null
            }
        ],
        execute: (session, input) => createObject(session, { Type: 'Rectangle3D', Points: [input.corner1, input.corner2], Plane: planeRequest(planeOf(input, session)) }, input)
    },
    {
        name: 'Triangle', toolName: 'create_triangle3d', group: 'Triangle3D', panel: 'Create', icon: 'triangle', label: 'Triangle',
        description: 'Creates a Triangle3D from three non-collinear points.',
        inputSchema: schema({ points: { ...points('The three vertices', 3), maxItems: 3 }, ...attributes }, ['points']),
        steps: [workPlaneStep, { kind: 'points', key: 'points', prompt: 'Vertex of triangle', min: 3, max: 3, closed: true }],
        execute: (session, input) => createObject(session, { Type: 'Triangle3D', Points: input.points }, input)
    },
    {
        name: 'Plane', aliases: ['CPlaneObject'], toolName: 'create_plane', group: 'Plane', panel: 'Create', icon: 'plane', label: 'Plane',
        description: 'Creates a Plane with the axes of the work plane at an origin.',
        inputSchema: schema({ workPlane, origin: point('Origin'), ...attributes }, ['origin']),
        steps: [
            workPlaneStep,
            {
                kind: 'point', key: 'origin', prompt: 'Origin of plane',
                preview: (input, current, session) => current ? { lines: axesLines({ ...planeOf(input, session), origin: current }) } : null
            }
        ],
        execute: (session, input) => createObject(session, { Type: 'Plane', Points: [input.origin], Plane: planeRequest(planeOf(input, session)) }, input)
    },
    {
        name: 'PlaneThreePoint', aliases: ['Plane3Pt'], toolName: 'create_plane_three_points', group: 'Plane', panel: 'Create', icon: 'planeThreePoint', label: 'Plane by three points',
        description: 'Creates a Plane from its origin, a point on its X axis and a point on the positive Y side.',
        inputSchema: schema({ origin: point('Origin'), pointOnX: point('A point on the X axis'), pointInPlane: point('A point on the positive Y side'), ...attributes }, ['origin', 'pointOnX', 'pointInPlane']),
        steps: [
            { kind: 'point', key: 'origin', prompt: 'Origin of plane' },
            { kind: 'point', key: 'pointOnX', prompt: 'Point on X axis', base: (input) => input.origin },
            {
                kind: 'point', key: 'pointInPlane', prompt: 'Point on positive Y side', base: (input) => input.origin,
                preview: (input, current) => {
                    const f = current ? frame(input.origin, vec.sub(input.pointOnX, input.origin), vec.sub(current, input.origin)) : null;
                    return f ? { lines: axesLines(f) } : null;
                }
            }
        ],
        execute: (session, input) => createObject(session, { Type: 'Plane', Points: [input.origin, input.pointOnX, input.pointInPlane] }, input)
    },
    {
        name: 'PlaneOriginNormal', toolName: 'create_plane_origin_normal', group: 'Plane', panel: 'Create', icon: 'planeNormal', label: 'Plane by origin and normal',
        description: 'Creates a Plane from an origin and a normal vector.',
        inputSchema: schema({ origin: point('Origin'), normal: point('Normal vector'), ...attributes }, ['origin', 'normal']),
        steps: [
            { kind: 'point', key: 'origin', prompt: 'Origin of plane' },
            { kind: 'point', key: 'normalPoint', prompt: 'Point along the normal', base: (input) => input.origin }
        ],
        execute: (session, input) => {
            const normal = input.normal ?? vec.sub(input.normalPoint, input.origin);
            return createObject(session, { Type: 'Plane', Points: [input.origin], Vector: normal }, input);
        }
    },
    {
        name: 'PlaneFromObject', toolName: 'create_plane_from_object', group: 'Plane', panel: 'Create', icon: 'planeObject', label: 'Plane from planar object',
        description: 'Creates the Plane of a planar object (plane, polygon, rectangle, triangle, face or extrusion).',
        inputSchema: schema({ objectId: { type: 'string', description: 'Guid of the planar object' }, ...attributes }, ['objectId']),
        steps: [{ kind: 'object', key: 'objectId', prompt: 'Select planar object', filter: isPlanarSource }],
        execute: (session, input) => {
            const object = requireObject(session, input.objectId, 'PlaneFromObject', isPlanarSource, 'planar');
            return createObject(session, { Type: 'Plane', Source: object }, input);
        }
    },
    {
        name: 'Face', aliases: ['PlanarSrf'], toolName: 'create_polygonal_face3d', group: 'PolygonalFace3D', panel: 'Create', icon: 'face', label: 'Face',
        description: 'Creates a PolygonalFace3D from three or more points on a work plane (the points are projected onto it).',
        inputSchema: schema({ workPlane, points: points('Boundary vertices in order', 3), ...attributes }, ['points']),
        steps: [workPlaneStep, { kind: 'points', key: 'points', prompt: 'Next point of face', min: 3, closed: true }],
        execute: (session, input) => createObject(session, { Type: 'PolygonalFace3D', Points: input.points, Plane: planeRequest(planeOf(input, session)) }, input)
    },
    {
        name: 'FaceFromPolygon', toolName: 'create_polygonal_face3d_from_polygon', group: 'PolygonalFace3D', panel: 'Create', icon: 'faceFromPolygon', label: 'Face from polygon',
        description: 'Creates a PolygonalFace3D bounded by a closed planar curve (polygon, rectangle or triangle). Holes are not supported yet.',
        inputSchema: schema({ objectId: { type: 'string', description: 'Guid of the closed planar curve' }, ...attributes }, ['objectId']),
        steps: [{ kind: 'object', key: 'objectId', prompt: 'Select closed planar curve', filter: isClosedPlanar }],
        execute: (session, input) => {
            const object = requireObject(session, input.objectId, 'FaceFromPolygon', isClosedPlanar, 'a closed planar curve');
            return createObject(session, { Type: 'PolygonalFace3D', Source: object }, input);
        }
    },
    {
        name: 'FaceRectangle', aliases: ['SrfRectangle'], toolName: 'create_polygonal_face3d_rectangle', group: 'PolygonalFace3D', panel: 'Create', icon: 'faceRectangle', label: 'Rectangular face',
        description: 'Creates a rectangular PolygonalFace3D on a work plane from two opposite corners.',
        inputSchema: schema({ workPlane, corner1: point('First corner'), corner2: point('Opposite corner'), ...attributes }, ['corner1', 'corner2']),
        steps: [
            workPlaneStep,
            { kind: 'point', key: 'corner1', prompt: 'First corner of face' },
            {
                kind: 'point', key: 'corner2', prompt: 'Other corner', base: (input) => input.corner1,
                preview: (input, current, session) => {
                    if (!current) {
                        return null;
                    }
                    const corners = rectangleCorners(planeOf(input, session), input.corner1, current);
                    return { lines: [[...corners, corners[0]], [corners[0], corners[2]], [corners[1], corners[3]]] };
                }
            }
        ],
        execute: (session, input) => createObject(session, { Type: 'PolygonalFace3DRectangle', Points: [input.corner1, input.corner2], Plane: planeRequest(planeOf(input, session)) }, input)
    },
    {
        name: 'Extrude', aliases: ['ExtrudeCrv', 'ExtrudeSrf'], toolName: 'create_extrusion', group: 'Extrusion', panel: 'Create', icon: 'extrude', label: 'Extrude',
        description: 'Extrudes a planar face or closed planar curve into a PolygonalFaceExtrusion, by a distance along its normal or by a vector.',
        inputSchema: schema({
            objectId: { type: 'string', description: 'Guid of the face or closed planar curve' },
            distance: { type: 'number', description: 'Distance along the normal (negative = opposite side); ignored when vector is given' },
            vector: point('Extrusion vector'),
            ...attributes
        }, ['objectId']),
        steps: [
            { kind: 'object', key: 'objectId', hitKey: 'hit', prompt: 'Select face or closed planar curve to extrude', filter: isExtrudable },
            {
                kind: 'number', key: 'distance', prompt: 'Extrusion distance', options: ['Direction'],
                when: (input) => !input.useDirection,
                axis: (input, session) => {
                    const f = geometryFrame(session.document.getObject(input.objectId)?.Geometry) ?? WORLD_XY;
                    return { origin: input.hit?.point ?? f.origin, direction: f.normal };
                },
                base: (input, session) => input.hit?.point ?? geometryFrame(session.document.getObject(input.objectId)?.Geometry)?.origin,
                onOption: (value, input, runner) => {
                    if (value !== 'Direction') {
                        return false;
                    }
                    input.useDirection = true;
                    runner.nextStep();
                    return true;
                }
            },
            { kind: 'point', key: 'directionStart', prompt: 'Start of extrusion direction', when: (input) => input.useDirection },
            { kind: 'point', key: 'directionEnd', prompt: 'End of extrusion direction', when: (input) => input.useDirection, base: (input) => input.directionStart }
        ],
        execute: (session, input) => {
            const object = requireObject(session, input.objectId, 'Extrude', isExtrudable, 'a face or closed planar curve');
            let vector = input.vector ?? (input.directionStart && input.directionEnd ? vec.sub(input.directionEnd, input.directionStart) : null);
            if (!vector) {
                const f = geometryFrame(object.Geometry);
                if (!f || !Number.isFinite(input.distance) || input.distance === 0) {
                    throw new EditError('Extrude: give a non-zero distance or a vector.');
                }
                vector = vec.scale(f.normal, input.distance);
            }
            return createObject(session, { Type: 'PolygonalFaceExtrusion', Source: object, Vector: vector }, input);
        }
    },
    {
        name: 'Box', toolName: 'create_box', group: 'Extrusion', panel: 'Create', icon: 'box', label: 'Box',
        description: 'Creates a box (PolygonalFaceExtrusion) from two opposite corners on a work plane and a height along its normal.',
        inputSchema: schema({ workPlane, corner1: point('First corner'), corner2: point('Opposite corner'), height: { type: 'number', description: 'Height along the work-plane normal (negative = below)' }, ...attributes }, ['corner1', 'corner2', 'height']),
        steps: [
            workPlaneStep,
            { kind: 'point', key: 'corner1', prompt: 'First corner of base' },
            {
                kind: 'point', key: 'corner2', prompt: 'Other corner of base', base: (input) => input.corner1,
                preview: (input, current, session) => {
                    if (!current) {
                        return null;
                    }
                    const corners = rectangleCorners(planeOf(input, session), input.corner1, current);
                    return { lines: [[...corners, corners[0]]] };
                }
            },
            {
                kind: 'number', key: 'height', prompt: 'Height',
                axis: (input, session) => ({ origin: rectangleCorners(planeOf(input, session), input.corner1, input.corner2)[2], direction: planeOf(input, session).normal }),
                preview: (input, current, session) => {
                    if (!current) {
                        return null;
                    }
                    const plane = planeOf(input, session);
                    const corners = rectangleCorners(plane, input.corner1, input.corner2);
                    const height = vec.dot(vec.sub(current, corners[2]), plane.normal);
                    return { lines: boxLines(corners, vec.scale(plane.normal, height)) };
                }
            }
        ],
        execute: (session, input) => {
            const plane = planeOf(input, session);
            if (!Number.isFinite(input.height) || input.height === 0) {
                throw new EditError('Box: the height must be a non-zero number.');
            }
            return createObject(session, { Type: 'Box', Points: [input.corner1, input.corner2], Plane: planeRequest(plane), Vector: vec.scale(plane.normal, input.height) }, input);
        }
    }
];

// ---- Modify ------------------------------------------------------------------------------------------

// Boolean option chip on the selection prompts: DeleteInput=Yes|No (default Yes).
const deleteInputOption = {
    options: (input) => [`DeleteInput=${input.deleteInput === false ? 'No' : 'Yes'}`],
    onOption: (value, input) => {
        if (!String(value).startsWith('DeleteInput')) {
            return false;
        }
        input.deleteInput = input.deleteInput === false;
        return true;
    }
};

async function runBoolean(session, operation, input, first, second) {
    const label = `Boolean${operation}`;
    const objects = requireObjects(session, first, label);
    const objectsSecond = second ? requireObjects(session, second, label) : null;
    const notSolid = [...objects, ...(objectsSecond ?? [])].find((o) => !isSolid(o));
    if (notSolid) {
        throw new EditError(`${label}: ${typeName(notSolid.Geometry)} is not a closed solid (extrusion or polyhedron).`);
    }
    const result = await session.service.boolean(operation, objects, objectsSecond);
    const deleteInput = input.deleteInput !== false;
    await session.commit({ add: result.Objects ?? [], remove: deleteInput ? (result.Removed ?? []) : [] }, label);
    const objectIdsResult = (result.Objects ?? []).map((o) => o.Guid);
    session.select(objectIdsResult);
    return { objectIds: objectIdsResult, removed: deleteInput ? (result.Removed ?? []) : [] };
}

const modifyCommands = [
    {
        name: 'Move', aliases: ['M'], toolName: 'move', group: 'Move', panel: 'Modify', icon: 'move', label: 'Move',
        description: 'Moves objects by a vector, or from one point to another. Guids and attributes are kept.',
        inputSchema: schema({ objectIds: objectIds(), vector: point('Translation vector'), from: point('Point to move from'), to: point('Point to move to') }),
        steps: [
            { kind: 'selectObjects', key: 'objectIds', prompt: 'Select objects to move' },
            { kind: 'point', key: 'from', prompt: 'Point to move from' },
            { kind: 'point', key: 'to', prompt: 'Point to move to', base: (input) => input.from, ghost: (input, current) => translation(vec.sub(current, input.from)) }
        ],
        execute: async (session, input) => {
            const objects = requireObjects(session, input.objectIds, 'Move');
            const vector = input.vector ?? (input.from && input.to ? vec.sub(input.to, input.from) : null);
            if (!vector) {
                throw new EditError('Move: give a vector, or from and to points.');
            }
            const moved = await session.service.move(objects, vector);
            await session.commit({ replace: moved }, 'Move');
            return { objectIds: moved.map((o) => o.Guid) };
        }
    },
    {
        name: 'Copy', aliases: ['CO'], toolName: 'copy', group: 'Copy', panel: 'Modify', icon: 'copy', label: 'Copy',
        description: 'Copies objects by a vector, or from one point to another, and keeps the originals. The copies get new Guids and keep the attributes.',
        inputSchema: schema({ objectIds: objectIds(), vector: point('Translation vector'), from: point('Point to copy from'), to: point('Point to copy to') }),
        steps: [
            { kind: 'selectObjects', key: 'objectIds', prompt: 'Select objects to copy' },
            { kind: 'point', key: 'from', prompt: 'Point to copy from' },
            { kind: 'point', key: 'to', prompt: 'Point to copy to', base: (input) => input.from, ghost: (input, current) => translation(vec.sub(current, input.from)) }
        ],
        execute: async (session, input) => {
            const objects = requireObjects(session, input.objectIds, 'Copy');
            const vector = input.vector ?? (input.from && input.to ? vec.sub(input.to, input.from) : null);
            if (!vector) {
                throw new EditError('Copy: give a vector, or from and to points.');
            }
            // The move keeps the Guids it is given, so the copies are re-keyed here and added next to the untouched
            // originals: the document keeps both.
            const moved = await session.service.move(objects, vector);
            const copies = moved.map((o) => ({ ...o, Guid: newGuid() }));
            await session.commit({ add: copies }, 'Copy');
            session.select(copies.map((o) => o.Guid));
            return { objectIds: copies.map((o) => o.Guid) };
        }
    },
    {
        name: 'Rotate', aliases: ['RO'], toolName: 'rotate', group: 'Rotate', panel: 'Modify', icon: 'rotate', label: 'Rotate',
        description: 'Rotates objects about the work-plane normal through a center point by an angle in degrees (counter-clockwise seen from the normal side).',
        inputSchema: schema({ objectIds: objectIds(), center: point('Center of rotation'), angle: { type: 'number', description: 'Angle in degrees' }, workPlane }, ['center', 'angle']),
        steps: [
            { kind: 'selectObjects', key: 'objectIds', prompt: 'Select objects to rotate' },
            { kind: 'point', key: 'center', prompt: 'Center of rotation' },
            {
                kind: 'number', key: 'angle', prompt: 'Angle or first reference point', default: 90,
                base: (input) => input.center,
                onPoint: (clicked, input) => {
                    input.reference1 = clicked;
                    return undefined;
                }
            },
            {
                kind: 'point', key: 'reference2', prompt: 'Second reference point',
                when: (input) => input.angle === undefined && !!input.reference1,
                base: (input) => input.center,
                preview: (input, current) => current ? { lines: [[input.reference1, input.center, current]] } : null,
                ghost: (input, current, session) => {
                    const normal = planeOf(input, session).normal;
                    return rotation(input.center, normal, angleAbout(input.center, input.reference1, current, normal));
                }
            }
        ],
        execute: async (session, input) => {
            const objects = requireObjects(session, input.objectIds, 'Rotate');
            const normal = planeOf(input, session).normal;
            const angle = Number.isFinite(input.angle) ? input.angle : (input.reference1 && input.reference2 ? angleAbout(input.center, input.reference1, input.reference2, normal) : null);
            if (angle === null) {
                throw new EditError('Rotate: give an angle, or two reference points.');
            }
            const rotated = await session.service.rotate(objects, input.center, normal, angle);
            await session.commit({ replace: rotated }, 'Rotate');
            return { objectIds: rotated.map((o) => o.Guid), angle };
        }
    },
    {
        name: 'Rotate3D', toolName: 'rotate3d', group: 'Rotate', panel: 'Modify', icon: 'rotate3d', label: 'Rotate about axis',
        description: 'Rotates objects about the axis from axisStart to axisEnd by an angle in degrees (right-hand rule).',
        inputSchema: schema({ objectIds: objectIds(), axisStart: point('Start of the axis'), axisEnd: point('End of the axis'), angle: { type: 'number', description: 'Angle in degrees' } }, ['axisStart', 'axisEnd', 'angle']),
        steps: [
            { kind: 'selectObjects', key: 'objectIds', prompt: 'Select objects to rotate' },
            { kind: 'point', key: 'axisStart', prompt: 'Start of rotation axis' },
            { kind: 'point', key: 'axisEnd', prompt: 'End of rotation axis', base: (input) => input.axisStart },
            { kind: 'number', key: 'angle', prompt: 'Angle', default: 90 }
        ],
        execute: async (session, input) => {
            const objects = requireObjects(session, input.objectIds, 'Rotate3D');
            const axis = vec.sub(input.axisEnd, input.axisStart);
            if (!vec.unit(axis)) {
                throw new EditError('Rotate3D: the axis start and end must differ.');
            }
            const rotated = await session.service.rotate(objects, input.axisStart, axis, input.angle);
            await session.commit({ replace: rotated }, 'Rotate3D');
            return { objectIds: rotated.map((o) => o.Guid) };
        }
    },
    {
        name: 'BooleanUnion', toolName: 'boolean_union', group: 'Boolean', panel: 'Modify', icon: 'booleanUnion', label: 'Boolean union',
        description: 'Unites two or more closed solids (extrusions, polyhedra) into one or more polyhedra; the results take the attributes of their first operand.',
        inputSchema: schema({ objectIds: objectIds('Guids of the solids (at least 2); omitted = the selection'), deleteInput: { type: 'boolean', description: 'Remove the operands (default true)' } }),
        steps: [{ kind: 'selectObjects', key: 'objectIds', prompt: 'Select solids to unite', min: 2, filter: isSolid, ...deleteInputOption }],
        execute: (session, input) => {
            if ((input.objectIds ?? []).length < 2) {
                throw new EditError('BooleanUnion: at least two solids.');
            }
            return runBoolean(session, 'Union', input, input.objectIds, null);
        }
    },
    {
        name: 'BooleanDifference', toolName: 'boolean_difference', group: 'Boolean', panel: 'Modify', icon: 'booleanDifference', label: 'Boolean difference',
        description: 'Subtracts the union of the second set of solids from each solid of the first set.',
        inputSchema: schema({
            objectIds: objectIds('Guids of the solids to subtract from; omitted = the selection'),
            objectIds_Subtract: { type: 'array', items: { type: 'string' }, description: 'Guids of the solids to subtract' },
            deleteInput: { type: 'boolean', description: 'Remove the operands (default true)' }
        }, ['objectIds_Subtract']),
        steps: [
            { kind: 'selectObjects', key: 'objectIds', prompt: 'Select solids to subtract from', filter: isSolid, ...deleteInputOption },
            { kind: 'selectObjects', key: 'objectIds_Subtract', prompt: 'Select solids to subtract', filter: isSolid, ...deleteInputOption }
        ],
        execute: (session, input) => runBoolean(session, 'Difference', input, input.objectIds, input.objectIds_Subtract)
    },
    {
        name: 'BooleanIntersection', toolName: 'boolean_intersection', group: 'Boolean', panel: 'Modify', icon: 'booleanIntersection', label: 'Boolean intersection',
        description: 'Intersects closed solids: with a second set, each solid of the first set with the union of the second; without it, all of objectIds in sequence.',
        inputSchema: schema({
            objectIds: objectIds('Guids of the solids; omitted = the selection'),
            objectIds_Second: { type: 'array', items: { type: 'string' }, description: 'Guids of the second set (optional)' },
            deleteInput: { type: 'boolean', description: 'Remove the operands (default true)' }
        }),
        steps: [
            { kind: 'selectObjects', key: 'objectIds', prompt: 'Select first set of solids', filter: isSolid, ...deleteInputOption },
            { kind: 'selectObjects', key: 'objectIds_Second', prompt: 'Select second set (Enter for none: all in sequence)', min: 0, filter: isSolid, ...deleteInputOption }
        ],
        execute: (session, input) => {
            const second = (input.objectIds_Second ?? []).length > 0 ? input.objectIds_Second : null;
            if (!second && (input.objectIds ?? []).length < 2) {
                throw new EditError('BooleanIntersection: at least two solids.');
            }
            return runBoolean(session, 'Intersection', input, input.objectIds, second);
        }
    },
    {
        name: 'Delete', toolName: 'delete_objects', group: 'Delete', panel: 'Modify', icon: 'delete', label: 'Delete',
        description: 'Deletes objects from the document.',
        inputSchema: schema({ objectIds: objectIds() }),
        steps: [{ kind: 'selectObjects', key: 'objectIds', prompt: 'Select objects to delete' }],
        execute: async (session, input) => {
            const objects = requireObjects(session, input.objectIds, 'Delete');
            await session.commit({ remove: objects.map((o) => o.Guid) }, 'Delete');
            return { removed: objects.map((o) => o.Guid) };
        }
    }
];

// ---- Query and view ----------------------------------------------------------------------------------

function frameOutput(f) {
    return f ? { origin: f.origin, axisX: f.axisX, axisY: f.axisY, normal: f.normal } : null;
}

const queryCommands = [
    {
        name: 'ListObjects', toolName: 'list_objects', group: 'Query', panel: null, icon: 'list', label: 'List objects',
        description: 'Lists the objects of the document: id (Guid), geometry type, name, layer, whether it is selected and whether it is visible (drawn and not hidden by the view range).',
        inputSchema: schema({
            type: { type: 'string', description: 'Only this geometry type (e.g. PolygonalFaceExtrusion)' },
            selectedOnly: { type: 'boolean', description: 'Only the selected objects' },
            visibleOnly: { type: 'boolean', description: 'Only the visible objects' }
        }),
        execute: (session, input) => {
            const selection = new Set(session.getSelection());
            const visible = new Set(session.viewer?.getVisibleReferences() ?? []);
            const objects = session.document.objects
                .map((o) => ({ id: o.Guid, type: typeName(o.Geometry), name: o.Name ?? null, layer: o.Layer ?? null, selected: selection.has(o.Guid), visible: visible.has(o.Guid) }))
                .filter((o) => (!input.type || o.type === input.type) && (!input.selectedOnly || o.selected) && (!input.visibleOnly || o.visible));
            const counts = {};
            objects.forEach((o) => { counts[o.type] = (counts[o.type] ?? 0) + 1; });
            session.terminal?.echo(`${objects.length} object(s): ${Object.entries(counts).map(([type, count]) => `${count} ${type}`).join(', ') || 'none'}`);
            return { objects };
        }
    },
    {
        name: 'SelectObjects', aliases: ['SelAll'], toolName: 'select_objects', group: 'Query', panel: null, icon: 'select', label: 'Select objects',
        description: 'Selects objects by Guid (replacing the selection, or adding with add=true); omitted objectIds selects every object.',
        inputSchema: schema({ objectIds: { type: 'array', items: { type: 'string' }, description: 'Guids to select; omitted = all objects' }, add: { type: 'boolean', description: 'Add to the current selection' } }),
        execute: (session, input) => {
            const ids = Array.isArray(input.objectIds) ? input.objectIds : session.document.objects.map((o) => o.Guid);
            const selection = session.select(input.add ? [...new Set([...session.getSelection(), ...ids])] : ids);
            return { objectIds: selection };
        }
    },
    {
        name: 'GetSelection', toolName: 'get_selection', group: 'Query', panel: null, icon: 'select', label: 'Get selection',
        description: 'Returns the Guids of the selected objects.',
        inputSchema: schema({}),
        execute: (session) => ({ objectIds: session.getSelection() })
    },
    {
        name: 'GetView', toolName: 'get_view', group: 'Query', panel: null, icon: 'view', label: 'Get view',
        description: 'Returns the camera, lighting, settings, active work plane and document coordinate system, and the object count.',
        inputSchema: schema({}),
        execute: (session) => {
            const state = session.getViewState();
            const camera = session.viewer?.getCameraState() ?? null;
            return {
                camera,
                lighting: state.Lighting,
                settings: state.Settings,
                workPlane: frameOutput(session.workPlane),
                documentCoordinateSystem: frameOutput(session.documentFrame),
                objectCount: session.document.objects.length
            };
        }
    },
    {
        name: 'SetWorkPlane', aliases: ['CPlane'], toolName: 'set_work_plane', group: 'View', panel: null, icon: 'workPlane', label: 'Set work plane',
        description: 'Sets the active work plane; omitted plane returns to the XY plane of the document coordinate system.',
        inputSchema: schema({ plane: workPlane }),
        steps: [
            { kind: 'option', key: 'mode', prompt: 'Work plane', options: ['Pick', 'ThreePoint', 'Document'], default: 'Pick' },
            { kind: 'workPlane', key: 'picked', pickOnly: true, when: (input) => input.mode === 'Pick' },
            { kind: 'point', key: 'origin', prompt: 'Origin of work plane', when: (input) => input.mode === 'ThreePoint' },
            { kind: 'point', key: 'pointOnX', prompt: 'Point on X axis', when: (input) => input.mode === 'ThreePoint', base: (input) => input.origin },
            { kind: 'point', key: 'pointInPlane', prompt: 'Point on positive Y side', when: (input) => input.mode === 'ThreePoint', base: (input) => input.origin }
        ],
        execute: (session, input) => {
            let plane = null;
            if (input.plane) {
                plane = frameOfInput(input.plane);
                if (!plane) {
                    throw new EditError('SetWorkPlane: plane needs an origin and two non-parallel axes.');
                }
            } else if (input.picked) {
                plane = input.picked;
            } else if (input.origin && input.pointOnX && input.pointInPlane) {
                plane = frame(input.origin, vec.sub(input.pointOnX, input.origin), vec.sub(input.pointInPlane, input.origin));
                if (!plane) {
                    throw new EditError('SetWorkPlane: the three points are collinear.');
                }
            }
            session.setWorkPlane(plane);
            return { workPlane: frameOutput(session.workPlane) };
        }
    },
    {
        name: 'SetDocumentCoordinateSystem', aliases: ['SetDocumentOrigin'], toolName: 'set_document_coordinate_system', group: 'View', panel: null, icon: 'coordinateSystem', label: 'Set document coordinate system',
        description: 'Moves the document coordinate system (typed x,y,z coordinates follow it; w coordinates stay world): a new origin keeps the axes; origin with axes sets all; nothing returns to World.',
        inputSchema: schema({ origin: point('Origin'), axisX: point('X direction'), axisY: point('A direction in the XY plane') }),
        steps: [
            { kind: 'option', key: 'mode', prompt: 'Document coordinate system', options: ['Origin', 'ThreePoint', 'World'], default: 'Origin' },
            { kind: 'point', key: 'origin', prompt: 'New origin', when: (input) => input.mode !== 'World' },
            { kind: 'point', key: 'pointOnX', prompt: 'Point on X axis', when: (input) => input.mode === 'ThreePoint', base: (input) => input.origin },
            { kind: 'point', key: 'pointInPlane', prompt: 'Point on positive Y side', when: (input) => input.mode === 'ThreePoint', base: (input) => input.origin }
        ],
        execute: (session, input) => {
            let f = WORLD_XY;
            if (input.origin) {
                const axisX = input.axisX ?? (input.pointOnX ? vec.sub(input.pointOnX, input.origin) : session.documentFrame.axisX);
                const axisY = input.axisY ?? (input.pointInPlane ? vec.sub(input.pointInPlane, input.origin) : session.documentFrame.axisY);
                f = frame(input.origin, axisX, axisY);
                if (!f) {
                    throw new EditError('SetDocumentCoordinateSystem: the axes are parallel.');
                }
            }
            session.setDocumentCoordinateSystem(f);
            return { documentCoordinateSystem: frameOutput(session.documentFrame), workPlane: frameOutput(session.workPlane) };
        }
    },
    {
        name: 'SetCamera', toolName: 'set_camera', group: 'View', panel: null, icon: 'camera', label: 'Set camera',
        description: 'Places the camera at a position looking at a target (world coordinates), optionally with a field of view in degrees.',
        inputSchema: schema({ position: point('Camera position'), target: point('Point looked at'), fieldOfView: { type: 'number', description: 'Vertical field of view in degrees' } }, ['position', 'target']),
        steps: [
            { kind: 'point', key: 'position', prompt: 'Camera position' },
            { kind: 'point', key: 'target', prompt: 'Camera target', base: (input) => input.position }
        ],
        execute: (session, input) => {
            if (!session.viewer?.setCameraState({ position: input.position, target: input.target, fieldOfView: input.fieldOfView })) {
                throw new EditError('SetCamera: no viewer.');
            }
            return { camera: session.viewer.getCameraState() };
        }
    },
    {
        name: 'Undo', toolName: 'undo', group: 'View', panel: null, icon: 'undo', label: 'Undo',
        description: 'Undoes the last committed command.',
        inputSchema: schema({}),
        execute: async (session) => ({ undone: await session.undo() })
    },
    {
        name: 'Redo', toolName: 'redo', group: 'View', panel: null, icon: 'redo', label: 'Redo',
        description: 'Redoes the last undone command.',
        inputSchema: schema({}),
        execute: async (session) => ({ redone: await session.redo() })
    },
    {
        name: 'ExportView3D', toolName: 'export_view3d', group: 'View', panel: null, icon: 'export', label: 'Export View3D',
        description: 'Returns the document as View3D JSON with camera, lighting, settings, planes and attributes (or only the geometries with geometryOnly).',
        inputSchema: schema({ selectionOnly: { type: 'boolean', description: 'Only the selected objects' }, geometryOnly: { type: 'boolean', description: 'Only the geometries, without the View3D wrapper and attributes' } }),
        execute: (session, input) => {
            const options = { selectionOnly: !!input.selectionOnly };
            const value = input.geometryOnly ? session.exportGeometry(options) : session.exportView3D(options);
            session.dispatchEvent(new CustomEvent('export', { detail: { value, geometryOnly: !!input.geometryOnly, selectionOnly: !!input.selectionOnly } }));
            return { view3D: input.geometryOnly ? null : value, geometries: input.geometryOnly ? value : null };
        }
    }
];

// The panel groups in their display order.
export const CREATE_GROUPS = ['Point3D', 'Segment3D', 'Polyline3D', 'Triangle3D', 'Plane', 'PolygonalFace3D', 'Extrusion'];
export const MODIFY_GROUPS = ['Move', 'Copy', 'Rotate', 'Boolean', 'Delete'];

export const EDIT_COMMANDS = [...createCommands, ...modifyCommands, ...queryCommands];

// A registry holding every edit command (a host may register its own on top).
export function createEditRegistry() {
    const registry = new CommandRegistry();
    for (const command of EDIT_COMMANDS) {
        registry.register(command);
    }
    return registry;
}
