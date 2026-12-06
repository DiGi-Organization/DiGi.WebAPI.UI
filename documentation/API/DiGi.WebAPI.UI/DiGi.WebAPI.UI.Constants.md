#### [DiGi\.WebAPI\.UI](DiGi.WebAPI.UI.Overview.md 'DiGi\.WebAPI\.UI\.Overview')

## DiGi\.WebAPI\.UI\.Constants Namespace
### Classes

<a name='DiGi.WebAPI.UI.Constants.Default'></a>

## Default Class

Provides the site policy values of digi\.digiproject\.uk\.

```csharp
public static class Default
```

Inheritance [System\.Object](https://learn.microsoft.com/en-us/dotnet/api/system.object 'System\.Object') → Default
### Fields

<a name='DiGi.WebAPI.UI.Constants.Default.View3DGateKey'></a>

## Default\.View3DGateKey Field

The service key of the [System\.Threading\.SemaphoreSlim](https://learn.microsoft.com/en-us/dotnet/api/system.threading.semaphoreslim 'System\.Threading\.SemaphoreSlim') that gates the 3D View conversions\.

```csharp
public const string View3DGateKey = "View3DGate";
```

#### Field Value
[System\.String](https://learn.microsoft.com/en-us/dotnet/api/system.string 'System\.String')

<a name='DiGi.WebAPI.UI.Constants.Default.View3DMaxConcurrentConversions'></a>

## Default\.View3DMaxConcurrentConversions Field

The number of 3D View conversions that may run at the same time; a request over it is refused with 503\.

```csharp
public const int View3DMaxConcurrentConversions = 1;
```

#### Field Value
[System\.Int32](https://learn.microsoft.com/en-us/dotnet/api/system.int32 'System\.Int32')

<a name='DiGi.WebAPI.UI.Constants.Default.View3DMaxUploadBytes'></a>

## Default\.View3DMaxUploadBytes Field

The largest request body, in bytes, accepted by the 3D View upload \(all files of one request together\)\.

Provisional: sized from the upload and conversion time measured on the web server (DiGi.WebAPI.UI#2, Phase 6).

```csharp
public const int View3DMaxUploadBytes = 52428800;
```

#### Field Value
[System\.Int32](https://learn.microsoft.com/en-us/dotnet/api/system.int32 'System\.Int32')

<a name='DiGi.WebAPI.UI.Constants.Default.View3DSceneName'></a>

## Default\.View3DSceneName Field

The name of the scene returned by the 3D View upload\.

```csharp
public const string View3DSceneName = "3D View";
```

#### Field Value
[System\.String](https://learn.microsoft.com/en-us/dotnet/api/system.string 'System\.String')

<a name='DiGi.WebAPI.UI.Constants.Default.View3DSummaryHeaderName'></a>

## Default\.View3DSummaryHeaderName Field

The name of the response header carrying the compact JSON of the conversion summary \(drawn, not drawn and hidden counts\)\.

```csharp
public const string View3DSummaryHeaderName = "DiGi-View3D-Summary";
```

#### Field Value
[System\.String](https://learn.microsoft.com/en-us/dotnet/api/system.string 'System\.String')