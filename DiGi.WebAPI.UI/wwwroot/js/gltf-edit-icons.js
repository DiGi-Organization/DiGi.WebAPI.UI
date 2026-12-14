// Owner: DiGi.GLTF.WebAPI (DiGi.GLTF.WebAPI/wwwroot/js/gltf-edit-icons.js). Edit this file ONLY here: every
// host receives a build-time copy (CopyGLTFViewerAssets target, DiGi.GLTF.WebAPI README.md), so an edit made
// in a copy is overwritten by the next build.
//
// DiGi.GLTF.WebAPI - the icons of the 3D View edit commands and panel groups (DiGi.GLTF.WebAPI#3): inline SVG,
// 24 x 24, stroke="currentColor", stroke width 2, round caps and joins - the style of the panel toggles. The map
// holds the inner markup; editIcon(name) wraps it in the <svg> element.

const SHAPES = {
    // Create
    point: '<circle cx="12" cy="12" r="3" fill="currentColor"/><path d="M12 4v3M12 17v3M4 12h3M17 12h3"/>',
    segment: '<path d="M5 19 19 5"/><circle cx="5" cy="19" r="1.6" fill="currentColor"/><circle cx="19" cy="5" r="1.6" fill="currentColor"/>',
    segmentMidpoint: '<path d="M5 19 19 5"/><circle cx="12" cy="12" r="2.2"/><circle cx="19" cy="5" r="1.6" fill="currentColor"/>',
    line: '<path d="M2 22 22 2" stroke-dasharray="2 3"/><path d="M7 17 17 7"/>',
    polyline: '<path d="M3 18 9 7l5 9 7-11"/>',
    polygon: '<path d="M12 3 21 10l-3.5 10h-11L3 10z"/>',
    rectangle: '<rect x="4" y="6" width="16" height="12" rx="0.5"/>',
    triangle: '<path d="M12 4 21 20H3z"/>',
    plane: '<path d="M4 16 12 20l8-4-8-4z"/><path d="M12 16V5" stroke="#3e63dd"/><path d="m12 16 6-3" stroke="#e5484d"/><path d="m12 16-6-3" stroke="#30a46c"/>',
    planeThreePoint: '<path d="M4 17 12 21l8-4-8-4z"/><circle cx="12" cy="17" r="1.5" fill="currentColor"/><circle cx="18" cy="5" r="1.5" fill="currentColor"/><circle cx="6" cy="5" r="1.5" fill="currentColor"/>',
    planeNormal: '<path d="M4 17 12 21l8-4-8-4z"/><path d="M12 17V4M9 7l3-3 3 3"/>',
    planeObject: '<path d="M4 17 12 21l8-4-8-4z"/><path d="M8 4h8l-2 5H6z"/><path d="M11 9v6" stroke-dasharray="1.5 2"/>',
    face: '<path d="M4 8 12 4l8 5-2 10H6z" fill="currentColor" fill-opacity="0.25"/>',
    faceFromPolygon: '<path d="M4 8 12 4l8 5-2 10H6z" fill="currentColor" fill-opacity="0.25"/><path d="M8 11h8M8 14h8" stroke-width="1.5"/>',
    faceRectangle: '<rect x="4" y="6" width="16" height="12" fill="currentColor" fill-opacity="0.25"/>',
    extrude: '<path d="M4 17l8 4 8-4-8-4z" fill="currentColor" fill-opacity="0.25"/><path d="M12 13V3M9 6l3-3 3 3"/>',
    box: '<path d="M12 3 20 7.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/>',
    // Modify
    move: '<path d="M12 2v20M2 12h20M12 2 9 5M12 2l3 3M12 22l-3-3M12 22l3-3M2 12l3-3M2 12l3 3M22 12l-3-3M22 12l-3 3"/>',
    copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    rotate: '<path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v5h-5"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/>',
    rotate3d: '<ellipse cx="12" cy="12" rx="9" ry="4"/><path d="M12 2v20" stroke-dasharray="2 2.5"/><path d="m19 9 2 3-3.5.5"/>',
    booleanUnion: '<path d="M4 9h7V4h9v11h-7v5H4z" fill="currentColor" fill-opacity="0.25"/>',
    booleanDifference: '<path d="M4 9h7v6h4v5H4z" fill="currentColor" fill-opacity="0.25"/><path d="M11 4h9v11h-9z" stroke-dasharray="2 2"/>',
    booleanIntersection: '<path d="M11 9h4v6h-4z" fill="currentColor" fill-opacity="0.45"/><path d="M4 9h11v11H4zM11 4h9v11h-9z" stroke-dasharray="2 2"/>',
    delete: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
    // Query and view (command line)
    list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    select: '<path d="M4 3l6 17 2.5-7.5L20 10z"/>',
    view: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    workPlane: '<path d="M3 15 12 20l9-5-9-5z"/><path d="M12 15V4" stroke="#3e63dd"/>',
    coordinateSystem: '<path d="M5 19V5" stroke="#30a46c"/><path d="M5 19h14" stroke="#e5484d"/><path d="m5 19 6-6" stroke="#3e63dd"/>',
    camera: '<path d="M3 7h4l2-3h6l2 3h4v12H3z"/><circle cx="12" cy="13" r="3.5"/>',
    undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
    redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>',
    export: '<path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 15v5h14v-5"/>',
    // Panel groups (a group with several commands shows its first command's icon unless listed here)
    groupPoint3D: '<circle cx="12" cy="12" r="3" fill="currentColor"/><path d="M12 4v3M12 17v3M4 12h3M17 12h3"/>',
    groupSegment3D: '<path d="M5 19 19 5"/><circle cx="5" cy="19" r="1.6" fill="currentColor"/><circle cx="19" cy="5" r="1.6" fill="currentColor"/>',
    groupPolyline3D: '<path d="M3 18 9 7l5 9 7-11"/>',
    groupTriangle3D: '<path d="M12 4 21 20H3z"/>',
    groupPlane: '<path d="M4 16 12 20l8-4-8-4z"/><path d="M12 16V5" stroke="#3e63dd"/><path d="m12 16 6-3" stroke="#e5484d"/><path d="m12 16-6-3" stroke="#30a46c"/>',
    groupPolygonalFace3D: '<path d="M4 8 12 4l8 5-2 10H6z" fill="currentColor" fill-opacity="0.25"/>',
    groupExtrusion: '<path d="M12 3 20 7.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/>',
    groupMove: '<path d="M12 2v20M2 12h20M12 2 9 5M12 2l3 3M12 22l-3-3M12 22l3-3M2 12l3-3M2 12l3 3M22 12l-3-3M22 12l-3 3"/>',
    groupRotate: '<path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v5h-5"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/>',
    groupBoolean: '<path d="M4 9h7V4h9v11h-7v5H4z" fill="currentColor" fill-opacity="0.25"/>',
    groupDelete: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>'
};

export const EDIT_ICONS = Object.freeze({ ...SHAPES });

// The <svg> markup of an icon (an unknown name gives an empty frame).
export function editIcon(name, size = 20) {
    const shape = SHAPES[name] ?? '<rect x="4" y="4" width="16" height="16" rx="2" stroke-dasharray="2 2"/>';
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${shape}</svg>`;
}
