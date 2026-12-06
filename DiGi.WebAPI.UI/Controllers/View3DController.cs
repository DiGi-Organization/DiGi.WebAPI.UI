using DiGi.GLTF.Classes;
using DiGi.WebAPI.Classes;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.DependencyInjection;
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Text.Json.Nodes;
using System.Threading;
using System.Threading.Tasks;

namespace DiGi.WebAPI.UI.Controllers
{
    /// <summary>
    /// Serves the 3D View: the page, and the conversion of uploaded JSON files into one binary glTF scene drawing every
    /// geometry and visual object found in them.
    /// <para>The class carries no [ApiController]: an upload over the size limit fails form binding, and the action answers
    /// it with its own 413 instead of the automatic 400 of a model-state error.</para>
    /// </summary>
    [Route("view3d")]
    public class View3DController : Controller
    {
        private readonly SemaphoreSlim semaphoreSlim;

        /// <summary>
        /// Initializes a new instance of the <see cref="View3DController"/> class.
        /// </summary>
        /// <param name="semaphoreSlim">The gate limiting concurrent conversions to <see cref="Constants.Default.View3DMaxConcurrentConversions"/>.</param>
        public View3DController([FromKeyedServices(Constants.Default.View3DGateKey)] SemaphoreSlim semaphoreSlim)
        {
            this.semaphoreSlim = semaphoreSlim;
        }

        /// <summary>
        /// Returns the 3D View page (Views/View3D/Index.cshtml).
        /// </summary>
        /// <returns>An <see cref="IActionResult"/> holding the page.</returns>
        [HttpGet("")]
        public IActionResult Index()
        {
            return View();
        }

        /// <summary>
        /// Converts the uploaded JSON files into one binary glTF scene. Every geometry and visual object found anywhere in
        /// the files is drawn; its reference is "&lt;file index&gt;:&lt;JSON Pointer&gt;" and its properties are its JSON.
        /// </summary>
        /// <param name="files">The uploaded JSON files, in the order the page lists them (form field "files").</param>
        /// <param name="cancellationToken">A token cancelled when the client disconnects.</param>
        /// <returns>
        /// 200 with the scene as model/gltf-binary and the compact JSON of the <see cref="GLTFConversionSummary"/> in the
        /// <see cref="Constants.Default.View3DSummaryHeaderName"/> header; 204 (summary header set) when nothing is drawable;
        /// 400 when no file was sent or a file is not valid JSON (the message names the file); 413 when the upload exceeds
        /// <see cref="Constants.Default.View3DMaxUploadBytes"/>; 503 while <see cref="Constants.Default.View3DMaxConcurrentConversions"/>
        /// other conversions run; 500 when the conversion fails.
        /// </returns>
        [HttpPost("glb")]
        [RequestSizeLimit(Constants.Default.View3DMaxUploadBytes)]
        [RequestFormLimits(MultipartBodyLengthLimit = Constants.Default.View3DMaxUploadBytes)]
        public async Task<IActionResult> PostGLBAsync([FromForm(Name = "files")] List<IFormFile>? files, CancellationToken cancellationToken)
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
                return StatusCode(StatusCodes.Status503ServiceUnavailable, "Another upload is being converted - try again in a moment.");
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

                List<JsonNode?> jsonNodes = formFileJsonNodes.ConvertAll(x => x.JsonNode);

                GLTFScene? gLTFScene = GLTF.Create.GLTFScene(jsonNodes, Constants.Default.View3DSceneName, out GLTFConversionSummary? gLTFConversionSummary, cancellationToken: cancellationToken);

                string? summary = Core.Convert.ToJson(gLTFConversionSummary)?.ToJsonString();
                if (summary is not null)
                {
                    Response.Headers[Constants.Default.View3DSummaryHeaderName] = summary;
                }

                byte[]? bytes = gLTFScene is null ? null : GLTF.Convert.ToSystem_Bytes(gLTFScene, true);

                int drawn = gLTFConversionSummary?.Drawn?.Values.Sum() ?? 0;
                int notDrawn = gLTFConversionSummary?.NotDrawn?.Values.Sum() ?? 0;
                int hidden = gLTFConversionSummary?.Hidden ?? 0;
                long bytesUploaded = files.Sum(x => x?.Length ?? 0);
                DiGi.Serilog.Modify.Log("{Type}: {FileCount} files, {Bytes} bytes, {Drawn} drawn, {NotDrawn} not drawn, {Hidden} hidden, {GlbBytes} glb bytes in {ElapsedMs} ms", nameof(View3DController), formFileJsonNodes.Count, bytesUploaded, drawn, notDrawn, hidden, bytes?.Length ?? 0, stopwatch.ElapsedMilliseconds);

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
                DiGi.Serilog.Modify.Log(exception, "{Type}: conversion failed", nameof(View3DController));
                return StatusCode(StatusCodes.Status500InternalServerError, "The files could not be converted.");
            }
            finally
            {
                semaphoreSlim.Release();
            }
        }
    }
}
