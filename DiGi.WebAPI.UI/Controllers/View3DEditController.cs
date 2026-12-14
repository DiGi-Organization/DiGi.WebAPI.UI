using DiGi.Geometry.Spatial.Classes;
using DiGi.Geometry.Spatial.Interfaces;
using DiGi.GLTF.Classes;
using DiGi.WebAPI.Classes;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.DependencyInjection;
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading;
using System.Threading.Tasks;

namespace DiGi.WebAPI.UI.Controllers
{
    /// <summary>
    /// Serves the edit mode of the 3D View: the <see cref="View3D"/> document built from uploaded files, its binary glTF
    /// scene, and the Create, Move, Rotate and Boolean operations on <see cref="View3DObject"/> instances.
    /// <para>The browser holds the document; every action is stateless and answers the changed objects only. Points and
    /// vectors are <c>[x, y, z]</c> arrays in world coordinates; a plane is <c>{ "Origin", "AxisX", "AxisY" }</c>.</para>
    /// <para>The class carries no [ApiController]: an upload over the size limit fails form binding, and the action answers
    /// it with its own 413 instead of the automatic 400 of a model-state error.</para>
    /// </summary>
    [Route("view3d/edit")]
    public class View3DEditController : Controller
    {
        private static readonly HashSet<string> geometry3DTypes =
        [
            GLTF.Constants.Geometry3DType.Point3D,
            GLTF.Constants.Geometry3DType.Segment3D,
            GLTF.Constants.Geometry3DType.Segment3DFromMidpoint,
            GLTF.Constants.Geometry3DType.Line3D,
            GLTF.Constants.Geometry3DType.Polyline3D,
            GLTF.Constants.Geometry3DType.Polygon3D,
            GLTF.Constants.Geometry3DType.Rectangle3D,
            GLTF.Constants.Geometry3DType.Triangle3D,
            GLTF.Constants.Geometry3DType.Plane,
            GLTF.Constants.Geometry3DType.PolygonalFace3D,
            GLTF.Constants.Geometry3DType.PolygonalFace3DRectangle,
            GLTF.Constants.Geometry3DType.PolygonalFaceExtrusion,
            GLTF.Constants.Geometry3DType.Box,
        ];

        private readonly SemaphoreSlim semaphoreSlim;

        /// <summary>
        /// Initializes a new instance of the <see cref="View3DEditController"/> class.
        /// </summary>
        /// <param name="semaphoreSlim">The gate shared with the 3D View upload, limiting concurrent conversions to <see cref="Constants.Default.View3DMaxConcurrentConversions"/>.</param>
        public View3DEditController([FromKeyedServices(Constants.Default.View3DGateKey)] SemaphoreSlim semaphoreSlim)
        {
            this.semaphoreSlim = semaphoreSlim;
        }

