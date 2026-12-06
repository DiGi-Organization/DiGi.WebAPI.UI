// Owner: DiGi.WebAPI (DiGi.WebAPI/wwwroot/js/http-refusal.js). Edit this file ONLY there: DiGi.GIS.WebAPI.UI,
// DiGi.WebAPI.UI and DiGi.GLTF.WebAPI receive a build-time copy (CopyDiGiWebAssets target, DiGi.WebAPI
// README.md), so an edit made in a copy is overwritten by the next build. This header ends at the first
// blank line; the text below it is the DiGi.GIS.WebAPI.UI original, unchanged.
// TODO [DiGiWebAssetsMove]: until DiGi.GIS.WebAPI.UI#99 switches that project to the copy target, the
// DiGi.WebAPI.xUnit fact DiGiWebAssets_GISCopiesIdentical holds the text below identical to its copy there.

// DiGi.GIS.WebAPI.UI — the text of a refused request, shared by the viewer host (gltf-viewer.js) and the
// analysis panels (solar-tools.js, solar-job.js). The controllers answer a refusal as a JSON list of
// messages, a problem document or plain text.

export async function refusalMessage(response) {
    let text = '';
    try {
        text = (await response.text()).trim();
    } catch {
        text = '';
    }
    try {
        const json = JSON.parse(text);
        if (Array.isArray(json) && json.length > 0) {
            return json.join(' ');
        }
        if (typeof json === 'string' && json) {
            return json;
        }
        if (json && (json.detail || json.title)) {
            return json.detail || json.title;
        }
    } catch {
        // Not JSON: plain text below.
    }
    return text ? text.slice(0, 500) : `The request failed (HTTP ${response.status}).`;
}
