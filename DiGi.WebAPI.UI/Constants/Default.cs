namespace DiGi.WebAPI.UI.Constants
{
    /// <summary>
    /// Provides the site policy values of digi.digiproject.uk.
    /// </summary>
    public static class Default
    {
        /// <summary>
        /// The largest request body, in bytes, accepted by the 3D View upload (all files of one request together).
        /// <para>Provisional: sized from the upload and conversion time measured on the web server (DiGi.WebAPI.UI#2, Phase 6).</para>
        /// </summary>
        public const int View3DMaxUploadBytes = 50 * 1024 * 1024;

        /// <summary>
        /// The number of 3D View conversions that may run at the same time; a request over it is refused with 503.
        /// </summary>
        public const int View3DMaxConcurrentConversions = 1;

        /// <summary>
        /// The service key of the <see cref="System.Threading.SemaphoreSlim"/> that gates the 3D View conversions.
        /// </summary>
        public const string View3DGateKey = "View3DGate";

        /// <summary>
        /// The name of the response header carrying the compact JSON of the conversion summary (drawn, not drawn and hidden counts).
        /// </summary>
        public const string View3DSummaryHeaderName = "DiGi-View3D-Summary";

        /// <summary>
        /// The name of the scene returned by the 3D View upload.
        /// </summary>
        public const string View3DSceneName = "3D View";
    }
}