        /// <summary>
        /// Builds the editable <see cref="View3D"/> document from uploaded JSON files: a View3D file passes through (later
        /// files add their objects), and every DiGi.Geometry geometry becomes a <see cref="View3DObject"/> with a new Guid.
        /// </summary>
        /// <param name="files">The uploaded JSON files (form field <c>files</c>).</param>
        /// <param name="cancellationToken">The token that cancels the request.</param>
        /// <returns>200 with the View3D JSON; 400 no file or invalid JSON (the message names the file); 413 over the upload limit;
        /// 422 when the files hold anything but geometry (the body is the reason); 503 while the gate is held; 500 on failure.</returns>
        [HttpPost("document")]
        [RequestSizeLimit(Constants.Default.View3DMaxUploadBytes)]
        [RequestFormLimits(MultipartBodyLengthLimit = Constants.Default.View3DMaxUploadBytes)]
        public async Task<IActionResult> PostDocumentAsync([FromForm(Name = "files")] List<IFormFile>? files, CancellationToken cancellationToken)
        {
            long? contentLength = HttpContext?.Request?.ContentLength;
            if ((contentLength is not null && contentLength.Value > Constants.Default.View3DMaxUploadBytes) || (files is not null && files.Sum(x => x?.Length ?? 0) > Constants.Default.View3DMaxUploadBytes))
            {
                return StatusCode(StatusCodes.Status413PayloadTooLarge, $"The files exceed the upload limit of {Constants.Default.View3DMaxUploadBytes / (1024 * 1024)} MB.");
            }

            if (files is null || files.Count == 0 || files.TrueForAll(x => x is null))
            {
                return BadRequest("Select one or more JSON files.");
            }

            if (!await semaphoreSlim.WaitAsync(0, cancellationToken))
            {
                return StatusCode(StatusCodes.Status503ServiceUnavailable, "Another request is being converted - try again in a moment.");
            }

            try
            {
                Stopwatch stopwatch = Stopwatch.StartNew();

                List<FormFileJsonNode>? formFileJsonNodes = await DiGi.WebAPI.Create.FormFileJsonNodesAsync(files, cancellationToken);
                if (formFileJsonNodes is null || formFileJsonNodes.Count == 0)
                {
                    return BadRequest("Select one or more JSON files.");
                }

                FormFileJsonNode? formFileJsonNode_Error = formFileJsonNodes.Find(x => x.Error is not null);
                if (formFileJsonNode_Error is not null)
                {
                    return BadRequest(formFileJsonNode_Error.Error);
                }

                View3D? view3D = GLTF.Create.View3D(formFileJsonNodes.ConvertAll(x => x.JsonNode), out string? reason, cancellationToken);

                DiGi.Serilog.Modify.Log("{Type}: document of {FileCount} files, {Objects} objects, refused: {Reason} in {ElapsedMs} ms", nameof(View3DEditController), formFileJsonNodes.Count, view3D?.Objects?.Count ?? 0, reason ?? "-", stopwatch.ElapsedMilliseconds);

                if (view3D is null)
                {
                    // The reason is Nothing drawable or the full type name of the first object that is not geometry.
                    if (reason is null || reason == GLTF.Constants.Reason.NothingDrawable)
                    {
                        return UnprocessableEntity("The files hold no drawable geometry.");
                    }

                    string typeName = reason.Split(',')[0];
                    typeName = typeName.Substring(typeName.LastIndexOf('.') + 1);
                    return UnprocessableEntity($"{typeName} is not geometry: only DiGi.Geometry objects can be edited.");
                }

                return Content(Core.Convert.ToSystem_String(view3D) ?? "{}", "application/json");
            }
            catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
            {
                throw;
            }
            catch (Exception exception)
            {
                DiGi.Serilog.Modify.Log(exception, "{Type}: document failed", nameof(View3DEditController));
                return StatusCode(StatusCodes.Status500InternalServerError, "The files could not be read.");
            }
            finally
            {
                semaphoreSlim.Release();
            }
        }

