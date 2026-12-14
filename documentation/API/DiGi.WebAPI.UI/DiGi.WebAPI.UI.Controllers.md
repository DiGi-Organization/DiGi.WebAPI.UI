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

<a name='DiGi.WebAPI.UI.Controllers.View3DEditController'></a>

## View3DEditController Class

Serves the edit mode of the 3D View: the [DiGi\.GLTF\.Classes\.View3D](https://learn.microsoft.com/en-us/dotnet/api/digi.gltf.classes.view3d 'DiGi\.GLTF\.Classes\.View3D') document built from uploaded files, its binary glTF
scene, and the Create, Move, Rotate and Boolean operations on [DiGi\.GLTF\.Classes\.View3DObject](https://learn.microsoft.com/en-us/dotnet/api/digi.gltf.classes.view3dobject 'DiGi\.GLTF\.Classes\.View3DObject') instances\.

The browser holds the document; every action is stateless and answers the changed objects only. Points and
            vectors are `[x, y, z]` arrays in world coordinates; a plane is `{ "Origin", "AxisX", "AxisY" }`.

The class carries no [ApiController]: an upload over the size limit fails form binding, and the action answers
            it with its own 413 instead of the automatic 400 of a model-state error.

```csharp
public class View3DEditController : Microsoft.AspNetCore.Mvc.Controller
```

Inheritance [System\.Object](https://learn.microsoft.com/en-us/dotnet/api/system.object 'System\.Object') → [Microsoft\.AspNetCore\.Mvc\.ControllerBase](https://learn.microsoft.com/en-us/dotnet/api/microsoft.aspnetcore.mvc.controllerbase 'Microsoft\.AspNetCore\.Mvc\.ControllerBase') → [Microsoft\.AspNetCore\.Mvc\.Controller](https://learn.microsoft.com/en-us/dotnet/api/microsoft.aspnetcore.mvc.controller 'Microsoft\.AspNetCore\.Mvc\.Controller') → View3DEditController
### Constructors

<a name='DiGi.WebAPI.UI.Controllers.View3DEditController.View3DEditController(System.Threading.SemaphoreSlim)'></a>

## View3DEditController\(SemaphoreSlim\) Constructor

Initializes a new instance of the [View3DEditController](DiGi.WebAPI.UI.Controllers.md#DiGi.WebAPI.UI.Controllers.View3DEditController 'DiGi\.WebAPI\.UI\.Controllers\.View3DEditController') class\.

```csharp
public View3DEditController(System.Threading.SemaphoreSlim semaphoreSlim);
```
#### Parameters

<a name='DiGi.WebAPI.UI.Controllers.View3DEditController.View3DEditController(System.Threading.SemaphoreSlim).semaphoreSlim'></a>

`semaphoreSlim` [System\.Threading\.SemaphoreSlim](https://learn.microsoft.com/en-us/dotnet/api/system.threading.semaphoreslim 'System\.Threading\.SemaphoreSlim')

The gate shared with the 3D View upload, limiting concurrent conversions to [View3DMaxConcurrentConversions](DiGi.WebAPI.UI.Constants.md#DiGi.WebAPI.UI.Constants.Default.View3DMaxConcurrentConversions 'DiGi\.WebAPI\.UI\.Constants\.Default\.View3DMaxConcurrentConversions')\.
### Methods

<a name='DiGi.WebAPI.UI.Controllers.View3DEditController.PostBoolean(string,System.Text.Json.Nodes.JsonObject)'></a>

## View3DEditController\.PostBoolean\(string, JsonObject\) Method

Combines closed solids \([DiGi\.Geometry\.Spatial\.Classes\.PolygonalFaceExtrusion](https://learn.microsoft.com/en-us/dotnet/api/digi.geometry.spatial.classes.polygonalfaceextrusion 'DiGi\.Geometry\.Spatial\.Classes\.PolygonalFaceExtrusion'), [DiGi\.Geometry\.Spatial\.Classes\.Polyhedron](https://learn.microsoft.com/en-us/dotnet/api/digi.geometry.spatial.classes.polyhedron 'DiGi\.Geometry\.Spatial\.Classes\.Polyhedron')\) by a Boolean operation\. Results
are new [DiGi\.GLTF\.Classes\.View3DObject](https://learn.microsoft.com/en-us/dotnet/api/digi.gltf.classes.view3dobject 'DiGi\.GLTF\.Classes\.View3DObject') instances carrying the attributes of their first operand\.

```csharp
public Microsoft.AspNetCore.Mvc.IActionResult PostBoolean(string? operation, System.Text.Json.Nodes.JsonObject? jsonObject);
```
#### Parameters

<a name='DiGi.WebAPI.UI.Controllers.View3DEditController.PostBoolean(string,System.Text.Json.Nodes.JsonObject).operation'></a>

`operation` [System\.String](https://learn.microsoft.com/en-us/dotnet/api/system.string 'System\.String')

The operation: `Union` \(all of `Objects`\), `Intersection` \(with `Objects_Second`
            each part of `Objects` intersected with the union of the second set, otherwise all of `Objects` in sequence\) or
            `Difference` \(each of `Objects` minus the union of `Objects_Second`\)\.

<a name='DiGi.WebAPI.UI.Controllers.View3DEditController.PostBoolean(string,System.Text.Json.Nodes.JsonObject).jsonObject'></a>

`jsonObject` [System\.Text\.Json\.Nodes\.JsonObject](https://learn.microsoft.com/en-us/dotnet/api/system.text.json.nodes.jsonobject 'System\.Text\.Json\.Nodes\.JsonObject')

The request: `{ "Objects": [View3DObject, …], "Objects_Second"?: [View3DObject, …] }`\.

#### Returns
[Microsoft\.AspNetCore\.Mvc\.IActionResult](https://learn.microsoft.com/en-us/dotnet/api/microsoft.aspnetcore.mvc.iactionresult 'Microsoft\.AspNetCore\.Mvc\.IActionResult')  
200 with `{ "Objects": [results], "Removed": [Guid, …] }` \(Removed = every operand\); 400 an unknown operation,
            fewer than two operands or a Difference without a second set; 422 when an operand is not a closed solid or the result is empty\.

<a name='DiGi.WebAPI.UI.Controllers.View3DEditController.PostCreate(System.Text.Json.Nodes.JsonObject)'></a>

## View3DEditController\.PostCreate\(JsonObject\) Method

Creates one [DiGi\.GLTF\.Classes\.View3DObject](https://learn.microsoft.com/en-us/dotnet/api/digi.gltf.classes.view3dobject 'DiGi\.GLTF\.Classes\.View3DObject') through [DiGi\.GLTF\.Create\.Geometry3D\(System\.String,System\.Collections\.Generic\.IEnumerable\{DiGi\.Geometry\.Spatial\.Classes\.Point3D\},DiGi\.Geometry\.Spatial\.Classes\.Plane,DiGi\.Geometry\.Spatial\.Classes\.Vector3D,DiGi\.Geometry\.Spatial\.Interfaces\.IGeometry3D,System\.Double\)](https://learn.microsoft.com/en-us/dotnet/api/digi.gltf.create.geometry3d#digi-gltf-create-geometry3d(system-string-system-collections-generic-ienumerable{digi-geometry-spatial-classes-point3d}-digi-geometry-spatial-classes-plane-digi-geometry-spatial-classes-vector3d-digi-geometry-spatial-interfaces-igeometry3d-system-double) 'DiGi\.GLTF\.Create\.Geometry3D\(System\.String,System\.Collections\.Generic\.IEnumerable\{DiGi\.Geometry\.Spatial\.Classes\.Point3D\},DiGi\.Geometry\.Spatial\.Classes\.Plane,DiGi\.Geometry\.Spatial\.Classes\.Vector3D,DiGi\.Geometry\.Spatial\.Interfaces\.IGeometry3D,System\.Double\)')\.

```csharp
public Microsoft.AspNetCore.Mvc.IActionResult PostCreate(System.Text.Json.Nodes.JsonObject? jsonObject);
```
#### Parameters

<a name='DiGi.WebAPI.UI.Controllers.View3DEditController.PostCreate(System.Text.Json.Nodes.JsonObject).jsonObject'></a>

`jsonObject` [System\.Text\.Json\.Nodes\.JsonObject](https://learn.microsoft.com/en-us/dotnet/api/system.text.json.nodes.jsonobject 'System\.Text\.Json\.Nodes\.JsonObject')

The request: `{ "Type", "Points": [[x, y, z], …], "Plane"?, "Vector"?, "Source"? (View3DObject), "Name"?, "Layer"? }`;
            `Type` is one of the case\-sensitive [DiGi\.GLTF\.Constants\.Geometry3DType](https://learn.microsoft.com/en-us/dotnet/api/digi.gltf.constants.geometry3dtype 'DiGi\.GLTF\.Constants\.Geometry3DType') names\.

#### Returns
[Microsoft\.AspNetCore\.Mvc\.IActionResult](https://learn.microsoft.com/en-us/dotnet/api/microsoft.aspnetcore.mvc.iactionresult 'Microsoft\.AspNetCore\.Mvc\.IActionResult')  
200 with the View3DObject JSON \(new Guid\); 400 no body, an unknown type or a malformed point;
            422 when the input makes no valid geometry \(collinear, non\-coplanar, too few points, …\)\.

<a name='DiGi.WebAPI.UI.Controllers.View3DEditController.PostDocumentAsync(System.Collections.Generic.List_Microsoft.AspNetCore.Http.IFormFile_,System.Threading.CancellationToken)'></a>

## View3DEditController\.PostDocumentAsync\(List\<IFormFile\>, CancellationToken\) Method

Builds the editable [DiGi\.GLTF\.Classes\.View3D](https://learn.microsoft.com/en-us/dotnet/api/digi.gltf.classes.view3d 'DiGi\.GLTF\.Classes\.View3D') document from uploaded JSON files: a View3D file passes through \(later
files add their objects\), and every DiGi\.Geometry geometry becomes a [DiGi\.GLTF\.Classes\.View3DObject](https://learn.microsoft.com/en-us/dotnet/api/digi.gltf.classes.view3dobject 'DiGi\.GLTF\.Classes\.View3DObject') with a new Guid\.

```csharp
public System.Threading.Tasks.Task<Microsoft.AspNetCore.Mvc.IActionResult> PostDocumentAsync(System.Collections.Generic.List<Microsoft.AspNetCore.Http.IFormFile>? files, System.Threading.CancellationToken cancellationToken);
```
#### Parameters

<a name='DiGi.WebAPI.UI.Controllers.View3DEditController.PostDocumentAsync(System.Collections.Generic.List_Microsoft.AspNetCore.Http.IFormFile_,System.Threading.CancellationToken).files'></a>

`files` [System\.Collections\.Generic\.List&lt;](https://learn.microsoft.com/en-us/dotnet/api/system.collections.generic.list-1 'System\.Collections\.Generic\.List\`1')[Microsoft\.AspNetCore\.Http\.IFormFile](https://learn.microsoft.com/en-us/dotnet/api/microsoft.aspnetcore.http.iformfile 'Microsoft\.AspNetCore\.Http\.IFormFile')[&gt;](https://learn.microsoft.com/en-us/dotnet/api/system.collections.generic.list-1 'System\.Collections\.Generic\.List\`1')

The uploaded JSON files \(form field `files`\)\.

<a name='DiGi.WebAPI.UI.Controllers.View3DEditController.PostDocumentAsync(System.Collections.Generic.List_Microsoft.AspNetCore.Http.IFormFile_,System.Threading.CancellationToken).cancellationToken'></a>

`cancellationToken` [System\.Threading\.CancellationToken](https://learn.microsoft.com/en-us/dotnet/api/system.threading.cancellationtoken 'System\.Threading\.CancellationToken')

The token that cancels the request\.

#### Returns
[System\.Threading\.Tasks\.Task&lt;](https://learn.microsoft.com/en-us/dotnet/api/system.threading.tasks.task-1 'System\.Threading\.Tasks\.Task\`1')[Microsoft\.AspNetCore\.Mvc\.IActionResult](https://learn.microsoft.com/en-us/dotnet/api/microsoft.aspnetcore.mvc.iactionresult 'Microsoft\.AspNetCore\.Mvc\.IActionResult')[&gt;](https://learn.microsoft.com/en-us/dotnet/api/system.threading.tasks.task-1 'System\.Threading\.Tasks\.Task\`1')  
200 with the View3D JSON; 400 no file or invalid JSON \(the message names the file\); 413 over the upload limit;
            422 when the files hold anything but geometry \(the body is the reason\); 503 while the gate is held; 500 on failure\.

<a name='DiGi.WebAPI.UI.Controllers.View3DEditController.PostGLBAsync(System.Text.Json.Nodes.JsonObject,System.Threading.CancellationToken)'></a>

## View3DEditController\.PostGLBAsync\(JsonObject, CancellationToken\) Method

Converts a [DiGi\.GLTF\.Classes\.View3D](https://learn.microsoft.com/en-us/dotnet/api/digi.gltf.classes.view3d 'DiGi\.GLTF\.Classes\.View3D') document into one binary glTF scene: one selectable object per [DiGi\.GLTF\.Classes\.View3DObject](https://learn.microsoft.com/en-us/dotnet/api/digi.gltf.classes.view3dobject 'DiGi\.GLTF\.Classes\.View3DObject')
with its Guid as the reference, planes drawn as their origin and axes\.

```csharp
public System.Threading.Tasks.Task<Microsoft.AspNetCore.Mvc.IActionResult> PostGLBAsync(System.Text.Json.Nodes.JsonObject? jsonObject, System.Threading.CancellationToken cancellationToken);
```
#### Parameters

<a name='DiGi.WebAPI.UI.Controllers.View3DEditController.PostGLBAsync(System.Text.Json.Nodes.JsonObject,System.Threading.CancellationToken).jsonObject'></a>

`jsonObject` [System\.Text\.Json\.Nodes\.JsonObject](https://learn.microsoft.com/en-us/dotnet/api/system.text.json.nodes.jsonobject 'System\.Text\.Json\.Nodes\.JsonObject')

The View3D JSON\.

<a name='DiGi.WebAPI.UI.Controllers.View3DEditController.PostGLBAsync(System.Text.Json.Nodes.JsonObject,System.Threading.CancellationToken).cancellationToken'></a>

`cancellationToken` [System\.Threading\.CancellationToken](https://learn.microsoft.com/en-us/dotnet/api/system.threading.cancellationtoken 'System\.Threading\.CancellationToken')

The token that cancels the request\.

#### Returns
[System\.Threading\.Tasks\.Task&lt;](https://learn.microsoft.com/en-us/dotnet/api/system.threading.tasks.task-1 'System\.Threading\.Tasks\.Task\`1')[Microsoft\.AspNetCore\.Mvc\.IActionResult](https://learn.microsoft.com/en-us/dotnet/api/microsoft.aspnetcore.mvc.iactionresult 'Microsoft\.AspNetCore\.Mvc\.IActionResult')[&gt;](https://learn.microsoft.com/en-us/dotnet/api/system.threading.tasks.task-1 'System\.Threading\.Tasks\.Task\`1')  
200 with `model/gltf-binary` and the conversion summary header; 204 when nothing is drawable;
            400 without a body; 503 while the gate is held; 500 on failure\.

<a name='DiGi.WebAPI.UI.Controllers.View3DEditController.PostMove(System.Text.Json.Nodes.JsonObject)'></a>

## View3DEditController\.PostMove\(JsonObject\) Method

Moves [DiGi\.GLTF\.Classes\.View3DObject](https://learn.microsoft.com/en-us/dotnet/api/digi.gltf.classes.view3dobject 'DiGi\.GLTF\.Classes\.View3DObject') instances by a vector; Guids and attributes are kept\.

```csharp
public Microsoft.AspNetCore.Mvc.IActionResult PostMove(System.Text.Json.Nodes.JsonObject? jsonObject);
```
#### Parameters

<a name='DiGi.WebAPI.UI.Controllers.View3DEditController.PostMove(System.Text.Json.Nodes.JsonObject).jsonObject'></a>

`jsonObject` [System\.Text\.Json\.Nodes\.JsonObject](https://learn.microsoft.com/en-us/dotnet/api/system.text.json.nodes.jsonobject 'System\.Text\.Json\.Nodes\.JsonObject')

The request: `{ "Objects": [View3DObject, …], "Vector": [x, y, z] }`\.

#### Returns
[Microsoft\.AspNetCore\.Mvc\.IActionResult](https://learn.microsoft.com/en-us/dotnet/api/microsoft.aspnetcore.mvc.iactionresult 'Microsoft\.AspNetCore\.Mvc\.IActionResult')  
200 with `{ "Objects": [...] }` in request order; 400 no objects or a malformed vector;
            422 when an object cannot be transformed\.

<a name='DiGi.WebAPI.UI.Controllers.View3DEditController.PostRotate(System.Text.Json.Nodes.JsonObject)'></a>

## View3DEditController\.PostRotate\(JsonObject\) Method

Rotates [DiGi\.GLTF\.Classes\.View3DObject](https://learn.microsoft.com/en-us/dotnet/api/digi.gltf.classes.view3dobject 'DiGi\.GLTF\.Classes\.View3DObject') instances about an axis through an origin; Guids and attributes are kept\.

```csharp
public Microsoft.AspNetCore.Mvc.IActionResult PostRotate(System.Text.Json.Nodes.JsonObject? jsonObject);
```
#### Parameters

<a name='DiGi.WebAPI.UI.Controllers.View3DEditController.PostRotate(System.Text.Json.Nodes.JsonObject).jsonObject'></a>

`jsonObject` [System\.Text\.Json\.Nodes\.JsonObject](https://learn.microsoft.com/en-us/dotnet/api/system.text.json.nodes.jsonobject 'System\.Text\.Json\.Nodes\.JsonObject')

The request: `{ "Objects": [View3DObject, …], "Origin": [x, y, z], "Axis": [x, y, z], "Angle" }`,
            the angle in degrees, counter\-clockwise looking against the axis\.

#### Returns
[Microsoft\.AspNetCore\.Mvc\.IActionResult](https://learn.microsoft.com/en-us/dotnet/api/microsoft.aspnetcore.mvc.iactionresult 'Microsoft\.AspNetCore\.Mvc\.IActionResult')  
200 with `{ "Objects": [...] }` in request order; 400 no objects, a malformed point, a zero axis or no angle;
            422 when an object cannot be transformed\.