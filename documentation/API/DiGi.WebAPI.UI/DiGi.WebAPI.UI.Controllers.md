#### [DiGi\.WebAPI\.UI](DiGi.WebAPI.UI.Overview.md 'DiGi\.WebAPI\.UI\.Overview')

## DiGi\.WebAPI\.UI\.Controllers Namespace
### Classes

<a name='DiGi.WebAPI.UI.Controllers.HomeController'></a>

## HomeController Class

Serves the landing pages of digi\.digiproject\.uk: the main menu, About and the error page\.

```csharp
public class HomeController : Microsoft.AspNetCore.Mvc.Controller
```

Inheritance [System\.Object](https://learn.microsoft.com/en-us/dotnet/api/system.object 'System\.Object') → [Microsoft\.AspNetCore\.Mvc\.ControllerBase](https://learn.microsoft.com/en-us/dotnet/api/microsoft.aspnetcore.mvc.controllerbase 'Microsoft\.AspNetCore\.Mvc\.ControllerBase') → [Microsoft\.AspNetCore\.Mvc\.Controller](https://learn.microsoft.com/en-us/dotnet/api/microsoft.aspnetcore.mvc.controller 'Microsoft\.AspNetCore\.Mvc\.Controller') → HomeController
### Constructors

<a name='DiGi.WebAPI.UI.Controllers.HomeController.HomeController()'></a>

## HomeController\(\) Constructor

Initializes a new instance of the [HomeController](DiGi.WebAPI.UI.Controllers.md#DiGi.WebAPI.UI.Controllers.HomeController 'DiGi\.WebAPI\.UI\.Controllers\.HomeController') class\.

The landing pages carry no data of their own, so nothing is injected here.

```csharp
public HomeController();
```
### Methods

<a name='DiGi.WebAPI.UI.Controllers.HomeController.About()'></a>

## HomeController\.About\(\) Method

Returns the About page\.

```csharp
public Microsoft.AspNetCore.Mvc.IActionResult About();
```

#### Returns
[Microsoft\.AspNetCore\.Mvc\.IActionResult](https://learn.microsoft.com/en-us/dotnet/api/microsoft.aspnetcore.mvc.iactionresult 'Microsoft\.AspNetCore\.Mvc\.IActionResult')  
An [Microsoft\.AspNetCore\.Mvc\.IActionResult](https://learn.microsoft.com/en-us/dotnet/api/microsoft.aspnetcore.mvc.iactionresult 'Microsoft\.AspNetCore\.Mvc\.IActionResult') holding the About view\.

<a name='DiGi.WebAPI.UI.Controllers.HomeController.Error()'></a>

## HomeController\.Error\(\) Method

Returns the error page the exception handler re\-executes outside the Development environment\.

```csharp
public Microsoft.AspNetCore.Mvc.IActionResult Error();
```

#### Returns
[Microsoft\.AspNetCore\.Mvc\.IActionResult](https://learn.microsoft.com/en-us/dotnet/api/microsoft.aspnetcore.mvc.iactionresult 'Microsoft\.AspNetCore\.Mvc\.IActionResult')  
An [Microsoft\.AspNetCore\.Mvc\.IActionResult](https://learn.microsoft.com/en-us/dotnet/api/microsoft.aspnetcore.mvc.iactionresult 'Microsoft\.AspNetCore\.Mvc\.IActionResult') holding the error view with status 500\.

<a name='DiGi.WebAPI.UI.Controllers.HomeController.Start()'></a>

## HomeController\.Start\(\) Method

Returns the main menu \(Views/Home/Start\.cshtml\)\.

```csharp
public Microsoft.AspNetCore.Mvc.IActionResult Start();
```

#### Returns
[Microsoft\.AspNetCore\.Mvc\.IActionResult](https://learn.microsoft.com/en-us/dotnet/api/microsoft.aspnetcore.mvc.iactionresult 'Microsoft\.AspNetCore\.Mvc\.IActionResult')  
An [Microsoft\.AspNetCore\.Mvc\.IActionResult](https://learn.microsoft.com/en-us/dotnet/api/microsoft.aspnetcore.mvc.iactionresult 'Microsoft\.AspNetCore\.Mvc\.IActionResult') holding the main menu view\.

<a name='DiGi.WebAPI.UI.Controllers.View3DController'></a>

## View3DController Class

Serves the 3D View: the page, and the conversion of uploaded JSON files into one binary glTF scene drawing every
geometry and visual object found in them\.

The class carries no [ApiController]: an upload over the size limit fails form binding, and the action answers
            it with its own 413 instead of the automatic 400 of a model-state error.

```csharp
public class View3DController : Microsoft.AspNetCore.Mvc.Controller
```

Inheritance [System\.Object](https://learn.microsoft.com/en-us/dotnet/api/system.object 'System\.Object') → [Microsoft\.AspNetCore\.Mvc\.ControllerBase](https://learn.microsoft.com/en-us/dotnet/api/microsoft.aspnetcore.mvc.controllerbase 'Microsoft\.AspNetCore\.Mvc\.ControllerBase') → [Microsoft\.AspNetCore\.Mvc\.Controller](https://learn.microsoft.com/en-us/dotnet/api/microsoft.aspnetcore.mvc.controller 'Microsoft\.AspNetCore\.Mvc\.Controller') → View3DController
### Constructors

<a name='DiGi.WebAPI.UI.Controllers.View3DController.View3DController(System.Threading.SemaphoreSlim)'></a>

## View3DController\(SemaphoreSlim\) Constructor

Initializes a new instance of the [View3DController](DiGi.WebAPI.UI.Controllers.md#DiGi.WebAPI.UI.Controllers.View3DController 'DiGi\.WebAPI\.UI\.Controllers\.View3DController') class\.

```csharp
public View3DController(System.Threading.SemaphoreSlim semaphoreSlim);
```
#### Parameters

<a name='DiGi.WebAPI.UI.Controllers.View3DController.View3DController(System.Threading.SemaphoreSlim).semaphoreSlim'></a>

`semaphoreSlim` [System\.Threading\.SemaphoreSlim](https://learn.microsoft.com/en-us/dotnet/api/system.threading.semaphoreslim 'System\.Threading\.SemaphoreSlim')

The gate limiting concurrent conversions to [View3DMaxConcurrentConversions](DiGi.WebAPI.UI.Constants.md#DiGi.WebAPI.UI.Constants.Default.View3DMaxConcurrentConversions 'DiGi\.WebAPI\.UI\.Constants\.Default\.View3DMaxConcurrentConversions')\.
### Methods

<a name='DiGi.WebAPI.UI.Controllers.View3DController.Index()'></a>

## View3DController\.Index\(\) Method

Returns the 3D View page \(Views/View3D/Index\.cshtml\)\.

```csharp
public Microsoft.AspNetCore.Mvc.IActionResult Index();
```

#### Returns
[Microsoft\.AspNetCore\.Mvc\.IActionResult](https://learn.microsoft.com/en-us/dotnet/api/microsoft.aspnetcore.mvc.iactionresult 'Microsoft\.AspNetCore\.Mvc\.IActionResult')  
An [Microsoft\.AspNetCore\.Mvc\.IActionResult](https://learn.microsoft.com/en-us/dotnet/api/microsoft.aspnetcore.mvc.iactionresult 'Microsoft\.AspNetCore\.Mvc\.IActionResult') holding the page\.

<a name='DiGi.WebAPI.UI.Controllers.View3DController.PostGLBAsync(System.Collections.Generic.List_Microsoft.AspNetCore.Http.IFormFile_,System.Threading.CancellationToken)'></a>

## View3DController\.PostGLBAsync\(List\<IFormFile\>, CancellationToken\) Method

Converts the uploaded JSON files into one binary glTF scene\. Every geometry and visual object found anywhere in
the files is drawn; its reference is "\<file index\>:\<JSON Pointer\>" and its properties are its JSON\.

```csharp
public System.Threading.Tasks.Task<Microsoft.AspNetCore.Mvc.IActionResult> PostGLBAsync(System.Collections.Generic.List<Microsoft.AspNetCore.Http.IFormFile>? files, System.Threading.CancellationToken cancellationToken);
```
#### Parameters

<a name='DiGi.WebAPI.UI.Controllers.View3DController.PostGLBAsync(System.Collections.Generic.List_Microsoft.AspNetCore.Http.IFormFile_,System.Threading.CancellationToken).files'></a>

`files` [System\.Collections\.Generic\.List&lt;](https://learn.microsoft.com/en-us/dotnet/api/system.collections.generic.list-1 'System\.Collections\.Generic\.List\`1')[Microsoft\.AspNetCore\.Http\.IFormFile](https://learn.microsoft.com/en-us/dotnet/api/microsoft.aspnetcore.http.iformfile 'Microsoft\.AspNetCore\.Http\.IFormFile')[&gt;](https://learn.microsoft.com/en-us/dotnet/api/system.collections.generic.list-1 'System\.Collections\.Generic\.List\`1')

The uploaded JSON files, in the order the page lists them \(form field "files"\)\.

<a name='DiGi.WebAPI.UI.Controllers.View3DController.PostGLBAsync(System.Collections.Generic.List_Microsoft.AspNetCore.Http.IFormFile_,System.Threading.CancellationToken).cancellationToken'></a>

`cancellationToken` [System\.Threading\.CancellationToken](https://learn.microsoft.com/en-us/dotnet/api/system.threading.cancellationtoken 'System\.Threading\.CancellationToken')

A token cancelled when the client disconnects\.

#### Returns
[System\.Threading\.Tasks\.Task&lt;](https://learn.microsoft.com/en-us/dotnet/api/system.threading.tasks.task-1 'System\.Threading\.Tasks\.Task\`1')[Microsoft\.AspNetCore\.Mvc\.IActionResult](https://learn.microsoft.com/en-us/dotnet/api/microsoft.aspnetcore.mvc.iactionresult 'Microsoft\.AspNetCore\.Mvc\.IActionResult')[&gt;](https://learn.microsoft.com/en-us/dotnet/api/system.threading.tasks.task-1 'System\.Threading\.Tasks\.Task\`1')  
200 with the scene as model/gltf\-binary and the compact JSON of the [DiGi\.GLTF\.Classes\.GLTFConversionSummary](https://learn.microsoft.com/en-us/dotnet/api/digi.gltf.classes.gltfconversionsummary 'DiGi\.GLTF\.Classes\.GLTFConversionSummary') in the
[View3DSummaryHeaderName](DiGi.WebAPI.UI.Constants.md#DiGi.WebAPI.UI.Constants.Default.View3DSummaryHeaderName 'DiGi\.WebAPI\.UI\.Constants\.Default\.View3DSummaryHeaderName') header; 204 \(summary header set\) when nothing is drawable;
400 when no file was sent or a file is not valid JSON \(the message names the file\); 413 when the upload exceeds
[View3DMaxUploadBytes](DiGi.WebAPI.UI.Constants.md#DiGi.WebAPI.UI.Constants.Default.View3DMaxUploadBytes 'DiGi\.WebAPI\.UI\.Constants\.Default\.View3DMaxUploadBytes'); 503 while [View3DMaxConcurrentConversions](DiGi.WebAPI.UI.Constants.md#DiGi.WebAPI.UI.Constants.Default.View3DMaxConcurrentConversions 'DiGi\.WebAPI\.UI\.Constants\.Default\.View3DMaxConcurrentConversions')
other conversions run; 500 when the conversion fails\.