        /// <summary>
        /// Converts a <see cref="View3D"/> document into one binary glTF scene: one selectable object per <see cref="View3DObject"/>
        /// with its Guid as the reference, planes drawn as their origin and axes.
        /// </summary>
        /// <param name="jsonObject">The View3D JSON.</param>
        /// <param name="cancellationToken">The token that cancels the request.</param>
        /// <returns>200 with <c>model/gltf-binary</c> and the conversion summary header; 204 when nothing is drawable;
        /// 400 without a body; 503 while the gate is held; 500 on failure.</returns>
        [HttpPost("glb")]
        [RequestSizeLimit(Constants.Default.View3DMaxUploadBytes)]
        public async Task<IActionResult> PostGLBAsync([FromBody] JsonObject? jsonObject, CancellationToken cancellationToken)
        {
            if (jsonObject is null)
            {
                return BadRequest("Send a View3D document.");
            }

            if (!await semaphoreSlim.WaitAsync(0, cancellationToken))
            {
                return StatusCode(StatusCodes.Status503ServiceUnavailable, "Another request is being converted - try again in a moment.");
            }

            try
            {
                Stopwatch stopwatch = Stopwatch.StartNew();

                View3D view3D = new(jsonObject);

                GLTFScene? gLTFScene = GLTF.Create.GLTFScene(view3D, Core.Constants.Tolerance.Distance, cancellationToken);

                Dictionary<string, int> drawn = [];
                foreach (View3DObject? view3DObject in view3D.Objects ?? [])
                {
                    string? typeName = view3DObject?.Geometry?.GetType().Name;
                    if (typeName is not null)
                    {
                        drawn[typeName] = drawn.TryGetValue(typeName, out int count) ? count + 1 : 1;
                    }
                }

                string? summary = Core.Convert.ToJson(new GLTFConversionSummary(drawn, null, 0))?.ToJsonString();
                if (summary is not null)
                {
                    Response.Headers[Constants.Default.View3DSummaryHeaderName] = summary;
                }

                byte[]? bytes = gLTFScene is null || (gLTFScene.Nodes?.Count ?? 0) == 0 ? null : GLTF.Convert.ToSystem_Bytes(gLTFScene, true);

                DiGi.Serilog.Modify.Log("{Type}: glb of {Objects} objects, {GlbBytes} bytes in {ElapsedMs} ms", nameof(View3DEditController), view3D.Objects?.Count ?? 0, bytes?.Length ?? 0, stopwatch.ElapsedMilliseconds);

                if (bytes is null || bytes.Length == 0)
                {
                    return NoContent();
                }

                return File(bytes, "model/gltf-binary", "scene.glb");
            }
            catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
            {
                throw;
            }
            catch (Exception exception)
            {
                DiGi.Serilog.Modify.Log(exception, "{Type}: glb failed", nameof(View3DEditController));
                return StatusCode(StatusCodes.Status500InternalServerError, "The document could not be converted.");
            }
            finally
            {
                semaphoreSlim.Release();
            }
        }

        /// <summary>
        /// Creates one <see cref="View3DObject"/> through <see cref="GLTF.Create.Geometry3D"/>.
        /// </summary>
        /// <param name="jsonObject">The request: <c>{ "Type", "Points": [[x, y, z], …], "Plane"?, "Vector"?, "Source"? (View3DObject), "Name"?, "Layer"? }</c>;
        /// <c>Type</c> is one of the case-sensitive <see cref="GLTF.Constants.Geometry3DType"/> names.</param>
        /// <returns>200 with the View3DObject JSON (new Guid); 400 no body, an unknown type or a malformed point;
        /// 422 when the input makes no valid geometry (collinear, non-coplanar, too few points, …).</returns>
        [HttpPost("create")]
        public IActionResult PostCreate([FromBody] JsonObject? jsonObject)
        {
            if (jsonObject is null)
            {
                return BadRequest("Send a create request.");
            }

            string? type = jsonObject["Type"] is JsonValue jsonValue_Type && jsonValue_Type.TryGetValue(out string? value) ? value : null;
            if (type is null || !geometry3DTypes.Contains(type))
            {
                return BadRequest($"Unknown geometry type '{type}'.");
            }

            List<Point3D>? point3Ds = Point3Ds(jsonObject["Points"]);
            if (point3Ds is null)
            {
                return BadRequest("Points must be an array of [x, y, z] arrays.");
            }

            Plane? plane = null;
            if (jsonObject["Plane"] is JsonNode jsonNode_Plane)
            {
                plane = Plane(jsonNode_Plane);
                if (plane is null)
                {
                    return BadRequest("Plane must be { \"Origin\", \"AxisX\", \"AxisY\" } with two non-parallel axes.");
                }
            }

            Vector3D? vector3D = null;
            if (jsonObject["Vector"] is JsonNode jsonNode_Vector)
            {
                vector3D = Vector3D(jsonNode_Vector);
                if (vector3D is null)
                {
                    return BadRequest("Vector must be an [x, y, z] array.");
                }
            }

            IGeometry3D? source = null;
            if (jsonObject["Source"] is JsonObject jsonObject_Source)
            {
                source = new View3DObject(jsonObject_Source).Geometry;
                if (source is null)
                {
                    return BadRequest("Source must be a View3DObject with geometry.");
                }
            }

            IGeometry3D? geometry3D = GLTF.Create.Geometry3D(type, point3Ds, plane, vector3D, source, Core.Constants.Tolerance.Distance);

            string? name = jsonObject["Name"] is JsonValue jsonValue_Name && jsonValue_Name.TryGetValue(out string? value_Name) ? value_Name : null;
            string? layer = jsonObject["Layer"] is JsonValue jsonValue_Layer && jsonValue_Layer.TryGetValue(out string? value_Layer) ? value_Layer : null;

            View3DObject? view3DObject = GLTF.Create.View3DObject(geometry3D, name, layer);

            DiGi.Serilog.Modify.Log("{Type}: create {GeometryType} from {PointCount} points: {Created}", nameof(View3DEditController), type, point3Ds.Count, view3DObject is not null);

            if (view3DObject is null)
            {
                return UnprocessableEntity($"The input makes no valid {type}.");
            }

            return Content(Core.Convert.ToSystem_String(view3DObject) ?? "{}", "application/json");
        }

