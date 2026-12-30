using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.ResponseCompression;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Serilog;
using Serilog.Extensions.Logging;
using System.Linq;
using System.Threading;

WebApplicationBuilder webApplicationBuilder = WebApplication.CreateBuilder(args);

// File log: under IIS the console output of ILogger is discarded, so the application's ILogger output goes to the
// daily file of DiGi.Serilog, logs\log-yyyyMMdd.txt beside the application. The IIS application pool identity needs
// write access to that folder. Framework categories are kept at warnings, or every request would be logged; the rules
// name the Serilog provider because AddSerilog registers a provider-specific rule letting every category through.
Serilog.Core.Logger? logger = DiGi.Serilog.Settings.LoggerManager.GetLogger(typeof(Program).Assembly);
if (logger is not null)
{
    webApplicationBuilder.Logging.AddSerilog(logger);
    webApplicationBuilder.Logging.AddFilter<SerilogLoggerProvider>("Microsoft", LogLevel.Warning);
    webApplicationBuilder.Logging.AddFilter<SerilogLoggerProvider>("System", LogLevel.Warning);
}

// One gate for the 3D View conversions: a request over the limit is refused with 503 rather than queued. Keyed, so
// nothing else resolving a SemaphoreSlim receives it.
webApplicationBuilder.Services.AddKeyedSingleton(DiGi.WebAPI.UI.Constants.Default.View3DGateKey, new SemaphoreSlim(DiGi.WebAPI.UI.Constants.Default.View3DMaxConcurrentConversions, DiGi.WebAPI.UI.Constants.Default.View3DMaxConcurrentConversions));

// The upload limit of the 3D View: [RequestSizeLimit] on the action bounds the request body, the form options bound the
// multipart body (128 MB by default); both follow the site constant.
webApplicationBuilder.Services.Configure<FormOptions>(formOptions =>
{
    formOptions.MultipartBodyLengthLimit = DiGi.WebAPI.UI.Constants.Default.View3DMaxUploadBytes;
});

// Compress binary glTF payloads (their JSON chunk with object properties compresses very well).
webApplicationBuilder.Services.AddResponseCompression(responseCompressionOptions =>
{
    responseCompressionOptions.EnableForHttps = true;
    responseCompressionOptions.MimeTypes = ResponseCompressionDefaults.MimeTypes.Concat(["model/gltf-binary"]);
});

// Sign-in (DiGi.WebAPI.UI#6): the relay of DiGi.User.WebAPI.UI - /login, user/login, user/me, user/session,
// user/session/refresh, user/logout - with this host's own host-only HttpOnly cookie. Its UserController is found as an
// application part of the referenced assembly; this registers the HTTP client it relays through.
await DiGi.User.WebAPI.UI.Modify.InitializeAsync(webApplicationBuilder.Services);

// The settings tabs this host offers (D50): all three of them, so no settings tab answers 404 here and the
// Profile menu shows exactly Account, Integrations and Nodes.
webApplicationBuilder.Services.Configure<DiGi.User.WebAPI.UI.Classes.UserWebAPIUIOptions>(userWebAPIUIOptions => userWebAPIUIOptions.SettingsTabs =
[
    DiGi.User.WebAPI.UI.Constants.SettingsTab.Account,
    DiGi.User.WebAPI.UI.Constants.SettingsTab.Integrations,
    DiGi.User.WebAPI.UI.Constants.SettingsTab.Nodes
]);

// This site has no map: Show on map of the Nodes tab opens the results map of the GIS site, where the visitor
// may have to sign in (DiGi.GIS.WebAPI.UI#105).
webApplicationBuilder.Services.Configure<DiGi.User.WebAPI.UI.Classes.UserWebAPIUIOptions>(userWebAPIUIOptions => userWebAPIUIOptions.ResultsMapUrl = "https://gis.digiproject.uk/nodes/map");

webApplicationBuilder.Services.AddControllersWithViews();

WebApplication webApplication = webApplicationBuilder.Build();

webApplication.UseForwardedHeaders(new ForwardedHeadersOptions
{
    ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto
});

if (!webApplication.Environment.IsDevelopment())
{
    webApplication.UseExceptionHandler("/error");
    webApplication.UseHsts();
}

webApplication.UseHttpsRedirection();
webApplication.UseResponseCompression();
webApplication.UseStaticFiles();
webApplication.UseRouting();

webApplication.MapControllers();

webApplication.Run();
