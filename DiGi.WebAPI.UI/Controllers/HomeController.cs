using Microsoft.AspNetCore.Mvc;

namespace DiGi.WebAPI.UI.Controllers
{
    /// <summary>
    /// Serves the landing pages of digi.digiproject.uk: the main menu, About and the error page.
    /// </summary>
    [Route("")]
    public class HomeController : Controller
    {
        /// <summary>
        /// Initializes a new instance of the <see cref="HomeController"/> class.
        /// <para>The landing pages carry no data of their own, so nothing is injected here.</para>
        /// </summary>
        public HomeController()
        {
        }

        /// <summary>
        /// Returns the main menu (Views/Home/Start.cshtml).
        /// </summary>
        /// <returns>An <see cref="IActionResult"/> holding the main menu view.</returns>
        [HttpGet("")]
        public IActionResult Start()
        {
            return View();
        }

        /// <summary>
        /// Returns the About page.
        /// </summary>
        /// <returns>An <see cref="IActionResult"/> holding the About view.</returns>
        [HttpGet("about")]
        public IActionResult About()
        {
            return View();
        }

        /// <summary>
        /// Returns the error page the exception handler re-executes outside the Development environment.
        /// </summary>
        /// <returns>An <see cref="IActionResult"/> holding the error view with status 500.</returns>
        [Route("error")]
        [ApiExplorerSettings(IgnoreApi = true)]
        public IActionResult Error()
        {
            Response.StatusCode = 500;
            return View();
        }
    }
}