        /// <summary>
        /// Moves <see cref="View3DObject"/> instances by a vector; Guids and attributes are kept.
        /// </summary>
        /// <param name="jsonObject">The request: <c>{ "Objects": [View3DObject, …], "Vector": [x, y, z] }</c>.</param>
        /// <returns>200 with <c>{ "Objects": [...] }</c> in request order; 400 no objects or a malformed vector;
        /// 422 when an object cannot be transformed.</returns>
        [HttpPost("move")]
        public IActionResult PostMove([FromBody] JsonObject? jsonObject)
        {
            List<View3DObject>? view3DObjects = View3DObjects(jsonObject?["Objects"]);
            if (view3DObjects is null || view3DObjects.Count == 0)
            {
                return BadRequest("Objects must be a non-empty array of View3DObject.");
            }

            Vector3D? vector3D = Vector3D(jsonObject?["Vector"]);
            if (vector3D is null)
            {
                return BadRequest("Vector must be an [x, y, z] array.");
            }

            return Transform(view3DObjects, Geometry.Spatial.Create.Transform3D.Translation(vector3D), "move");
        }

        /// <summary>
        /// Rotates <see cref="View3DObject"/> instances about an axis through an origin; Guids and attributes are kept.
        /// </summary>
        /// <param name="jsonObject">The request: <c>{ "Objects": [View3DObject, …], "Origin": [x, y, z], "Axis": [x, y, z], "Angle" }</c>,
        /// the angle in degrees, counter-clockwise looking against the axis.</param>
        /// <returns>200 with <c>{ "Objects": [...] }</c> in request order; 400 no objects, a malformed point, a zero axis or no angle;
        /// 422 when an object cannot be transformed.</returns>
        [HttpPost("rotate")]
        public IActionResult PostRotate([FromBody] JsonObject? jsonObject)
        {
            List<View3DObject>? view3DObjects = View3DObjects(jsonObject?["Objects"]);
            if (view3DObjects is null || view3DObjects.Count == 0)
            {
                return BadRequest("Objects must be a non-empty array of View3DObject.");
            }

            Point3D? origin = Point3D(jsonObject?["Origin"]);
            Vector3D? axis = Vector3D(jsonObject?["Axis"]);
            if (origin is null || axis is null || axis.Length <= Core.Constants.Tolerance.Distance)
            {
                return BadRequest("Origin and a non-zero Axis must be [x, y, z] arrays.");
            }

            double? angle = Number(jsonObject?["Angle"]);
            if (angle is null)
            {
                return BadRequest("Angle must be a number of degrees.");
            }

            return Transform(view3DObjects, Geometry.Spatial.Create.Transform3D.Rotation(origin, axis.Unit, angle.Value * Math.PI / 180.0), "rotate");
        }

        /// <summary>
        /// Combines closed solids (<see cref="PolygonalFaceExtrusion"/>, <see cref="Polyhedron"/>) by a Boolean operation. Results
        /// are new <see cref="View3DObject"/> instances carrying the attributes of their first operand.
        /// </summary>
        /// <param name="operation">The operation: <c>Union</c> (all of <c>Objects</c>), <c>Intersection</c> (with <c>Objects_Second</c>
        /// each part of <c>Objects</c> intersected with the union of the second set, otherwise all of <c>Objects</c> in sequence) or
        /// <c>Difference</c> (each of <c>Objects</c> minus the union of <c>Objects_Second</c>).</param>
        /// <param name="jsonObject">The request: <c>{ "Objects": [View3DObject, …], "Objects_Second"?: [View3DObject, …] }</c>.</param>
        /// <returns>200 with <c>{ "Objects": [results], "Removed": [Guid, …] }</c> (Removed = every operand); 400 an unknown operation,
        /// fewer than two operands or a Difference without a second set; 422 when an operand is not a closed solid or the result is empty.</returns>
        [HttpPost("boolean")]
        public IActionResult PostBoolean([FromQuery(Name = "operation")] string? operation, [FromBody] JsonObject? jsonObject)
        {
            List<View3DObject>? view3DObjects = View3DObjects(jsonObject?["Objects"]);
            if (view3DObjects is null || view3DObjects.Count == 0)
            {
                return BadRequest("Objects must be a non-empty array of View3DObject.");
            }

            List<View3DObject>? view3DObjects_Second = null;
            if (jsonObject?["Objects_Second"] is JsonNode jsonNode_Second)
            {
                view3DObjects_Second = View3DObjects(jsonNode_Second);
                if (view3DObjects_Second is null || view3DObjects_Second.Count == 0)
                {
                    return BadRequest("Objects_Second must be a non-empty array of View3DObject.");
                }
            }

            int count = view3DObjects.Count + (view3DObjects_Second?.Count ?? 0);
            if (count < 2)
            {
                return BadRequest("A Boolean operation needs at least two operands.");
            }

            List<View3DObject>? result;
            switch (operation)
            {
                case "Union":
                    result = GLTF.Query.Union([.. view3DObjects, .. view3DObjects_Second ?? []], Core.Constants.Tolerance.Distance);
                    break;

                case "Intersection":
                    result = GLTF.Query.Intersection(view3DObjects, view3DObjects_Second, Core.Constants.Tolerance.Distance);
                    break;

                case "Difference":
                    if (view3DObjects_Second is null)
                    {
                        return BadRequest("Difference needs Objects_Second (the objects to subtract).");
                    }

                    result = GLTF.Query.Difference(view3DObjects, view3DObjects_Second, Core.Constants.Tolerance.Distance);
                    break;

                default:
                    return BadRequest($"Unknown operation '{operation}' - use Union, Intersection or Difference.");
            }

            DiGi.Serilog.Modify.Log("{Type}: boolean {Operation} of {Operands} operands: {Results} results", nameof(View3DEditController), operation, count, result?.Count ?? -1);

            if (result is null)
            {
                return UnprocessableEntity("Every operand must be a closed solid (an extrusion or a polyhedron).");
            }

            if (result.Count == 0)
            {
                return UnprocessableEntity($"The {operation} is empty.");
            }

            JsonArray jsonArray_Removed = [];
            foreach (View3DObject view3DObject in view3DObjects.Concat(view3DObjects_Second ?? []))
            {
                jsonArray_Removed.Add(view3DObject.Guid.ToString());
            }

            JsonObject jsonObject_Result = new()
            {
                ["Objects"] = JsonArray(result),
                ["Removed"] = jsonArray_Removed,
            };

            return Content(jsonObject_Result.ToJsonString(), "application/json");
        }

        private IActionResult Transform(List<View3DObject> view3DObjects, Geometry.Spatial.Classes.Transform3D? transform3D, string operation)
        {
            if (transform3D is null)
            {
                return BadRequest("The transformation is not valid.");
            }

            List<View3DObject> result = [];
            foreach (View3DObject view3DObject in view3DObjects)
            {
                View3DObject? view3DObject_Transformed = GLTF.Query.Transform(view3DObject, transform3D);
                if (view3DObject_Transformed is null)
                {
                    return UnprocessableEntity($"{view3DObject.Geometry?.GetType().Name ?? "An object"} ({view3DObject.Guid}) cannot be transformed.");
                }

                result.Add(view3DObject_Transformed);
            }

            DiGi.Serilog.Modify.Log("{Type}: {Operation} of {Objects} objects", nameof(View3DEditController), operation, result.Count);

            JsonObject jsonObject_Result = new()
            {
                ["Objects"] = JsonArray(result),
            };

            return Content(jsonObject_Result.ToJsonString(), "application/json");
        }

        private static JsonArray JsonArray(IEnumerable<View3DObject> view3DObjects)
        {
            JsonArray result = [];
            foreach (View3DObject view3DObject in view3DObjects)
            {
                result.Add(Core.Convert.ToJson(view3DObject));
            }

            return result;
        }

        private static List<View3DObject>? View3DObjects(JsonNode? jsonNode)
        {
            if (jsonNode is not JsonArray jsonArray)
            {
                return null;
            }

            List<View3DObject> result = [];
            foreach (JsonNode? jsonNode_Item in jsonArray)
            {
                if (jsonNode_Item is not JsonObject jsonObject)
                {
                    return null;
                }

                View3DObject view3DObject = new(jsonObject);
                if (view3DObject.Geometry is null)
                {
                    return null;
                }

                result.Add(view3DObject);
            }

            return result;
        }

        // A number of any backing: parsed request bodies hold JsonElement values, nodes built in code hold CLR numbers.
        private static double? Number(JsonNode? jsonNode)
        {
            if (jsonNode is not JsonValue jsonValue || jsonValue.GetValueKind() != JsonValueKind.Number)
            {
                return null;
            }

            double value = JsonSerializer.Deserialize<double>(jsonValue);
            return double.IsFinite(value) ? value : null;
        }

        private static double[]? Values(JsonNode? jsonNode)
        {
            if (jsonNode is not JsonArray jsonArray || jsonArray.Count != 3)
            {
                return null;
            }

            double[] result = new double[3];
            for (int i = 0; i < 3; i++)
            {
                double? value = Number(jsonArray[i]);
                if (value is null)
                {
                    return null;
                }

                result[i] = value.Value;
            }

            return result;
        }

        private static Point3D? Point3D(JsonNode? jsonNode)
        {
            double[]? values = Values(jsonNode);
            return values is null ? null : new Point3D(values[0], values[1], values[2]);
        }

        private static Vector3D? Vector3D(JsonNode? jsonNode)
        {
            double[]? values = Values(jsonNode);
            return values is null ? null : new Vector3D(values[0], values[1], values[2]);
        }

        private static List<Point3D>? Point3Ds(JsonNode? jsonNode)
        {
            if (jsonNode is null)
            {
                return [];
            }

            if (jsonNode is not JsonArray jsonArray)
            {
                return null;
            }

            List<Point3D> result = [];
            foreach (JsonNode? jsonNode_Point in jsonArray)
            {
                Point3D? point3D = Point3D(jsonNode_Point);
                if (point3D is null)
                {
                    return null;
                }

                result.Add(point3D);
            }

            return result;
        }

        private static Plane? Plane(JsonNode? jsonNode)
        {
            if (jsonNode is not JsonObject jsonObject)
            {
                return null;
            }

            Point3D? origin = Point3D(jsonObject["Origin"]);
            Vector3D? axisX = Vector3D(jsonObject["AxisX"]);
            Vector3D? axisY = Vector3D(jsonObject["AxisY"]);
            if (origin is null || axisX is null || axisY is null)
            {
                return null;
            }

            Vector3D? normal = axisX.CrossProduct(axisY);
            if (normal is null || normal.Length <= Core.Constants.Tolerance.Distance)
            {
                return null;
            }

            return new Plane(origin, axisX.Unit, normal.CrossProduct(axisX)?.Unit);
        }
    }
}
