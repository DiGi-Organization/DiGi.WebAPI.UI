/**
 * Session helpers for the header of a DiGi web host (gis.digiproject.uk, digi.digiproject.uk).
 *
 * Owned by DiGi.User.WebAPI.UI and copied into each host by a build target: edit it there, never in a host's
 * wwwroot. The host's layout supplies the elements looked up by id below (gis-user-login, gis-user-toggle,
 * gis-user-menu, gis-user-name, gis-user-email, gis-user-logout), its sign-in view the form ones
 * (gis-login-error, gis-login-submit) and its settings view the settings ones (gis-settings-email,
 * gis-settings-status, gis-settings-submit).
 * A page that needs a session carries data-digi-session="required"; the layout links css/session.css.
 *
 * The session token is not here, and cannot be: it lives in an HttpOnly cookie written by this
 * application's server, so every function below asks this application's own /user endpoints and lets the
 * server present the token to the authentication service. Nothing in this file can read, copy or leak the
 * credential, which is the point of keeping it out of the page.
 *
 * Grouped into one object rather than left as loose globals: names such as logout() and
 * refresh() are too general to own at window scope.
 */
const digiUser = (function () {
    'use strict';

    function baseUrl() {
        const base = window.AppBaseUrl || '/';
        return base.endsWith('/') ? base.slice(0, -1) : base;
    }

    /**
     * Whether the header is currently showing a signed-in visitor.
     *
     * Read off what the server rendered rather than guessed at in script - the page cannot see the cookie that
     * decides it. A page that needs a session was rendered for one, also when it shows no header.
     *
     * @returns {boolean} True when a session is being shown.
     */
    function isLoggedIn() {
        const toggle = document.getElementById('gis-user-toggle');
        return !sessionEnded && (isSessionRequired() || (!!toggle && !toggle.hidden));
    }

    /**
     * Shows the header in its signed-in or its signed-out form.
     *
     * Both forms are rendered by the layout with one of them hidden, so this only changes which is visible
     * and never builds markup.
     *
     * @param {boolean} signedIn - Which form to show.
     */
    function showHeader(signedIn) {
        const login = document.getElementById('gis-user-login');
        const toggle = document.getElementById('gis-user-toggle');
        const menu = document.getElementById('gis-user-menu');

        if (menu) {
            menu.hidden = true;
        }

        if (toggle) {
            toggle.hidden = !signedIn;
            toggle.setAttribute('aria-expanded', 'false');
        }

        if (login) {
            login.hidden = signedIn;
        }
    }

    // The session as this page knows it. Ended is not final: signing in again in another tab resumes the page.
    let sessionEnded = false;
    let loggingOut = false;
    let refreshing = null;
    let sessionEmail = null;
    let pendingSaves = 0;
    const unsavedWorkCallbacks = [];

    // Tells the other tabs of this site. Missing in an old browser: those tabs then find out with their next request.
    const sessionChannel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('digi-session') : null;

    function announceSession(state) {
        if (sessionChannel) {
            sessionChannel.postMessage(state);
        }
    }

    /**
     * Whether this page needs a session: the server marked it when it checked the session for it
     * (Modify.RequireSessionAsync), on the body of the layout or on the page's own content.
     *
     * @returns {boolean} True for a page nobody signed out may see.
     */
    function isSessionRequired() {
        return document.querySelector('[data-digi-session="required"]') !== null;
    }

    /**
     * Registers a question asked before this page is left because the session ended or the visitor logs out:
     * whether it holds work that would be lost.
     *
     * @param {function(): boolean} callback - Answers true while there is unsaved work.
     */
    function registerUnsavedWork(callback) {
        unsavedWorkCallbacks.push(callback);
    }

    function hasUnsavedWork() {
        return pendingSaves > 0 || unsavedWorkCallbacks.some(function (callback) {
            try {
                return !!callback();
            } catch (error) {
                // Not knowing counts as unsaved: a page left open costs less than lost work.
                console.error('Error checking for unsaved work:', error);
                return true;
            }
        });
    }

    /**
     * Registers what is typed into a form as unsaved work.
     *
     * @param {HTMLElement} element - The form, or the part of it that counts.
     * @returns {function()} To be called when the values were saved.
     */
    function trackUnsavedInput(element) {
        let changed = false;
        element.addEventListener('input', function () { changed = true; });
        registerUnsavedWork(function () { return changed; });
        return function () { changed = false; };
    }

    /**
     * The address of the sign-in page that returns to this page, its query and its hash - the open tab - included.
     *
     * @param {string} [reason] - Why, one of SignInReason of the server: 'ended', or 'fresh' when the session is good but an action needs a recent sign-in.
     * @returns {string} The address.
     */
    function signInUrl(reason) {
        const returnUrl = window.location.pathname + window.location.search + window.location.hash;
        return `${baseUrl()}/login?returnUrl=${encodeURIComponent(returnUrl)}${reason ? `&reason=${reason}` : ''}`;
    }

    /**
     * Leaves this page for the sign-in page, which returns here.
     *
     * @param {string} [reason] - See signInUrl; 'ended' when not given.
     */
    function signInAgain(reason) {
        window.location.assign(signInUrl(reason || 'ended'));
    }

    let sessionNotice = null;

    function hideSessionNotice() {
        if (sessionNotice) {
            sessionNotice.remove();
            sessionNotice = null;
        }
    }

    /**
     * Shows a lasting message about the session, the only one at a time. Styles: wwwroot/css/session.css.
     *
     * @param {string} level - 'warning' (the session ended) or 'error' (a log out failed).
     * @param {string} heading - The first sentence, which stands out.
     * @param {string} text - The rest.
     * @param {HTMLElement|null} action - A link that resolves it.
     * @param {boolean} closable - Whether the visitor may close it.
     */
    function showSessionNotice(level, heading, text, action, closable) {
        hideSessionNotice();

        const notice = document.createElement('div');
        notice.className = `digi-session-notice digi-session-notice-${level}`;
        notice.setAttribute('role', level === 'error' ? 'alert' : 'status');

        const content = document.createElement('span');
        content.className = 'digi-session-notice-text';
        const strong = document.createElement('strong');
        strong.textContent = heading;
        content.append(strong, text ? ` ${text}` : '');
        notice.appendChild(content);

        if (action) {
            notice.appendChild(action);
        }

        if (closable) {
            const close = document.createElement('button');
            close.type = 'button';
            close.textContent = 'Close';
            close.addEventListener('click', hideSessionNotice);
            notice.appendChild(close);
        }

        // Everything outside an open modal dialog is inert and covered, so the notice goes into the dialog and
        // moves back to the page when that closes.
        const dialog = document.querySelector('dialog:modal');
        (dialog || document.body).appendChild(notice);
        if (dialog) {
            dialog.addEventListener('close', function () {
                if (sessionNotice === notice) {
                    document.body.appendChild(notice);
                }
            }, { once: true });
        }

        sessionNotice = notice;
    }

    function createSessionLink(text, href) {
        const link = document.createElement('a');
        link.textContent = text;
        link.href = href;
        return link;
    }

    /**
     * What an ended session does to the page: one that needs a session is left for the sign-in page, unless it
     * holds unsaved work; that one and every public page stay, and say so.
     */
    function leaveOrNotify() {
        const unsaved = hasUnsavedWork();
        if (isSessionRequired() && !unsaved) {
            // Replaced, not added: Back must not return to a page that only leads here again.
            window.location.replace(signInUrl('ended'));
            return;
        }

        const link = createSessionLink('Log in again', signInUrl('ended'));
        if (unsaved) {
            link.target = '_blank';
            link.rel = 'noopener';
        }

        showSessionNotice('warning', 'Your session has ended.', unsaved ? 'Your changes are still here. Log in again in a new tab to save them.' : '', link, !unsaved);
    }

    /**
     * Ends the session on this page: the one way it ends here, whatever noticed it.
     *
     * Polls stop on 'digi:signed-out' and start again on 'digi:signed-in' (createNodePoll).
     *
     * @param {string} [reason] - 'ended', or 'signedout' after a log out, which leaves the page by itself.
     * @param {boolean} [announce] - Whether to tell the other tabs; not when one of them told this page.
     */
    function endSession(reason, announce) {
        // The answers to requests that were under way during a log out are not a second end.
        if (sessionEnded || (loggingOut && reason !== 'signedout')) {
            return;
        }

        sessionEnded = true;
        window.clearTimeout(refreshTimer);
        showHeader(false);
        document.dispatchEvent(new CustomEvent('digi:signed-out', { detail: { reason: reason || 'ended' } }));

        if (announce !== false) {
            announceSession('ended');
        }

        if (reason !== 'signedout') {
            leaveOrNotify();
        }
    }

    /**
     * Takes up a page whose session ended, once the visitor has signed in again in another tab.
     *
     * Only for the same account: what this page shows belongs to the one it was opened with.
     */
    async function resumeSession() {
        if (!sessionEnded || loggingOut) {
            return;
        }

        const session = await readSession();
        if (!session.email || !sessionEnded) {
            return;
        }

        if (session.email !== sessionEmail) {
            const reload = createSessionLink('Reload the page', window.location.href);
            reload.addEventListener('click', function (event) {
                event.preventDefault();
                window.location.reload();
            });
            showSessionNotice('warning', sessionEmail ? 'You are signed in with another account.' : 'You are signed in again.', 'Reload the page to continue. Changes on this page are lost.', reload, false);
            return;
        }

        sessionEnded = false;
        expiresAt = session.expiresAt;
        hideSessionNotice();
        showHeader(true);
        document.dispatchEvent(new CustomEvent('digi:signed-in'));
        scheduleKeepAlive();
    }

    /**
     * Exchanges credentials for a session.
     *
     * The property names are the wire contract of this application's login action - they must match
     * UserLoginParameter. Only success or failure comes back: which part of the credential was wrong is
     * deliberately not knowable here.
     *
     * @param {string} email - The e-mail address identifying the account.
     * @param {string} password - The password submitted for the account.
     * @returns {Promise<{succeeded: boolean, limited: boolean, unavailable: boolean, retryAfterSeconds: number|null}>} Whether the session was established, whether the service refused the attempt because of its limit, whether the relay or the service failed (a 5xx) rather than refused, and how many seconds the limit named.
     */
    async function signIn(email, password) {
        const response = await fetch(`${baseUrl()}/user/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ Email: email, Password: password })
        });

        if (response.status === 429) {
            return { succeeded: false, limited: true, unavailable: false, retryAfterSeconds: retryAfterSeconds(response) };
        }

        return { succeeded: response.ok, limited: false, unavailable: response.status >= 500, retryAfterSeconds: null };
    }

    /**
     * The wait a 429 named, in whole seconds, or null when it named none this page can show.
     *
     * The service sends the number of seconds; a date form is not something this page can count down, so it is
     * reported as no number rather than misread as one.
     *
     * @param {Response} response - The answer of the sign-in request.
     * @returns {number|null} The seconds to wait, or null.
     */
    function retryAfterSeconds(response) {
        const value = Number(response.headers.get('Retry-After'));
        return Number.isFinite(value) && value > 0 ? Math.ceil(value) : null;
    }

    /**
     * Options of a POST that carries no data: an empty JSON object.
     *
     * The server's POST actions accept application/json only - the CSRF defence that stands in for an
     * antiforgery token, since an HTML form cannot send that content type (UserController in DiGi.User.WebAPI.UI).
     *
     * @returns {RequestInit} The fetch options.
     */
    function jsonPost() {
        return { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' };
    }

    /**
     * Carries the session forward by asking the server to exchange the presented token for a new one.
     *
     * @returns {Promise<boolean>} True when the session was renewed.
     */
    function refresh() {
        if (sessionEnded || loggingOut) {
            return Promise.resolve(false);
        }

        // One at a time: requests refused together share it, and a log out can wait for it.
        if (!refreshing) {
            refreshing = fetch(`${baseUrl()}/user/session/refresh`, jsonPost())
                .then(function (response) { return response.ok; })
                .finally(function () { refreshing = null; });
        }

        return refreshing;
    }

    /**
     * Logs out: ends the session on the server, then leaves for the sign-in page, which confirms it.
     *
     * The server clears the cookie and asks the authentication service to revoke the token. Only its answer
     * proves that: when the request fails the cookie is still there, so the page stays signed in and says so.
     */
    async function logout() {
        if (loggingOut) {
            return;
        }

        if (hasUnsavedWork() && !window.confirm('This page has changes that are not saved. Log out and lose them?')) {
            return;
        }

        loggingOut = true;
        window.clearTimeout(refreshTimer);
        hideSessionNotice();

        let succeeded = false;
        try {
            // A refresh under way would write a new cookie after this one is deleted.
            if (refreshing) {
                await refreshing.catch(function () { });
            }

            const controller = new AbortController();
            const timer = window.setTimeout(function () { controller.abort(); }, 15 * 1000);
            try {
                succeeded = (await fetch(`${baseUrl()}/user/logout`, { ...jsonPost(), signal: controller.signal })).ok;
            } finally {
                window.clearTimeout(timer);
            }
        } catch (error) {
            console.error('Error logging out:', error);
        }

        if (!succeeded) {
            loggingOut = false;
            scheduleKeepAlive();
            showSessionNotice('error', 'You are still logged in.', 'Logging out failed. Try again.', null, true);
            return;
        }

        endSession('signedout');
        loggingOut = false;
        // No return address: the next person at this computer is not led to the last one's page.
        window.location.replace(`${baseUrl()}/login?reason=signedout`);
    }

    /**
     * Whether the session itself is no longer accepted, asked of user/session.
     *
     * A 401 of another route does not say that: a node route answers it also when the service could not read
     * the account. Only 401, or 204 (no session cookie left), is a refusal - a failure of the check is not.
     *
     * @returns {Promise<boolean>} True when the session is refused.
     */
    async function isSessionRefused() {
        try {
            const response = await fetch(`${baseUrl()}/user/session`, { method: 'GET' });
            return response.status === 401 || response.status === 204;
        } catch (error) {
            console.error('Error checking the session:', error);
            return false;
        }
    }

    /**
     * Performs a request that needs the session, retrying once through a refresh if the token is spent.
     *
     * One retry and no more. A token that has already expired cannot be refreshed - the service issues the
     * new one for the identity carried by the old - so after an hour away, or after the service restarts and
     * regenerates its signing key, both calls answer 401. The session ends here (endSession) only when user/session
     * refuses it as well; otherwise the 401 is returned to the caller, which treats it as a failed request.
     * After the end nothing is sent any more: the answer is a 401 made here.
     *
     * @param {string} url - The URL to request.
     * @param {Object} [options] - Fetch options.
     * @returns {Promise<Response>} The response, after at most one refresh and retry.
     */
    async function fetchWithAuth(url, options) {
        if (sessionEnded) {
            return new Response(null, { status: 401 });
        }

        let response = await fetch(url, options);
        if (response.status !== 401) {
            return response;
        }

        if (await refresh()) {
            response = await fetch(url, options);
        }

        if (response.status === 401 && await isSessionRefused()) {
            endSession('ended');
        }

        return response;
    }

    /**
     * Sends something the visitor made with one click - a label, a drawn outline, a message - and does not lose it
     * when the session has ended: it counts as unsaved work until it is answered, so the page stays, and it is sent
     * again once the visitor has signed in with the same account in another tab.
     *
     * A 401 while the session is still accepted is returned, as fetchWithAuth does.
     *
     * @param {string} url - The address to request.
     * @param {RequestInit} [options] - The request; its signal also ends the waiting.
     * @returns {Promise<Response>} The answer.
     */
    async function saveWithAuth(url, options) {
        pendingSaves++;
        try {
            for (;;) {
                const response = await fetchWithAuth(url, options);
                if (response.status !== 401 || !sessionEnded) {
                    return response;
                }

                await waitForSession(options ? options.signal : null);
            }
        } finally {
            pendingSaves--;
        }
    }

    function waitForSession(signal) {
        return new Promise(function (resolve, reject) {
            const finish = function () {
                document.removeEventListener('digi:signed-in', finish);
                if (signal) {
                    signal.removeEventListener('abort', finish);
                }

                if (signal && signal.aborted) {
                    reject(new DOMException('The request was stopped.', 'AbortError'));
                } else {
                    resolve();
                }
            };

            document.addEventListener('digi:signed-in', finish);
            if (signal) {
                signal.addEventListener('abort', finish);
                if (signal.aborted) {
                    finish();
                }
            }
        });
    }

    // What a page says about a 401 that did not end the session.
    const sessionRefusedText = 'The service did not accept your session.';

    /**
     * Writes a message of a page. One that holds sessionRefusedText gets a link to sign in with, in a new tab so
     * that the page keeps its work; after the session ended it is not written, since the page already says so.
     *
     * @param {HTMLElement} element - The element that shows the message.
     * @param {string} message - The message; empty clears it.
     * @returns {boolean} Whether there is something to show.
     */
    function writeMessage(element, message) {
        const refused = !!message && message.includes(sessionRefusedText);
        element.textContent = refused && sessionEnded ? '' : message || '';
        if (refused && !sessionEnded) {
            const link = createSessionLink('Sign in again', signInUrl('fresh'));
            link.target = '_blank';
            link.rel = 'noopener';
            element.append(' ', link);
        }

        return element.textContent !== '';
    }

    /**
     * Reads the stored record of the signed-in visitor.
     *
     * A signed-out visitor is answered with 204 rather than an error, so absence and failure both come back
     * as null. A 204 under a header that shows a session means that it ended elsewhere, and ends it here too.
     *
     * @returns {Promise<Object|null>} The user record, or null when there is none.
     */
    async function getUser() {
        let response;

        try {
            response = await fetchWithAuth(`${baseUrl()}/user/me`, { method: 'GET' });
        } catch (error) {
            console.error('Error reading the signed-in user:', error);
            return null;
        }

        if (response.status === 204 && isLoggedIn()) {
            endSession('ended');
        }

        if (response.status === 204 || !response.ok) {
            return null;
        }

        try {
            const data = await response.json();

            // A single DiGi object is serialized as a one element collection by some endpoints and on its own
            // by others, so both shapes are accepted rather than assuming which one this build answers with.
            return Array.isArray(data) ? (data[0] || null) : data;
        } catch (error) {
            return null;
        }
    }

    async function fillIdentity() {
        const user = await getUser();

        // No record means the cookie was there but the service would not accept it: the session is already
        // over and endSession has swapped the header back, or the service failed; there is nothing to show.
        if (!user) {
            return;
        }

        showIdentity(user);
    }

    /**
     * Writes a user record into the header's profile menu: the name on the first line, the e-mail under it.
     *
     * @param {Object} user - The user record (Email, FirstName, LastName).
     */
    function showIdentity(user) {
        const nameElement = document.getElementById('gis-user-name');
        const emailElement = document.getElementById('gis-user-email');

        const email = (user.Email || '').trim();
        const name = [user.FirstName, user.LastName].map(part => (part || '').trim()).filter(part => part.length > 0).join(' ');

        // Only the e-mail is required of a user record, so an account may carry no name at all. The e-mail then
        // moves up to the primary line and the secondary line is dropped, rather than repeating the same address
        // underneath itself. Whitespace-only names count as absent - a name of " " would otherwise blank the line.
        // textContent, never innerHTML: both values come from the user record in the database.
        if (nameElement) {
            nameElement.textContent = name || email;
        }

        if (emailElement) {
            emailElement.textContent = name ? email : '';
            emailElement.hidden = !name || !email;
        }
    }

    /**
     * Wires the header session control: the profile menu fills itself the first time it is opened, and the
     * log out item ends the session.
     *
     * The identity is fetched on first open rather than on load, so a signed-in visitor browsing the site
     * does not pay for a request per page to fill a menu they may never open.
     */
    function setupHeader() {
        const logoutLink = document.getElementById('gis-user-logout');
        if (logoutLink) {
            logoutLink.addEventListener('click', function (event) {
                event.preventDefault();
                logout();
            });
        }

        const toggle = document.getElementById('gis-user-toggle');
        if (!toggle) {
            return;
        }

        let filled = false;
        toggle.addEventListener('click', function () {
            if (filled) {
                return;
            }

            filled = true;
            fillIdentity();
        });
    }

    /**
     * Wires the sign-in form: submits the credentials, then either returns to the page the visitor came from
     * or shows the one failure message.
     *
     * @param {string} formId - The id of the sign-in form.
     */
    function setupLoginForm(formId) {
        const form = document.getElementById(formId);
        if (!form) {
            return;
        }

        const errorElement = document.getElementById('gis-login-error');
        const submitButton = document.getElementById('gis-login-submit');

        form.addEventListener('submit', async function (event) {
            event.preventDefault();

            const emailInput = form.elements['email'];
            const passwordInput = form.elements['password'];

            if (errorElement) {
                errorElement.hidden = true;
            }

            if (submitButton) {
                submitButton.disabled = true;
            }

            let signInResult = { succeeded: false, limited: false, unavailable: false, retryAfterSeconds: null };

            try {
                signInResult = await signIn(emailInput ? emailInput.value : '', passwordInput ? passwordInput.value : '');
            } catch (error) {
                console.error('Error signing in:', error);
                signInResult = { succeeded: false, limited: false, unavailable: true, retryAfterSeconds: null };
            }

            if (submitButton) {
                submitButton.disabled = false;
            }

            if (signInResult.succeeded) {
                announceSession('started');

                // The server cannot see the hash of the page it redirected from; the browser carried it here.
                const returnUrl = form.dataset.returnUrl || window.AppBaseUrl || '/';
                window.location.assign(returnUrl.includes('#') ? returnUrl : returnUrl + window.location.hash);
                return;
            }

            // One message for every refusal, and one more for the limit. A wrong password, an unknown address and
            // an account with no stored credential stay one answer by design, and saying more would tell anyone
            // probing which addresses exist. The limit's message names the wait the service gave, and it reads the
            // same for an account that exists and one that does not - the service answers 429 the same way for
            // both, so this page cannot tell them apart either. Nothing here says the account is locked: the
            // limit counts attempts, and a correct password still signs in while it applies
            // (DiGi-Organization/DiGi.User.WebAPI#6). A 5xx is not a refusal: the relay or the service failed,
            // and blaming the address and password for it hid an outage (DiGi-Organization/DiGi.User.WebAPI.UI#18).
            if (passwordInput) {
                passwordInput.value = '';
            }

            if (errorElement) {
                errorElement.textContent = signInResult.limited
                    ? (signInResult.retryAfterSeconds !== null
                        ? `Too many attempts. Try again in ${signInResult.retryAfterSeconds} seconds.`
                        : 'Too many attempts. Try again later.')
                    : signInResult.unavailable
                        ? 'Sign-in is unavailable right now. Try again later.'
                        : 'Sign in failed. Check your e-mail address and password.';
                errorElement.hidden = false;
            }
        });
    }

    /**
     * Wires the settings form: fills it from the signed-in visitor's record, then saves the first and last
     * name and shows the stored result, in the form and in the header.
     *
     * The property names are the wire contract of this application's settings action - they must match
     * UserSettingsParameter. An ended session is dealt with by fetchWithAuth, not here.
     *
     * @param {string} formId - The id of the settings form.
     */
    function setupSettingsForm(formId) {
        const form = document.getElementById(formId);
        if (!form) {
            return;
        }

        const statusElement = document.getElementById('gis-settings-status');
        const submitButton = document.getElementById('gis-settings-submit');
        const emailElement = document.getElementById('gis-settings-email');
        const firstNameInput = form.elements['firstName'];
        const lastNameInput = form.elements['lastName'];

        const showStatus = function (text, isError) {
            if (!statusElement) {
                return;
            }

            statusElement.textContent = text;
            statusElement.classList.toggle('text-danger', !!isError);
            statusElement.hidden = !text;
        };

        // value, never innerHTML: the names come from the user record in the database.
        const fill = function (user) {
            if (firstNameInput) {
                firstNameInput.value = user.FirstName || '';
            }

            if (lastNameInput) {
                lastNameInput.value = user.LastName || '';
            }

            if (emailElement) {
                emailElement.textContent = user.Email || '';
            }
        };

        const setBusy = function (busy) {
            if (submitButton) {
                submitButton.disabled = busy;
            }

            form.setAttribute('aria-busy', busy ? 'true' : 'false');
        };

        const markSaved = trackUnsavedInput(form);

        setBusy(true);
        getUser().then(function (user) {
            if (!user) {
                // The form stays locked: saving it would clear a name that could not be read.
                if (!sessionEnded) {
                    showStatus('Your account could not be read. Reload the page to try again.', true);
                }

                return;
            }

            fill(user);
            setBusy(false);
        });

        form.addEventListener('submit', async function (event) {
            event.preventDefault();

            showStatus('', false);
            setBusy(true);

            let response = null;

            try {
                response = await fetchWithAuth(`${baseUrl()}/user/settings`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        FirstName: firstNameInput ? firstNameInput.value : '',
                        LastName: lastNameInput ? lastNameInput.value : ''
                    })
                });
            } catch (error) {
                console.error('Error saving settings:', error);
            }

            setBusy(false);

            if (response && response.ok) {
                let user = null;

                try {
                    const data = await response.json();
                    user = Array.isArray(data) ? (data[0] || null) : data;
                } catch (error) {
                    user = null;
                }

                if (user) {
                    fill(user);
                    showIdentity(user);
                }

                markSaved();
                showStatus('Saved.', false);
                return;
            }

            if (sessionEnded) {
                return;
            }

            const status = response ? response.status : 0;

            if (status === 400) {
                showStatus('A name can be at most ' + (firstNameInput ? firstNameInput.maxLength : 100) + ' characters and cannot contain line breaks or tabs.', true);
                return;
            }

            // TODO [UserSettingsDeployed]: until api.digiproject.uk serves POST /user/settings (DiGi.User.WebAPI),
            // the relay answers 404 and this says why instead of a bare failure. Remove this branch once
            // GET https://api.digiproject.uk/information/endpoints?includeignored=true lists user/settings.
            if (status === 404) {
                showStatus('Changing settings is not available yet.', true);
                return;
            }

            if (status === 503) {
                showStatus('The user service is unavailable. Try again later.', true);
                return;
            }

            showStatus('Saving failed. Try again later.', true);
        });
    }

    /**
     * Wires the change-password form: sends the current and the new password with the choice about the access
     * tokens, and shows the answer. On success the server has stored the new token in the session cookie, so
     * this browser stays signed in while every other session of the account is refused.
     *
     * The property names are the wire contract of this application's password action - they must match
     * UserPasswordParameter. A wrong current password arrives as a 400 with a message; a 401 means the session
     * itself is over, which fetchWithAuth deals with.
     *
     * @param {string} formId - The id of the password form.
     */
    function setupPasswordForm(formId) {
        const form = document.getElementById(formId);
        if (!form) {
            return;
        }

        const statusElement = document.getElementById('gis-password-status');
        const submitButton = document.getElementById('gis-password-submit');
        const emailInput = form.elements['email'];
        const currentInput = form.elements['currentPassword'];
        const newInput = form.elements['newPassword'];
        const repeatInput = form.elements['repeatPassword'];
        const endAccessTokensInput = form.elements['endAccessTokens'];

        const showStatus = function (text, isError) {
            if (!statusElement) {
                return;
            }

            statusElement.textContent = text;
            statusElement.classList.toggle('text-danger', !!isError);
            statusElement.hidden = !text;
        };

        const setBusy = function (busy) {
            if (submitButton) {
                submitButton.disabled = busy;
            }

            form.setAttribute('aria-busy', busy ? 'true' : 'false');
        };

        registerUnsavedWork(function () { return !!(currentInput.value || newInput.value || repeatInput.value); });

        getUser().then(function (user) {
            if (user && emailInput) {
                emailInput.value = user.Email || '';
            }
        });

        form.addEventListener('submit', async function (event) {
            event.preventDefault();

            showStatus('', false);

            if (newInput.value !== repeatInput.value) {
                showStatus('The two new passwords are not the same.', true);
                return;
            }

            const endAccessTokens = endAccessTokensInput.checked;

            setBusy(true);

            let response = null;

            try {
                response = await fetchWithAuth(`${baseUrl()}/user/password/change`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        CurrentPassword: currentInput.value,
                        NewPassword: newInput.value,
                        EndAccessTokens: endAccessTokens
                    })
                });
            } catch (error) {
                console.error('Error changing the password:', error);
            }

            setBusy(false);

            if (response && response.ok) {
                currentInput.value = '';
                newInput.value = '';
                repeatInput.value = '';
                endAccessTokensInput.checked = true;

                // The new token expires later than the one the sliding session knows about.
                expiresAt = null;
                keepAlive();

                showStatus('Your password has been changed. Every other session has ended' +
                    (endAccessTokens ? ', and so have your access tokens.' : '; your access tokens are kept.'), false);
                return;
            }

            if (sessionEnded) {
                return;
            }

            const status = response ? response.status : 0;

            if (status === 400) {
                let message = null;

                try {
                    const data = await response.json();
                    message = data ? (data.Message || data.message) : null;
                } catch (error) {
                    message = null;
                }

                showStatus(message || 'The change was refused.', true);
                return;
            }

            if (status === 429) {
                const seconds = retryAfterSeconds(response);
                showStatus(seconds !== null ? `Too many attempts. Try again in ${seconds} seconds.` : 'Too many attempts. Try again later.', true);
                return;
            }

            if (status === 503) {
                showStatus('The user service is unavailable. Try again later.', true);
                return;
            }

            // Anything else may have happened after the password was stored.
            showStatus('The change could not be confirmed. If your current password is no longer accepted, sign in with the new one.', true);
        });
    }

    /**
     * Copies the value of a field, inside the click that asked for it.
     *
     * The asynchronous clipboard API is refused when the document is not focused, in an embedded browser or
     * outside a secure context. Selecting the field alone copies nothing, so the refusal falls back to the
     * synchronous copy of the selected field.
     *
     * @param {HTMLInputElement|HTMLTextAreaElement} field - The field holding the text.
     * @returns {Promise<boolean>} Whether the text reached the clipboard; when not, the field is left selected.
     */
    async function copyFieldText(field) {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            try {
                await navigator.clipboard.writeText(field.value);
                return true;
            } catch (error) {
                // The synchronous copy below.
            }
        }

        field.focus();
        field.select();
        field.setSelectionRange(0, field.value.length);
        try {
            return document.execCommand('copy');
        } catch (error) {
            return false;
        }
    }

    /**
     * Wires the personal access token section of the settings page: lists the visitor's active tokens, creates
     * one (showing its secret this once), and revokes one.
     *
     * A personal access token lets a script or an AI model read data as the visitor without the one-hour
     * session, for the scope the card's choice sends: gis.ortoarea.read for the Orto Data area label export,
     * node.read for the visitor's machines, their specifications and fit, jobs, workflows and events (never
     * events of severity Security). The property names are the
     * wire contract of this application's relay - UserAccessTokenParameter and UserAccessTokenRevokeParameter.
     * Every value from the service is written with textContent or value, never innerHTML.
     *
     * @param {string} sectionId - The id of the element holding the token section.
     */
    function setupAccessTokens(sectionId) {
        const section = document.getElementById(sectionId);
        if (!section) {
            return;
        }

        const form = section.querySelector('form');
        const listElement = section.querySelector('[data-role="list"]');
        const emptyElement = section.querySelector('[data-role="empty"]');
        const statusElement = section.querySelector('[data-role="status"]');
        const secretPanel = section.querySelector('[data-role="secret"]');
        const secretInput = section.querySelector('[data-role="secret-value"]');
        const copyButton = section.querySelector('[data-role="copy"]');
        const submitButton = form ? form.querySelector('button[type="submit"]') : null;

        const showStatus = function (text, isError) {
            if (!statusElement) {
                return;
            }

            statusElement.textContent = text;
            statusElement.classList.toggle('text-danger', !!isError);
            statusElement.hidden = !text;
        };

        // The secret is shown this once: until it is copied, leaving the page loses the token.
        let secretCopied = false;
        registerUnsavedWork(function () { return !!secretPanel && !secretPanel.hidden && !!secretInput && !!secretInput.value && !secretCopied; });

        const failure = function (status, what) {
            if (sessionEnded) {
                return;
            }

            // TODO [UserAccessTokensDeployed]: until api.digiproject.uk serves /user/accesstokens (DiGi.User.WebAPI),
            // the relay answers 404 and this says why instead of a bare failure. Remove this branch once
            // GET https://api.digiproject.uk/user/accesstokens answers 401 (not 404) without a token.
            if (status === 404 && what !== 'revoke') {
                showStatus('Access tokens are not available yet.', true);
                return;
            }

            if (status === 503) {
                showStatus('The user service is unavailable. Try again later.', true);
                return;
            }

            const messages = {
                400: 'Give the token a name of up to 100 characters (no line breaks), a lifetime from the list and a scope from the list.',
                404: 'That token was already revoked.',
                409: 'You already hold the most tokens allowed. Revoke one first.'
            };

            showStatus(messages[status] || `The tokens could not be ${what === 'list' ? 'read' : what === 'create' ? 'created' : 'revoked'} (status ${status}).`, true);
        };

        const formatDate = function (value) {
            const date = new Date(value);
            return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
        };

        const render = function (tokens) {
            if (!listElement) {
                return;
            }

            listElement.replaceChildren();
            for (const token of tokens) {
                const item = document.createElement('li');
                item.className = 'gis-token-item';

                const text = document.createElement('span');
                const name = document.createElement('strong');
                name.textContent = token.Name || '(no name)';
                text.appendChild(name);
                const detail = document.createElement('span');
                detail.className = 'gis-token-detail';
                detail.textContent = [token.Scope, `expires ${formatDate(token.ExpiresAt)}`].filter(Boolean).join(' \u00b7 ');
                text.appendChild(detail);
                item.appendChild(text);

                const revokeButton = document.createElement('button');
                revokeButton.type = 'button';
                revokeButton.className = 'gis-button settings-button-danger';
                revokeButton.textContent = 'Revoke';
                revokeButton.addEventListener('click', function () {
                    revoke(token.Id, token.Name, revokeButton);
                });
                item.appendChild(revokeButton);

                listElement.appendChild(item);
            }

            if (emptyElement) {
                emptyElement.hidden = tokens.length !== 0;
            }
        };

        const load = async function () {
            let response = null;
            try {
                response = await fetchWithAuth(`${baseUrl()}/user/accesstokens`, { method: 'GET' });
            } catch (error) {
                console.error('Error reading access tokens:', error);
            }

            if (response && response.ok) {
                let tokens = [];
                try {
                    const data = await response.json();
                    tokens = Array.isArray(data) ? data : [];
                } catch (error) {
                    tokens = [];
                }

                render(tokens);
                return;
            }

            failure(response ? response.status : 0, 'list');
        };

        const revoke = async function (id, name, button) {
            if (!window.confirm(`Revoke the token "${name || ''}"? Anything using it stops working at once.`)) {
                return;
            }

            showStatus('', false);
            button.disabled = true;

            let response = null;
            try {
                response = await fetchWithAuth(`${baseUrl()}/user/accesstokens/revoke`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ Id: id })
                });
            } catch (error) {
                console.error('Error revoking access token:', error);
            }

            button.disabled = false;

            if (response && response.ok) {
                showStatus('Token revoked.', false);
                await load();
                document.dispatchEvent(new CustomEvent('digi:tokens-changed'));
                return;
            }

            failure(response ? response.status : 0, 'revoke');
        };

        if (copyButton && secretInput) {
            copyButton.addEventListener('click', async function () {
                const copied = await copyFieldText(secretInput);
                secretCopied = secretCopied || copied;

                copyButton.textContent = copied ? 'Copied' : 'Copy';
                showStatus(copied
                    ? 'Token copied to the clipboard.'
                    : 'The browser did not allow copying. The token is selected: press Ctrl+C (Cmd+C on a Mac).', !copied);
            });
        }

        if (form) {
            form.addEventListener('submit', async function (event) {
                event.preventDefault();

                showStatus('', false);
                if (submitButton) {
                    submitButton.disabled = true;
                }

                const nameInput = form.elements['tokenName'];
                const daysInput = form.elements['tokenDays'];
                const scopeInput = form.elements['tokenScope'];
                const modeInput = form.elements['tokenMode'];
                // "Ask me" needs no write: a token without saved permissions already has it.
                const mode = scopeInput && scopeInput.value === 'node.run' && modeInput ? Number(modeInput.value) : 2;

                let response = null;
                try {
                    response = await fetchWithAuth(`${baseUrl()}/user/accesstokens`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            Name: nameInput ? nameInput.value : '',
                            Days: daysInput ? Number(daysInput.value) : null,
                            Scope: scopeInput ? scopeInput.value : null
                        })
                    });
                } catch (error) {
                    console.error('Error creating access token:', error);
                }

                if (submitButton) {
                    submitButton.disabled = false;
                }

                if (response && response.ok) {
                    let secret = '';
                    let tokenId = null;
                    try {
                        const data = await response.json();
                        secret = data && typeof data.Token === 'string' ? data.Token : '';
                        tokenId = data && data.AccessToken ? data.AccessToken.Id : null;
                    } catch (error) {
                        secret = '';
                    }

                    if (secretPanel && secretInput) {
                        secretInput.value = secret;
                        secretCopied = false;
                        secretPanel.hidden = false;
                        if (copyButton) {
                            copyButton.textContent = 'Copy';
                        }
                    }

                    if (nameInput) {
                        nameInput.value = '';
                    }

                    let isModeSet = true;
                    if (mode !== 2) {
                        const written = tokenId
                            ? await postNodeJson(`${baseUrl()}/user/nodes/ai/permissions`, { Subject: 2, AccessTokenId: tokenId, Settings: { Mode: mode }, CancelJobs: false })
                            : { ok: false };
                        isModeSet = written.ok;
                    }

                    showStatus(isModeSet
                        ? 'Token created. Copy it now - it is not shown again.'
                        : 'Token created with the mode "Ask me": the chosen mode needs a sign-in within the last hour. Copy the token now, then set the mode under AI permissions.', !isModeSet);
                    await load();
                    document.dispatchEvent(new CustomEvent('digi:tokens-changed'));
                    return;
                }

                failure(response ? response.status : 0, 'create');
            });
        }

        // A node.run token lives at most 30 days and has a mode (19 §6).
        const scopeSelect = form ? form.elements['tokenScope'] : null;
        const modeSelect = form ? form.elements['tokenMode'] : null;
        function showScope() {
            const isRun = scopeSelect.value === 'node.run';
            const daysSelect = form.elements['tokenDays'];
            for (const option of daysSelect.options) {
                option.disabled = isRun && Number(option.value) > 30;
            }

            if (isRun) {
                daysSelect.value = '30';
            }

            section.querySelector('[data-role="token-mode"]').hidden = !isRun;
            section.querySelector('[data-role="token-warning"]').hidden = !(isRun && modeSelect.value === '3');
        }

        if (scopeSelect && modeSelect) {
            scopeSelect.addEventListener('change', showScope);
            modeSelect.addEventListener('change', showScope);
        }

        load();
    }

    // Sliding session. The service issues a token that lives one hour and can only be exchanged while it is
    // still valid, so waiting for the first 401 (fetchWithAuth) makes the one hour a hard limit from sign-in.
    // Instead the token is exchanged shortly before it expires, but only for a visitor who has been active
    // recently: an abandoned tab is allowed to run out. Both values are milliseconds.
    const refreshLeadTime = 10 * 60 * 1000;
    const activeWindow = 30 * 60 * 1000;
    let lastActivity = Date.now();
    let refreshTimer = null;
    let expiresAt = null;

    // A sleeping computer stops timers, and one set for the refresh point may come long after waking. A short beat
    // comes soon after, and compares the clock with the expiry (checkExpiredSession).
    const expiryBeat = 10 * 1000;
    const answeredCheckGap = 60 * 1000;
    const failedCheckGap = 5 * 1000;
    let keepingAlive = null;
    let lastCheck = 0;
    let lastCheckAnswered = true;
    let shielded = false;

    /**
     * Reads the session behind the cookie: whom it belongs to and when its token expires.
     *
     * @returns {Promise<{refused: boolean, email: string|null, expiresAt: number|null}>} Whether the service refused it or there is none; the account; the expiry as milliseconds since the epoch. All empty when the service could not say.
     */
    async function readSession() {
        const session = { refused: false, email: null, expiresAt: null };

        try {
            const response = await fetch(`${baseUrl()}/user/session`, { method: 'GET' });
            session.refused = response.status === 401 || response.status === 204;
            if (session.refused || !response.ok) {
                return session;
            }

            let data = await response.json();
            data = Array.isArray(data) ? data[0] : data;
            const value = data ? (data.ExpiresAt || data.expiresAt) : null;
            const time = value ? Date.parse(value) : NaN;
            session.email = (data && (data.Email || data.email)) || null;
            session.expiresAt = Number.isNaN(time) ? null : time;
        } catch (error) {
            console.error('Error reading the session:', error);
        }

        return session;
    }

    /**
     * Exchanges the token when it is within the lead time of expiring and the visitor has been active, then
     * schedules the next check. A failed exchange is tried again a minute later, while the token is still valid:
     * the server keeps the cookie unless the service refuses the token.
     *
     * Once the token must have expired - the visitor was away, or the computer slept - the service is asked
     * again, because another tab may have renewed it; a refused session ends here.
     *
     * One at a time: the timer and a visitor who comes back share it.
     */
    function keepAlive() {
        if (!keepingAlive) {
            keepingAlive = renewOrEndSession().finally(function () {
                keepingAlive = null;
                settleShield();
            });
        }

        return keepingAlive;
    }

    async function renewOrEndSession() {
        if (!isLoggedIn() || sessionEnded || loggingOut) {
            return;
        }

        if (expiresAt === null || Date.now() >= expiresAt) {
            const session = await readSession();
            lastCheck = Date.now();
            lastCheckAnswered = session.refused || session.expiresAt !== null;
            if (session.refused) {
                endSession('ended');
                return;
            }

            // Another account may be signed in by now, in another tab: this page still belongs to the first.
            sessionEmail = sessionEmail || session.email;

            // No answer: the old expiry stays, so that the page still knows it has passed.
            if (session.expiresAt === null) {
                scheduleKeepAlive();
                return;
            }

            expiresAt = session.expiresAt;
        }

        const active = Date.now() - lastActivity < activeWindow;
        if (expiresAt !== null && Date.now() >= expiresAt - refreshLeadTime && active) {
            let renewed = false;

            try {
                renewed = await refresh();
            } catch (error) {
                console.error('Error renewing the session:', error);
            }

            if (renewed) {
                // A read that fails keeps the old expiry, so the next round renews and reads again.
                expiresAt = (await readSession()).expiresAt ?? expiresAt;
            }
        }

        scheduleKeepAlive();
    }

    function scheduleKeepAlive() {
        window.clearTimeout(refreshTimer);

        if (sessionEnded || loggingOut) {
            return;
        }

        // Wake at the refresh point, or again in a minute when that has passed without the visitor being active,
        // so that returning to the tab inside the token's last minutes still renews it. An expiry that could not
        // be read is asked for again in a minute.
        const wait = expiresAt === null ? 60 * 1000 : Math.max(expiresAt - refreshLeadTime - Date.now(), 60 * 1000);
        refreshTimer = window.setTimeout(keepAlive, wait);
    }

    /**
     * Checks a session that must have expired by the clock, whatever noticed it: the beat, the visitor's first
     * touch, or the network coming back.
     *
     * A page that needs a session is hidden from a visitor who was away until the check has answered. One with
     * unsaved work is not, nor is one in use: an outage must not take the work out of sight.
     *
     * @param {boolean} away - Whether the visitor was away, beyond the active window.
     */
    function checkExpiredSession(away) {
        if (!isLoggedIn() || loggingOut || expiresAt === null || Date.now() < expiresAt) {
            return;
        }

        // Also bounds what a computer with a wrong clock asks for.
        if (Date.now() - lastCheck < (lastCheckAnswered ? answeredCheckGap : failedCheckGap)) {
            return;
        }

        if (away && isSessionRequired() && !hasUnsavedWork()) {
            shielded = true;
            document.documentElement.style.visibility = 'hidden';
        }

        keepAlive();
    }

    // After a check: shows the page again, or says why it stays hidden. A page being left stays hidden.
    function settleShield() {
        if (!shielded || (sessionEnded && !hasUnsavedWork())) {
            return;
        }

        if (!sessionEnded && !lastCheckAnswered) {
            showSessionNotice('warning', 'Your session could not be checked.', 'Trying again\u2026', null, false);
            return;
        }

        shielded = false;
        document.documentElement.style.visibility = '';
        if (!sessionEnded) {
            hideSessionNotice();
        }
    }

    /**
     * Notices a session that ended while the page was not running: another tab, a sleeping computer, or a page
     * the browser kept and shows again after Back.
     */
    function setupSessionChecks() {
        if (sessionChannel) {
            sessionChannel.addEventListener('message', async function (event) {
                if (event.data === 'started') {
                    resumeSession();
                } else if (event.data === 'ended' && isLoggedIn() && !sessionEnded && await isSessionRefused()) {
                    // Checked first: the visitor may have signed in again meanwhile.
                    endSession('ended', false);
                }
            });
        }

        document.addEventListener('visibilitychange', function () {
            if (document.visibilityState !== 'visible') {
                return;
            }

            if (sessionEnded) {
                resumeSession();
            }
        });

        window.addEventListener('online', function () {
            lastCheck = 0;
            checkExpiredSession(isVisitorAway());
        });

        window.setInterval(function () { checkExpiredSession(isVisitorAway()); }, expiryBeat);

        window.addEventListener('pageshow', async function (event) {
            if (!event.persisted || (!sessionEnded && !isLoggedIn())) {
                return;
            }

            // The page comes back as it was left. One that needs a session stays covered until it is checked.
            const covered = isSessionRequired();
            document.documentElement.style.visibility = covered ? 'hidden' : '';
            const refused = await isSessionRefused();
            if (refused && sessionEnded) {
                leaveOrNotify();
            } else if (refused) {
                endSession('ended');
            } else if (sessionEnded) {
                await resumeSession();
            }

            // A page being left stays covered.
            if (!refused || !covered || hasUnsavedWork()) {
                document.documentElement.style.visibility = '';
            }
        });
    }

    function isVisitorAway() {
        return Date.now() - lastActivity >= activeWindow;
    }

    function setupKeepAlive() {
        const markActive = function () {
            const away = isVisitorAway();
            lastActivity = Date.now();
            checkExpiredSession(away);
        };

        ['pointerdown', 'keydown', 'scroll', 'visibilitychange', 'focus'].forEach(function (name) {
            window.addEventListener(name, markActive, { passive: true });
        });

        keepAlive();
    }

    /* ------------------------------------------------------------------------
       Nodes tab (DiGi-Organization/DiGi.User.WebAPI.UI#4): the digiUser.setup*
       functions below render the machines, the jobs, the activity, the bell and
       the settings of the Nodes tab from this application's own /user/nodes
       relay routes. Every value, text and verdict comes from the server (D63):
       the page formats and displays, it never computes a fit or a status of its
       own. Every value is written with textContent, never innerHTML.
       ------------------------------------------------------------------------ */

    // The labels of the machine status, keyed by the numbers of the server's NodeStatus (DiGi.Node).
    // The numbers are stable - values are added, never renumbered - and each text is the server's own
    // Description value, so the page and the service never disagree about what a machine is doing.
    const nodeStatusTexts = {
        0: 'Unknown',
        1: 'Removed',
        2: 'Pending',
        3: 'Update required',
        4: 'Windows too old',
        5: 'Sandbox check failed',
        6: 'Checking connection',
        7: 'Unavailable, job waiting',
        8: 'Unavailable',
        9: 'Paused',
        10: 'Busy, connection delayed',
        11: 'Busy',
        12: 'Available',
        13: 'Checking security'
    };

    // The labels of the busy reason (the server's NodeBusyReason Description values), shown with Busy.
    const nodeBusyReasonTexts = {
        1: 'full',
        2: 'another Windows user',
        3: 'low memory',
        4: 'user active',
        5: 'on battery'
    };

    // The labels of the job status (the server's NodeJobStatus Description values).
    const nodeJobStatusTexts = {
        0: 'Unknown',
        1: 'Queued',
        2: 'Claimed',
        3: 'Running',
        4: 'Cancel requested',
        5: 'Interrupted',
        6: 'Awaiting approval',
        10: 'Succeeded',
        11: 'Failed',
        12: 'Cancelled',
        13: 'Expired'
    };

    // Why a job was last interrupted, or why it ended (the server's NodeJobReason); 0 says nothing.
    const nodeJobReasonTexts = {
        1: 'cancelled by you',
        2: 'cancelled by the machine\u2019s owner',
        3: 'access to the machine ended',
        4: 'the machine was removed',
        5: 'the machine went offline',
        6: 'Windows was shut down',
        7: 'the PC went to sleep',
        8: 'DiGi Node was closed on the machine',
        9: 'DiGi Node was updated',
        10: 'another machine finished it',
        11: 'over the time limit',
        12: 'the script crashed',
        13: 'the script failed a check',
        14: 'memory was needed on the PC',
        15: 'the PC was in use',
        16: 'handed back',
        17: 'the request was denied',
        18: 'the request was not answered in time',
        19: 'AI requests are paused',
        20: 'the account was deleted',
        21: 'this version of the script is disabled',
        22: 'cancelled at the machine',
        23: 'the GPU could not be used',
        24: 'the output does not match the script',
        25: 'the output is over the limit',
        26: 'the storage quota is used up',
        27: 'stopped by the operator',
        28: 'the battery ran low',
        29: 'it waited too long for a machine',
        30: 'it needed more than its memory limit',
        31: 'it would make too many parts',
        32: 'it passed its deadline',
        33: 'a step failed',
        34: 'there was nothing to calculate',
        35: 'a file it needs is gone',
        36: 'the parameters were refused',
        37: 'the server\u2019s check disagreed with the results',
        38: 'the weather file of this area may not be passed on',
        39: 'the buildings of the chosen counties are nearest to different weather stations',
        40: 'the image service did not answer'
    };

    // The marks of a fit verdict (the server's NodeFit): fits, below recommended, below a minimum.
    // The mark and its meaning travel together in the title, so nobody depends on the symbol alone.
    const nodeFitMarks = {
        1: { mark: '\u2713', meaning: 'Fits' },
        2: { mark: '\u26a0', meaning: 'Below recommended' },
        3: { mark: '\u2717', meaning: 'Below a minimum' }
    };

    // The names of the event categories, as the events route takes them (the server's NodeEventCategory).
    const nodeCategoryNames = {
        1: 'Security',
        2: 'Decisions',
        3: 'Jobs',
        4: 'Interruptions',
        5: 'Machines',
        6: 'Sharing',
        7: 'Info',
        8: 'Operator'
    };

    // The labels of the event categories and actors (the server's NodeEventCategory and NodeEventActor).
    const nodeCategoryTexts = {
        1: 'Security',
        2: 'Decisions',
        3: 'Jobs finished or failed',
        4: 'Jobs interrupted or moved',
        5: 'Machines and updates',
        6: 'Sharing',
        7: 'Information',
        8: 'Operator'
    };

    const nodeActorTexts = {
        0: 'Unknown',
        1: 'You',
        2: 'AI Assistant',
        3: 'Access token',
        4: "Machine's owner",
        5: 'Member',
        6: 'The machine',
        7: 'System',
        8: 'Operator'
    };

    /**
     * Accepts a DiGi result whatever shape it arrived in: a single object, or the one element
     * collection some endpoints wrap one in.
     *
     * @param {*} data - The parsed body.
     * @returns {Object|null} The single object, or null.
     */
    function firstItem(data) {
        return Array.isArray(data) ? (data[0] || null) : data;
    }

    /**
     * Reads one relay route, with the shared failure shape of this file.
     *
     * The request is aborted after 10 seconds, so a broken link never pins a poll (10 §2.3).
     *
     * @param {string} url - The address to read.
     * @returns {Promise<{ok: boolean, status: number, data: Object|null, items: (Object[]|undefined)}>} Whether it answered, the status, the parsed single object, and every object of a route that answers a list.
     */
    async function fetchNodeJson(url) {
        const controller = new AbortController();
        const timer = window.setTimeout(function () { controller.abort(); }, 10 * 1000);

        try {
            const response = await fetchWithAuth(url, { method: 'GET', signal: controller.signal });
            if (!response.ok) {
                return { ok: false, status: response.status, data: null };
            }

            const data = await response.json();
            return { ok: true, status: response.status, data: firstItem(data), items: Array.isArray(data) ? data : [data] };
        } catch (error) {
            console.error('Error reading the Nodes tab:', error);
            return { ok: false, status: 0, data: null };
        } finally {
            window.clearTimeout(timer);
        }
    }

    /**
     * Posts one relay write, with the shared failure shape of this file.
     *
     * The property names of the body are the wire contract of this application's relay actions -
     * they must match the UserNode*Parameter classes - and travel as they are named there.
     *
     * @param {string} url - The address to post to.
     * @param {Object} body - The body.
     * @returns {Promise<{ok: boolean, status: number, data: Object|null}>} Whether it answered, the status, and the parsed single object.
     */
    async function postNodeJson(url, body) {
        try {
            const response = await fetchWithAuth(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body)
            });

            // A refusal has no body, but for the one that says the plan does not include a script.
            let data = null;
            if (response.ok || response.status === 403) {
                try {
                    data = firstItem(await response.json());
                } catch (error) {
                    data = null;
                }
            }

            return { ok: response.ok, status: response.status, data: data };
        } catch (error) {
            console.error('Error changing the Nodes tab:', error);
            return { ok: false, status: 0, data: null };
        }
    }

    /**
     * The sentence a refused settings write shows, by the status the relay answered (24 §6).
     *
     * Shared by the "Limits and storage" card and the notification settings dialog: both write one
     * setting through user/nodes/settings and are refused with the same statuses.
     *
     * @param {number} status - The status the write was refused with, or 0 when it never reached the server.
     * @returns {string} The sentence to show.
     */
    function refusalText(status) {
        return status === 400 ? 'That value is outside the allowed range.'
            : status === 403 ? 'Sign in with your password again to change this setting.'
                : 'Saving failed. Try again later.';
    }

    /**
     * Polls one section the way 10 §2.3 asks: one round at a time, the next one scheduled only when the
     * previous one finished, nothing while the tab is hidden, and after two failures in a row the section
     * says "Reconnecting" and backs off to 30 seconds with the last data kept on screen.
     *
     * Every read of the section goes through the poll, so an action never starts a second round beside a
     * running one: refresh() answers when a round that began after the call has finished.
     *
     * @param {HTMLElement} section - The section the status line lives in.
     * @param {number} baseDelayMs - The delay between rounds while things are well.
     * @param {function(): Promise<number|null>} load - Reads and renders one round; answers the delay for the next one, or null when it failed.
     * @returns {{start: function, refresh: function}} The poll.
     */
    function createNodePoll(section, baseDelayMs, load) {
        const statusElement = section.querySelector('[data-role="status"]');
        let timer = null;
        let statusTimer = null;
        let running = null;
        let queued = null;
        let started = false;
        let stopped = false;
        let paused = sessionEnded;
        let failures = 0;
        let updatedAt = 0;

        function showStatus() {
            if (!statusElement) {
                return;
            }

            if (failures < 2 || paused) {
                window.clearInterval(statusTimer);
                statusTimer = null;
                statusElement.hidden = true;
                statusElement.textContent = '';
                return;
            }

            // The age of the last good answer grows on screen, so the visitor sees the page is stale
            // rather than frozen.
            const seconds = Math.max(1, Math.round((Date.now() - updatedAt) / 1000));
            statusElement.textContent = updatedAt === 0 ? 'Reconnecting\u2026' : `Reconnecting\u2026 (updated ${seconds} s ago)`;
            statusElement.hidden = false;
            if (statusTimer === null) {
                statusTimer = window.setInterval(showStatus, 1000);
            }
        }

        async function round() {
            let delay = null;
            try {
                delay = await load();
            } catch (error) {
                console.error('Error polling the Nodes tab:', error);
                delay = null;
            }

            if (delay === null) {
                failures += 1;
            } else {
                failures = 0;
                updatedAt = Date.now();
            }

            showStatus();
            return delay;
        }

        function schedule(delay) {
            window.clearTimeout(timer);
            if (!stopped && !paused && document.visibilityState === 'visible') {
                timer = window.setTimeout(run, delay);
            }
        }

        function run() {
            window.clearTimeout(timer);
            running = round().then(function (delay) {
                running = null;
                // Backing off never makes a poll that is already slower than 30 s any faster.
                schedule(failures >= 2 ? Math.max(30 * 1000, baseDelayMs) : (delay === null ? baseDelayMs : delay));
            });
            return running;
        }

        function refresh() {
            if (stopped || paused) {
                return Promise.resolve();
            }

            started = true;
            if (!running) {
                return run();
            }

            // The running round may have read before the change the caller made: one more follows it.
            if (!queued) {
                queued = running.then(function () {
                    queued = null;
                    return run();
                });
            }

            return queued;
        }

        function start() {
            if (!started) {
                refresh();
            }
        }

        document.addEventListener('visibilitychange', function () {
            if (document.visibilityState !== 'visible') {
                window.clearTimeout(timer);
            } else if (started && !running && !stopped && !paused) {
                run();
            }
        });

        // An ended session is not a lost connection: the poll rests, without a word about reconnecting, until the
        // visitor has signed in again.
        document.addEventListener('digi:signed-out', function () {
            paused = true;
            window.clearTimeout(timer);
            showStatus();
        });
        document.addEventListener('digi:signed-in', function () {
            paused = false;
            failures = 0;
            if (started && !running && !stopped) {
                run();
            }
        });

        function stop() {
            stopped = true;
            window.clearTimeout(timer);
        }

        return { start: start, refresh: refresh, stop: stop };
    }

    /**
     * Keeps the rows of a list across polls: a row is built once per id and updated in place, and it moves
     * only when its position changed, so an open panel and the focus survive a round.
     *
     * @param {HTMLElement} listElement - The list the rows live in.
     * @param {function(): {element: HTMLElement, update: function(Object)}} createRow - Builds an empty row.
     * @returns {{show: function(Object[], function(Object): string)}} The rows.
     */
    function createNodeRows(listElement, createRow) {
        const rows = new Map();

        function show(items, idOf) {
            const ids = new Set(items.map(idOf));
            for (const [id, row] of rows) {
                if (!ids.has(id)) {
                    row.element.remove();
                    rows.delete(id);
                }
            }

            items.forEach(function (item, index) {
                const id = idOf(item);
                let row = rows.get(id);
                if (!row) {
                    row = createRow(item);
                    rows.set(id, row);
                }

                row.update(item);
                if (listElement.children[index] !== row.element) {
                    listElement.insertBefore(row.element, listElement.children[index] || null);
                }
            });
        }

        return { show: show, get: function (id) { return rows.get(id); } };
    }

    /**
     * Builds one button of a list row. It is disabled while its action runs, so it cannot run twice.
     *
     * @param {string} text - The label.
     * @param {function(): Promise<*>} action - What a click does.
     * @param {string} [className] - Extra classes.
     * @returns {HTMLButtonElement} The button.
     */
    function createNodeButton(text, action, className) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = className ? `gis-button ${className}` : 'gis-button';
        button.textContent = text;
        button.addEventListener('click', async function () {
            const isFocused = document.activeElement === button;
            button.disabled = true;
            await action();
            // The action may have found that the button cannot be pressed any more.
            button.disabled = button.dataset.blocked === 'true';
            // Disabling it took the focus away; whoever pressed it with the keyboard goes on from here.
            if (isFocused && document.activeElement === document.body) {
                button.focus();
            }
        });
        return button;
    }

    // A button of a row that is only an icon: the same square in the same column of every row.
    function createNodeIconButton(icon, label, action, className) {
        const button = createNodeButton('', action);
        button.className = `digi-node-icon ${className || ''}`.trim();
        button.appendChild(createNodeIcon(icon));
        button.setAttribute('aria-label', label);
        button.title = label;
        return button;
    }

    // Set by setupNodeTabs: brings the tab forward that holds an element, before it is scrolled to.
    let revealNodeTab = function () { };

    /**
     * Wires the tabs inside one settings page - the Nodes page and the Integrations page share this bar. Each link
     * names its panel by the hash, so a tab has an address of its own, the back button works and a link to a job, a
     * run or a part of a panel opens the right tab.
     *
     * Expected hooks: [data-role="node-tabs"], a tablist whose tabs link to the ids of their panels. Call it before
     * the other setup functions of the page, so that they find their panels in place.
     */
    function setupNodeTabs() {
        const bar = document.querySelector('[data-role="node-tabs"]');
        if (!bar) {
            return;
        }

        const tabs = Array.from(bar.querySelectorAll('[role="tab"]'));
        const panelOf = function (tab) { return document.getElementById(tab.hash.slice(1)); };

        function show(selected) {
            for (const tab of tabs) {
                const isSelected = tab === selected;
                tab.setAttribute('aria-selected', isSelected ? 'true' : 'false');
                tab.tabIndex = isSelected ? 0 : -1;
                panelOf(tab).hidden = !isSelected;
            }

            reveal();
        }

        // On a phone the bar scrolls sideways; the counts arrive later and widen it.
        function reveal() {
            const selected = tabs.find(function (tab) { return tab.getAttribute('aria-selected') === 'true'; });
            if (selected) {
                bar.scrollLeft = selected.offsetLeft - 48;
            }
        }

        function select(tab) {
            if (tab.getAttribute('aria-selected') !== 'true') {
                // Without the query: a job link was followed, and must not win over the tab chosen now.
                history.pushState(null, '', window.location.pathname + tab.hash);
                show(tab);
            }
        }

        function fromAddress() {
            const query = new URLSearchParams(window.location.search);
            const hash = window.location.hash || (query.get('job') ? '#jobs' : query.get('workflow') ? '#run' : '');
            const target = hash ? document.getElementById(hash.slice(1)) : null;
            show(tabs.find(function (tab) { return !!target && panelOf(tab).contains(target); }) || tabs[0]);
        }

        const observer = window.ResizeObserver ? new ResizeObserver(reveal) : null;
        for (const tab of tabs) {
            if (observer) {
                observer.observe(tab);
            }

            const panel = panelOf(tab);
            tab.id = `${panel.id}-link`;
            tab.setAttribute('aria-controls', panel.id);
            panel.setAttribute('role', 'tabpanel');
            panel.setAttribute('aria-labelledby', tab.id);
            tab.addEventListener('click', function (event) {
                event.preventDefault();
                select(tab);
            });
        }

        bar.addEventListener('keydown', function (event) {
            const index = tabs.indexOf(document.activeElement);
            const next = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabs.length - 1 }[event.key];
            if (index !== -1 && next !== undefined) {
                event.preventDefault();
                const tab = tabs[(next + tabs.length) % tabs.length];
                select(tab);
                tab.focus();
            }
        });

        window.addEventListener('popstate', fromAddress);
        window.addEventListener('hashchange', fromAddress);
        revealNodeTab = function (element) {
            const tab = tabs.find(function (item) { return panelOf(item).contains(element); });
            if (tab) {
                select(tab);
            }
        };
        fromAddress();
    }

    /**
     * Builds one element with a class.
     *
     * @param {string} tag - The tag name.
     * @param {string} className - The classes.
     * @returns {HTMLElement} The element.
     */
    function createNodeElement(tag, className) {
        const element = document.createElement(tag);
        element.className = className;
        return element;
    }

    // Who asks, by the server's NodeJobCreator and the name the token had when it asked (19 §5).
    function nodeAiModelName(item) {
        return (item.Permission || {}).TokenName || (item.CreatedBy === 2 ? 'The AI Assistant' : 'An AI model');
    }

    // The badge of a job or a workflow an AI model started (19 §6); empty for the user's own.
    function nodeStartedByText(item) {
        if (item.CreatedBy === 2) {
            return 'Started by the AI Assistant';
        }

        return item.CreatedBy === 3 ? `Started by ${(item.Permission || {}).TokenName || 'an access token'}` : '';
    }

    // The stored input of a request as one line, every value of it: "countyIds 1201 · radius 50 · skipExisting".
    function nodeInputText(inputJson) {
        let input = null;
        try {
            input = JSON.parse(inputJson || '{}');
        } catch (error) {
            return inputJson || '';
        }

        if (!input || typeof input !== 'object' || Array.isArray(input)) {
            return inputJson || '';
        }

        return Object.keys(input).map(function (key) {
            const value = input[key];
            if (value === true) {
                return key;
            }

            if (Array.isArray(value) && value.every(function (item) { return typeof item !== 'object'; })) {
                return `${key} ${value.join(', ')}`;
            }

            return `${key} ${value && typeof value === 'object' ? JSON.stringify(value) : value}`;
        }).join(' \u00b7 ');
    }

    /**
     * The card of a request of an AI model that waits for the user's answer (19 §5): what it asks to run, on
     * which machine, its own words, and the buttons Deny, Run once and Always allow. The job list and the
     * bell show the same card. Everything on it is the server's data; the model's reason is its own words,
     * shown as quoted text, cut at 300 characters and never read as markup.
     *
     * The stored request does not change, so the card reads its machines and script once, when first shown.
     *
     * @param {string} kind - 'job' or 'workflow'.
     * @param {function(): void} [onAnswered] - Called after an answer, or when the request no longer waits.
     * @returns {{element: HTMLElement, show: function(Object): void}} The card; show takes the job or the workflow.
     */
    function createNodeApprovalCard(kind, onAnswered) {
        let request = null;
        let loaded = null;
        let script = null;
        let busy = false;

        const element = createNodeElement('div', 'digi-node-request');
        const title = createNodeElement('p', 'digi-node-request-title');
        const input = createNodeElement('p', 'digi-node-request-input');
        const label = createNodeElement('label', 'digi-node-request-machine');
        const caption = document.createElement('span');
        caption.textContent = 'Machine';
        const machineSelect = document.createElement('select');
        label.append(caption, machineSelect);
        const estimate = createNodeElement('p', 'digi-node-request-note');
        const note = createNodeElement('p', 'digi-node-request-note');
        const reason = createNodeElement('p', 'digi-node-request-reason');
        const reasonCaption = document.createElement('span');
        reasonCaption.textContent = 'In the model\u2019s own words: ';
        const quote = document.createElement('q');
        reason.append(reasonCaption, quote);
        const message = createNodeElement('p', 'digi-node-reason');
        message.setAttribute('role', 'status');
        message.hidden = true;

        function say(text, isSignIn) {
            message.textContent = text;
            message.hidden = !text;
            if (isSignIn) {
                const link = document.createElement('a');
                link.href = signInUrl('fresh');
                link.textContent = 'Sign in again';
                message.append(' ', link);
            }
        }

        const denyButton = createNodeButton('Deny', function () { return answer(false, false); }, 'gis-button-secondary');
        const runButton = createNodeButton('Run once', function () { return answer(true, false); }, 'digi-node-request-run');
        const alwaysButton = createNodeButton('Always allow', function () { return answer(true, true); }, 'gis-button-secondary');
        const actions = createNodeElement('div', 'digi-node-request-actions');
        actions.append(denyButton, runButton, alwaysButton);
        element.append(title, input, label, estimate, note, reason, actions, message);

        // "Always allow" says what the rule will cover: the narrowest one for the chosen target (19 §5).
        function alwaysText() {
            const isOneMachine = machineSelect.value !== '' || request.Target === 1;
            const what = kind === 'workflow' ? 'these scripts' : 'this script';
            alwaysButton.textContent = isOneMachine ? `Always allow ${what} on this machine` : `Always allow ${what} on ${request.Target === 4 ? 'these' : 'my'} machines`;
        }

        machineSelect.addEventListener('change', alwaysText);

        async function load() {
            const [machines, packages, details, definitions] = await Promise.all([
                fetchNodeJson(`${baseUrl()}/user/nodes`),
                kind === 'job' ? fetchNodeJson(`${baseUrl()}/user/nodes/packages`) : null,
                // The request itself: the job and workflow lists leave the input out.
                fetchNodeJson(`${baseUrl()}/user/nodes/${kind}s/item?id=${encodeURIComponent(request.Id)}`),
                kind === 'workflow' ? fetchNodeJson(`${baseUrl()}/user/nodes/workflows/definitions`) : null
            ]);

            rememberNodePlans(packages && packages.data);
            rememberNodePlans(definitions && definitions.data);
            rememberNodeTitles(definitions && definitions.data, packages && packages.data);
            const definition = ((definitions && definitions.data && definitions.data.NodeWorkflows) || [])
                .find(function (item) { return item.Name === request.Name && item.Version === request.Version; });
            let packageNames = ((definition && definition.Steps) || []).map(function (step) { return step.PackageName; });

            let fits = [];
            if (kind === 'job') {
                const nodePackage = ((packages.data && packages.data.NodePackages) || []).find(function (item) { return item.Id === request.PackageId; });
                const manifest = (nodePackage && nodePackage.Manifest) || {};
                script = nodePackage ? { name: nodeTitle(manifest.DisplayName, manifest.Name, manifest.Version), trust: manifest.Trust } : null;
                packageNames = [manifest.Name];

                // The marks are the server's verdicts (NodeFit).
                const result = await fetchNodeJson(`${baseUrl()}/user/nodes/packages/fit?packageId=${encodeURIComponent(request.PackageId)}`);
                fits = (result.ok && result.data && result.data.NodeMachineFits) || [];
            }

            const stored = details.data ? (kind === 'job' ? (details.data.NodeJob || {}).InputJson : details.data.ParametersJson) : null;
            const values = nodeInputText(stored);
            input.textContent = values.length > 500 ? `${values.slice(0, 500)}\u2026` : values;

            const overviews = ((machines.data && machines.data.NodeOverviews) || []).filter(function (overview) { return overview.Role !== 2 || (overview.Node || {}).Id === request.NodeId; });
            const details_Run = details.data ? details.data.NodeJob || details.data.NodeWorkflow || {} : {};
            const options = [];
            if (request.Target !== 1) {
                const any = document.createElement('option');
                any.value = '';
                any.textContent = request.Target === 2 ? 'Any of my machines' : request.Target === 4 ? 'The chosen machines' : 'Any machine I can use';
                if (request.Target === 4) {
                    // Named in full: the user says yes to these machines.
                    const names = new Map(((machines.data && machines.data.NodeOverviews) || []).map(function (overview) { return [(overview.Node || {}).Id, nodeDisplayName(overview.Node || {})]; }));
                    any.textContent = `The chosen machines: ${nodeTargetText({ Target: 4, NodeIds: details_Run.NodeIds || request.NodeIds, Selection: details_Run.Selection || request.Selection }, function (id) { return names.get(id) || 'a removed machine'; }, true)}`;
                }

                options.push(any);
            }

            for (const overview of overviews) {
                const machine = overview.Node || {};
                const item = fits.find(function (value) { return value.NodeId === machine.Id; });
                const fit = item && item.Fit ? nodeFitMarks[item.Fit.NodeFit] : null;
                const option = document.createElement('option');
                option.value = machine.Id;
                option.textContent = fit ? `${nodeFullName(machine)} ${fit.mark} ${fit.meaning.toLowerCase()}` : nodeFullName(machine);
                options.push(option);
            }

            machineSelect.replaceChildren(...options);
            machineSelect.value = request.Target === 1 ? request.NodeId : '';

            const scriptName = kind === 'workflow' ? nodeWorkflowTitle(request.Name, request.Version) : (script && script.name) || 'a script';
            title.textContent = `${nodeAiModelName(request)} wants to ${request.IsTrial ? 'try' : 'run'} '${scriptName}'`;
            // A rule covers signed DiGi scripts only (19 §2); a workflow of DiGi's definitions is made of them.
            alwaysButton.hidden = kind === 'job' && !(script && script.trust === 1);
            alwaysText();
            const planText = nodePlanText(packageNames);
            runButton.hidden = !details.ok || !!planText;
            alwaysButton.hidden = alwaysButton.hidden || !details.ok || !!planText;
            if (planText) {
                say(planText);
            } else if (!details.ok) {
                say('The input of this request could not be read, so it can only be denied. Reload the page to try again.');
            } else if (!machines.ok) {
                say('The machines could not be read. Reload the page to choose another one.');
            }
        }

        async function answer(isRun, isAlways) {
            if (busy) {
                return;
            }

            busy = true;
            say('');
            const body = { Id: request.Id };
            if (isRun) {
                body.Always = isAlways;
                // Only a machine the user changed travels; the stored request stays as it is otherwise.
                if (machineSelect.value && !(request.Target === 1 && machineSelect.value === request.NodeId)) {
                    body.NodeId = machineSelect.value;
                }
            }

            const result = await postNodeJson(`${baseUrl()}/user/nodes/${kind}s/${isRun ? 'approve' : 'deny'}`, body);
            busy = false;

            if (result.ok) {
                const data = result.data || {};
                const text = kind === 'job' ? nodeJobStatusText(data, 'the machine') : nodeWorkflowStatusText(data);
                actions.hidden = true;
                machineSelect.disabled = true;
                say(`${isRun ? 'You ran it' : 'You denied it'}: ${text}.`);
            } else if (sessionEnded) {
                return;
            } else if (nodeRefusedPlanText(result)) {
                say(nodeRefusedPlanText(result));
                return;
            } else if (result.status === 403) {
                say(isAlways
                    ? 'Sign in with your password again to allow it from now on, or check AI permissions under Integrations: the model may be paused or denied.'
                    : 'The AI permissions deny this now, or AI models are paused. See AI permissions under Integrations.', isAlways);
                return;
            } else if (result.status === 409) {
                actions.hidden = true;
                say('This request no longer waits for an answer.');
            } else {
                say(result.status === 404 ? 'This request, its script or its machine no longer exists.'
                    : result.status === 400 ? 'This cannot run on that machine, or cannot be allowed without asking.'
                        : result.status === 429 ? 'Too many jobs or workflows are running. Answer again when one has finished.'
                            : 'No answer from the server. Try again.');
                return;
            }

            document.dispatchEvent(new CustomEvent('digi:events-read'));
            if (onAnswered) {
                onAnswered();
            }
        }

        function show(value) {
            request = value;
            if (!loaded) {
                title.textContent = `${nodeAiModelName(value)} asks to run something`;
                note.textContent = (value.Permission || {}).SharedData ? 'It may write to the shared data.' : 'Results stay private to you.';
                const expected = nodeEstimateText(value.Estimate);
                estimate.textContent = expected;
                estimate.hidden = !expected;
                const words = (value.Permission || {}).Reason || '';
                reason.hidden = !words;
                quote.textContent = words.length > 300 ? `${words.slice(0, 300)}\u2026` : words;
                loaded = load();
            }
        }

        return { element: element, show: show };
    }

    // What a run is expected to need, from the server's estimate (25 §3): "118 parts, about 1 h 40 min to 2 h 30 min on 2 machines".
    // Empty when there is none. It was made for the machines the request names, not for another one chosen in the card.
    function nodeEstimateText(value) {
        if (!value) {
            return '';
        }

        const parts = [];
        if (value.ElementCount > 1) {
            parts.push(`${value.ElementCount.toLocaleString()} parts`);
        }

        if (Number.isFinite(value.MinimumSeconds) && Number.isFinite(value.MaximumSeconds)) {
            const minimum = formatDuration(value.MinimumSeconds * 1000);
            const maximum = formatDuration(value.MaximumSeconds * 1000);
            const where = value.MachineName ? ` on ${value.MachineName}` : value.MachineCount > 1 ? ` on ${value.MachineCount} machines` : '';
            parts.push(`about ${minimum === maximum ? minimum : `${minimum} to ${maximum}`}${where}`);
        } else {
            parts.push(value.MachineCount === 0 ? 'no machine is free for it now' : 'no estimate of the time yet');
        }

        return `Expected: ${parts.join(', ')}.`;
    }

    // What an AI model may do (19 §2 and §3), by the server's NodePermissionAction, NodePermissionMode and NodePermission.
    const nodeAiActionTexts = {
        1: 'See machines, scripts, jobs and events',
        2: 'Run a signed DiGi script on my own machines',
        3: 'Run a signed DiGi script on a machine shared with me, or on any machine I can use',
        4: 'Cancel a job this model created',
        5: 'Cancel any other job of mine',
        6: 'Let a job change shared data',
        7: 'Run a script I or a model wrote'
    };

    const nodeAiRuleActionTexts = {
        2: 'Run on my machines',
        3: 'Run on shared machines',
        4: 'Cancel its own job',
        5: 'Cancel my other jobs',
        6: 'Change shared data',
        7: 'Run an unsigned script'
    };

    const nodeAiModeTexts = { 1: 'Read only', 2: 'Ask me', 3: 'Automatic on my machines', 4: 'Custom' };

    const nodeAiAnswerTexts = { 1: 'Deny', 2: 'Ask', 3: 'Allow' };

    // Shown word for word wherever a model is allowed to start something without asking (19 §6).
    const nodeAiWarningText = 'The model can start calculations on your machines without asking. Text it reads, for example a web page, could trick it into starting one. It cannot change shared data, run unsigned scripts or manage your machines.';

    // The limits of one AI model (19 §4): its field on the wire, its default and the account setting that bounds it.
    const nodeAiLimits = [
        { key: 'MaxActiveJobs', label: 'Active jobs', value: 5, setting: 'jobs.maxActive' },
        { key: 'MaxJobsPerHour', label: 'New jobs per hour', value: 20, setting: 'jobs.maxPerHour' },
        { key: 'MaxRunningWorkflows', label: 'Running workflows', value: 2, setting: 'workflows.maxRunning' }
    ];

    // The answers a mode gives by itself (19 §2, §3), which the table of "Custom" starts from.
    function nodeAiModeAnswers(mode) {
        const isReadOnly = mode === 1;
        return {
            1: 3,
            2: isReadOnly ? 1 : (mode === 3 ? 3 : 2),
            3: isReadOnly ? 1 : 2,
            4: isReadOnly ? 1 : 3,
            5: isReadOnly ? 1 : 2,
            6: 1,
            7: 1
        };
    }

    /**
     * Wires the card "AI permissions" of the Integrations tab (19 §6): the pause switch, the mode, limits and
     * rules of the Assistant and of every node.run token, and how long a request waits for an answer. The
     * server decides what each change means: a change that allows more is refused to a session older than
     * an hour, and the card then asks for a new sign-in.
     *
     * Expected hooks inside sectionId: [data-role="status"], [data-role="body"], [data-role="pause"],
     * [data-role="pause-counts"], [data-role="pause-cancel"] (a label holding the box), [data-role="pause-message"],
     * [data-role="subjects"], [data-role="hours"] (a form) holding [data-role="hours-value"],
     * [data-role="hours-reset"] and [data-role="hours-message"].
     *
     * @param {string} sectionId - The id of the card.
     */
    function setupAiPermissions(sectionId) {
        const section = document.getElementById(sectionId);
        if (!section) {
            return;
        }

        const part = function (role) { return section.querySelector(`[data-role="${role}"]`); };
        const statusElement = part('status');
        const bodyElement = part('body');
        const pauseSwitch = part('pause');
        const pauseCounts = part('pause-counts');
        const pauseCancel = part('pause-cancel');
        const pauseMessage = part('pause-message');
        const subjectsElement = part('subjects');
        const hoursForm = part('hours');
        const hoursInput = part('hours-value');
        const hoursReset = part('hours-reset');
        const hoursMessage = part('hours-message');

        let permissions = null;
        let settings = [];
        const machineNames = new Map();

        function say(target, text, isError, isSignIn) {
            target.textContent = text || '';
            target.classList.toggle('text-danger', !!isError);
            target.hidden = !text;
            if (isSignIn) {
                const link = document.createElement('a');
                link.href = signInUrl('fresh');
                link.textContent = 'Sign in again';
                target.append(' ', link);
            }
        }

        // The relay answers a refusal without its reason, so the words follow the status.
        function sayRefusal(target, status) {
            if (status === 403) {
                say(target, 'This allows more, which needs a sign-in within the last hour.', true, true);
                return;
            }

            say(target, status === 400 ? 'The server refused these values: a limit is above the one of your account, or a rule cannot be allowed.'
                : status === 404 ? 'That token or machine is gone. Reload the page.'
                    : 'This is not possible right now. Try again later.', true);
        }

        function settingOf(key) {
            return settings.find(function (item) { return item.Key === key; }) || null;
        }

        function subjectName(subject) {
            return subject.Subject === 1 ? 'AI Assistant' : subject.TokenName || 'Access token';
        }

        function showPause() {
            pauseSwitch.checked = !!permissions.Paused;
            const count = (permissions.QueuedCount || 0) + (permissions.RunningCount || 0);
            pauseCounts.textContent = count > 0 ? `Jobs started by AI models: ${permissions.QueuedCount || 0} queued, ${permissions.RunningCount || 0} running.` : '';
            pauseCounts.hidden = count === 0;
            // While paused, the jobs that exist go on unless they were cancelled with the switch.
            pauseCancel.hidden = count === 0 || !!permissions.Paused;
        }

        async function save(subject, value, isCancelJobs, messageElement) {
            const result = await postNodeJson(`${baseUrl()}/user/nodes/ai/permissions`, {
                Subject: subject.Subject,
                AccessTokenId: subject.AccessTokenId || null,
                Settings: value,
                CancelJobs: isCancelJobs
            });

            if (!result.ok || !result.data) {
                sayRefusal(messageElement, result.status);
                return false;
            }

            permissions = result.data;
            render();
            return true;
        }

        function ruleItem(subject, saved, rule, index, messageElement) {
            const item = createNodeElement('li', 'gis-token-item');
            const text = document.createElement('span');
            const what = document.createElement('strong');
            const script = rule.PackageName ? `${nodeTitles.get(`package:${rule.PackageName}`) || rule.PackageName}${rule.PackageTrust === 1 ? '' : ' (not signed by DiGi)'}` : 'any script';
            const machine = rule.NodeId ? machineNames.get(rule.NodeId) || 'a removed machine' : 'any of the machines';
            what.textContent = `${nodeAiAnswerTexts[rule.Permission] || 'Deny'}: ${nodeAiRuleActionTexts[rule.Action] || 'Unknown'} \u00b7 ${script} \u00b7 ${machine}`;
            const origin = createNodeElement('span', 'gis-token-detail');
            const date = new Date(rule.CreatedAt || '');
            origin.textContent = `from a question by ${rule.CreatedByModel || subjectName(subject)}${Number.isNaN(date.getTime()) ? '' : `, ${date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`}`;
            text.append(what, origin);

            const remove = createNodeButton('Delete', async function () {
                const rules = (saved.Rules || []).filter(function (value, position) { return position !== index; });
                await save(subject, Object.assign({}, saved, { Rules: rules }), false, messageElement);
            }, 'settings-button-danger');
            item.append(text, remove);
            return item;
        }

        function subjectBlock(subject, position) {
            // No saved settings means the mode "Ask me" (19 §3).
            const saved = subject.Settings || { Mode: 2 };
            const block = createNodeElement('div', 'digi-ai-subject');
            const heading = createNodeElement('h3', 'settings-subtitle');
            heading.textContent = subjectName(subject);
            block.appendChild(heading);
            if (subject.Subject === 1) {
                const hint = createNodeElement('p', 'settings-field-hint');
                hint.textContent = 'The Assistant cannot start calculations yet; this applies once it can.';
                block.appendChild(hint);
            }

            const modeLabel = createNodeElement('label', 'settings-field-label');
            modeLabel.textContent = 'Mode';
            const modeSelect = document.createElement('select');
            for (const value of [1, 2, 3, 4]) {
                const option = document.createElement('option');
                option.value = String(value);
                option.textContent = nodeAiModeTexts[value];
                modeSelect.appendChild(option);
            }

            modeSelect.value = String(saved.Mode);
            modeLabel.appendChild(modeSelect);
            const warning = createNodeMessage('warning', nodeAiWarningText);

            // The table of "Custom": every action with its three answers, the impossible ones disabled.
            const answers = Object.assign(nodeAiModeAnswers(saved.Mode === 4 ? 2 : saved.Mode),
                Object.fromEntries((saved.Choices || []).map(function (choice) { return [choice.Action, choice.Permission]; })));
            const table = createNodeElement('div', 'digi-ai-actions');
            for (const action of [1, 2, 3, 4, 5, 6, 7]) {
                const group = createNodeElement('fieldset', 'digi-ai-action');
                const legend = document.createElement('legend');
                legend.textContent = nodeAiActionTexts[action];
                group.appendChild(legend);
                for (const answer of [1, 2, 3]) {
                    const choice = document.createElement('label');
                    const radio = document.createElement('input');
                    radio.type = 'radio';
                    radio.name = `ai-${position}-${action}`;
                    radio.value = String(answer);
                    radio.checked = answers[action] === answer;
                    // Seeing is allowed or denied; changing shared data and unsigned scripts are never allowed without asking.
                    radio.disabled = (action === 1 && answer === 2) || ((action === 6 || action === 7) && answer === 3);
                    radio.addEventListener('change', function () {
                        answers[action] = answer;
                        showMode();
                    });
                    choice.append(radio, ` ${nodeAiAnswerTexts[answer]}`);
                    group.appendChild(choice);
                }

                table.appendChild(group);
            }

            function showMode() {
                const mode = Number(modeSelect.value);
                table.hidden = mode !== 4;
                warning.hidden = !(mode === 3 || (mode === 4 && [2, 3, 5].some(function (action) { return answers[action] === 3; })));
                rulesNote.hidden = mode !== 1;
            }

            const limits = createNodeElement('div', 'settings-fields');
            const limitInputs = nodeAiLimits.map(function (limit) {
                const label = createNodeElement('label', 'settings-field-label');
                const account = settingOf(limit.setting);
                const maximum = account ? account.Value : null;
                label.textContent = maximum ? `${limit.label} (1\u2013${maximum})` : limit.label;
                const input = document.createElement('input');
                input.type = 'number';
                input.min = '1';
                input.step = '1';
                if (maximum) {
                    input.max = String(maximum);
                }

                const value = (saved.Limits || {})[limit.key];
                input.value = String(value || (maximum ? Math.min(limit.value, maximum) : limit.value));
                label.appendChild(input);
                limits.appendChild(label);
                return { limit: limit, input: input, saved: value };
            });

            const rulesNote = createNodeElement('p', 'settings-field-hint');
            rulesNote.textContent = 'Rules are not used in the mode "Read only".';
            const message = createNodeElement('p', 'digi-node-reason');
            message.setAttribute('role', 'status');
            message.hidden = true;
            const rules = createNodeElement('ul', 'settings-token-list');
            (saved.Rules || []).forEach(function (rule, index) {
                rules.appendChild(ruleItem(subject, saved, rule, index, message));
            });

            const cancelLabel = createNodeElement('label', 'digi-ai-check');
            const cancelBox = document.createElement('input');
            cancelBox.type = 'checkbox';
            cancelLabel.append(cancelBox, ' Also cancel its queued and running jobs');

            const saveButton = createNodeButton('Save', async function () {
                say(message, '');
                const mode = Number(modeSelect.value);
                const value = {
                    Mode: mode,
                    Choices: mode === 4
                        ? [1, 2, 3, 4, 5, 6, 7].map(function (action) { return { Action: action, Permission: answers[action] }; })
                        : saved.Choices || null,
                    Rules: saved.Rules || null,
                    Limits: {}
                };

                for (const item of limitInputs) {
                    const number = Number(item.input.value);
                    if (!Number.isInteger(number) || number < 1 || (item.input.max && number > Number(item.input.max))) {
                        say(message, `${item.limit.label}: choose 1 to ${item.input.max || 'the limit of your account'}.`, true);
                        return;
                    }

                    // A default that was never saved stays unsaved, so it follows the server's default.
                    value.Limits[item.limit.key] = item.saved === undefined || item.saved === null ? (number === item.limit.value ? null : number) : number;
                }

                if (await save(subject, value, cancelBox.checked, message)) {
                    // The card was built again; the answer is told on the new block.
                    const fresh = subjectsElement.children[position];
                    if (fresh) {
                        say(fresh.querySelector('[data-role="subject-message"]'), 'Saved.');
                    }
                }
            });
            message.setAttribute('data-role', 'subject-message');

            modeSelect.addEventListener('change', function () {
                if (Number(modeSelect.value) !== 4) {
                    // "Custom" starts from the mode that was shown last.
                    Object.assign(answers, nodeAiModeAnswers(Number(modeSelect.value)));
                    for (const radio of table.querySelectorAll('input')) {
                        radio.checked = String(answers[Number(radio.name.split('-')[2])]) === radio.value;
                    }
                }

                showMode();
            });

            const actions = createNodeElement('div', 'settings-actions');
            actions.appendChild(saveButton);
            block.append(modeLabel, warning, table, limits, rulesNote, rules, cancelLabel, actions, message);
            showMode();
            return block;
        }

        function render() {
            showPause();
            subjectsElement.replaceChildren(...(permissions.Subjects || []).map(subjectBlock));
        }

        function showHours() {
            const setting = settingOf('ai.approvalHours');
            hoursForm.hidden = !setting;
            if (setting) {
                hoursInput.min = String(setting.Minimum);
                hoursInput.max = String(setting.Maximum);
                hoursInput.value = String(setting.Value);
            }
        }

        async function load() {
            // The lists of scripts and workflows name what a rule covers; without them the rules show the plain names.
            const [result, settingResult, nodeResult, packageResult, definitionResult] = await Promise.all([
                fetchNodeJson(`${baseUrl()}/user/nodes/ai/permissions`),
                fetchNodeJson(`${baseUrl()}/user/nodes/settings`),
                fetchNodeJson(`${baseUrl()}/user/nodes`),
                fetchNodeJson(`${baseUrl()}/user/nodes/packages`),
                fetchNodeJson(`${baseUrl()}/user/nodes/workflows/definitions`)
            ]);
            rememberNodeTitles(definitionResult.data, packageResult.data);

            if (!result.ok || !result.data) {
                bodyElement.hidden = true;
                say(statusElement, result.status === 404 ? 'AI permissions are not available on this site yet.' : 'The AI permissions could not be loaded. Try again later.', true);
                return;
            }

            permissions = result.data;
            settings = (settingResult.data && settingResult.data.NodeSettingResults) || [];
            for (const overview of (nodeResult.data && nodeResult.data.NodeOverviews) || []) {
                machineNames.set((overview.Node || {}).Id, nodeFullName(overview.Node || {}));
            }

            say(statusElement, '');
            bodyElement.hidden = false;
            render();
            showHours();
        }

        pauseSwitch.addEventListener('change', async function () {
            const isPaused = pauseSwitch.checked;
            pauseSwitch.disabled = true;
            say(pauseMessage, '');
            const box = pauseCancel.querySelector('input');
            const result = await postNodeJson(`${baseUrl()}/user/nodes/ai/pause`, { Paused: isPaused, CancelJobs: isPaused && !pauseCancel.hidden && box.checked });
            pauseSwitch.disabled = false;
            if (!result.ok || !result.data) {
                pauseSwitch.checked = !isPaused;
                sayRefusal(pauseMessage, result.status);
                return;
            }

            box.checked = false;
            permissions = result.data;
            render();
            say(pauseMessage, isPaused ? 'All AI models are paused.' : 'AI models may ask and run again.');
            document.dispatchEvent(new CustomEvent('digi:events-read'));
        });

        async function writeHours(value) {
            say(hoursMessage, '');
            const result = await postNodeJson(`${baseUrl()}/user/nodes/settings`, { Key: 'ai.approvalHours', Value: value });
            if (!result.ok) {
                say(hoursMessage, refusalText(result.status), true, result.status === 403);
                return;
            }

            const read = await fetchNodeJson(`${baseUrl()}/user/nodes/settings`);
            if (read.ok && read.data) {
                settings = read.data.NodeSettingResults || [];
                showHours();
            }

            say(hoursMessage, value === null ? 'Reset to the default.' : 'Saved.');
        }

        hoursForm.addEventListener('submit', function (event) {
            event.preventDefault();
            const value = Number(hoursInput.value);
            if (hoursInput.value === '' || !Number.isInteger(value) || value < Number(hoursInput.min) || value > Number(hoursInput.max)) {
                say(hoursMessage, `Choose ${hoursInput.min} to ${hoursInput.max} hours.`, true);
                return;
            }

            writeHours(value);
        });

        hoursReset.addEventListener('click', function () { writeHours(null); });

        document.addEventListener('digi:tokens-changed', load);

        load();
    }

    // The line icons of the rows, from the same set as the header's.
    const nodeIconPaths = {
        chevron: ['m6 9 6 6 6-6'],
        more: ['M5 12h.01', 'M12 12h.01', 'M19 12h.01'],
        trash: ['M4 7h16', 'M9 7V4h6v3', 'M6 7l1 13h10l1-13', 'M10 11v5', 'M14 11v5'],
        question: ['M12 22a10 10 0 1 1 0-20 10 10 0 0 1 0 20z', 'M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3', 'M12 17h.01'],
        pause: ['M12 22a10 10 0 1 1 0-20 10 10 0 0 1 0 20z', 'M10 15V9', 'M14 15V9'],
        cancel: ['M12 22a10 10 0 1 1 0-20 10 10 0 0 1 0 20z', 'm9 9 6 6', 'm15 9-6 6'],
        resume: ['M12 22a10 10 0 1 1 0-20 10 10 0 0 1 0 20z', 'm10 8 6 4-6 4z'],
        check: ['m5 12 5 5 9-10'],
        circle: ['M12 20a8 8 0 1 1 0-16 8 8 0 0 1 0 16z'],
        running: ['M12 4a8 8 0 1 1-8 8'],
        dash: ['M6 12h12'],
        battery: ['M4 7h12a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2z', 'M22 11v2', 'M6 11v2', 'M10 11v2'],
        close: ['M6 6l12 12', 'M18 6 6 18'],
        info: ['M12 22a10 10 0 1 1 0-20 10 10 0 0 1 0 20z', 'M12 11v6', 'M12 7h.01'],
        success: ['M12 22a10 10 0 1 1 0-20 10 10 0 0 1 0 20z', 'm8 12.5 3 3 5-6'],
        warning: ['M12 3 2 20h20z', 'M12 10v4', 'M12 17h.01'],
        error: ['M12 22a10 10 0 1 1 0-20 10 10 0 0 1 0 20z', 'M12 7v6', 'M12 17h.01']
    };

    /**
     * Builds one line icon. It says nothing to a screen reader: the button around it carries the label.
     *
     * @param {string} name - A key of nodeIconPaths.
     * @returns {SVGElement} The icon.
     */
    function createNodeIcon(name) {
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        for (const [key, value] of [['width', '18'], ['height', '18'], ['viewBox', '0 0 24 24'], ['fill', 'none'], ['stroke', 'currentColor'],
            ['stroke-width', name === 'more' ? '3' : '2'], ['stroke-linecap', 'round'], ['stroke-linejoin', 'round'], ['aria-hidden', 'true']]) {
            svg.setAttribute(key, value);
        }

        for (const data of nodeIconPaths[name]) {
            const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            path.setAttribute('d', data);
            svg.appendChild(path);
        }

        return svg;
    }

    /**
     * Builds the bar of one limit: its name and use on the left, the note and the percentage on the right, the bar
     * under them. A use nobody counts (null) is told as "up to" its limit and gets no bar; a limit of 0 reads "Off".
     *
     * @param {{label: string, used: number|null, limit: number, unit: string, note: string, compact: boolean}} options -
     *     The limit; unit, note and compact (large numbers as "1.8M") are optional.
     * @returns {HTMLElement} The bar.
     */
    function createMeter(options) {
        const { label, used, limit, unit, note, compact } = options;
        const suffix = unit ? ` ${unit}` : '';
        const format = function (value, short) {
            // The short form is English like the page: other locales write "1.8m" or a word.
            return short
                ? value.toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: 1 })
                : value.toLocaleString(undefined, { maximumFractionDigits: 1 });
        };
        const text = function (short) {
            if (!(limit > 0)) {
                return 'Off';
            }

            return Number.isFinite(used) ? `${format(used, short)} of ${format(limit, short)}${suffix}` : `up to ${format(limit, short)}${suffix}`;
        };

        const element = createNodeElement('div', 'digi-meter');
        const head = createNodeElement('div', 'digi-meter-head');
        const labelElement = createNodeElement('span', 'digi-meter-label');
        labelElement.textContent = label;
        const valueElement = createNodeElement('span', 'digi-meter-value');
        valueElement.textContent = text(!!compact);
        if (compact) {
            valueElement.title = text(false);
        }

        head.append(labelElement, valueElement);
        element.appendChild(head);

        const isCounted = limit > 0 && Number.isFinite(used);
        if (note && isCounted) {
            const noteElement = createNodeElement('span', 'digi-meter-note');
            noteElement.textContent = note;
            head.appendChild(noteElement);
        }

        if (!isCounted) {
            return element;
        }

        // 100 % is said only once the limit is reached.
        const percent = used >= limit ? 100 : Math.min(99, Math.round((used / limit) * 100));
        const percentElement = createNodeElement('span', 'digi-meter-percent');
        percentElement.textContent = `${percent} %`;
        head.appendChild(percentElement);

        const bar = createNodeElement('div', 'digi-meter-bar');
        bar.setAttribute('role', 'meter');
        bar.setAttribute('aria-valuemin', '0');
        bar.setAttribute('aria-valuemax', String(limit));
        bar.setAttribute('aria-valuenow', String(Math.min(used, limit)));
        bar.setAttribute('aria-valuetext', text(false));
        bar.setAttribute('aria-label', label);
        const fill = createNodeElement('div', 'digi-meter-fill');
        fill.setAttribute('data-level', percent < 80 ? 'normal' : (percent < 95 ? 'elevated' : 'high'));
        fill.style.width = `${percent}%`;
        bar.appendChild(fill);
        element.appendChild(bar);

        return element;
    }

    /**
     * Formats a memory size the way the machine list reads: "8 GB", "256 GB".
     *
     * @param {number|null} memoryMiB - The size in MiB, or null when the machine could not read it.
     * @returns {string} The formatted size, or "-" for an unread value.
     */
    function formatMemory(memoryMiB) {
        return Number.isFinite(memoryMiB) ? `${Math.round(memoryMiB / 1024)} GB` : '\u2014';
    }

    /**
     * Formats a free disk size: "40 GB free", "1.6 TB free".
     *
     * @param {number|null} diskGiB - The size in GiB, or null when the machine could not read it.
     * @returns {string} The formatted size, or "-" for an unread value.
     */
    function formatDisk(diskGiB) {
        if (!Number.isFinite(diskGiB)) {
            return '\u2014';
        }

        return diskGiB >= 1024 ? `${(diskGiB / 1024).toFixed(1)} TB free` : `${diskGiB} GB free`;
    }

    /**
     * Formats a measured download speed. The wire value is in kilobits per second.
     *
     * @param {number|null} downKbps - The speed in kbit/s, or null when the machine could not measure it.
     * @returns {string} The formatted speed, or "-" for an unread value.
     */
    function formatDownload(downKbps) {
        return Number.isFinite(downKbps)
            ? `${(downKbps / 1000).toLocaleString(undefined, { maximumFractionDigits: 1 })} Mbit/s down`
            : '\u2014';
    }

    /**
     * Formats a stored time as the age it has now: "just now", "8 min ago", "3 days ago".
     *
     * @param {string|null} value - An ISO instant, or null.
     * @returns {string} The age, or "-" for a missing time.
     */
    function formatAge(value) {
        const time = value ? Date.parse(value) : NaN;
        if (Number.isNaN(time)) {
            return '\u2014';
        }

        const seconds = Math.max(0, Math.round((Date.now() - time) / 1000));
        if (seconds < 60) {
            return 'just now';
        }

        const minutes = Math.round(seconds / 60);
        if (minutes < 60) {
            return `${minutes} min ago`;
        }

        const hours = Math.round(minutes / 60);
        if (hours < 24) {
            return `${hours} h ago`;
        }

        return `${Math.round(hours / 24)} days ago`;
    }

    // A span of time: "45 s", "6 min", "2 h 5 min", "3 days".
    function formatDuration(milliseconds) {
        if (!Number.isFinite(milliseconds) || milliseconds < 0) {
            return '\u2014';
        }

        const seconds = Math.round(milliseconds / 1000);
        if (seconds < 60) {
            return `${seconds} s`;
        }

        const minutes = Math.round(seconds / 60);
        if (minutes < 60) {
            return `${minutes} min`;
        }

        const hours = Math.floor(minutes / 60);
        return hours < 48 ? `${hours} h ${minutes % 60} min` : `${Math.round(hours / 24)} days`;
    }

    function formatDateTime(value) {
        const time = value ? Date.parse(value) : NaN;
        return Number.isNaN(time) ? '\u2014' : new Date(time).toLocaleString();
    }

    // The status of a job as a person reads it, the cases of 10 §2.3 spelled out.
    // isShort is the line of a folded row: how it ended, without why.
    function nodeJobStatusText(job, machineName, isShort) {
        const total = job.ProgressTotal;
        const current = job.ProgressCurrent;

        if (job.Status === 5) {
            const since = Date.parse(job.InterruptedAt || '');
            return `Waiting for ${machineName} to reconnect${Number.isNaN(since) ? '' : ` (${formatDuration(Date.now() - since)})`}`;
        }

        if (job.Status === 1) {
            if (job.Reason === 16) {
                return 'Handed back. Queued again';
            }

            return job.CheckpointSeq > 0 && total > 0 && Number.isFinite(current)
                ? `Queued (resumes from ${Math.round((current / total) * 100)} %)`
                : 'Queued';
        }

        if (isShort && job.Status >= 10) {
            return nodeJobStatusTexts[job.Status] || 'Unknown';
        }

        if (job.Status === 12 && (job.Reason === 2 || job.Reason === 22)) {
            return job.Reason === 2 ? 'Cancelled by the machine\u2019s owner' : 'Cancelled at the machine';
        }

        const status = nodeJobStatusTexts[job.Status] || 'Unknown';
        // A request of an AI model that was never run says why it ended: denied, not answered, paused.
        const isRefused = job.Status === 12 && (job.Reason === 17 || job.Reason === 18 || job.Reason === 19);
        const reason = job.Status === 11 || job.Status === 13 || isRefused ? nodeJobReasonTexts[job.Reason] : '';
        return reason ? `${status} (${reason})` : status;
    }

    /**
     * Makes an identifier for one run request, so a click lost on a slow link never runs twice
     * (the server answers a repeated requestId with the job it already created).
     *
     * @returns {string} A new identifier.
     */
    function newNodeRequestId() {
        if (window.crypto && typeof window.crypto.randomUUID === 'function') {
            return window.crypto.randomUUID();
        }

        return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (character) {
            const random = Math.floor(Math.random() * 16);
            const value = character === 'x' ? random : (random & 0x3) | 0x8;
            return value.toString(16);
        });
    }

    /**
     * The name a machine goes by: the display name its owner gave it, or its Windows name.
     *
     * @param {Object} machine - The node.
     * @returns {string} The name.
     */
    function nodeDisplayName(machine) {
        return (machine.DisplayName || '').trim() || (machine.MachineName || '').trim() || 'Machine';
    }

    // The display name, with the Windows name in brackets when the two differ.
    function nodeFullName(machine) {
        const displayName = (machine.DisplayName || '').trim();
        const machineName = (machine.MachineName || '').trim();
        return displayName && machineName && machineName !== displayName ? `${displayName} (${machineName})` : nodeDisplayName(machine);
    }

    /**
     * The status text of a machine (10 §2.1): the server's derived status, with what it holds or why it
     * takes nothing more.
     *
     * @param {Object} overview - The row of the machine list.
     * @returns {string} The text.
     */
    function nodeStatusText(overview) {
        const machine = overview.Node || {};
        const count = overview.RunningJobCount;
        const jobs = count > 0 ? `${count} ${count === 1 ? 'job' : 'jobs'}` : '';

        switch (overview.Status) {
            case 7:
                return `Unavailable \u00b7 job waiting (${formatAge(machine.LastSeenAt).replace(/ ago$/, '')})`;
            case 10:
                return 'Busy \u00b7 connection delayed';
            case 11: {
                const detail = nodeBusyReasonTexts[machine.BusyReason] || jobs;
                return detail ? `Busy \u00b7 ${detail}` : 'Busy';
            }

            case 12:
                return jobs ? `Available \u00b7 ${jobs}` : 'Available';
            default:
                return nodeStatusTexts[overview.Status] || 'Unknown';
        }
    }

    /**
     * The benchmark the speed bars are drawn against: the fastest multi-thread score of the newest
     * benchmark version among the machines. A score of an older version is not comparable and gets no bar.
     *
     * @param {Object[]} overviews - The machine list.
     * @returns {{version: number, multiThread: number}|null} The reference, or null when nothing is measured.
     */
    function nodeBenchmarkReference(overviews) {
        let reference = null;
        for (const overview of overviews) {
            const benchmark = (((overview.Node || {}).Specification) || {}).Benchmark;
            if (!benchmark || !Number.isFinite(benchmark.MultiThread)) {
                continue;
            }

            const version = benchmark.Version || 0;
            if (!reference || version > reference.version) {
                reference = { version: version, multiThread: benchmark.MultiThread };
            } else if (version === reference.version && benchmark.MultiThread > reference.multiThread) {
                reference.multiThread = benchmark.MultiThread;
            }
        }

        return reference;
    }

    // Set by setupNodes: the machine list is then read once for the page and announced as 'digi:nodes', so the
    // run form and the job names follow it instead of reading it beside it.
    let nodeListAnnounced = false;

    /**
     * Wires the Machines section of the Nodes tab: one row per machine with its status, specification line,
     * load bar (D108) and reserved budget, the row menu with Set as default (D58), the delete button, the
     * details panel with Can run, and the banners for what stays wrong until it is resolved. Polls the
     * machine list every 10 seconds.
     *
     * The section supplies the hooks; the rows are built here. Expected hooks inside sectionId:
     * [data-role="list"] (the rows), [data-role="empty"] (shown when there is no machine yet) and
     * [data-role="status"] (the "Reconnecting" line). Anywhere on the page: [data-role="banners"]
     * (optional). All fit verdicts come from the server (GET user/nodes/fit?nodeId=) and are never
     * computed here (D63).
     *
     * @param {string} sectionId - The id of the element holding the machine list.
     */
    function setupNodes(sectionId) {
        const section = document.getElementById(sectionId);
        if (!section) {
            return;
        }

        const listElement = section.querySelector('[data-role="list"]');
        const emptyElement = section.querySelector('[data-role="empty"]');
        const bannersElement = document.querySelector('[data-role="banners"]');
        if (!listElement) {
            return;
        }

        nodeListAnnounced = true;

        // Another section removed a machine: the list is read again.
        document.addEventListener('digi:nodes-changed', function () { poll.refresh(); });

        // Another section points at a machine: its row is opened and scrolled to.
        document.addEventListener('digi:node-open', function (event) {
            const row = rows.get(event.detail.nodeId);
            if (row) {
                row.open();
            }
        });

        const rows = createNodeRows(listElement, createMachineRow);
        const banners = bannersElement ? createNodeRows(bannersElement, createBanner) : null;
        const poll = createNodePoll(section, 10 * 1000, load);
        let benchmarkReference = null;

        function idOf(overview) {
            return (overview.Node || {}).Id || '';
        }

        async function load() {
            const result = await fetchNodeJson(`${baseUrl()}/user/nodes`);
            if (!result.ok) {
                return null;
            }

            const overviews = (result.data && result.data.NodeOverviews) || [];
            benchmarkReference = nodeBenchmarkReference(overviews);
            rows.show(overviews, idOf);
            document.dispatchEvent(new CustomEvent('digi:nodes', { detail: overviews }));

            if (banners) {
                // Update required (3) and Sandbox check failed (5): no job runs there until it is resolved.
                banners.show(overviews.filter(function (overview) { return overview.Status === 3 || overview.Status === 5; }), idOf);
            }

            if (emptyElement) {
                emptyElement.hidden = overviews.length > 0;
            }

            return 10 * 1000;
        }

        // The buttons read the machine as the last round left it, never as it was when the row was built.
        async function write(route, body) {
            const result = await postNodeJson(`${baseUrl()}${route}`, body);
            if (result.ok) {
                await poll.refresh();
            }
        }

        async function remove(machine) {
            if (window.confirm(`Remove '${nodeDisplayName(machine)}'? It will stop running jobs immediately and must be connected again to come back.`)) {
                await write('/user/nodes/remove', { Id: machine.Id });
            }
        }

        // An owner clears the dispute mark with a fresh password sign-in (07 §6); the refusals are the server's.
        async function clearDispute(machine, sayRefusal) {
            if (!window.confirm(`Clear the dispute mark of '${nodeDisplayName(machine)}'? Jobs for 'any machine' can run on it again.`)) {
                return;
            }

            sayRefusal('');
            const result = await postNodeJson(`${baseUrl()}/user/nodes/dispute/clear`, { Id: machine.Id });
            if (result.ok) {
                await poll.refresh();
            } else if (!sessionEnded) {
                sayRefusal(result.status === 403 ? 'Sign in with your password again to clear this mark.'
                    : result.status === 409 ? 'Only the operator can clear this mark: it is the third within 30 days.'
                        : 'The mark could not be cleared. Try again later.');
            }
        }

        function createBanner() {
            let overview = {};
            let machine = {};

            const banner = createNodeElement('div', 'digi-node-banner');
            const text = document.createElement('span');
            const download = createNodeElement('a', 'gis-button');
            download.href = `${baseUrl()}/settings/nodes/download`;
            download.textContent = 'Download';
            const details = createNodeButton('Details', async function () {
                const row = rows.get(idOf(overview));
                if (row) {
                    row.open();
                }
            }, 'gis-button-secondary');
            const removeButton = createNodeButton('Remove', function () { return remove(machine); }, 'settings-button-danger');
            banner.append(text, download, details, removeButton);

            function update(value) {
                overview = value;
                machine = value.Node || {};

                const updateRequired = overview.Status === 3;
                const message = updateRequired
                    ? `${nodeDisplayName(machine)} needs a newer DiGi Node. It runs no jobs until it is updated.`
                    : `${nodeDisplayName(machine)} failed its security check and runs no jobs. Restart DiGi Node, or reinstall it.`;

                // Written only when it changed: the banners are a live region.
                if (text.textContent !== message) {
                    setNodeMessageText(text, message);
                }

                banner.classList.toggle('digi-message-warning', updateRequired);
                banner.classList.toggle('digi-message-error', !updateRequired);
                download.hidden = !updateRequired;
                details.hidden = updateRequired;
            }

            return { element: banner, update: update };
        }

        function createMachineRow() {
            let overview = {};
            let machine = {};

            const row = createNodeElement('div', 'digi-node-row');
            const head = createNodeElement('div', 'digi-node-row-head');
            const dot = createNodeElement('span', 'digi-node-dot');
            dot.setAttribute('aria-hidden', 'true');
            const name = createNodeElement('span', 'digi-node-name');
            const version = createNodeElement('span', 'digi-node-version');
            const status = createNodeElement('span', 'digi-node-status');
            const seen = createNodeElement('span', 'digi-node-seen');
            const badge = createNodeElement('span', 'digi-node-default');
            badge.textContent = 'Default';

            // The row menu: a disclosure, so it opens and closes by keyboard without a script of its own.
            const menu = createNodeElement('details', 'digi-node-menu');
            const menuSummary = createNodeElement('summary', 'digi-node-icon');
            menuSummary.appendChild(createNodeIcon('more'));
            const menuPanel = createNodeElement('div', 'digi-node-menu-panel');
            const defaultButton = createNodeButton('Set as default', function () {
                menu.open = false;
                return write('/user/nodes/default', { Id: machine.Id, IsDefault: !overview.IsDefault });
            }, 'gis-button-secondary');
            const hint = createNodeElement('p', 'digi-node-menu-hint');
            hint.textContent = "Jobs for 'any machine' run here when it is available.";

            // The dialog that is open for this machine, so that a poll brings it up to date.
            let settingsDialog = null;
            const settingsButton = createNodeButton('Settings', async function () {
                menu.open = false;
                settingsDialog = openMachineSettings(overview, function () { settingsDialog = null; });
            }, 'gis-button-secondary');
            menuPanel.append(settingsButton, defaultButton, hint);
            menu.append(menuSummary, menuPanel);

            const removeButton = createNodeElement('button', 'digi-node-icon digi-node-delete');
            removeButton.type = 'button';
            removeButton.appendChild(createNodeIcon('trash'));
            removeButton.addEventListener('click', async function () {
                removeButton.disabled = true;
                await remove(machine);
                removeButton.disabled = false;
            });

            const toggle = createNodeElement('button', 'digi-node-icon digi-node-toggle');
            toggle.type = 'button';
            toggle.setAttribute('aria-expanded', 'false');
            toggle.appendChild(createNodeIcon('chevron'));

            const actions = createNodeElement('span', 'digi-node-row-actions');
            actions.append(menu, removeButton, toggle);
            head.append(dot, name, badge, status, seen, version, actions);

            const specLine = createNodeElement('div', 'digi-node-spec');
            const specFull = createNodeElement('span', 'digi-node-spec-full');
            const specShort = createNodeElement('span', 'digi-node-spec-short');
            const onBattery = createNodeElement('span', 'digi-node-on-battery');
            onBattery.append(createNodeIcon('battery'), ' on battery');
            // A laptop on mains power: the symbol alone, with its words for a tooltip and a screen reader.
            const battery = createNodeElement('span', 'digi-node-battery');
            battery.setAttribute('role', 'img');
            battery.setAttribute('aria-label', 'Has a battery');
            battery.title = 'Has a battery';
            battery.appendChild(createNodeIcon('battery'));
            const asOf = createNodeElement('span', 'digi-node-as-of');
            specLine.append(specFull, specShort, onBattery, asOf);

            const loadLine = createNodeElement('div', 'digi-node-load-line');
            const bar = loadBar();
            const reserved = createNodeElement('span', 'digi-node-reserved');
            loadLine.append(bar.element, reserved);

            const detailsPanel = createNodeElement('div', 'digi-node-details');
            detailsPanel.hidden = true;
            const facts = document.createElement('div');
            const canRunTitle = createNodeElement('div', 'digi-node-detail-label digi-node-canrun-title');
            canRunTitle.textContent = 'Can run';
            const canRunList = createNodeElement('div', 'digi-node-canrun');
            detailsPanel.append(facts, canRunTitle, canRunList);

            let canRunLoaded = false;
            async function show(open) {
                detailsPanel.hidden = !open;
                toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
                if (!open) {
                    return;
                }

                fillDetails(facts, overview, machine);
                if (!canRunLoaded) {
                    canRunLoaded = true;
                    await fillCanRun(canRunList, machine);
                }
            }

            toggle.addEventListener('click', function () { show(detailsPanel.hidden); });

            // The mark of a server check that disagreed (07 §6), read without opening the row.
            const dispute = createNodeElement('div', 'digi-node-dispute');
            const disputeText = document.createElement('span');
            const disputeRefusal = createNodeElement('p', 'digi-node-dispute-refusal');
            disputeRefusal.setAttribute('role', 'alert');
            function sayDisputeRefusal(message) {
                disputeRefusal.textContent = message;
                disputeRefusal.hidden = !message;
            }

            sayDisputeRefusal('');
            const disputeButton = createNodeButton('Clear dispute mark', function () { return clearDispute(machine, sayDisputeRefusal); }, 'gis-button-secondary');
            dispute.append(disputeText, disputeButton, disputeRefusal);

            row.append(head, dispute, specLine, loadLine, detailsPanel);

            function update(value) {
                overview = value;
                machine = value.Node || {};
                row.setAttribute('data-node-id', machine.Id || '');

                // A member sees the mark but is not offered the button; a mark that is gone takes its refusal with it.
                dispute.hidden = !machine.DisputedAt;
                disputeButton.hidden = overview.Role !== 1;
                disputeText.textContent = dispute.hidden
                    ? ''
                    : `Disputed since ${formatDateTime(machine.DisputedAt)}: a server check did not match the results of this machine. Jobs for 'any machine' skip it; a job that names it still runs on it.`;
                if (dispute.hidden) {
                    sayDisputeRefusal('');
                }

                name.textContent = nodeFullName(machine);

                version.textContent = machine.AppVersion || '\u2014';
                dot.setAttribute('data-status', String(overview.Status));
                status.textContent = nodeStatusText(overview);
                seen.textContent = formatAge(machine.LastSeenAt);
                badge.hidden = !overview.IsDefault;
                settingsButton.hidden = !offersMachineSettings(overview);
                if (settingsDialog) {
                    settingsDialog.update(overview);
                }
                defaultButton.textContent = overview.IsDefault ? 'Remove default' : 'Set as default';
                menuSummary.setAttribute('aria-label', `Actions for ${nodeDisplayName(machine)}`);
                removeButton.setAttribute('aria-label', `Remove ${nodeDisplayName(machine)}`);
                removeButton.title = `Remove ${nodeDisplayName(machine)}`;
                toggle.setAttribute('aria-label', `Details of ${nodeDisplayName(machine)}`);

                const specification = machine.Specification;
                specFull.textContent = specification ? specificationLine(specification) : 'Specification not reported yet';
                specShort.textContent = specification ? shortSpecificationLine(specification) : 'Specification not reported yet';
                onBattery.hidden = !(specification && specification.HasBattery && machine.OnBattery);
                // One symbol: with "on battery" shown, the line needs no second one.
                if (specification && specification.HasBattery && onBattery.hidden) {
                    specFull.append(' \u00b7 ', battery);
                }

                // A machine that is off (7, 8) keeps what it reported last, and says how old that is.
                asOf.hidden = !(specification && (overview.Status === 7 || overview.Status === 8));
                asOf.textContent = asOf.hidden ? '' : `as of ${formatAge(machine.LastSeenAt)}`;

                // A member of a shared machine sees no load bar (10 §2.1).
                bar.element.hidden = overview.Role === 2;
                bar.update(overview, machine);
                updateReserved(reserved, overview, machine);

                if (!detailsPanel.hidden) {
                    fillDetails(facts, overview, machine);
                }
            }

            function open() {
                revealNodeTab(row);
                show(true);
                row.scrollIntoView({ block: 'nearest' });
                toggle.focus();
            }

            return { element: row, update: update, open: open };
        }

        // Only an owner changes a machine, and a server that does not take changes yet sends neither member.
        function offersMachineSettings(overview) {
            return overview.Role === 1 && (typeof overview.IsWebSettingsSupported === 'boolean' || !!overview.WebSettings);
        }

        // The settings of a machine that an owner changes from here (DiGi.Node D179). A further setting is one more
        // entry of this list: `key` is its name on the wire and in what is asked for, `reported` what the machine says now.
        const machineSettings = [
            { key: 'DisplayName', label: 'Name', type: 'text', maxLength: 100, reported: function (overview, machine) { return machine.DisplayName || ''; } },
            { key: 'MaxCpuPercent', label: 'Max CPU %', type: 'number', min: 10, max: 80, reported: function (overview, machine) { return machine.MaxCpuPercent; } },
            { key: 'MaxMemoryPercent', label: 'Max memory %', type: 'number', min: 10, max: 80, reported: function (overview) { return overview.MaxMemoryPercent; } }
        ];

        function openMachineSettings(initial, onClosed) {
            let overview = initial;
            let machine = initial.Node || {};
            let refusal = '';
            let isSaved = false;

            const sheet = openNodeDialog(section, 'Settings', 'digi-node-machine-settings', onClosed);
            const form = createNodeElement('form', 'digi-node-machine-settings-fields');
            form.noValidate = true;

            const fields = machineSettings.map(function (setting) {
                const label = createNodeElement('label', 'digi-node-machine-setting');
                const caption = createNodeElement('span', 'digi-node-detail-label');
                caption.textContent = setting.label;
                const input = document.createElement('input');
                input.type = setting.type;
                input.name = setting.key;
                if (setting.maxLength) {
                    input.maxLength = setting.maxLength;
                }

                if (setting.type === 'number') {
                    input.min = String(setting.min);
                    input.max = String(setting.max);
                }

                input.addEventListener('input', function () { input.dataset.edited = 'true'; });
                label.append(caption, input);
                if (setting.type === 'number') {
                    const range = createNodeElement('span', 'digi-node-menu-hint');
                    range.textContent = `${setting.min} to ${setting.max} from here`;
                    label.appendChild(range);
                }

                form.appendChild(label);
                return { setting: setting, input: input };
            });

            const note = createNodeElement('p', 'digi-node-menu-hint');
            note.setAttribute('role', 'status');
            const actions = createNodeElement('div', 'digi-node-dialog-actions');
            const saveButton = createNodeElement('button', 'gis-button');
            saveButton.type = 'submit';
            saveButton.textContent = 'Save';
            actions.appendChild(saveButton);
            form.append(note, actions);
            sheet.body.appendChild(form);

            // What a field shows: what was asked for and waits, or else what the machine reports.
            function current(setting) {
                const asked = (overview.WebSettings || {})[setting.key];
                return asked === undefined || asked === null ? setting.reported(overview, machine) : asked;
            }

            function show() {
                sheet.state.textContent = nodeFullName(machine);
                for (const field of fields) {
                    const value = current(field.setting);
                    if (field.input.dataset.edited !== 'true') {
                        field.input.value = value === undefined || value === null ? '' : String(value);
                    }

                    if (field.setting.key === 'DisplayName') {
                        field.input.placeholder = machine.MachineName || '';
                    }
                }

                const isWaiting = !!overview.WebSettings;
                note.textContent = refusal
                    || (overview.IsWebSettingsSupported === false
                        ? (isWaiting ? 'Waiting: update DiGi Node on this machine to apply it.' : 'A change made here waits until DiGi Node on this machine is updated.')
                        : isWaiting ? 'Waiting for the machine.'
                            : isSaved ? 'The machine has answered. These are the values it uses now.' : '');
                note.hidden = !note.textContent;
            }

            form.addEventListener('submit', async function (event) {
                event.preventDefault();
                const body = { Id: machine.Id };
                refusal = '';

                for (const field of fields) {
                    const setting = field.setting;
                    if (field.input.dataset.edited !== 'true') {
                        continue;
                    }

                    const value = setting.type === 'number' ? Number(field.input.value) : field.input.value.trim();
                    if (value === current(setting)) {
                        continue;
                    }

                    if (setting.type === 'number' && (!Number.isInteger(value) || value < setting.min || value > setting.max)) {
                        refusal = `${setting.label} set from here is a whole number from ${setting.min} to ${setting.max}.`;
                    } else {
                        body[setting.key] = value;
                    }
                }

                if (!refusal && Object.keys(body).length === 1) {
                    refusal = 'Nothing was changed.';
                }

                if (!refusal) {
                    saveButton.disabled = true;
                    const result = await postNodeJson(`${baseUrl()}/user/nodes/machine/settings`, body);
                    saveButton.disabled = false;
                    if (result.ok) {
                        isSaved = true;
                        for (const field of fields) {
                            delete field.input.dataset.edited;
                        }

                        await poll.refresh();
                    } else if (!sessionEnded) {
                        refusal = result.status === 404 ? 'Only an owner of the machine can change it.'
                            : result.status === 400 ? 'The values were not accepted.'
                                : 'The change could not be saved. Try again later.';
                    }
                }

                show();
            });

            show();
            return {
                update: function (value) {
                    overview = value;
                    machine = value.Node || {};
                    show();
                }
            };
        }

        function updateReserved(element, overview, machine) {
            const threads = overview.ReservedThreads;
            const memoryMiB = overview.ReservedMemoryMiB;
            element.hidden = !(threads > 0 || memoryMiB > 0);
            if (element.hidden) {
                element.textContent = '';
                return;
            }

            // What DiGi jobs may use, against the budget of the tray; the load bar is what all programs use now.
            const budget = machine.Budget || {};
            const gigabytes = function (value) { return Math.round((value || 0) / 1024); };
            element.textContent = Number.isFinite(budget.Threads) && Number.isFinite(budget.MemoryMiB)
                ? `Reserved ${threads || 0} of ${budget.Threads} threads \u00b7 ${gigabytes(memoryMiB)} of ${gigabytes(budget.MemoryMiB)} GB`
                : `Reserved ${threads || 0} threads \u00b7 ${gigabytes(memoryMiB)} GB`;
        }

        function specificationLine(specification) {
            const cpu = specification.Cpu;
            const gpus = specification.Gpus || [];
            const parts = [
                cpu && cpu.Model ? cpu.Model : '\u2014',
                cpu && Number.isFinite(cpu.PhysicalCores) && Number.isFinite(cpu.LogicalProcessors)
                    ? `${cpu.PhysicalCores}C/${cpu.LogicalProcessors}T`
                    : '\u2014',
                formatMemory(specification.MemoryMiB),
                gpus.length > 0
                    ? gpus.map(function (gpu) {
                        return `${gpu.Name || '\u2014'}${Number.isFinite(gpu.DedicatedMemoryMiB) ? ` ${formatMemory(gpu.DedicatedMemoryMiB)}` : ''}`;
                    }).join(', ')
                    : 'no GPU',
                formatDisk(specification.FreeDiskGiB)
            ];

            return parts.join(' \u00b7 ');
        }

        // The phone's line: "16C · 64 GB · GPU".
        function shortSpecificationLine(specification) {
            const cpu = specification.Cpu;
            return [
                cpu && Number.isFinite(cpu.PhysicalCores) ? `${cpu.PhysicalCores}C` : '\u2014',
                formatMemory(specification.MemoryMiB),
                (specification.Gpus || []).length > 0 ? 'GPU' : 'no GPU'
            ].join(' \u00b7 ');
        }

        function loadBar() {
            const wrap = createNodeElement('div', 'digi-node-load');
            const label = createNodeElement('span', 'digi-node-load-label');
            label.textContent = 'Load';

            // The bar is a meter with the same text as its tooltip and its number, so nobody has to
            // depend on the colour (10 §2.1). A red bar is not an error.
            const bar = createNodeElement('div', 'digi-load-bar');
            bar.setAttribute('role', 'meter');
            bar.setAttribute('aria-valuemin', '0');
            bar.setAttribute('aria-valuemax', '100');

            const fill = createNodeElement('div', 'digi-load-fill');
            bar.appendChild(fill);

            const number = createNodeElement('span', 'digi-node-load-number');
            wrap.append(label, bar, number);

            function update(overview, machine) {
                const percent = machine.CpuPercent;
                if (Number.isFinite(percent)) {
                    const meaning = `Processor ${percent} % busy, all programs together`;
                    bar.setAttribute('aria-valuenow', String(percent));
                    bar.setAttribute('aria-label', meaning);
                    bar.title = meaning;
                    fill.style.width = `${percent}%`;

                    // The level is the server's (its NodeLoadLevel); the thresholds of D108 (green below
                    // 60 %, amber from 60 %, red from 85 %) are only the fallback for a server that sent
                    // no level with the number.
                    let level = { 1: 'low', 2: 'elevated', 3: 'high' }[overview.LoadLevel];
                    if (!level) {
                        level = percent < 60 ? 'low' : (percent < 85 ? 'elevated' : 'high');
                    }

                    fill.setAttribute('data-level', level);
                    number.textContent = `${percent} %`;
                } else {
                    // Without a current value (a machine that is off) the bar stays empty and shows "-".
                    const meaning = 'Processor load unknown';
                    bar.removeAttribute('aria-valuenow');
                    bar.setAttribute('aria-label', meaning);
                    bar.title = meaning;
                    fill.style.width = '0';
                    number.textContent = '\u2014';
                }
            }

            return { element: wrap, update: update };
        }

        function fillDetails(factsElement, overview, machine) {
            const specification = machine.Specification || {};
            const cpu = specification.Cpu;
            const benchmark = specification.Benchmark;
            const budget = machine.Budget;

            factsElement.textContent = '';

            function detail(label, content) {
                const line = createNodeElement('div', 'digi-node-detail');
                const labelElement = createNodeElement('span', 'digi-node-detail-label');
                labelElement.textContent = label;
                const valueElement = createNodeElement('span', 'digi-node-detail-value');
                valueElement.append(content);
                line.append(labelElement, valueElement);
                factsElement.appendChild(line);
                return valueElement;
            }

            detail('Processor', cpu
                ? `${cpu.Model || '\u2014'}${Number.isFinite(cpu.BaseClockMHz) ? `, ${(cpu.BaseClockMHz / 1000).toFixed(1)} GHz` : ''}${Number.isFinite(cpu.PhysicalCores) ? ` \u00b7 ${cpu.PhysicalCores} cores / ${cpu.LogicalProcessors} threads` : ''}`
                : '\u2014');
            detail('Memory', formatMemory(specification.MemoryMiB));
            detail('Graphics', (specification.Gpus || []).map(function (gpu) {
                return `${gpu.Name || '\u2014'}${Number.isFinite(gpu.DedicatedMemoryMiB) ? ` \u00b7 ${formatMemory(gpu.DedicatedMemoryMiB)}` : ''}${gpu.Direct3D12 ? ' \u00b7 DirectX 12' : ''}`;
            }).join(', ') || (specification.Gpus ? 'no GPU' : '\u2014'));
            detail('Disk', Number.isFinite(specification.FreeDiskGiB) ? `${formatDisk(specification.FreeDiskGiB)} (cache and job folders)` : '\u2014');
            detail('System', [
                specification.OsVersion,
                specification.DotNetRuntime,
                specification.HasBattery === true ? 'Laptop' : (specification.HasBattery === false ? 'Desktop' : null)
            ].filter(Boolean).join(' \u00b7 ') || '\u2014');

            const speed = detail('Speed', benchmark && Number.isFinite(benchmark.MultiThread)
                ? `${benchmark.MultiThread.toLocaleString()} multi-thread \u00b7 ${(benchmark.SingleThread || 0).toLocaleString()} single-thread (measured ${formatAge(benchmark.MeasuredAt)})`
                : '\u2014');

            // Against the fastest of the same benchmark version only: another version measures differently.
            if (benchmark && benchmarkReference && (benchmark.Version || 0) === benchmarkReference.version && benchmarkReference.multiThread > 0) {
                const percent = Math.round((benchmark.MultiThread / benchmarkReference.multiThread) * 100);
                const comparison = createNodeElement('span', 'digi-node-speed');
                const speedBar = createNodeElement('span', 'digi-load-bar');
                speedBar.setAttribute('aria-hidden', 'true');
                const speedFill = createNodeElement('span', 'digi-load-fill');
                speedFill.setAttribute('data-level', 'speed');
                speedFill.style.width = `${percent}%`;
                speedBar.appendChild(speedFill);
                const speedText = document.createElement('span');
                speedText.textContent = percent >= 100 ? 'fastest of your machines' : `${percent} % of your fastest machine`;
                comparison.append(speedBar, speedText);
                speed.appendChild(comparison);
            }

            const memoryUsed = Number.isFinite(machine.AvailableMemoryMiB) && Number.isFinite(specification.MemoryMiB) && specification.MemoryMiB > 0
                ? Math.round((1 - machine.AvailableMemoryMiB / specification.MemoryMiB) * 100)
                : null;
            detail('Load now', `${Number.isFinite(machine.CpuPercent) ? `Processor ${machine.CpuPercent} %` : '\u2014'}${memoryUsed === null ? '' : ` \u00b7 memory ${memoryUsed} % in use`}`);
            detail('Connection', Number.isFinite(machine.DownKbps) || Number.isFinite(machine.RttMs)
                ? `${formatDownload(machine.DownKbps)} \u00b7 ${Number.isFinite(machine.RttMs) ? `${machine.RttMs} ms` : '\u2014'}`
                : '\u2014');
            detail('DiGi Node', [
                Number.isFinite(machine.MaxCpuPercent)
                    ? `Max CPU ${machine.MaxCpuPercent} %${budget && Number.isFinite(budget.Threads) && cpu && Number.isFinite(cpu.LogicalProcessors) ? ` (${budget.Threads} of ${cpu.LogicalProcessors} threads)` : ''}`
                    : null,
                budget && budget.MaxConcurrentJobs > 0 ? `Max ${budget.MaxConcurrentJobs} concurrent jobs` : null,
                `Sandbox ${machine.SandboxOk === true ? 'OK' : (machine.SandboxOk === false ? 'check failed' : 'unknown')}`
            ].filter(Boolean).join(' \u00b7 '));
            detail('Paired', machine.CreatedAt ? new Date(machine.CreatedAt).toLocaleDateString() : '\u2014');

            if (!offersMachineSettings(overview)) {
                const rename = createNodeElement('p', 'digi-node-menu-hint');
                rename.textContent = 'Rename it in DiGi Node on that machine.';
                factsElement.appendChild(rename);
            }
        }

        async function fillCanRun(canRunList, machine) {
            canRunList.textContent = 'Loading.';

            // The verdicts are the server's: a mark per script with the server's own reason
            // ("below recommended: 32 GB memory"), never recomputed in the browser (D63).
            const result = await fetchNodeJson(`${baseUrl()}/user/nodes/fit?nodeId=${encodeURIComponent(machine.Id)}`);
            canRunList.textContent = '';

            if (!result.ok || !result.data) {
                canRunList.textContent = 'The verdicts could not be loaded.';
                return;
            }

            const fits = result.data.NodePackageFits || [];
            if (fits.length === 0) {
                canRunList.textContent = 'No script to run yet.';
                return;
            }

            for (const fit of fits) {
                const verdict = fit.Fit || {};
                const mark = nodeFitMarks[verdict.NodeFit] || { mark: '?', meaning: 'Unknown' };
                const reasons = (verdict.NodeFitItems || []).map(function (item) { return item.Message; }).filter(Boolean);

                const line = createNodeElement('div', 'digi-node-canrun-row');
                line.title = reasons.length > 0 ? reasons.join('; ') : mark.meaning;

                const markElement = createNodeElement('span', 'digi-node-canrun-mark');
                markElement.setAttribute('data-fit', String(verdict.NodeFit));
                markElement.setAttribute('role', 'img');
                markElement.setAttribute('aria-label', mark.meaning);
                markElement.textContent = mark.mark;

                const runnable = (verdict.NodeFit === 1 || verdict.NodeFit === 2) && !!document.querySelector('[data-role="run-script"]');
                const text = runnable ? createNodeElement('button', 'digi-node-canrun-run') : document.createElement('span');
                text.textContent = `${nodeTitle(nodeTitles.get(`package:${fit.Name}`), fit.Name || 'Script', fit.Version)}${reasons.length > 0 ? ` \u2014 ${reasons.join('; ')}` : ''}`;
                if (runnable) {
                    text.type = 'button';
                    text.addEventListener('click', function () {
                        document.dispatchEvent(new CustomEvent('digi:node-run', { detail: { packageId: fit.PackageId, nodeId: machine.Id } }));
                    });
                }

                line.append(markElement, text);
                canRunList.appendChild(line);
            }
        }

        // An open row menu closes on a click outside it and on Escape.
        function closeMenus(except) {
            for (const menu of listElement.querySelectorAll('.digi-node-menu[open]')) {
                if (menu !== except) {
                    menu.open = false;
                }
            }
        }

        document.addEventListener('click', function (event) {
            closeMenus(event.target.closest ? event.target.closest('.digi-node-menu') : null);
        });
        document.addEventListener('keydown', function (event) {
            if (event.key === 'Escape') {
                closeMenus(null);
            }
        });

        poll.start();
    }

    /**
     * Wires the pairing page - /settings/nodes/pair?code=, opened by the tray: looks the code up,
     * shows the requesting machine ("Is this your machine?"), and approves it on Connect.
     *
     * The code leaves the address bar and the browser history at once (history.replaceState): it is
     * single-use and lives 10 minutes, but it is still a secret the page must not keep. The server
     * answers this page with Referrer-Policy: no-referer and Cache-Control: no-store
     * (UserController.SettingsNodesPair), and this script loads nothing from any other host.
     *
     * Expected hooks: [data-role="pairing"] (the block), [data-role="pairing-machine"],
     * [data-role="pairing-error"], [data-role="pairing-confirm"] (the question, shown once a code was
     * found), [data-role="pairing-name"] (optional display name), [data-role="pairing-replace"] (optional
     * select of the account's machines to replace, D118), [data-role="pairing-connect"] and
     * [data-role="pairing-cancel"]. Without a code in the address, [data-role="pairing-code"] is wired as
     * the code field, inside [data-role="pairing-code-field"]. [data-role="pairing-open"] (optional)
     * shows the block, for "Connect a machine".
     */
    function setupNodePairing() {
        const machineElement = document.querySelector('[data-role="pairing-machine"]');
        const errorElement = document.querySelector('[data-role="pairing-error"]');
        const nameInput = document.querySelector('[data-role="pairing-name"]');
        const replaceSelect = document.querySelector('[data-role="pairing-replace"]');
        const connectButton = document.querySelector('[data-role="pairing-connect"]');
        const cancelButton = document.querySelector('[data-role="pairing-cancel"]');
        const codeInput = document.querySelector('[data-role="pairing-code"]');
        const codeField = document.querySelector('[data-role="pairing-code-field"]');
        const blockElement = document.querySelector('[data-role="pairing"]');
        const confirmElement = document.querySelector('[data-role="pairing-confirm"]');
        const openButton = document.querySelector('[data-role="pairing-open"]');

        function showConfirm(visible) {
            if (confirmElement) {
                confirmElement.hidden = !visible;
            }
        }

        function showError(text) {
            if (errorElement) {
                errorElement.textContent = text;
                errorElement.hidden = !text;
            }
        }

        let code = new URLSearchParams(window.location.search).get('code') || '';

        // The code is out of the address bar and out of the history at once - reloading cannot
        // repeat the lookup and Back does not bring the address back.
        if (code) {
            history.replaceState(null, '', window.location.pathname + window.location.hash);
        }

        async function lookup(value) {
            showError('');
            showConfirm(false);

            const result = await fetchNodeJson(`${baseUrl()}/user/nodes/pairing?code=${encodeURIComponent(value)}`);
            if (!result.ok || !result.data) {
                if (machineElement) {
                    machineElement.textContent = '';
                }

                showError(result.status === 404
                    ? 'There is no such pairing. It may have been used or expired - open DiGi Node on the machine again.'
                    : 'The pairing could not be loaded. Try again later.');
                return;
            }

            if (machineElement) {
                // The server sends the text to show: machine name, operating system, country.
                machineElement.textContent = `${result.data.MachineName || 'Machine'} \u00b7 ${result.data.OsVersion || '\u2014'} \u00b7 ${result.data.Country || '\u2014'}`;
            }

            showConfirm(true);
        }

        async function approve() {
            showError('');

            if (connectButton) {
                connectButton.disabled = true;
            }

            // The wire names of the upstream's NodePairingApproveRequest: UserCode, Name, ReplaceNodeId.
            const body = { UserCode: code };
            if (nameInput && nameInput.value.trim()) {
                body.Name = nameInput.value.trim();
            }

            if (replaceSelect && replaceSelect.value) {
                body.ReplaceNodeId = replaceSelect.value;
            }

            const result = await postNodeJson(`${baseUrl()}/user/nodes/pairing/approve`, body);

            if (connectButton) {
                connectButton.disabled = false;
            }

            if (result.ok) {
                if (machineElement) {
                    machineElement.textContent = 'Connected. The machine appears in the list within a few seconds.';
                }

                showConfirm(false);

                return;
            }

            showError(result.status === 403 ? 'Sign in with your password to connect a machine.'
                : result.status === 404 ? 'There is no such pairing. It may have been used or expired.'
                    : result.status === 409 ? 'There is no room for another machine on this account.'
                        : result.status === 429 ? 'Too many attempts. Try again later.'
                            : 'The machine could not be connected. Try again later.');
        }

        if (connectButton) {
            connectButton.addEventListener('click', function (event) {
                event.preventDefault();
                approve();
            });
        }

        if (cancelButton) {
            cancelButton.addEventListener('click', function (event) {
                event.preventDefault();
                window.location.assign(`${baseUrl()}/settings/nodes`);
            });
        }

        // The replace picker is optional (D118): filled once from the machine list, when the block is used.
        let replaceFilled = false;
        function fillReplace() {
            if (!replaceSelect || replaceFilled) {
                return;
            }

            replaceFilled = true;
            fetchNodeJson(`${baseUrl()}/user/nodes`).then(function (result) {
                const overviews = (result.data && result.data.NodeOverviews) || [];
                for (const overview of overviews) {
                    const machine = overview.Node || {};
                    replaceSelect.appendChild(new Option(nodeDisplayName(machine), machine.Id || ''));
                }
            });
        }

        if (openButton && blockElement) {
            openButton.addEventListener('click', function () {
                blockElement.hidden = false;
                fillReplace();
                if (codeInput) {
                    codeInput.focus();
                }
            });
        }

        if (code) {
            if (codeField) {
                codeField.hidden = true;
            }

            fillReplace();
            lookup(code);
            return;
        }

        if (codeInput) {
            codeInput.addEventListener('change', function () {
                code = (codeInput.value || '').trim();
                if (code) {
                    lookup(code);
                }
            });
        } else {
            showError('This link has no pairing code.');
        }
    }

    /**
     * Disables a button and says why: on hover, and as visible text, because a phone has no hover.
     *
     * @param {HTMLButtonElement} button - The button.
     * @param {HTMLElement|null} reasonElement - Where the reason is written.
     * @param {string} reason - Why the button is unavailable; empty enables it.
     */
    function setNodeDisabledReason(button, reasonElement, reason) {
        button.disabled = !!reason;
        button.title = reason;
        if (reasonElement && reasonElement.textContent !== reason) {
            reasonElement.textContent = reason;
        }

        if (reasonElement) {
            reasonElement.hidden = !reason;
        }
    }

    // The single type of a parameter schema; "null" beside it only says the value may be left out.
    function nodeParameterType(schema) {
        const types = [].concat(schema.type || []).filter(function (type) { return type !== 'null'; });
        return types.length === 1 ? types[0] : null;
    }

    // Keywords the form cannot turn into a field; a schema that uses one is typed as JSON instead.
    const nodeUnsupportedKeywords = ['$ref', 'allOf', 'anyOf', 'oneOf', 'not', 'if', 'patternProperties', 'dependentRequired', 'dependentSchemas'];

    /**
     * Reads a script's parameter schema (the manifest's ParametersJson) into the fields of the run form:
     * integer, number, string, boolean, enum, array of integers, and the county picker for
     * "format": "digi-county-id" (10 §2.2).
     *
     * @param {string|null} parametersJson - The schema as text.
     * @returns {Object[]|null} The fields, or null when the form cannot show this schema.
     */
    function nodeParameterFields(parametersJson) {
        if (!parametersJson || !parametersJson.trim()) {
            return [];
        }

        let schema = null;
        try {
            schema = JSON.parse(parametersJson);
        } catch (error) {
            return null;
        }

        const unsupported = function (value) {
            return !value || typeof value !== 'object' || nodeUnsupportedKeywords.some(function (keyword) { return keyword in value; });
        };

        if (unsupported(schema) || (schema.type !== undefined && nodeParameterType(schema) !== 'object')) {
            return null;
        }

        const required = new Set(schema.required || []);
        const fields = [];

        for (const [name, property] of Object.entries(schema.properties || {})) {
            if (unsupported(property)) {
                return null;
            }

            const field = { name: name, required: required.has(name), label: property.title || name, hint: property.description || '', schema: property, kind: null };
            const type = nodeParameterType(property);

            if (Array.isArray(property.enum)) {
                if (property.enum.every(function (value) { return typeof value === 'string' || typeof value === 'number'; })) {
                    field.kind = 'enum';
                }
            } else if (type === 'integer' || type === 'number' || type === 'boolean') {
                field.kind = type;
            } else if (type === 'string' && property.format !== 'digi-county-id') {
                field.kind = 'string';
            } else if (type === 'array' && !unsupported(property.items) && nodeParameterType(property.items) === 'integer' && !property.items.enum) {
                field.kind = property.format === 'digi-county-id' || property.items.format === 'digi-county-id' ? 'counties' : 'integers';
            }

            if (!field.kind) {
                return null;
            }

            fields.push(field);
        }

        const names = new Set(fields.map(function (field) { return field.name; }));
        return Array.from(required).every(function (name) { return names.has(name); }) ? fields : null;
    }

    // The range messages read as the service's own (Query.ParameterErrors).
    function nodeRangeError(label, number, schema) {
        if (Number.isFinite(schema.minimum) && number < schema.minimum) {
            return `${label} must be at least ${schema.minimum}.`;
        }

        if (Number.isFinite(schema.maximum) && number > schema.maximum) {
            return `${label} must be at most ${schema.maximum}.`;
        }

        if (Number.isFinite(schema.exclusiveMinimum) && number <= schema.exclusiveMinimum) {
            return `${label} must be more than ${schema.exclusiveMinimum}.`;
        }

        return Number.isFinite(schema.exclusiveMaximum) && number >= schema.exclusiveMaximum
            ? `${label} must be less than ${schema.exclusiveMaximum}.`
            : '';
    }

    function nodeItemsError(label, count, schema) {
        if (Number.isFinite(schema.minItems) && count < schema.minItems) {
            return `${label} must have at least ${schema.minItems} items.`;
        }

        return Number.isFinite(schema.maxItems) && count > schema.maxItems ? `${label} must have at most ${schema.maxItems} items.` : '';
    }

    /**
     * Searches the counties by name. Every part of a county has its own identifier, so the parts are
     * gathered under the county's code and choosing it takes all of them.
     *
     * @param {string} text - A part of the name, three characters or more.
     * @returns {Promise<{code: string, name: string, ids: number[]}[]|null>} The counties, or null when the search failed.
     */
    async function searchNodeCounties(text) {
        const controller = new AbortController();
        const timer = window.setTimeout(function () { controller.abort(); }, 10 * 1000);

        try {
            const response = await fetchWithAuth(`${baseUrl()}/user/nodes/counties?text=${encodeURIComponent(text)}`, { method: 'GET', signal: controller.signal });
            if (response.status === 404) {
                return [];
            }

            if (!response.ok) {
                return null;
            }

            const counties = new Map();
            for (const area of [].concat(await response.json())) {
                // The search answers every area type; 2 is the county (AdministrativeArealType).
                if (!area || area.AdministrativeArealType !== 2) {
                    continue;
                }

                const code = area.Code || String(area.Id);
                if (!counties.has(code)) {
                    counties.set(code, { code: code, name: area.Name || code, ids: [] });
                }

                const county = counties.get(code);
                if (!county.ids.includes(area.Id)) {
                    county.ids.push(area.Id);
                }
            }

            return Array.from(counties.values()).sort(function (first, second) { return first.name.localeCompare(second.name, 'pl'); });
        } catch (error) {
            console.error('Error searching the counties:', error);
            return null;
        } finally {
            window.clearTimeout(timer);
        }
    }

    // A county set by its identifier has no code to show until its name is read.
    function nodeCountyText(county) {
        if (!county.code) {
            return county.name;
        }

        return county.ids.length > 1 ? `${county.name} (${county.code}, ${county.ids.length} parts)` : `${county.name} (${county.code})`;
    }

    let nodeFieldCount = 0;

    // The "?" beside a name: what the field is for, shown on hover, keyboard focus or a tap.
    function createNodeHelp(label, text) {
        nodeFieldCount += 1;
        const help = createNodeElement('span', 'digi-node-help');
        const button = createNodeElement('button', 'digi-node-help-button');
        button.type = 'button';
        button.setAttribute('aria-label', `About ${label}`);
        button.appendChild(createNodeIcon('question'));
        const tip = createNodeElement('span', 'digi-node-help-text');
        tip.id = `digi-node-help-${nodeFieldCount}`;
        tip.setAttribute('role', 'tooltip');
        tip.textContent = text;
        button.setAttribute('aria-describedby', tip.id);
        help.append(button, tip);

        // A touch screen neither hovers nor focuses a button on a tap, so a tap opens it and a tap elsewhere closes it.
        const close = function (event) {
            if (event && help.contains(event.target)) {
                return;
            }

            help.classList.remove('digi-node-help-open');
            document.removeEventListener('click', close, true);
        };

        button.addEventListener('click', function () {
            if (help.classList.toggle('digi-node-help-open')) {
                document.addEventListener('click', close, true);
            } else {
                close();
            }
        });
        button.addEventListener('keydown', function (event) {
            if (event.key === 'Escape') {
                close();
                button.blur();
            }
        });

        return help;
    }

    // A name over its field, with the "?" after it when there is something to say. The "?" is kept out of
    // the label: a button inside a label would take the label from the field.
    function createNodeField(text, control, hint) {
        if (!hint) {
            const fieldLabel = createNodeElement('label', 'settings-field-label');
            fieldLabel.append(document.createTextNode(text), control);
            return fieldLabel;
        }

        nodeFieldCount += 1;
        control.id = `digi-node-field-${nodeFieldCount}`;
        const field = createNodeElement('div', 'settings-field-label');
        const row = createNodeElement('div', 'digi-node-label-row');
        const fieldLabel = document.createElement('label');
        fieldLabel.htmlFor = control.id;
        fieldLabel.textContent = text;
        row.append(fieldLabel, createNodeHelp(text.replace(/ \*$/, ''), hint));
        field.append(row, control);
        return field;
    }

    /**
     * Builds the county picker: a search by name, and the chosen counties as removable chips.
     *
     * @param {string} label - The label of the field.
     * @param {string} [hint] - What the field is for, shown under the "?" beside the label.
     * @returns {{element: HTMLElement, ids: function(): number[], set: function(number[])}} The picker; set
     *     chooses counties by their ids.
     */
    function createNodeCountyPicker(label, hint) {
        const element = createNodeElement('div', 'digi-node-county');
        const input = document.createElement('input');
        input.type = 'search';
        input.autocomplete = 'off';
        input.placeholder = 'County name, 3 letters or more';
        const fieldLabel = createNodeField(label, input, hint);

        const chips = createNodeElement('ul', 'digi-node-chips');
        const note = createNodeElement('p', 'settings-field-hint');
        note.setAttribute('role', 'status');
        note.hidden = true;
        const results = createNodeElement('ul', 'digi-node-county-results');
        element.append(fieldLabel, note, results, chips);

        const chosen = new Map();
        // The order of the identifiers last set, so that naming them does not change what is sent.
        let order = [];
        let timer = null;
        let sequence = 0;

        function say(message) {
            note.textContent = message;
            note.hidden = !message;
        }

        // The chips are not inputs, so a change of the choice is announced as one.
        function announce() {
            element.dispatchEvent(new Event('change', { bubbles: true }));
        }

        function showChips() {
            chips.textContent = '';
            for (const [key, county] of chosen) {
                const chip = createNodeElement('li', 'digi-node-chip');
                const name = document.createElement('span');
                name.textContent = nodeCountyText(county);
                const remove = createNodeElement('button', 'digi-node-icon');
                remove.type = 'button';
                remove.textContent = '\u00d7';
                remove.setAttribute('aria-label', `Remove ${county.name}`);
                remove.addEventListener('click', function () {
                    chosen.delete(key);
                    showChips();
                    announce();
                    input.focus();
                });
                chip.append(name, remove);
                chips.appendChild(chip);
            }
        }

        async function search(value) {
            const current = ++sequence;
            say('Searching\u2026');
            const counties = await searchNodeCounties(value);
            if (current !== sequence) {
                return;
            }

            results.textContent = '';
            say(counties === null ? 'The counties could not be searched. Try again.' : (counties.length === 0 ? 'No county matches.' : ''));

            for (const county of counties || []) {
                const line = document.createElement('li');
                const button = createNodeElement('button', 'digi-node-county-result');
                button.type = 'button';
                button.textContent = nodeCountyText(county);
                button.addEventListener('click', function () {
                    // A part chosen by its id before is replaced by the county that holds it.
                    for (const [key, other] of Array.from(chosen)) {
                        if (!other.code && county.ids.includes(other.ids[0])) {
                            chosen.delete(key);
                        }
                    }

                    chosen.set(county.code, county);
                    showChips();
                    announce();
                    results.textContent = '';
                    input.value = '';
                    input.focus();
                });
                line.appendChild(button);
                results.appendChild(line);
            }
        }

        // Identifiers that were set are shown as numbers until their names are read; the parts of one county
        // then share a chip. A chip removed or replaced meanwhile is left alone.
        async function nameChips(ids) {
            const areas = await readNodeCountyAreas(ids);
            ids.forEach(function (id, index) {
                const area = areas[index];
                const chip = chosen.get(`#${id}`);
                if (!area || !area.Name || !chip) {
                    return;
                }

                chosen.delete(`#${id}`);
                const code = area.Code || String(area.Id);
                const county = chosen.get(code) || { code: code, name: area.Name, ids: [] };
                if (!county.ids.includes(id)) {
                    county.ids.push(id);
                }

                chosen.set(code, county);
            });
            showChips();
        }

        input.addEventListener('input', function () {
            window.clearTimeout(timer);
            const value = input.value.trim();

            // A shorter text matches most of the country: megabytes for nothing.
            if (value.length < 3) {
                sequence++;
                results.textContent = '';
                say('');
                return;
            }

            timer = window.setTimeout(function () { search(value); }, 400);
        });

        return {
            element: element,
            ids: function () {
                const place = function (id) { return order.includes(id) ? order.indexOf(id) : order.length; };
                return Array.from(chosen.values()).flatMap(function (county) { return county.ids; })
                    .sort(function (first, second) { return place(first) - place(second); });
            },
            set: function (ids) {
                chosen.clear();
                order = ids.slice();
                for (const id of ids) {
                    chosen.set(`#${id}`, { code: null, name: `County ${id}`, ids: [id] });
                }

                showChips();
                nameChips(order);
            }
        };
    }

    /**
     * Builds the control of one parameter.
     *
     * @param {Object} field - A field of nodeParameterFields.
     * @returns {{name: string, element: HTMLElement, read: function(): {value: *, error: string}, set: function(*): boolean, mark: function(string)}} The control;
     *     a value of undefined leaves the parameter out of the input. set fills a saved value and answers
     *     whether the control could take it; mark says under the control what needs a look.
     */
    function createNodeParameterControl(field) {
        const schema = field.schema;
        const label = field.required ? `${field.label} *` : field.label;
        const element = createNodeElement('div', 'digi-node-parameter');
        element.setAttribute('data-parameter', field.name);
        element.setAttribute('data-label', field.label);
        const missing = { value: undefined, error: field.required ? `${field.label} is required.` : '' };
        let read = null;
        let set = null;

        function labelled(control) {
            element.appendChild(createNodeField(label, control, field.hint));
        }

        if (field.kind === 'counties') {
            const picker = createNodeCountyPicker(label, field.hint);
            element.appendChild(picker.element);
            read = function () {
                const ids = picker.ids();
                if (ids.length === 0) {
                    return missing;
                }

                return { value: ids, error: nodeItemsError(field.label, ids.length, schema) };
            };
            set = function (value) {
                if (!Array.isArray(value) || !value.every(Number.isInteger)) {
                    return false;
                }

                picker.set(value);
                return true;
            };
        } else if (field.kind === 'boolean') {
            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.checked = schema.default === true;
            const fieldLabel = createNodeElement('label', 'digi-node-check');
            fieldLabel.append(checkbox, document.createTextNode(field.label));
            if (field.hint) {
                const row = createNodeElement('div', 'digi-node-label-row');
                row.append(fieldLabel, createNodeHelp(field.label, field.hint));
                element.appendChild(row);
            } else {
                element.appendChild(fieldLabel);
            }
            read = function () { return { value: checkbox.checked, error: '' }; };
            set = function (value) {
                checkbox.checked = value === true;
                return typeof value === 'boolean';
            };
        } else if (field.kind === 'enum') {
            const select = document.createElement('select');
            if (!field.required && schema.default === undefined) {
                select.appendChild(new Option('\u2014', ''));
            }

            schema.enum.forEach(function (value, index) {
                select.appendChild(new Option(String(value), String(index), false, value === schema.default));
            });
            labelled(select);
            read = function () {
                return select.value === '' ? missing : { value: schema.enum[Number(select.value)], error: '' };
            };
            set = function (value) {
                const index = schema.enum.indexOf(value);
                if (index < 0) {
                    return false;
                }

                select.value = String(index);
                return true;
            };
        } else {
            const input = document.createElement('input');
            const numeric = field.kind === 'integer' || field.kind === 'number';
            input.type = numeric ? 'number' : 'text';
            if (numeric) {
                input.step = field.kind === 'integer' ? '1' : 'any';
                if (Number.isFinite(schema.minimum)) {
                    input.min = String(schema.minimum);
                }

                if (Number.isFinite(schema.maximum)) {
                    input.max = String(schema.maximum);
                }
            }

            if (field.kind === 'integers') {
                input.placeholder = 'Whole numbers separated by commas';
            }

            if (schema.default !== undefined) {
                input.value = Array.isArray(schema.default) ? schema.default.join(', ') : String(schema.default);
            }

            labelled(input);
            read = function () {
                const raw = input.value.trim();
                if (input.validity.badInput) {
                    return { value: undefined, error: `${field.label} must be a number.` };
                }

                if (raw === '') {
                    return missing;
                }

                if (field.kind === 'string') {
                    const length = Array.from(input.value).length;
                    const error = Number.isFinite(schema.minLength) && length < schema.minLength
                        ? `${field.label} must be at least ${schema.minLength} characters long.`
                        : (Number.isFinite(schema.maxLength) && length > schema.maxLength ? `${field.label} must be at most ${schema.maxLength} characters long.` : '');
                    return { value: input.value, error: error };
                }

                if (field.kind === 'integers') {
                    const parts = raw.split(/[\s,;]+/).filter(Boolean);
                    if (!parts.every(function (part) { return /^-?\d+$/.test(part); })) {
                        return { value: undefined, error: `${field.label} must be whole numbers.` };
                    }

                    const numbers = parts.map(Number);
                    const error = nodeItemsError(field.label, numbers.length, schema)
                        || numbers.map(function (number) { return nodeRangeError(field.label, number, schema.items); }).find(Boolean) || '';
                    return { value: numbers, error: error };
                }

                const number = Number(raw);
                if (field.kind === 'integer' && !Number.isInteger(number)) {
                    return { value: undefined, error: `${field.label} must be an integer.` };
                }

                return { value: number, error: nodeRangeError(field.label, number, schema) };
            };
            set = function (value) {
                input.value = Array.isArray(value) ? value.join(', ') : String(value);
                // A number field drops a text it cannot read.
                return input.value !== '' || value === '';
            };
        }

        function mark(text) {
            element.classList.add('digi-node-parameter-marked');
            const note = createNodeElement('p', 'digi-node-parameter-note');
            note.textContent = text;
            element.appendChild(note);
        }

        return { name: field.name, element: element, read: read, set: set, mark: mark };
    }

    // "Needs at least 2 threads, 4 GB memory, 2 GB disk; recommended 16 threads, 16 GB memory."
    function nodeRequirementsText(requirements) {
        const describe = function (requirement) {
            if (!requirement) {
                return '';
            }

            const gigabytes = function (value) { return Math.round((value / 1024) * 10) / 10; };
            return [
                requirement.LogicalProcessors ? `${requirement.LogicalProcessors} threads` : '',
                requirement.MemoryMiB ? `${gigabytes(requirement.MemoryMiB)} GB memory` : '',
                requirement.FreeDiskGiB ? `${requirement.FreeDiskGiB} GB disk` : '',
                requirement.GpuMemoryMiB ? `a GPU with ${gigabytes(requirement.GpuMemoryMiB)} GB` : (requirement.Gpu ? 'a GPU' : '')
            ].filter(Boolean).join(', ');
        };

        const minimum = describe((requirements || {}).Minimum);
        const recommended = describe((requirements || {}).Recommended);
        const parts = [minimum ? `Needs at least ${minimum}` : '', recommended ? `recommended ${recommended}` : ''].filter(Boolean);
        return parts.length > 0 ? `${parts.join('; ')}.` : '';
    }

    // A size of data as a person reads it: "840 B", "84 MB", "1.2 GB"; empty for an unknown one.
    function formatBytes(bytes) {
        if (!Number.isFinite(bytes) || bytes < 0) {
            return '';
        }

        const units = ['B', 'kB', 'MB', 'GB', 'TB'];
        let value = bytes;
        let index = 0;
        while (value >= 1024 && index < units.length - 1) {
            value /= 1024;
            index += 1;
        }

        const rounded = index > 0 && value < 10 ? Math.round(value * 10) / 10 : Math.round(value);
        return `${rounded.toLocaleString()} ${units[index]}`;
    }

    // Memory in GB with one decimal at most: 4096 MiB is "4", 3174 MiB is "3.1".
    function nodeGigabytesText(memoryMiB) {
        return (Math.round((memoryMiB / 1024) * 10) / 10).toLocaleString();
    }

    // The time range of an estimate (25 \u00a73.2): "1 h 40 min \u2013 2 h 30 min"; empty when there is none.
    function nodeEstimateRangeText(estimate) {
        if (!estimate || !Number.isFinite(estimate.MinimumSeconds) || !Number.isFinite(estimate.MaximumSeconds)) {
            return '';
        }

        const minimum = formatDuration(estimate.MinimumSeconds * 1000);
        const maximum = formatDuration(estimate.MaximumSeconds * 1000);
        return minimum === maximum ? minimum : `${minimum} \u2013 ${maximum}`;
    }

    /**
     * What a run would need, as the lines under the run form (25 \u00a73.2): the time as a range with the
     * machines, the amount of work, the data to move and what the estimate rests on. Every number is
     * the server's; an unknown one is left out.
     *
     * @param {Object} estimate - A NodeRunEstimate.
     * @param {boolean} isTrialable - Whether a few tiles can be tried first.
     * @returns {string[]} The lines.
     */
    function nodeEstimateLines(estimate, isTrialable) {
        const range = nodeEstimateRangeText(estimate);
        const where = estimate.MachineName ? ` on ${estimate.MachineName}` : estimate.MachineCount > 1 ? ` on ${estimate.MachineCount} machines` : '';
        const time = range ? `Estimate: ${range}${where}.`
            : estimate.MachineCount === 0 ? 'No machine is free for it now.'
                : isTrialable ? 'No estimate yet. Press Try to run a few tiles first.' : 'No estimate yet.';
        const size = [
            estimate.ElementCount > 1 ? `${estimate.ElementCount.toLocaleString()} tiles` : '',
            estimate.UnitCount > 0 ? `${estimate.UnitCount.toLocaleString()} items` : ''
        ].filter(Boolean).join(' \u00b7 ');
        const data = [
            Number.isFinite(estimate.DownloadBytes) ? `Download ${formatBytes(estimate.DownloadBytes)}` : '',
            Number.isFinite(estimate.UploadBytes) ? `upload ${formatBytes(estimate.UploadBytes)}` : ''
        ].filter(Boolean).join(' \u00b7 ');
        const count = estimate.MeasureCount;
        const basis = range && count > 0 ? `From ${count} earlier ${count === 1 ? 'run' : 'runs'} of yours.` : '';
        const missing = (estimate.MissingPackageNames || []).length > 0
            ? `Not in your plan: ${estimate.MissingPackageNames.map(function (name) { return nodeTitles.get(`package:${name}`) || name; }).join(', ')}. Ask the operator to add it before you run this.` : '';
        return [missing, time, size, data, basis].filter(Boolean);
    }

    // What a rule for the machines of a run asks for: "The 2 fastest machines with at least 16 GB memory".
    function nodeRuleText(selection) {
        const count = selection.MachineCount;
        const requirement = selection.Requirement || {};
        const minimums = [
            requirement.LogicalProcessors > 0 ? `${requirement.LogicalProcessors} threads` : '',
            requirement.MemoryMiB > 0 ? `${nodeGigabytesText(requirement.MemoryMiB)} GB memory` : '',
            requirement.FreeDiskGiB > 0 ? `${requirement.FreeDiskGiB} GB free disk` : '',
            requirement.BenchmarkMultiThread > 0 ? `speed ${requirement.BenchmarkMultiThread.toLocaleString()}` : '',
            requirement.Gpu ? 'a graphics card' : ''
        ].filter(Boolean);
        const machines = count > 1 ? `The ${count} fastest machines` : count === 1 ? 'The fastest machine' : 'All machines';
        const last = minimums.pop();
        return last ? `${machines} with at least ${minimums.length > 0 ? `${minimums.join(', ')} and ` : ''}${last}` : machines;
    }

    /**
     * Where a run may go, by its NodeJobTarget: the one machine, any of them, or the chosen ones by name.
     *
     * @param {Object} value - A NodeWorkflowResult, NodeJob or NodeRunSetup.
     * @param {Function} machineOf - Gives the name of a machine by its id.
     * @param {boolean} [isFull] - Names every chosen machine instead of counting more than three.
     * @returns {string} The text.
     */
    function nodeTargetText(value, machineOf, isFull) {
        if (value.Target === 1) {
            return machineOf(value.NodeId);
        }

        if (value.Target === 4) {
            const ids = value.NodeIds || (value.Selection || {}).NodeIds || [];
            if (ids.length === 0) {
                return value.Selection ? nodeRuleText(value.Selection) : 'Chosen machines';
            }

            return ids.length > 3 && !isFull ? `${ids.length} chosen machines` : ids.map(machineOf).sort().join(', ');
        }

        return value.Target === 2 ? 'Any of my machines' : 'Any machine';
    }

    /**
     * Where a workflow row says the run is: its target, and the machines that work on it now when the target alone
     * does not tell them (DiGi.Node#73). Nothing is added to a named machine, or while none works.
     *
     * @param {Object} workflow - A NodeWorkflowResult.
     * @param {Object} [details] - Its NodeWorkflowDetailsResult, when it was read.
     * @param {function(string): string} machineOf - The name of a machine.
     * @returns {{text: string, title: string}} The text of the row, and the names it shortens to a count.
     */
    function nodeWorkflowMachines(workflow, details, machineOf) {
        const text = nodeTargetText(workflow, machineOf);
        const working = Array.from(new Set(((details || {}).Steps || []).flatMap(function (step) { return step.RunningNodeIds || []; })));
        if (workflow.Target === 1 || working.length === 0) {
            return { text: text, title: '' };
        }

        const names = working.map(machineOf).sort().join(', ');
        if (workflow.Target !== 4) {
            return working.length > 3
                ? { text: `${text} \u2192 ${working.length} machines`, title: `Working: ${names}` }
                : { text: `${text} \u2192 ${names}`, title: '' };
        }

        const chosen = workflow.NodeIds || (workflow.Selection || {}).NodeIds || [];
        if (chosen.length === 0 || chosen.every(function (id) { return working.includes(id); })) {
            return { text: text, title: '' };
        }

        return chosen.length > 3
            ? { text: `${text} \u00b7 ${working.length} working`, title: `Working: ${names}` }
            : { text: `${text} \u00b7 working on ${names}`, title: '' };
    }

    // The members of a request that say where it may run, taken over from a run or a setup.
    function nodeTargetMembers(value) {
        const members = { Target: value.Target };
        if (value.Target === 1) {
            members.NodeId = value.NodeId;
        } else if (value.Target === 4) {
            members.Selection = value.Selection;
        }

        return members;
    }

    /**
     * What stands in the way of a run for "Any of my machines" taking all of them now (DiGi.Node#62): machines too new
     * for a run that does not name them, a plan that limits the machines, or none free. Empty when nothing does.
     * @param {Object} estimate - A NodeRunEstimate; its Targets carry the server's NodeRunTargetState.
     * @returns {string[]} The warnings.
     */
    function nodeTargetWarnings(estimate) {
        // A machine below a minimum or not allowed (7, 8) is told by the fit list under the picker.
        const targets = (estimate.Targets || []).filter(function (target) { return target.State >= 1 && target.State <= 6; });
        if (targets.length === 0) {
            return [];
        }

        const inState = function (state) { return targets.filter(function (target) { return target.State === state; }); };
        const names = function (items) {
            const texts = items.map(function (item) { return item.text; });
            return texts.length > 1 ? `${texts.slice(0, -1).join(', ')} and ${texts[texts.length - 1]}` : texts.join('');
        };
        const time = function (value) {
            return new Date(value).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
        };

        const ready = inState(1);
        const over = inState(2);
        const fresh = inState(4).sort(function (first, second) { return Date.parse(first.ReadyFrom) - Date.parse(second.ReadyFrom); });
        const limit = estimate.MachineLimit;
        const limitText = `Your plan lets ${limit} ${limit === 1 ? 'machine' : 'machines'} run this at once`;
        const warnings = [];

        if (over.length > 0) {
            warnings.push(ready.length > 0 ? `${limitText}; ${ready.length + over.length} are ready.` : `${limitText}, and no place is free now. The run will wait.`);
        } else if (ready.length === 0) {
            if (fresh.length > 0) {
                warnings.push(`No machine can take this run yet. ${fresh[0].Name || 'A new machine'} can from ${time(fresh[0].ReadyFrom)}. The run will wait, or choose a machine by name to start now.`);
            } else {
                const counts = [[inState(3).length, 'busy'], [inState(5).length, 'offline or paused'], [inState(6).length, 'marked as disputed']]
                    .filter(function (item) { return item[0] > 0; })
                    .map(function (item) { return `${item[0]} ${item[1]}`; });
                warnings.push(`No machine is free now. ${counts.join(', ')}. The run will wait.`);
            }
        }

        if (ready.length > 0 && fresh.length > 0) {
            const isSameTime = fresh.every(function (target) { return time(target.ReadyFrom) === time(fresh[0].ReadyFrom); });
            const later = names(fresh.map(function (target) {
                return { text: isSameTime ? (target.Name || 'a new machine') : `${target.Name || 'a new machine'} (from ${time(target.ReadyFrom)})` };
            }));
            const join = `${later} ${fresh.length === 1 ? 'joins' : 'join'}${isSameTime ? ` from ${time(fresh[0].ReadyFrom)}` : ' later'} and ${fresh.length === 1 ? 'takes' : 'take'} the remaining work.`;
            warnings.push(`${ready.length + over.length} of your ${targets.length} machines can start now. ${join}`);
        }

        return warnings;
    }

    // "1 h 40 min \u2013 2 h 30 min, took 2 h 5 min" of a run that stored an estimate; empty without one.
    function nodeEstimateOutcomeText(estimate, started, finished) {
        const range = nodeEstimateRangeText(estimate);
        const took = Date.parse(finished || '') - Date.parse(started || '');
        return range && Number.isFinite(took) ? `${range}, took ${formatDuration(took)}` : range;
    }

    /**
     * What a job really used (25 \u00a71): "3.1 of 16 GB memory \u00b7 41 min on 16 threads \u00b7 84 MB
     * received \u00b7 2 MB sent". What no machine reported is written as unknown, never as 0.
     *
     * @param {Object} job - The NodeJob.
     * @param {Object} [measures] - Its NodeJobMeasures.
     * @returns {string} The line.
     */
    function nodeMeasuresText(job, measures) {
        const value = measures || {};
        const amount = function (memoryMiB) {
            return memoryMiB < 1024 ? `${memoryMiB} MB` : `${nodeGigabytesText(memoryMiB)} GB`;
        };

        const peak = value.PeakMemoryMiB;
        const limit = job.MemoryLimitMiB > 0 ? job.MemoryLimitMiB : 0;
        let memory = 'memory unknown';
        if (Number.isFinite(peak)) {
            memory = limit === 0 ? `${amount(peak)} memory`
                : peak >= 1024 && limit >= 1024 ? `${nodeGigabytesText(peak)} of ${amount(limit)} memory`
                    : `${amount(peak)} of ${amount(limit)} memory`;
        }

        const threads = value.GrantedThreads > 0 ? ` on ${value.GrantedThreads} threads` : '';
        return [
            memory,
            Number.isFinite(value.RunSeconds) ? `${formatDuration(value.RunSeconds * 1000)}${threads}` : 'time unknown',
            Number.isFinite(value.InputBytes) ? `${formatBytes(value.InputBytes)} received` : 'received data unknown',
            Number.isFinite(value.OutputBytes) ? `${formatBytes(value.OutputBytes)} sent` : 'sent data unknown'
        ].join(' \u00b7 ');
    }

    // Why a job that needed more memory than it may use ended (25 \u00a72).
    function nodeMemoryLimitText(memoryLimitMiB) {
        return memoryLimitMiB > 0
            ? `The script needed more than the ${nodeGigabytesText(memoryLimitMiB)} GB it may use.`
            : 'The script needed more memory than it may use.';
    }

    /**
     * The failures of a workflow's step in groups: the same reason in the same words makes one line,
     * "9 tiles: needed more than 4 GB." The limit of a memory failure is read from one job of the group.
     *
     * @param {Object} step - A NodeWorkflowStepResult.
     * @returns {HTMLUListElement} The list; empty for a step without failures.
     */
    function createNodeFailureList(step) {
        const failures = step.Failures || [];
        const groups = new Map();
        for (const failure of failures) {
            const isStep = !Number.isFinite(failure.ElementIndex);
            // A memory failure is told by its limit, not by what the machine wrote.
            const message = failure.Reason === 30 ? '' : (failure.Message || '').trim();
            const key = JSON.stringify([isStep, failure.Reason, message]);
            if (!groups.has(key)) {
                groups.set(key, { isStep: isStep, reason: failure.Reason, message: message, jobId: failure.JobId, parts: [] });
            }

            groups.get(key).parts.push(isStep ? 0 : failure.ElementIndex + 1);
        }

        const list = createNodeElement('ul', 'digi-node-workflow-failures');
        for (const group of Array.from(groups.values()).sort(function (first, second) { return second.parts.length - first.parts.length; })) {
            const line = document.createElement('li');
            const which = group.isStep ? 'The step' : `${group.parts.length.toLocaleString()} ${group.parts.length === 1 ? 'tile' : 'tiles'}`;
            const write = function (words) { line.textContent = `${which}: ${words.replace(/\.+$/, '')}.`; };
            write(group.message || (nodeJobReasonTexts[group.reason] || 'it failed').replace(/^it /, ''));
            if (!group.isStep) {
                line.title = `Tiles ${group.parts.sort(function (first, second) { return first - second; }).join(', ')}`;
            }

            if (group.reason === 30 && group.jobId) {
                fetchNodeJson(`${baseUrl()}/user/nodes/jobs/item?id=${encodeURIComponent(group.jobId)}`).then(function (result) {
                    const job = result.ok && result.data ? result.data.NodeJob : null;
                    if (job && job.MemoryLimitMiB > 0) {
                        write(`needed more than ${nodeGigabytesText(job.MemoryLimitMiB)} GB`);
                    }
                });
            }

            list.appendChild(line);
        }

        // The server lists at most 200 failures of a step, the cancelled jobs last.
        if (failures.length > 0 && step.FailedCount > failures.length) {
            const canceled = step.CanceledCount || 0;
            const failed = step.FailedCount - canceled;
            const shownFailed = Math.min(failures.length, failed);
            const rest = [[failed - shownFailed, 'failed'], [canceled - (failures.length - shownFailed), 'cancelled']];
            for (const [count, word] of rest) {
                if (count > 0) {
                    const more = document.createElement('li');
                    more.textContent = `${count.toLocaleString()} more ${word}.`;
                    list.appendChild(more);
                }
            }
        }

        return list;
    }

    /**
     * Opens a dialog of its own for one row of a list: a head with a title, a line under it and a close button, and a
     * body that scrolls. Escape, the button and a press beside the dialog close it; it is built anew each time.
     *
     * @param {HTMLElement} host - The element the dialog is added to; inside .settings-panel, whose styles it takes.
     * @param {string} title - The title.
     * @param {string} [className] - Extra classes.
     * @param {function(): void} [onClosed] - Called once it is closed.
     * @returns {{body: HTMLElement, heading: HTMLElement, state: HTMLElement, close: function(): void}} The dialog.
     */
    function openNodeDialog(host, title, className, onClosed) {
        const dialog = createNodeElement('dialog', `digi-node-dialog digi-node-sheet ${className || ''}`.trim());
        const head = createNodeElement('div', 'digi-node-sheet-head');
        const text = createNodeElement('div', 'digi-node-sheet-title');
        const heading = createNodeElement('h3', 'settings-title');
        heading.id = 'digi-node-sheet-title';
        heading.textContent = title;
        const state = createNodeElement('p', 'digi-node-job-state');
        const body = createNodeElement('div', 'digi-node-sheet-body');
        const closeButton = createNodeIconButton('close', 'Close', async function () { dialog.close(); });
        text.append(heading, state);
        head.append(text, closeButton);
        dialog.append(head, body);
        dialog.setAttribute('aria-labelledby', heading.id);

        // A press that began inside, such as a selection of text, does not close it.
        let isOutside = false;
        dialog.addEventListener('pointerdown', function (event) { isOutside = event.target === dialog; });
        dialog.addEventListener('click', function (event) {
            if (isOutside && event.target === dialog) {
                dialog.close();
            }
        });
        // Back leads to another section of the page: a dialog left in a hidden one would block everything unseen.
        const leave = function () { dialog.close(); };
        window.addEventListener('popstate', leave);
        window.addEventListener('hashchange', leave);
        dialog.addEventListener('close', function () {
            window.removeEventListener('popstate', leave);
            window.removeEventListener('hashchange', leave);
            dialog.remove();
            if (onClosed) {
                onClosed();
            }
        });

        host.appendChild(dialog);
        dialog.showModal();
        return { body: body, heading: heading, state: state, close: function () { dialog.close(); } };
    }

    /**
     * Builds the three dots of a row of a list that scrolls. The panel looks like the one of the Machines rows, but is a
     * popover: it stands above the list, which would cut it off at its edge otherwise, and closes by itself on Escape and
     * on a press beside it.
     *
     * @param {function(): void} onOpen - Called when it opens.
     * @returns {{element: HTMLElement, button: HTMLButtonElement, add: function(string, function(): Promise<*>): HTMLButtonElement, addLink: function(string): HTMLAnchorElement, addHint: function(): HTMLElement, place: function(): void}} The menu.
     */
    function createNodeRowMenu(onOpen) {
        const element = createNodeElement('div', 'digi-node-menu');
        const button = createNodeElement('button', 'digi-node-icon');
        button.type = 'button';
        button.setAttribute('aria-expanded', 'false');
        button.appendChild(createNodeIcon('more'));
        const panel = createNodeElement('div', 'digi-node-menu-panel digi-node-menu-list');
        panel.popover = 'auto';
        button.popoverTargetElement = panel;
        element.append(button, panel);

        // Under the button with one right edge, or above it where the window ends.
        function place() {
            const box = button.getBoundingClientRect();
            const isRoom = box.bottom + 4 + panel.offsetHeight <= window.innerHeight - 8;
            panel.style.left = `${Math.max(8, box.right - panel.offsetWidth)}px`;
            panel.style.top = `${isRoom ? box.bottom + 4 : Math.max(8, box.top - 4 - panel.offsetHeight)}px`;
        }

        function hide(event) {
            if (event.target === window || !panel.contains(event.target)) {
                panel.hidePopover();
            }
        }

        panel.addEventListener('beforetoggle', function (event) {
            // Its size is known only once it shows, so it is placed before it can be seen.
            panel.style.visibility = event.newState === 'open' ? 'hidden' : '';
        });
        panel.addEventListener('toggle', function (event) {
            const isOpen = event.newState === 'open';
            button.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
            if (isOpen) {
                place();
                panel.style.visibility = '';
                window.addEventListener('scroll', hide, true);
                window.addEventListener('resize', hide);
                onOpen();
            } else {
                window.removeEventListener('scroll', hide, true);
                window.removeEventListener('resize', hide);
            }
        });

        function add(text, action) {
            const item = createNodeElement('button', 'digi-node-menu-item');
            item.type = 'button';
            item.textContent = text;
            item.addEventListener('click', async function () {
                panel.hidePopover();
                item.disabled = true;
                await action();
                item.disabled = item.dataset.plan === 'true';
            });
            panel.appendChild(item);
            return item;
        }

        function addLink(text) {
            const item = createNodeElement('a', 'digi-node-menu-item');
            item.textContent = text;
            item.addEventListener('click', function () { panel.hidePopover(); });
            panel.appendChild(item);
            return item;
        }

        function addHint() {
            const hint = createNodeElement('p', 'digi-node-menu-hint');
            hint.hidden = true;
            panel.appendChild(hint);
            return hint;
        }

        return { element: element, button: button, add: add, addLink: addLink, addHint: addHint, place: place };
    }

    // One line of a list of facts, "Created  30.12.2026, 14:12"; nothing for a value that is not known.
    function addNodeFact(facts, label, value) {
        if (!value) {
            return null;
        }

        const line = createNodeElement('div', 'digi-node-detail');
        const labelElement = createNodeElement('span', 'digi-node-detail-label');
        labelElement.textContent = label;
        const valueElement = createNodeElement('span', 'digi-node-detail-value');
        valueElement.textContent = value;
        line.append(labelElement, valueElement);
        facts.appendChild(line);
        return valueElement;
    }

    // A message in the colours of its level: 'info' (blue), 'warning' (amber) or 'error' (red). The first sentence says
    // what is the matter and stands out. The levels: DiGi.Maintenance "Coding - UI Styles.md".
    function createNodeMessage(level, text) {
        const message = createNodeElement('p', `digi-message digi-message-${level}`);
        setNodeMessageText(message, text);
        return message;
    }

    // The words of a message, the first sentence semibold; also for a panel whose words change.
    function setNodeMessageText(message, text) {
        const end = text.indexOf('. ');
        const heading = document.createElement('strong');
        heading.textContent = end < 0 ? text : text.slice(0, end + 1);
        message.replaceChildren(heading, end < 0 ? '' : text.slice(end + 1));
    }

    // How long a banner of each level stays, in milliseconds; 0 is until it is closed, so a failure cannot pass unread.
    const nodeBannerDurations = { info: 5000, success: 5000, warning: 10000, error: 0 };
    // More than this many banners would cover the page: the oldest leaves.
    const nodeBannerLimit = 4;
    let nodeBannerHost = null;

    // Where the banners stack, above the page. It is made before its first banner, so that a screen reader watches it.
    function createNodeBannerHost() {
        if (!nodeBannerHost) {
            nodeBannerHost = createNodeElement('div', 'digi-banners');
            nodeBannerHost.setAttribute('aria-live', 'polite');
            document.body.appendChild(nodeBannerHost);
        }

        return nodeBannerHost;
    }

    /**
     * Shows the outcome of something the user did as a banner above the page, the newest on top. It can be closed at
     * once; all but an error also leave by themselves, not while they are pointed at or hold the focus. A banner with
     * the same words replaces the older one. DiGi.Maintenance "Coding - UI Styles.md".
     *
     * @param {string} level - 'info', 'success', 'warning' or 'error'.
     * @param {string} text - The words; the first sentence stands out. Nothing is shown without them.
     */
    function showNodeBanner(level, text) {
        if (!text) {
            return;
        }

        const host = createNodeBannerHost();
        for (const item of Array.from(host.children)) {
            if (item.dataset.text === text) {
                item.remove();
            }
        }

        const banner = createNodeMessage(level, text);
        const content = createNodeElement('span', 'digi-banner-text');
        content.append(...banner.childNodes);
        const icon = createNodeElement('span', 'digi-banner-icon');
        icon.appendChild(createNodeIcon(level));
        const close = createNodeElement('button', 'digi-banner-close');
        close.type = 'button';
        close.title = 'Close';
        close.setAttribute('aria-label', 'Close');
        close.appendChild(createNodeIcon('close'));
        const element = createNodeElement('div', `digi-banner digi-message-${level}`);
        element.dataset.text = text;
        if (level === 'error') {
            element.setAttribute('role', 'alert');
        }

        element.append(icon, content, close);

        let timer = null;
        let remaining = nodeBannerDurations[level];
        let started = 0;
        let isPointed = false;
        let isFocused = false;
        function run() {
            window.clearTimeout(timer);
            if (remaining > 0 && !isPointed && !isFocused) {
                started = Date.now();
                timer = window.setTimeout(function () { element.remove(); }, remaining);
            }
        }

        function hold() {
            window.clearTimeout(timer);
            if (started) {
                remaining = Math.max(1000, remaining - (Date.now() - started));
                started = 0;
            }
        }

        element.addEventListener('mouseenter', function () { isPointed = true; hold(); });
        element.addEventListener('mouseleave', function () { isPointed = false; run(); });
        element.addEventListener('focusin', function () { isFocused = true; hold(); });
        element.addEventListener('focusout', function () { isFocused = false; run(); });
        close.addEventListener('click', function () {
            window.clearTimeout(timer);
            element.remove();
        });

        if (remaining > 0) {
            const time = createNodeElement('span', 'digi-banner-time');
            time.style.animationDuration = `${remaining}ms`;
            element.appendChild(time);
        }

        host.prepend(element);
        while (host.children.length > nodeBannerLimit) {
            host.lastElementChild.remove();
        }

        run();
    }

    // A titled part of the details of a run, hidden until it has something to show; action stands at the end of its title.
    function createNodeBlock(title, content, action) {
        const wrapper = createNodeElement('div', 'digi-node-job-block');
        const head = createNodeElement('div', 'digi-node-block-head');
        const heading = createNodeElement('h4', 'digi-node-block-title');
        heading.textContent = title;
        head.append(heading);
        if (action) {
            head.append(action);
        }

        wrapper.append(head, content);
        wrapper.hidden = true;
        return { element: wrapper, heading: heading };
    }

    // Why a run ended, as a sentence of its own: "The parameters were refused"; empty for one that succeeded.
    function nodeReasonText(run) {
        const reason = run.Status === 10 ? '' : (nodeJobReasonTexts[run.Reason] || '');
        return reason ? reason.charAt(0).toUpperCase() + reason.slice(1) : '';
    }

    // The counties whose names were asked for, by id: a promise of the area, or null when it is not known.
    const nodeCountyAreas = new Map();

    /**
     * Names counties by their identifiers. Every part of a county has an identifier of its own, so the parts of one
     * county make one name.
     *
     * @param {number[]} ids - The identifiers.
     * @returns {Promise<Array<Object|null>>} The area of each identifier, in their order; null for one that could not be read.
     */
    async function readNodeCountyAreas(ids) {
        const unknown = Array.from(new Set(ids)).filter(function (id) { return !nodeCountyAreas.has(id); }).slice(0, 200);
        if (unknown.length > 0) {
            const read = fetchWithAuth(`${baseUrl()}/user/nodes/counties/items?${unknown.map(function (id) { return `id=${encodeURIComponent(id)}`; }).join('&')}`, { method: 'GET' })
                .then(async function (response) { return response.ok ? [].concat(await response.json()) : []; })
                .catch(function (error) {
                    console.error('Error naming the counties:', error);
                    return [];
                });
            for (const id of unknown) {
                nodeCountyAreas.set(id, read.then(function (areas) {
                    const area = areas.find(function (item) { return item && item.Id === id; }) || null;
                    if (!area) {
                        // Asked for again the next time.
                        nodeCountyAreas.delete(id);
                    }

                    return area;
                }));
            }
        }

        // An identifier past the 200 asked for at once has no entry.
        return Promise.all(ids.map(async function (id) { return (await nodeCountyAreas.get(id)) || null; }));
    }

    /**
     * The names of county identifiers as one text.
     *
     * @param {number[]} ids - The identifiers.
     * @returns {Promise<string>} "Powiat A (0201), Powiat B (0202)"; an unknown one stays its identifier.
     */
    async function readNodeCountyNames(ids) {
        const areas = await readNodeCountyAreas(ids);
        const names = areas.map(function (area, index) {
            return area && area.Name ? `${area.Name}${area.Code ? ` (${area.Code})` : ''}` : String(ids[index]);
        });
        return Array.from(new Set(names)).join(', ');
    }

    // "countyIds" as a person reads it: "County ids". For a parameter no schema gives a title.
    function nodeParameterLabel(name) {
        const words = name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim().toLowerCase();
        return words.charAt(0).toUpperCase() + words.slice(1);
    }

    // The value of a parameter as a person reads it. A choice of numbers is explained by the schema's description when that
    // says "1: only what is not stored yet. 2: ...".
    function nodeParameterText(value, field) {
        if (value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0)) {
            return '\u2014';
        }

        if (typeof value === 'boolean') {
            return value ? 'Yes' : 'No';
        }

        if (Array.isArray(value) && value.every(function (item) { return typeof item !== 'object'; })) {
            return value.join(', ');
        }

        if (typeof value === 'object') {
            return JSON.stringify(value);
        }

        if (field && field.kind === 'enum' && typeof value === 'number') {
            const meaning = new RegExp(`(?:^|\\s)${value}: ([^.]+)\\.`).exec(field.hint);
            if (meaning) {
                return meaning[1].charAt(0).toUpperCase() + meaning[1].slice(1);
            }
        }

        return String(value);
    }

    /**
     * Writes the parameters of a run as a list of names and values, in the order and with the titles of the run form.
     *
     * @param {HTMLElement} element - Where they go.
     * @param {string|null} inputJson - The stored parameters.
     * @param {string|null} schemaJson - The parameter schema, or null when it is not known: the names are then made readable.
     * @returns {boolean} Whether there is anything to show.
     */
    function showNodeParameters(element, inputJson, schemaJson) {
        element.textContent = '';
        let input = null;
        try {
            input = JSON.parse(inputJson || '{}');
        } catch (error) {
            input = null;
        }

        if (!input || typeof input !== 'object' || Array.isArray(input)) {
            element.textContent = inputJson || '';
            return !!inputJson;
        }

        const fields = (nodeParameterFields(schemaJson) || []).filter(function (field) { return field.name in input; });
        const named = new Set(fields.map(function (field) { return field.name; }));
        const others = Object.keys(input).filter(function (name) { return !named.has(name); })
            .map(function (name) { return { name: name, label: nodeParameterLabel(name), kind: null, hint: '' }; });

        for (const field of fields.concat(others)) {
            const value = input[field.name];
            // Without a title the form shows the technical name; here it is made readable.
            const label = field.label === field.name ? nodeParameterLabel(field.name) : field.label;
            const valueElement = addNodeFact(element, label, nodeParameterText(value, field));
            if (field.kind === 'counties' && Array.isArray(value) && value.length > 0) {
                readNodeCountyNames(value).then(function (text) { valueElement.textContent = text; });
            }
        }

        return element.childNodes.length > 0;
    }

    // What a result file is called in the list, in the save window (with ".gz") and in the zip. The same rule as
    // Query.ResultFileName of this library, which names the files of the zip.
    function nodeResultFileName(workflow, output) {
        const name = output.FileName && output.FileName.trim() ? output.FileName
            : `${[workflow.Name, output.Name || 'result', (output.Sha256 || '').slice(0, 12)].filter(Boolean).join('-')}.json`;
        return name.replace(/[\u0000-\u001f\u007f-\u009f\\/:*?"<>|]/g, '_');
    }

    // Whether a result file can still be downloaded: past its time the server gives only a kept one.
    function isNodeResultStored(output) {
        return output.Pinned === true || (output.Pinned === false && !(Date.parse(output.ExpiresAt || '') <= Date.now()));
    }

    // The names of all result files of a run. Files of one name are numbered, "County (2).csv", as the zip numbers them.
    function nodeResultFileNames(workflow, outputs) {
        const names = new Set();
        return outputs.map(function (output) {
            const name = nodeResultFileName(workflow, output);
            if (!isNodeResultStored(output)) {
                return name;
            }

            const dot = name.lastIndexOf('.');
            const stem = dot === -1 ? name : name.slice(0, dot);
            let unique = name;
            for (let number = 2; names.has(unique.toLowerCase()); number += 1) {
                unique = `${stem} (${number})${name.slice(stem.length)}`;
            }

            names.add(unique.toLowerCase());
            return unique;
        });
    }

    /**
     * Saves a setup (25 \u00a76): it asks for a name and saves what its source names. A name already used asks
     * whether to replace that setup. On the run form it is a Save button that unfolds the name; a finished run
     * asks in a dialog, which onClosed closes.
     *
     * @param {{setups: function(): Object[], saved: function(): Promise<void>}} context - The saved setups around it.
     * @param {function(): Object|null} source - The members of the request besides the name, or null when there is nothing to save.
     * @param {function(string): void} [onClosed] - For a dialog, which has no button to unfold: called with the saved name, or with '' after Cancel.
     * @returns {HTMLElement} The control.
     */
    function createNodeSetupSaver(context, source, onClosed) {
        const element = createNodeElement('div', 'digi-node-setup-save');
        const panel = createNodeElement('div', 'digi-node-setup-name');
        const label = createNodeElement('label', 'settings-field-label');
        const input = document.createElement('input');
        input.type = 'text';
        input.maxLength = 60;
        input.autocomplete = 'off';
        label.append(document.createTextNode('Name of the setup'), input);
        const message = createNodeElement('p', 'digi-node-reason');
        message.setAttribute('role', 'status');
        message.hidden = true;
        // The name the user was asked to confirm replacing.
        let replaced = null;

        function say(text) {
            message.textContent = text;
            message.hidden = !text;
        }

        const openButton = createNodeButton('Save', async function () {
            say('');
            panel.hidden = false;
            openButton.hidden = true;
            input.focus();
        }, 'gis-button-secondary');
        openButton.title = 'Save the settings of the form as a setup';

        function close(name) {
            if (onClosed) {
                onClosed(name);
                return;
            }

            replaced = null;
            confirmButton.textContent = 'Save';
            panel.hidden = true;
            openButton.hidden = false;
        }

        async function save() {
            const name = input.value.trim();
            if (!name || Array.from(name).length > 60) {
                say(name ? 'A name has at most 60 characters.' : 'Type a name.');
                return;
            }

            const content = source();
            if (!content) {
                say('Check the values first.');
                return;
            }

            const existing = context.setups()
                .map(function (item) { return item.NodeRunSetup || {}; })
                .find(function (setup) { return (setup.Name || '').toLowerCase() === name.toLowerCase(); });
            if (existing && replaced !== name) {
                replaced = name;
                confirmButton.textContent = 'Replace';
                say(`A setup named \u201c${existing.Name}\u201d exists. Press Replace to save over it.`);
                return;
            }

            // The wire names of the upstream's NodeRunSetupRequest; Id goes into the path of an update.
            const body = Object.assign(existing ? { Id: existing.Id, Name: name } : { Name: name }, content);
            const result = await postNodeJson(`${baseUrl()}/user/nodes/setups${existing ? '/update' : ''}`, body);
            if (result.ok) {
                close(name);
                input.value = '';
                say('Saved.');
                await context.saved();
            } else if (result.status !== 401) {
                say(result.status === 409 ? 'Not saved: this name is used, or you already have as many setups as allowed.'
                    : result.status === 400 ? 'Not saved: the server refused it. Check the values.'
                        : 'Not saved. Try again later.');
            }
        }

        const confirmButton = createNodeButton('Save', save);
        const cancelButton = createNodeButton('Cancel', async function () {
            say('');
            close('');
        }, 'gis-button-secondary');

        input.addEventListener('keydown', function (event) {
            if (event.key === 'Enter') {
                event.preventDefault();
                save();
            }
        });

        panel.hidden = !onClosed;
        openButton.hidden = !!onClosed;
        panel.append(label, cancelButton, confirmButton);
        element.append(openButton, panel, message);
        return element;
    }

    /**
     * Builds what is known of one job, read when it is shown. In the row, under the arrow, it is the basics: machine,
     * timings, and why it failed. In the Details dialog it is everything: also its parameters, the script's hash, the
     * result as a tree (the host's json-tree.js, imported when a result is first shown), the last 200 log lines and
     * the job's history in the server's own words. Everything from the server is written as text.
     *
     * @param {{treeUrl: string, packageOf: function(string): Object, machineOf: function(string): string}} context - What the panel reads from the list around it.
     * @param {boolean} isFull - Whether it is the Details dialog.
     * @param {function(Object, Object): string[]} noticeOf - What to say above the facts, from the job and its details.
     * @returns {{element: HTMLElement, refresh: function(Object): Promise<void>}} The panel; refresh reads again only what may have changed.
     */
    function createNodeJobDetails(context, isFull, noticeOf) {
        const element = createNodeElement('div', 'digi-node-job-details');
        element.hidden = !isFull;

        const note = createNodeElement('p', 'settings-field-hint');
        note.setAttribute('role', 'status');
        note.textContent = 'Loading\u2026';
        const notice = createNodeElement('div', 'digi-message digi-message-warning');
        notice.hidden = true;
        const facts = createNodeElement('div', 'digi-node-job-facts');
        const errorElement = createNodeElement('p', 'digi-node-job-error text-danger');
        errorElement.hidden = true;

        const parametersElement = createNodeElement('div', 'digi-node-job-facts');
        const parametersBlock = createNodeBlock('Parameters', parametersElement);
        const resultElement = createNodeElement('div', 'digi-node-job-result');
        const resultBlock = createNodeBlock('Result', resultElement);
        const logElement = createNodeElement('pre', 'digi-node-log');
        logElement.tabIndex = 0;
        const logBlock = createNodeBlock('Log (last 200 lines)', logElement);
        const historyElement = createNodeElement('ul', 'digi-node-history');
        const historyBlock = createNodeBlock('History', historyElement);
        element.append(note, notice, facts, errorElement);
        if (isFull) {
            element.append(parametersBlock.element, resultBlock.element, logBlock.element, historyBlock.element);
        }

        let loading = false;
        let loaded = '';
        let historyLoaded = '';
        let resultShown = null;
        let parametersShown = null;

        function showFacts(job, measures) {
            facts.textContent = '';
            const fact = function (label, value) { addNodeFact(facts, label, value); };

            const nodePackage = context.packageOf(job.PackageId);
            const machineId = job.ClaimedNodeId || job.NodeId;
            const started = Date.parse(job.StartedAt || '');
            const finished = Date.parse(job.FinishedAt || '');
            const isProgress = job.Status > 10 && job.ProgressTotal > 0 && Number.isFinite(job.ProgressCurrent);

            if (isFull) {
                fact('Script', nodePackage ? nodeTitle(nodePackage.displayName || nodeTitles.get(`package:${nodePackage.name}`), nodePackage.name, nodePackage.version) : job.PackageId);
                fact('Script hash', nodePackage ? nodePackage.sha256 : '');
            }

            fact('Machine', machineId ? context.machineOf(machineId) : job.Target === 4 ? `One of ${nodeTargetText(job, context.machineOf, true)} (none yet)` : 'Any machine (none yet)');
            fact('Reason', nodeReasonText(job));
            fact('Got to', isProgress ? `${job.ProgressCurrent.toLocaleString()} of ${job.ProgressTotal.toLocaleString()}${job.ProgressMessage ? ` \u00b7 ${job.ProgressMessage}` : ''}` : '');
            fact('Created', formatDateTime(job.CreatedAt));
            fact('Started', Number.isNaN(started) ? '' : formatDateTime(job.StartedAt));
            fact('Finished', Number.isNaN(finished) ? '' : `${formatDateTime(job.FinishedAt)}${job.FinishedLate ? ' (finished late)' : ''}`);
            fact('Waited', Number.isNaN(started) ? '' : formatDuration(started - Date.parse(job.CreatedAt || '')));
            fact(Number.isNaN(finished) ? 'Running for' : 'Ran for',
                Number.isNaN(started) || (Number.isNaN(finished) && job.Status !== 3 && job.Status !== 4) ? '' : formatDuration((Number.isNaN(finished) ? Date.now() : finished) - started));
            fact('Attempts', job.Attempts > 1 ? String(job.Attempts) : '');
            fact('Estimated', nodeEstimateOutcomeText(job.Estimate, job.StartedAt, job.FinishedAt));
            fact('Used', job.Status >= 10 && !Number.isNaN(started) ? nodeMeasuresText(job, measures) : '');

            const error = [job.ErrorType, job.ErrorMessage].filter(Boolean).join(': ');
            errorElement.textContent = error;
            errorElement.hidden = !error;
        }

        function showParameters(job) {
            const schemaJson = (context.packageOf(job.PackageId) || {}).parametersJson || null;
            const signature = `${schemaJson ? 'named' : ''}|${job.InputJson}`;
            if (signature !== parametersShown) {
                parametersShown = signature;
                parametersBlock.element.hidden = !showNodeParameters(parametersElement, job.InputJson, schemaJson);
            }
        }

        async function showResult(resultJson) {
            if (resultJson === resultShown) {
                return;
            }

            resultShown = resultJson;
            resultElement.textContent = '';
            resultBlock.element.hidden = !resultJson;
            if (!resultJson) {
                return;
            }

            try {
                const value = JSON.parse(resultJson);
                const module = await import(context.treeUrl);
                const tree = new module.JsonTree();
                tree.setData(value);
                resultElement.appendChild(tree.element);
            } catch (error) {
                console.error('Error showing the result of a job:', error);
                const raw = createNodeElement('pre', 'digi-node-log');
                raw.textContent = resultJson;
                resultElement.appendChild(raw);
            }
        }

        function showLog(lines) {
            const value = (lines || []).slice(-200).join('\n');
            logBlock.element.hidden = !value;
            if (logElement.textContent === value) {
                return;
            }

            // A reader at the end follows the new lines; one who scrolled up stays where they are.
            const atEnd = !logElement.textContent || logElement.scrollTop + logElement.clientHeight >= logElement.scrollHeight - 4;
            logElement.textContent = value;
            if (atEnd) {
                logElement.scrollTop = logElement.scrollHeight;
            }
        }

        async function showHistory(job) {
            const signature = `${job.Status}|${job.Reason}|${job.Attempts}|${job.ClaimedNodeId}`;
            if (signature === historyLoaded) {
                return;
            }

            const result = await fetchNodeJson(`${baseUrl()}/user/nodes/events?jobId=${encodeURIComponent(job.Id)}&take=50`);
            if (!result.ok || !result.data) {
                return;
            }

            historyLoaded = signature;
            historyElement.textContent = '';
            const events = (result.data.NodeEvents || []).slice().reverse();
            for (const event of events) {
                const line = document.createElement('li');
                line.textContent = `${formatDateTime(event.CreatedAt)} \u2014 ${event.Text || ''}`;
                historyElement.appendChild(line);
            }

            historyBlock.element.hidden = events.length === 0;
        }

        // A job that runs writes new log lines; any other is read again only when the list says it changed.
        async function refresh(job) {
            // The names of the script and of its parameters may arrive after the job itself.
            const signature = `${job.Status}|${job.Reason}|${job.ProgressCurrent}|${job.Attempts}|${job.FinishedAt}|${context.packageOf(job.PackageId) ? 'named' : ''}`;
            const running = job.Status === 2 || job.Status === 3 || job.Status === 4;
            if (loading || (signature === loaded && !running)) {
                return;
            }

            loading = true;
            try {
                const result = await fetchNodeJson(`${baseUrl()}/user/nodes/jobs/item?id=${encodeURIComponent(job.Id)}`);
                const details = result.ok ? result.data : null;
                if (!details || !details.NodeJob) {
                    note.textContent = result.status === 404 ? 'This job no longer exists.' : 'The details could not be read. They are asked for again.';
                    note.hidden = false;
                    return;
                }

                loaded = signature;
                note.hidden = true;
                showFacts(details.NodeJob, details.Measures);
                const noticeText = noticeOf(details.NodeJob, details).join(' ');
                setNodeMessageText(notice, noticeText);
                notice.hidden = !noticeText;
                if (isFull) {
                    showParameters(details.NodeJob);
                    showLog(details.LogLines);
                    await showResult(details.NodeJob.ResultJson);
                    await showHistory(details.NodeJob);
                }
            } finally {
                loading = false;
            }
        }

        return { element: element, refresh: refresh };
    }

    // The names of the server's NodeWorkflowStatus and NodeWorkflowStepStatus numbers (18 §5.5).
    const nodeWorkflowStatusTexts = { 3: 'Running', 6: 'Awaiting approval', 10: 'Succeeded', 11: 'Failed', 12: 'Cancelled' };
    const nodeWorkflowStepStatusTexts = { 1: 'Waiting', 3: 'Running', 10: 'Done', 11: 'Failed', 12: 'Cancelled' };

    // The display names the lists of scripts and workflows last said, by what they name; a run of an older
    // version takes the name of the newest one.
    const nodeTitles = new Map();

    function rememberNodeTitles(definitions, packages) {
        for (const nodePackage of (packages && packages.NodePackages) || []) {
            const manifest = nodePackage.Manifest || {};
            if (manifest.DisplayName) {
                nodeTitles.set(`package:${manifest.Name}`, manifest.DisplayName);
            }
        }

        for (const definition of (definitions && definitions.NodeWorkflows) || []) {
            if (definition.DisplayName) {
                nodeTitles.set(`workflow:${definition.Name}`, definition.DisplayName);
                nodeTitles.set(`workflow:${definition.Name}@${definition.Version}`, definition.DisplayName);
            }

            // A step's label names the step only: a script keeps its own name wherever it is listed.
            for (const step of definition.Steps || []) {
                if (step.DisplayName) {
                    nodeTitles.set(`step:${definition.Name}@${definition.Version}/${step.Id}`, step.DisplayName);
                }
            }
        }
    }

    // "Solar Building Radiation (1.0.1)", or "solar.buildingradiation (1.0.1)" without a display name.
    function nodeTitle(displayName, name, version) {
        return `${displayName || name}${version ? ` (${version})` : ''}`;
    }

    function nodeWorkflowTitle(name, version) {
        return nodeTitle(nodeTitles.get(`workflow:${name}@${version}`) || nodeTitles.get(`workflow:${name}`), name || 'Workflow', version);
    }

    // A step is named by what it does; without a display name by its package.
    function nodeStepTitle(workflowName, workflowVersion, stepId, packageName, packageVersion) {
        return nodeTitles.get(`step:${workflowName}@${workflowVersion}/${stepId}`)
            || nodeTitles.get(`package:${packageName}`)
            || nodeTitle(null, packageName || stepId || 'Step', packageVersion);
    }

    // "Steps: Split buildings into tiles \u2192 Get weather data." of a workflow's definition.
    function nodeWorkflowStepsText(definition) {
        const names = (definition.Steps || []).map(function (step) {
            return nodeStepTitle(definition.Name, definition.Version, step.Id, step.PackageName, step.PackageVersion);
        });
        return names.length > 0 ? `Steps: ${names.join(' \u2192 ')}.` : '';
    }

    // The plan of the account by script name, as the lists of scripts and workflows last said it
    // (NodePackagePlan). A server step has none: it needs no grant.
    const nodePlans = new Map();

    function rememberNodePlans(data) {
        for (const plan of (data && data.Plans) || []) {
            nodePlans.set(plan.PackageName, plan);
        }
    }

    // Why the plan does not let the account run these scripts; empty when nothing stands against it.
    function nodePlanText(packageNames) {
        const date = function (value) { return value ? new Date(value).toLocaleDateString() : ''; };
        const reasons = [];
        for (const name of new Set(packageNames)) {
            const plan = nodePlans.get(name);
            const state = plan ? plan.State : 0;
            // NodePackagePlanState: 3 = Missing, 4 = NotStarted, 5 = Ended, 6 = TrialUsedUp.
            const why = state === 3 ? 'there is no grant'
                : state === 4 ? `it starts on ${date(plan.StartsAt)}`
                    : state === 5 ? `it ended on ${date(plan.EndsAt)}`
                        : state === 6 ? 'the calculations of the trial are used up' : '';
            if (why) {
                reasons.push(`\u201c${nodeTitles.get(`package:${name}`) || name}\u201d (${why})`);
            }
        }

        return reasons.length > 0 ? `Your plan does not include ${reasons.join(', ')}. Ask the operator to add it.` : '';
    }

    // The server's sentence of a run it refused for the plan; empty for any other answer.
    function nodeRefusedPlanText(result) {
        return result.status === 403 && result.data && result.data.Code === 'PackageNotInPlan' ? result.data.Message || '' : '';
    }

    // Disables a button of a row for the plan, and gives it back only when the plan had taken it: a row
    // is updated while its button may be busy with a click.
    function setNodePlanReason(button, reasonElement, reason) {
        if (!reason && !button.dataset.plan) {
            return;
        }

        button.dataset.plan = reason ? 'true' : '';
        setNodeDisabledReason(button, reasonElement, reason);
    }

    // The sentence a refused start of a workflow shows, by the status the relay answered.
    function nodeWorkflowRefusalText(status) {
        return status === 400 ? 'The server refused the input. Check the values.'
            : status === 403 ? 'You may not run this workflow.'
                : status === 404 ? 'This workflow or machine is no longer available. Reload the page.'
                    : status === 409 ? 'This version of the workflow cannot be started. Reload the page to get the current one.'
                        : status === 413 ? 'The input is too large. Choose fewer values.'
                            : status === 429 ? 'Too many workflows are running. Try again when one has finished.'
                                : 'No answer from the server. Press again: the same workflow is not started twice.';
    }

    /**
     * What a workflow with the status Running really does. The server keeps that one status from the start to the
     * end; whether anything runs is told by its steps, and a pause by PausedAt.
     *
     * @param {Object} workflow - A NodeWorkflowResult.
     * @param {Object} [details] - Its NodeWorkflowDetailsResult, when it was read.
     * @returns {string} "running", "waiting" (for a machine), "pausing" (what runs still ends) or "paused"; '' for another status.
     */
    function nodeWorkflowActivity(workflow, details) {
        if (workflow.Status !== 3) {
            return '';
        }

        const steps = ((details || {}).Steps || []).filter(function (step) { return step.Status < 10; });
        // A step that runs without a job of its own is one of the server.
        const isRunning = steps.some(function (step) { return step.RunningCount > 0 || (step.Status === 3 && !(step.WaitingCount > 0)); });
        if (workflow.PausedAt) {
            return isRunning ? 'pausing' : 'paused';
        }

        return !isRunning && steps.some(function (step) { return step.WaitingCount > 0; }) ? 'waiting' : 'running';
    }

    // The words of nodeWorkflowActivity, and the dot beside them: a waiting one looks like a queued job.
    const nodeWorkflowActivityTexts = { running: 'Running', waiting: 'Waiting', pausing: 'Pausing\u2026', paused: 'Paused' };
    const nodeWorkflowActivityDots = { running: '3', waiting: '1', pausing: 'paused', paused: 'paused' };

    /**
     * The word for what a workflow with the status Running really does, also for a page of a host such as the results map.
     *
     * @param {Object} workflow - A NodeWorkflowResult.
     * @param {Object} [details] - Its NodeWorkflowDetailsResult, when it was read.
     * @returns {string} "Running", "Waiting", "Pausing\u2026" or "Paused"; '' for another status.
     */
    function nodeWorkflowActivityText(workflow, details) {
        return nodeWorkflowActivityTexts[nodeWorkflowActivity(workflow, details)] || '';
    }

    /**
     * What stands under the progress of a workflow that does not simply run.
     *
     * @param {Object} workflow - A NodeWorkflowResult.
     * @param {Object} [details] - Its NodeWorkflowDetailsResult, when it was read.
     * @returns {string} The sentence, or ''.
     */
    function nodeWorkflowActivityMessage(workflow, details) {
        switch (nodeWorkflowActivity(workflow, details)) {
            case 'waiting':
                return 'Waiting for a machine.';
            case 'pausing': {
                const count = ((details || {}).Steps || []).reduce(function (sum, step) { return sum + (step.RunningCount || 0); }, 0);
                return count > 0 ? `Finishing ${count.toLocaleString()} running ${count === 1 ? 'job' : 'jobs'}.` : 'Finishing the running step.';
            }
            case 'paused': {
                const deadline = Date.parse(workflow.DeadlineAt || '');
                return deadline ? `Must finish by ${new Date(deadline).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}.` : '';
            }
            default:
                return '';
        }
    }

    /**
     * The status of a workflow as the list writes it: "Running", "Paused", "Failed (a step failed) \u00b7 3 failed".
     *
     * @param {Object} workflow - A NodeWorkflowResult.
     * @param {boolean} [isShort] - For the line of a folded row: a failed or cancelled one without why and how much.
     * @param {Object} [details] - Its NodeWorkflowDetailsResult, when it was read; without it a waiting one reads "Running".
     * @returns {string} The sentence.
     */
    function nodeWorkflowStatusText(workflow, isShort, details) {
        let text = nodeWorkflowActivityText(workflow, details) || nodeWorkflowStatusTexts[workflow.Status] || 'Unknown';
        if (isShort && (workflow.Status === 11 || workflow.Status === 12)) {
            return text;
        }

        const reason = workflow.Status === 11 || workflow.Status === 12 ? nodeJobReasonTexts[workflow.Reason] : '';
        if (reason) {
            text += ` (${reason})`;
        }

        return workflow.FailedCount > 0 ? `${text} \u00b7 ${workflow.FailedCount.toLocaleString()} failed` : text;
    }

    /**
     * How far a running workflow is: its ended steps and, of the ones running, the share of their
     * parts that ended. A step that is not split yet counts as not started.
     *
     * @param {Object} workflow - A NodeWorkflowResult.
     * @param {Object} [details] - Its NodeWorkflowDetailsResult, when it was read.
     * @returns {{percent: number, text: string}|null} The bar and its words, or null for an ended workflow.
     */
    function nodeWorkflowProgress(workflow, details) {
        if (workflow.Status >= 10 || !workflow.StepCount) {
            return null;
        }

        let steps = workflow.EndedStepCount;
        let ended = 0;
        let total = 0;
        for (const step of (details || {}).Steps || []) {
            if (step.Status < 10 && step.TotalCount > 0) {
                const count = step.SucceededCount + step.FailedCount;
                steps += Math.min(1, count / step.TotalCount);
                ended += count;
                total += step.TotalCount;
            }
        }

        const number = Math.min(workflow.EndedStepCount + 1, workflow.StepCount);
        return {
            percent: Math.min(100, Math.round((steps / workflow.StepCount) * 100)),
            text: `step ${number} of ${workflow.StepCount}${total > 0 ? ` \u00b7 ${ended.toLocaleString()} of ${total.toLocaleString()}` : ''}`
        };
    }

    /**
     * What a step that the server ran did with what the machines sent, as sentences.
     *
     * @param {Object} report - A NodeServerStepReport.
     * @returns {string[]} The sentences.
     */
    function nodeServerStepReportTexts(report) {
        const lines = [];
        const reason = report.KeptPrivateReason;
        if (report.StoredCount > 0 || !reason) {
            lines.push(`Results stored in the shared data: ${(report.StoredCount || 0).toLocaleString()}.`);
        }

        if (report.RefusedCount > 0) {
            lines.push(`Results that failed the server\u2019s checks and were not stored: ${report.RefusedCount.toLocaleString()}.`);
        }

        if (reason === 'SharedDataWriter') {
            lines.push(`${report.StoredCount > 0 ? 'The rest was' : 'The results were'} kept private: your account may not write shared data. They stay yours.`);
        } else if (reason === 'SolverVersion') {
            lines.push('Nothing was stored in the shared data: the results were made with another solver version than the server\u2019s. They stay yours.');
        } else if (reason === 'Trial') {
            lines.push('Nothing was stored in the shared data: this was a trial run. The results stay yours.');
        } else if (reason) {
            lines.push('Some results were kept private.');
        }

        return lines;
    }

    /**
     * Builds what is known of one workflow. In the row, under the arrow, it is the basics: when it ran, why it failed
     * and its steps with their counts, failures and what the server stored. In the Details dialog it is everything:
     * also its parameters and its result files, one by one or all in one zip. Everything from the server is written
     * as text.
     *
     * @param {{schemaOf: function(string, string): string|null}} context - What the panel reads from the list around it.
     * @param {boolean} isFull - Whether it is the Details dialog.
     * @param {function(Object, Object): {warning: string, estimate: Promise<string[]>}|null} trialOf - What a finished trial says, from the workflow and its details; null for any other run.
     * @returns {{element: HTMLElement, refresh: function(Object, Object=): Promise<void>}} The panel; refresh takes the details the list already read, or reads them when the workflow changed.
     */
    function createNodeWorkflowDetails(context, isFull, trialOf) {
        const element = createNodeElement('div', 'digi-node-job-details');
        element.hidden = !isFull;

        const note = createNodeElement('p', 'settings-field-hint');
        note.setAttribute('role', 'status');
        note.textContent = 'Loading\u2026';
        const warning = createNodeElement('p', 'digi-message digi-message-warning');
        warning.hidden = true;
        const facts = createNodeElement('div', 'digi-node-job-facts');
        const estimateElement = createNodeElement('div', 'digi-node-estimate');
        const estimateBlock = createNodeBlock('Running everything', estimateElement);
        const parametersElement = createNodeElement('div', 'digi-node-job-facts');
        const parametersBlock = createNodeBlock('Parameters', parametersElement);
        const stepsElement = createNodeElement('ol', 'digi-node-workflow-steps');
        // Without its numbers a list is no list to some screen readers, so it says so itself.
        stepsElement.setAttribute('role', 'list');
        const stepsBlock = createNodeBlock('Steps', stepsElement);
        const outputsElement = createNodeElement('div', 'digi-node-workflow-outputs');
        outputsElement.tabIndex = 0;
        outputsElement.setAttribute('role', 'group');
        outputsElement.setAttribute('aria-label', 'Result files');
        const zipLink = createNodeElement('a', 'gis-button gis-button-secondary');
        zipLink.textContent = 'Download all (.zip)';
        zipLink.setAttribute('download', '');
        const outputsBlock = createNodeBlock('Result files', outputsElement, zipLink);

        element.append(note, warning, facts, estimateBlock.element);
        if (isFull) {
            element.append(parametersBlock.element);
        }

        element.append(stepsBlock.element);
        if (isFull) {
            element.append(outputsBlock.element);
        }

        let current = null;
        let loading = false;
        let loaded = '';
        let read = null;
        let shown = '';
        let showAll = false;

        function showFacts(workflow) {
            facts.textContent = '';
            const fact = function (label, value) { addNodeFact(facts, label, value); };
            const series = workflow.SeriesResult || null;
            // Once a series has ended, the reason and the times are its own, not those of its latest run.
            const ended = series && series.Status >= 10 ? series : null;
            const run = ended ? { Status: ended.Status, Reason: ended.Reason, CreatedAt: ended.CreatedAt, FinishedAt: ended.FinishedAt } : workflow;

            fact('Reason', nodeReasonText(run));
            fact('Runs', series ? (series.RunCount || 0).toLocaleString() : '');
            fact('Stored', series && series.StoredCount > 0 ? series.StoredCount.toLocaleString() : '');
            fact('Failed parts', workflow.FailedCount > 0 ? workflow.FailedCount.toLocaleString() : '');
            // A count only the job reports know: null is not shown, because then nothing says how many (DiGi-Organization/DiGi.Node#59).
            fact('Results missing', workflow.WithoutResultCount > 0 ? workflow.WithoutResultCount.toLocaleString() : '');
            fact('Created', formatDateTime(run.CreatedAt));
            fact('Finished', run.FinishedAt ? formatDateTime(run.FinishedAt) : '');
            fact('Ran for', run.FinishedAt ? formatDuration(Date.parse(run.FinishedAt) - Date.parse(run.CreatedAt || '')) : '');
            fact('Estimated', ended ? '' : nodeEstimateOutcomeText(workflow.Estimate, workflow.CreatedAt, workflow.FinishedAt));
        }

        // A finished trial (25 §3.3): whether it succeeded, and what everything would need.
        async function showTrial(workflow, details) {
            const trial = trialOf(workflow, details);
            const warningText = trial ? trial.warning : '';
            setNodeMessageText(warning, warningText);
            warning.hidden = !warningText;
            const lines = trial ? await trial.estimate : [];
            if (workflow !== current) {
                return;
            }

            estimateElement.textContent = '';
            for (const text of lines) {
                const paragraph = document.createElement('p');
                paragraph.textContent = text;
                estimateElement.appendChild(paragraph);
            }

            estimateBlock.element.hidden = lines.length === 0;
        }

        function createStep(step) {
            const item = document.createElement('li');
            const head = createNodeElement('div', 'digi-node-workflow-step-head');
            const name = createNodeElement('span', 'digi-node-name');
            name.textContent = nodeStepTitle(current && current.Name, current && current.Version, step.StepId, step.PackageName);
            const state = createNodeElement('span', 'digi-node-job-state');
            // The jobs of a running step may all wait, for a machine or for the end of a pause.
            const isWaiting = step.Status === 3 && step.WaitingCount > 0 && !(step.RunningCount > 0);
            // The symbol says what the first word beside the name says, so it says nothing to a screen reader.
            const symbol = isWaiting ? 'circle' : { 3: 'running', 10: 'check', 11: 'close', 12: 'dash' }[step.Status] || 'circle';
            const mark = createNodeElement('span', 'digi-node-step-mark');
            mark.setAttribute('data-step', symbol);
            mark.appendChild(createNodeIcon(symbol));
            item.appendChild(mark);
            const counts = [
                isWaiting
                    ? (current && current.PausedAt ? 'Paused' : 'Waiting')
                    : nodeWorkflowStepStatusTexts[step.Status] || 'Unknown',
                step.TotalCount > 0 ? `${step.SucceededCount.toLocaleString()} of ${step.TotalCount.toLocaleString()} done` : '',
                step.RunningCount > 0 ? `${step.RunningCount.toLocaleString()} running${(step.RunningNodeIds || []).length > 0 ? ` on ${step.RunningNodeIds.map(context.machineOf).sort().join(', ')}` : ''}` : '',
                step.WaitingCount > 0 ? `${step.WaitingCount.toLocaleString()} waiting` : '',
                // FailedCount holds the cancelled ones too.
                step.FailedCount - (step.CanceledCount || 0) > 0 ? `${(step.FailedCount - (step.CanceledCount || 0)).toLocaleString()} failed` : '',
                step.CanceledCount > 0 ? `${step.CanceledCount.toLocaleString()} cancelled` : '',
                step.ReusedCount > 0 ? `${step.ReusedCount.toLocaleString()} reused from ${formatDateTime(step.ReusedFrom)}` : ''
            ];
            state.textContent = counts.filter(Boolean).join(' \u00b7 ');
            head.append(name, state);
            item.appendChild(head);

            if (step.Report) {
                for (const text of nodeServerStepReportTexts(step.Report)) {
                    const paragraph = createNodeElement('p', 'digi-node-workflow-report');
                    paragraph.textContent = text;
                    item.appendChild(paragraph);
                }
            }

            if ((step.Failures || []).length > 0) {
                item.appendChild(createNodeFailureList(step));
            }

            return item;
        }

        function createOutput(output, fileName) {
            const row = createNodeElement('div', 'digi-node-workflow-output');
            const text = createNodeElement('div', 'digi-node-workflow-output-text');
            const name = createNodeElement('span', 'digi-node-workflow-output-name');
            name.textContent = fileName;
            const state = createNodeElement('span', 'digi-node-job-state');
            text.append(name, state);
            row.appendChild(text);

            // An artifact the account no longer holds has nothing to download.
            if (typeof output.Pinned !== 'boolean') {
                state.textContent = 'No longer stored';
                return row;
            }

            let pinned = output.Pinned;
            const expiresAt = Date.parse(output.ExpiresAt || '');
            // The server refuses a download and Keep from this moment, also before it has removed the file.
            const isPast = () => expiresAt <= Date.now();
            const isExpired = () => !pinned && isPast();

            const actions = createNodeElement('span', 'digi-node-row-actions');
            const download = createNodeElement('a', 'gis-button gis-button-secondary');
            download.setAttribute('download', '');
            download.textContent = 'Download';
            download.addEventListener('click', function (event) {
                if (isExpired()) {
                    event.preventDefault();
                    showPinned();
                }
            });

            // Not createNodeButton: it enables the button again after every click.
            const pinButton = createNodeElement('button', 'gis-button gis-button-secondary');
            pinButton.type = 'button';
            pinButton.addEventListener('click', async function () {
                if (isExpired()) {
                    showPinned();
                    return;
                }

                pinButton.disabled = true;
                // The wire names of UserNodeArtifactPinParameter.
                const result = await postNodeJson(`${baseUrl()}/user/nodes/artifacts/pin`, { Sha256: output.Sha256, Pinned: !pinned });
                if (result.ok) {
                    pinned = !pinned;
                    output.Pinned = pinned;
                    showPinned();
                    return;
                }

                pinButton.disabled = false;
                if (result.status !== 401) {
                    state.textContent = 'That could not be changed. Try again later.';
                }
            });

            function showPinned() {
                const expired = isExpired();
                if (expired) {
                    download.removeAttribute('href');
                    download.setAttribute('aria-disabled', 'true');
                } else {
                    download.href = `${baseUrl()}/user/nodes/artifacts?sha256=${encodeURIComponent(output.Sha256)}&name=${encodeURIComponent(fileName)}`;
                    download.removeAttribute('aria-disabled');
                }

                pinButton.disabled = expired;
                pinButton.textContent = pinned ? 'Release' : 'Keep';
                pinButton.title = !pinned
                    ? 'Keep it until you release it'
                    : (isPast() ? 'Its time has passed: once released, it cannot be downloaded or kept again' : 'Let it be deleted after the usual time');

                if (pinned) {
                    state.textContent = 'Kept';
                } else if (Number.isNaN(expiresAt)) {
                    state.textContent = '';
                } else {
                    state.textContent = expired
                        ? `Expired ${formatDateTime(output.ExpiresAt)}: it can no longer be downloaded or kept`
                        : `Available until ${formatDateTime(output.ExpiresAt)}, then deleted`;
                }
            }

            // A page left open past that moment. A longer wait than a timer can hold needs none.
            const wait = expiresAt - Date.now();
            if (wait > 0 && wait < 2147483647) {
                setTimeout(showPinned, wait + 500);
            }

            showPinned();
            actions.append(download, pinButton);
            row.appendChild(actions);
            return row;
        }

        function showOutputs(outputs) {
            outputsElement.textContent = '';
            outputsBlock.element.hidden = outputs.length === 0;
            outputsBlock.heading.textContent = `Result files (${outputs.length.toLocaleString()})`;
            // The zip holds what can still be downloaded, so it goes with the last such file.
            zipLink.hidden = !outputs.some(isNodeResultStored);
            zipLink.href = `${baseUrl()}/user/nodes/workflows/results?id=${encodeURIComponent(current.Id)}`;
            const fileNames = nodeResultFileNames(current, outputs);
            const count = showAll ? outputs.length : Math.min(outputs.length, 20);
            for (let index = 0; index < count; index += 1) {
                outputsElement.appendChild(createOutput(outputs[index], fileNames[index]));
            }

            if (count < outputs.length) {
                const more = createNodeButton(`Show all ${outputs.length.toLocaleString()} files`, async function () {
                    showAll = true;
                    showOutputs(outputs);
                }, 'gis-button-secondary');
                outputsElement.appendChild(more);
            }
        }

        // read: the details, and as text what they were when they came, because Keep changes them afterwards.
        function show(workflow) {
            const details = read.details;
            note.hidden = true;

            // Rebuilt only on a change, so a button keeps the focus between rounds. The names of the parameters may
            // arrive after the run itself.
            const schemaJson = context.schemaOf(workflow.Name, workflow.Version);
            const signature = JSON.stringify([workflow.Status, workflow.FinishedAt, !!schemaJson, read.text, workflow.SeriesResult]);
            if (signature === shown) {
                return;
            }

            shown = signature;
            current = workflow;
            showFacts(workflow);
            showTrial(workflow, details);
            stepsElement.textContent = '';
            for (const step of details.Steps || []) {
                stepsElement.appendChild(createStep(step));
            }

            stepsBlock.element.hidden = stepsElement.childNodes.length === 0;
            if (isFull) {
                parametersBlock.element.hidden = !showNodeParameters(parametersElement, details.ParametersJson, schemaJson);
                showOutputs(details.Outputs || []);
            }
        }

        async function refresh(workflow, details) {
            // A series whose latest run was deleted: there is nothing to read.
            if (!workflow.Id) {
                read = { details: {}, text: '' };
                show(workflow);
                return;
            }

            const signature = `${workflow.Status}|${workflow.EndedStepCount}|${workflow.FailedCount}|${workflow.WithoutResultCount}|${workflow.FinishedAt}|${workflow.PausedAt}`;
            if (details) {
                loaded = signature;
                read = { details: details, text: JSON.stringify(details) };
                show(workflow);
                return;
            }

            if (loading) {
                return;
            }

            if (signature === loaded) {
                show(workflow);
                return;
            }

            loading = true;
            try {
                const result = await fetchNodeJson(`${baseUrl()}/user/nodes/workflows/item?id=${encodeURIComponent(workflow.Id)}`);
                if (!result.ok || !result.data) {
                    note.textContent = result.status === 404 ? 'This workflow no longer exists.' : 'The details could not be read. They are asked for again.';
                    note.hidden = false;
                    return;
                }

                loaded = signature;
                read = { details: result.data, text: JSON.stringify(result.data) };
                show(workflow);
            } finally {
                loading = false;
            }
        }

        return { element: element, refresh: refresh };
    }

    // The period filter of the Jobs and the Activity list (today, 24 hours, one week, all): the choice stays as this
    // browser last had it, as it does in the tray program.
    function keepNodePeriod(periodFilter, key) {
        if (!periodFilter) {
            return;
        }

        let kept = null;
        try {
            kept = window.localStorage.getItem(key);
        } catch {
            // A browser that keeps nothing for the site starts with 24 hours each time.
        }

        if (Array.from(periodFilter.options).some(function (option) { return option.value === kept; })) {
            periodFilter.value = kept;
        }

        periodFilter.addEventListener('change', function () {
            try {
                window.localStorage.setItem(key, periodFilter.value);
            } catch {
                // Nothing is kept; the list is narrowed all the same.
            }
        });
    }

    // The time before which a list shows nothing, or null for no lower end.
    function nodePeriodStart(periodFilter) {
        switch (periodFilter ? periodFilter.value : 'all') {
            case 'today':
                return new Date().setHours(0, 0, 0, 0);
            case 'day':
                return Date.now() - 24 * 60 * 60 * 1000;
            case 'week':
                return Date.now() - 7 * 24 * 60 * 60 * 1000;
            default:
                return null;
        }
    }

    /**
     * Wires the Jobs section of the Nodes tab: one list of jobs and workflows, newest first (20, "Show
     * more" up to 200), each with its progress while it runs, a menu (Details, Show on map, Save as
     * setup, Run again, Cancel the run), Delete and an arrow that unfolds a summary; Details opens
     * everything known in a dialog; a workflow stands as one row for all its jobs.
     * /settings/nodes?job=<id> unfolds that job even when it is not among the newest. And the run form, which offers the workflows and the
     * scripts: its fields generated from the chosen one's parameter schema, and its machine picker with
     * the fit marks of a script (fits, below recommended with the reason, or below a minimum, greyed
     * out), straight from the server's fit route.
     *
     * Expected hooks inside sectionId: [data-role="list"] (its data-json-tree names the host's
     * json-tree.js), [data-role="empty"], [data-role="status"], [data-role="more"] (button),
     * [data-role="filter-run-period"] and [data-role="filter-run-status"] (selects), [data-role="run-period-note"],
     * [data-role="job-missing"] (shown when the linked job does not exist), and for the run form: [data-role="run-form"], [data-role="run-empty"] (shown with no machine),
     * [data-role="run-script"] (select), [data-role="run-requirements"], [data-role="run-parameters"]
     * (the generated fields), [data-role="run-json"] holding [data-role="run-input"] (the input as JSON,
     * for a schema the form cannot show), [data-role="run-machine"] (select; the
     * boxes of several machines and the fields of a rule are put after it), [data-role="run-fit"]
     * (the marks as a list), [data-role="run-estimate"] (what the run would need), [data-role="run-trial"]
     * (the button that tries a few tiles), [data-role="run-submit"] (button), [data-role="run-save"]
     * (where Save goes), [data-role="run-setup"] (what differs of an opened setup), [data-role="run-reason"]
     * (why it is unavailable) and [data-role="run-message"] (the outcome).
     * The saved setups (25 \u00a76) stand in [data-role="setups"], with [data-role="setups-empty"] and
     * [data-role="setups-message"], all in [data-role="setups-panel"]: [data-role="run-load"] shows that in a dialog.
     * Polls as 10 §2.3 asks: every 3 s while a job starts, runs or stops, every 10 s while jobs
     * only wait, every 30 s otherwise.
     *
     * @param {string} sectionId - The id of the element holding the jobs section.
     */
    function setupNodeJobs(sectionId) {
        const section = document.getElementById(sectionId);
        if (!section) {
            return;
        }

        const listElement = section.querySelector('[data-role="list"]');
        const emptyElement = section.querySelector('[data-role="empty"]');
        const scriptSelect = section.querySelector('[data-role="run-script"]');
        const machineSelect = section.querySelector('[data-role="run-machine"]');
        const inputArea = section.querySelector('[data-role="run-input"]');
        const runButton = section.querySelector('[data-role="run-submit"]');
        const formElement = section.querySelector('[data-role="run-form"]');
        const noMachineElement = section.querySelector('[data-role="run-empty"]');
        const requirementsElement = section.querySelector('[data-role="run-requirements"]');
        const requiredNoteElement = section.querySelector('[data-role="run-required"]');
        const parametersElement = section.querySelector('[data-role="run-parameters"]');
        const descriptionElement = section.querySelector('[data-role="run-description"]');
        const jsonElement = section.querySelector('[data-role="run-json"]');
        const fitList = section.querySelector('[data-role="run-fit"]');
        const reasonElement = section.querySelector('[data-role="run-reason"]');
        const messageElement = section.querySelector('[data-role="run-message"]');
        const estimateElement = section.querySelector('[data-role="run-estimate"]');
        const trialButton = section.querySelector('[data-role="run-trial"]');
        const repeatField = section.querySelector('[data-role="run-repeat-field"]');
        const repeatRow = repeatField && repeatField.querySelector('.digi-node-label-row');
        if (repeatRow) {
            const help = createNodeHelp('Repeat until nothing is left', 'The next run starts by itself when one ends. You can pause or cancel at any time under Jobs.');
            repeatField.querySelector('input').setAttribute('aria-describedby', help.querySelector('[role="tooltip"]').id);
            repeatRow.appendChild(help);
        }
        const repeatBox = section.querySelector('[data-role="run-repeat"]');
        const saveElement = section.querySelector('[data-role="run-save"]');
        const exportButton = section.querySelector('[data-role="run-export"]');
        const importButton = section.querySelector('[data-role="run-import"]');
        const importInput = section.querySelector('[data-role="run-import-file"]');
        const setupNotice = section.querySelector('[data-role="run-setup"]');
        const setupsElement = section.querySelector('[data-role="setups"]');
        // The parameters typed, not the choice of a script: that is made again at once.
        const markRunSaved = [parametersElement, jsonElement].filter(Boolean).map(trackUnsavedInput);
        const setupsEmptyElement = section.querySelector('[data-role="setups-empty"]');
        const setupsPanel = section.querySelector('[data-role="setups-panel"]');
        const setupsMessageElement = section.querySelector('[data-role="setups-message"]');
        const loadButton = section.querySelector('[data-role="run-load"]');

        // The results map page of the host (25 \u00a75); empty where the host has none.
        const resultsMapElement = section.querySelector('[data-role="results-map"]');
        const resultsMapUrl = (resultsMapElement && resultsMapElement.getAttribute('data-url')) || '';

        // ?workflow=&version=&parameters=[&nodeId=] (25 \u00a74.3): the run form filled with these, for "Update" of the
        // results map. It is only filled: nothing runs without the Run button.
        const linkedQuery = new URLSearchParams(window.location.search);
        let linkedRun = !linkedQuery.get('workflow') || !linkedQuery.get('parameters') ? null : {
            name: linkedQuery.get('workflow'),
            version: linkedQuery.get('version') || '',
            parametersJson: linkedQuery.get('parameters'),
            nodeId: linkedQuery.get('nodeId') || ''
        };

        // Names by id; null marks an id the server no longer lists, so it is not asked for again.
        const machineNames = {};
        const packageInfos = {};
        // The details of the running workflows, read each round for their progress.
        const workflowDetails = new Map();

        const moreButton = section.querySelector('[data-role="more"]');
        const periodFilter = section.querySelector('[data-role="filter-run-period"]');
        const statusFilter = section.querySelector('[data-role="filter-run-status"]');
        const periodNote = section.querySelector('[data-role="run-period-note"]');
        const missingElement = section.querySelector('[data-role="job-missing"]');
        const context = {
            treeUrl: (listElement && listElement.getAttribute('data-json-tree')) || `${baseUrl()}/js/json-tree.js`,
            packageOf: function (id) { return packageInfos[id] || null; },
            schemaOf: function (name, version) { return (definitionOf(name, version) || {}).ParametersJson || null; },
            machineOf: function (id) { return machineNames[id] || 'Removed machine'; },
            setups: function () { return setups; },
            saved: function () { return loadSetups(); }
        };

        // The saved setups, and the statuses of the list at the last round: a run that changed them
        // changed what a setup shows as its last run, and what the next estimate rests on.
        let setups = [];
        let runsSignature = null;
        let activitiesSignature = null;

        // ?job=<id> (10 §2.3): that job stands in the list, open, however old it is.
        const linkedParameter = (new URLSearchParams(window.location.search).get('job') || '').toLowerCase();
        let linkedJobId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(linkedParameter) ? linkedParameter : '';
        let linkedJob = null;
        let linkedMissing = false;
        let linkedShown = false;
        let takeCount = 20;

        function isLinked(job) {
            return !!linkedJobId && (job.Id || '').toLowerCase() === linkedJobId;
        }

        // A finished job no longer changes, so it is read once.
        async function readLinkedJob() {
            if (linkedJob && linkedJob.Status >= 10) {
                return linkedJob;
            }

            const result = await fetchNodeJson(`${baseUrl()}/user/nodes/jobs/item?id=${linkedJobId}`);
            if (result.ok && result.data && result.data.NodeJob) {
                linkedJob = result.data.NodeJob;
            } else if (result.status === 404) {
                linkedJob = null;
                linkedMissing = true;
            }

            return linkedJob;
        }

        // Every cancel asks first: what is cancelled cannot be resumed.
        function confirmNodeCancel(name) {
            return window.confirm(`Cancel the run of "${name}"? It stops and cannot be resumed.`);
        }

        // Removes an ended job or workflow for good (05 §5). The server says what has ended.
        // instead: what a row does in place of deleting a run; it answers true when it did.
        function createDeleteRunButton(kind, current, question, say, instead) {
            return createNodeIconButton('trash', 'Delete this run', async function () {
                say('');
                if (instead && await instead()) {
                    return;
                }

                const run = current();
                if (!window.confirm(question(run))) {
                    return;
                }

                // The wire name of UserNodeRunRemoveParameter.
                const result = await postNodeJson(`${baseUrl()}/user/nodes/${kind}/remove`, { Id: run.Id });
                if (result.ok || result.status === 404) {
                    // A linked job that is gone is not asked for again.
                    if ((run.Id || '').toLowerCase() === linkedJobId) {
                        linkedJobId = '';
                        linkedJob = null;
                    }

                    workflowDetails.delete(run.Id);
                    await poll.refresh();
                } else if (result.status !== 401) {
                    say(result.status === 409 ? 'It has not fully ended yet. Try again in a moment.' : 'It could not be deleted. Try again later.');
                }
            }, 'digi-node-delete');
        }

        const rows = listElement ? createNodeRows(listElement, function (item) { return item.isWorkflow ? createWorkflowRow() : createJobRow(); }) : null;
        const poll = createNodePoll(section, 10 * 1000, load);
        keepNodePeriod(periodFilter, 'digi-node-jobs-period');
        // The repeated runs as last read.
        let seriesList = [];
        // The latest run of a series that has a row of its own, by the id of the run, once it has ended.
        const seriesRuns = new Map();

        // The wire name of UserNodeWorkflowSeriesParameter.
        async function changeSeries(id, action, failure, say) {
            say('');
            const answer = await postNodeJson(`${baseUrl()}/user/nodes/workflows/series/${action}`, { Id: id });
            if (!answer.ok && answer.status !== 401) {
                say(answer.status === 409 ? 'The repeated runs have already ended.' : failure);
            }

            await poll.refresh();
        }

        async function cancelSeries(id, name, say) {
            if (window.confirm(`Cancel the repeated runs of "${name}"? The current run stops at once and no further one starts. What is stored already stays.`)) {
                await changeSeries(id, 'cancel', 'The repeated runs could not be cancelled. Try again.', say);
            }
        }

        // A list of names is read when a job names an id that is not known yet, and only then.
        async function readNames(names, ids, route, property, nameOf) {
            const unknown = ids.filter(function (id) { return id && !(id in names); });
            if (unknown.length === 0) {
                return;
            }

            const result = await fetchNodeJson(`${baseUrl()}${route}`);
            if (!result.ok || !result.data) {
                return;
            }

            for (const item of result.data[property] || []) {
                const entry = nameOf(item);
                names[entry.id] = entry.name;
            }

            for (const id of unknown) {
                if (!(id in names)) {
                    names[id] = null;
                }
            }
        }

        async function load() {
            // A list of scripts that could not be read is asked for again with the next round.
            if (scriptSelect && choices === null) {
                loadChoices();
            }

            // A job of a workflow stands in the workflow's row, so only the other jobs are asked for.
            const take = takeCount;
            const [result, workflowResult, seriesResult] = await Promise.all([
                fetchNodeJson(`${baseUrl()}/user/nodes/jobs?take=${take}&standalone=true`),
                fetchNodeJson(`${baseUrl()}/user/nodes/workflows?take=${take}`),
                fetchNodeJson(`${baseUrl()}/user/nodes/workflows/series?take=20`)
            ]);

            // A service without workflows answers 404: the jobs are shown all the same.
            if (!result.ok || (!workflowResult.ok && workflowResult.status !== 404)) {
                return null;
            }

            // What cannot be read now stays as it was; a service without repeated runs answers 404 and never had one.
            if (seriesResult.ok) {
                seriesList = seriesResult.items || [];
            }

            const jobs = ((result.data && result.data.NodeJobs) || []).slice();
            const workflows = (workflowResult.data && workflowResult.data.NodeWorkflows) || [];

            // One status is asked of the server, which reaches past the newest runs; the lists above are still
            // read, since the count on the tab and the saved setups rest on them.
            const status = statusFilter ? statusFilter.value : '';
            const state = /^\d+$/.test(status) ? Number(status) : null;
            let listedJobs = jobs;
            let listedWorkflows = workflows;
            if (state !== null) {
                // A workflow has no status of every number a job has, and the service refuses one it does not know.
                const [stateResult, stateWorkflowResult] = await Promise.all([
                    fetchNodeJson(`${baseUrl()}/user/nodes/jobs?take=${take}&standalone=true&state=${state}`),
                    state in nodeWorkflowStatusTexts ? fetchNodeJson(`${baseUrl()}/user/nodes/workflows?take=${take}&state=${state}`) : Promise.resolve({ ok: true, data: null })
                ]);
                if (!stateResult.ok || (!stateWorkflowResult.ok && stateWorkflowResult.status !== 404)) {
                    return null;
                }

                listedJobs = (stateResult.data && stateResult.data.NodeJobs) || [];
                listedWorkflows = (stateWorkflowResult.data && stateWorkflowResult.data.NodeWorkflows) || [];
            }

            // Also a run the status filter reached past the newest ones: only its steps say whether it runs or waits.
            const read = workflows.concat(listedWorkflows.filter(function (listed) {
                return !workflows.some(function (workflow) { return workflow.Id === listed.Id; });
            }));
            await Promise.all(read.map(async function (workflow) {
                if (workflow.Status >= 10) {
                    // Its open panel reads it once more, for the files.
                    workflowDetails.delete(workflow.Id);
                    return;
                }

                const answer = await fetchNodeJson(`${baseUrl()}/user/nodes/workflows/item?id=${encodeURIComponent(workflow.Id)}`);
                if (answer.ok && answer.data) {
                    workflowDetails.set(workflow.Id, answer.data);
                }
            }));

            // The latest run of each series: from the lists when they hold it, else read on its own. An ended one is
            // kept, since it no longer changes.
            const latestRuns = new Map();
            await Promise.all(seriesList.map(async function (series) {
                const id = series.WorkflowId;
                if (!id) {
                    return;
                }

                let run = read.find(function (workflow) { return workflow.Id === id; }) || seriesRuns.get(id);
                if (!run) {
                    const answer = await fetchNodeJson(`${baseUrl()}/user/nodes/workflows/item?id=${encodeURIComponent(id)}`);
                    run = answer.ok && answer.data ? answer.data.NodeWorkflow : null;
                    if (run && run.Status >= 10) {
                        seriesRuns.set(id, run);
                    }
                }

                if (run) {
                    latestRuns.set(series.Id, run);
                }
            }));

            const jobItem = function (job) {
                return { key: `job:${job.Id || ''}`, createdAt: job.CreatedAt, value: job };
            };

            const itemsOf = function (jobList, workflowList) {
                return jobList.map(jobItem).concat(workflowList.map(function (workflow) {
                    return { key: `workflow:${workflow.Id}`, isWorkflow: true, createdAt: workflow.CreatedAt, value: workflow, details: workflowDetails.get(workflow.Id) };
                })).sort(function (first, second) { return Date.parse(second.createdAt || '') - Date.parse(first.createdAt || ''); });
            };

            const all = itemsOf(jobs, workflows);
            const listed = state === null ? all : itemsOf(listedJobs, listedWorkflows);

            // A run that has not ended stays in view however old it is, so the list agrees with the count on the tab.
            const start = nodePeriodStart(periodFilter);
            const isOld = function (createdAt) { return start !== null && (Date.parse(createdAt || '') || 0) < start; };
            const isHidden = function (item) { return item.value.Status >= 10 && isOld(item.createdAt); };
            const matched = listed.filter(function (item) { return !isHidden(item) && (status !== 'active' || item.value.Status < 10); });

            // The newest of both together; the linked job stays however old it is.
            const isLinkedItem = function (item) { return !item.isWorkflow && isLinked(item.value); };
            const items = matched.filter(function (item, index) { return index < take || isLinkedItem(item); });
            if (moreButton) {
                // A full list of the server may hold more for the period only when its oldest run is still inside it.
                const reaches = function (list) { return list.length >= take && !isOld(list[list.length - 1].CreatedAt); };
                moreButton.hidden = !((reaches(listedJobs) || reaches(listedWorkflows) || matched.length > take) && take < 200);
            }


            if (linkedJobId && !linkedMissing && !items.some(isLinkedItem)) {
                const linked = jobs.concat(listedJobs).find(isLinked) || await readLinkedJob();
                if (linked) {
                    items.unshift(jobItem(linked));
                }
            }

            if (missingElement) {
                missingElement.hidden = !linkedMissing;
            }

            // The Machines section names the machines; waiting for it saves a second read of the same list.
            if (nodeListAnnounced && overviews === null) {
                await Promise.race([firstAnnouncement, new Promise(function (resolve) { window.setTimeout(resolve, 2000); })]);
            }

            const named = state === null ? jobs : jobs.concat(listedJobs);
            const namedWorkflows = (state === null ? workflows : workflows.concat(listedWorkflows)).concat(Array.from(latestRuns.values()));
            const workingIds = Array.from(workflowDetails.values()).flatMap(function (details) { return (details.Steps || []).flatMap(function (step) { return step.RunningNodeIds || []; }); });
            await readNames(machineNames, named.flatMap(function (job) { return [job.ClaimedNodeId, job.NodeId]; }).concat(namedWorkflows.flatMap(function (workflow) { return [workflow.NodeId].concat(workflow.NodeIds || []); }), workingIds),
                '/user/nodes', 'NodeOverviews', function (overview) {
                    const machine = overview.Node || {};
                    return { id: machine.Id, name: machine.DisplayName || machine.MachineName || 'Machine' };
                });

            await readNames(packageInfos, named.map(function (job) { return job.PackageId; }),
                '/user/nodes/packages', 'NodePackages', function (nodePackage) {
                    const manifest = nodePackage.Manifest || {};
                    return { id: nodePackage.Id, name: { name: manifest.Name || 'Script', displayName: manifest.DisplayName || '', version: manifest.Version || '', sha256: nodePackage.Sha256 || '', parametersJson: manifest.ParametersJson || null } };
                });

            const tabCount = document.querySelector('[data-role="jobs-tab-count"]');
            if (tabCount) {
                const count = all.filter(function (item) { return item.value.Status < 10; }).length;
                tabCount.textContent = String(count);
                tabCount.title = `${count} running or waiting`;
                tabCount.hidden = count === 0;
            }

            const statuses = all.map(function (item) { return `${item.key}:${item.value.Status}`; }).join(',');
            if (statuses !== runsSignature) {
                if (runsSignature !== null) {
                    estimateSignature = '';
                    scheduleEstimate();
                }

                runsSignature = statuses;
            }

            // The setups name the state of their last run, so a pause or a wait is told there too.
            const activities = all.map(function (item) { return `${item.key}:${item.value.Status}:${item.isWorkflow ? nodeWorkflowActivity(item.value, item.details) : ''}`; }).join(',');
            if (activities !== activitiesSignature) {
                activitiesSignature = activities;
                await loadSetups();
            }

            // While a series has a run going on, both are one row: the run's, which then also holds the series.
            const merged = new Set();
            for (const item of items) {
                const series = item.isWorkflow && item.value.Status < 10
                    ? seriesList.find(function (entry) { return entry.Status < 10 && entry.WorkflowId === item.value.Id; })
                    : undefined;
                item.series = series || null;
                if (series) {
                    merged.add(series.Id);
                }
            }

            // Any other series has a row of its own among the jobs: between two runs, after its end, or when the
            // filters leave its run out. It takes the status, period and place of the series, the rest from its latest run.
            const seriesItems = seriesList.filter(function (series) { return !merged.has(series.Id); }).map(function (series) {
                const run = latestRuns.get(series.Id);
                return {
                    key: `series:${series.Id}`,
                    isWorkflow: true,
                    isSeries: true,
                    createdAt: series.FinishedAt || series.CreatedAt,
                    // Without its latest run, which the owner may delete, the row knows only what the series says.
                    value: run || { Id: '', Name: series.Name, Version: series.Version, Status: series.Status, CreatedAt: series.CreatedAt, FinishedAt: series.FinishedAt },
                    series: series,
                    details: run ? workflowDetails.get(run.Id) : undefined
                };
            }).filter(function (item) {
                const value = item.series.Status;
                return state !== null ? value === state : status !== 'active' || value < 10;
            });
            const isHiddenSeries = function (item) { return item.series.Status >= 10 && isOld(item.createdAt); };
            const shownSeries = seriesItems.filter(function (item) { return !isHiddenSeries(item); });
            if (shownSeries.length > 0) {
                items.push(...shownSeries);
                items.sort(function (first, second) { return Date.parse(second.createdAt || '') - Date.parse(first.createdAt || ''); });
            }

            if (periodNote) {
                periodNote.hidden = !(listed.some(isHidden) || seriesItems.some(isHiddenSeries));
            }

            if (rows) {
                rows.show(items, function (item) { return item.key; });

                const linkedItem = linkedShown ? null : items.find(function (item) { return !item.isWorkflow && isLinked(item.value); });
                if (linkedItem) {
                    linkedShown = true;
                    const row = rows.get(linkedItem.key);
                    row.open();
                    row.element.scrollIntoView({ block: 'center' });
                }
            }

            if (emptyElement) {
                emptyElement.hidden = items.length > 0;
                emptyElement.textContent = status !== '' ? 'No jobs with this status.' : listed.length > 0 ? 'No jobs in this period.' : 'No jobs yet.';
            }

            // 10 §2.3: 3 s while a job starts, runs or stops (also a fresh Queued), 10 s while jobs
            // only wait, 30 s otherwise.
            const active = jobs.some(function (job) {
                return job.Status === 2 || job.Status === 3 || job.Status === 4
                    || (job.Status === 1 && Date.now() - Date.parse(job.CreatedAt || '') < 60 * 1000);
            }) || workflows.some(function (workflow) {
                // A workflow that only waits for a machine is read as seldom as a waiting job.
                const steps = (workflowDetails.get(workflow.Id) || {}).Steps || [];
                return workflow.Status === 3 && (Date.now() - Date.parse(workflow.CreatedAt || '') < 60 * 1000
                    || steps.some(function (step) { return step.RunningCount > 0; }));
            });
            const waiting = jobs.some(function (job) {
                return job.Status === 1 || job.Status === 5 || job.Status === 6;
            }) || workflows.some(function (workflow) { return workflow.Status === 3 || workflow.Status === 6; });

            return active ? 3 * 1000 : (waiting ? 10 * 1000 : 30 * 1000);
        }

        // The three dots of a row, and the Details dialog they open. createDetails builds the content; read answers what
        // the dialog's head says and what the content is refreshed with.
        function createRunMenu(onOpen, createDetails, read) {
            const menu = createNodeRowMenu(onOpen);
            let sheet = null;
            let details = null;

            function refresh() {
                if (sheet) {
                    const value = read();
                    sheet.heading.textContent = value.title;
                    sheet.state.textContent = value.state;
                    details.refresh.apply(null, value.items);
                }
            }

            menu.add('Details', async function () {
                details = createDetails();
                sheet = openNodeDialog(section, '', '', function () { sheet = null; });
                sheet.body.appendChild(details.element);
                refresh();
            });

            return Object.assign(menu, { refresh: refresh });
        }

        // Asks for the name a finished run is saved under.
        function openSetupDialog(source, say) {
            const sheet = openNodeDialog(section, 'Save as setup', 'digi-node-sheet-small');
            sheet.body.appendChild(createNodeSetupSaver(context, source, function (name) {
                sheet.close();
                if (name) {
                    say(`Saved as setup \u201c${name}\u201d. Load it on the Run tab.`);
                }
            }));
            sheet.body.querySelector('input').focus();
        }

        // The arrow at the end of a row: it unfolds the basics of the run under it.
        function createRunToggle(label, panel, refresh) {
            const toggle = createNodeElement('button', 'digi-node-icon digi-node-toggle');
            toggle.type = 'button';
            toggle.appendChild(createNodeIcon('chevron'));
            toggle.setAttribute('aria-label', label);
            toggle.title = 'Summary';
            toggle.setAttribute('aria-expanded', 'false');

            function setOpen(open) {
                panel.element.hidden = !open;
                toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
                if (open) {
                    refresh();
                }
            }

            toggle.addEventListener('click', function () { setOpen(panel.element.hidden); });
            return { element: toggle, setOpen: setOpen };
        }

        function createJobRow() {
            let job = {};

            const row = createNodeElement('div', 'digi-node-job');
            const head = createNodeElement('div', 'digi-node-job-head');
            const title = createNodeElement('span', 'digi-node-job-title');
            const name = createNodeElement('span', 'digi-node-name');
            const state = createNodeElement('span', 'digi-node-job-state');
            const badge = createNodeElement('span', 'digi-node-badge');
            const dot = createNodeElement('span', 'digi-node-dot');
            dot.setAttribute('aria-hidden', 'true');
            title.append(name, badge, state);
            const approval = createNodeApprovalCard('job', function () { poll.refresh(); });

            const progress = createNodeElement('div', 'digi-node-job-progress');
            const bar = createNodeElement('div', 'digi-load-bar');
            bar.setAttribute('role', 'meter');
            bar.setAttribute('aria-valuemin', '0');
            const fill = createNodeElement('div', 'digi-load-fill');
            fill.setAttribute('data-level', 'low');
            bar.appendChild(fill);
            const numbers = createNodeElement('span', 'digi-node-load-number');
            progress.append(bar, numbers);

            const message = createNodeElement('div', 'digi-node-job-message');
            const line = createNodeElement('div', 'digi-node-job-line');
            line.append(progress, message);

            // What an action of the row answered.
            const refusal = createNodeElement('p', 'digi-node-reason');
            refusal.setAttribute('role', 'status');
            refusal.hidden = true;

            function say(text) {
                refusal.textContent = text;
                refusal.hidden = !text;
            }

            // A job that needed more memory than it may use says so in its details, and the menu offers to run it with
            // more when the server says a machine can take that (25 §2).
            let memoryRerun = null;
            let memoryRead = '';
            let memoryRequestId = '';

            function isMemory() {
                return job.Status === 11 && job.Reason === 30;
            }

            function showMemory(rerun) {
                memoryRerun = isMemory() ? rerun || null : null;
                const isPossible = !!(memoryRerun && memoryRerun.IsPossible);
                memoryItem.hidden = !isPossible;
                memoryItem.textContent = isPossible ? `Run again with ${nodeGigabytesText(memoryRerun.MemoryMiB)} GB` : '';
            }

            async function readMemory() {
                const signature = `${job.Id}|${job.FinishedAt}`;
                if (!isMemory() || signature === memoryRead) {
                    return;
                }

                memoryRead = signature;
                // One requestId for this run, so a click repeated on a slow link starts one job.
                memoryRequestId = newNodeRequestId();
                const result = await fetchNodeJson(`${baseUrl()}/user/nodes/jobs/item?id=${encodeURIComponent(job.Id)}`);
                if (!result.ok || !result.data) {
                    memoryRead = '';
                    return;
                }

                showMemory(result.data.MemoryRerun);
                menu.place();
            }

            function noticeOf(value, answer) {
                const rerun = answer.MemoryRerun;
                return value.Status === 11 && value.Reason === 30
                    ? [nodeMemoryLimitText(value.MemoryLimitMiB), rerun && !rerun.IsPossible ? rerun.Message || '' : ''].filter(Boolean)
                    : [];
            }

            const details = createNodeJobDetails(context, false, noticeOf);
            const toggle = createRunToggle('Summary of the job', details, function () { details.refresh(job); });

            const menu = createRunMenu(readMemory, function () { return createNodeJobDetails(context, true, noticeOf); }, function () {
                return { title: name.textContent, state: state.textContent, items: [job] };
            });

            const saveItem = menu.add('Save as setup', async function () {
                say('');
                const id = job.Id;
                openSetupDialog(function () { return { JobId: id }; }, say);
            });

            const rerunItem = menu.add('Run again', async function () {
                say('');
                // The wire name of UserNodeJobRerunParameter; no PackageId means the same script.
                const answer = await postNodeJson(`${baseUrl()}/user/nodes/jobs/rerun`, { Id: job.Id });
                if (nodeRefusedPlanText(answer)) {
                    say(nodeRefusedPlanText(answer));
                    await refreshPlans();
                } else if (!answer.ok && answer.status !== 401) {
                    say(runRefusalText(answer.status));
                }

                await poll.refresh();
            });

            const memoryItem = menu.add('', async function () {
                say('');
                // The wire names of UserNodeJobRerunParameter.
                const answer = await postNodeJson(`${baseUrl()}/user/nodes/jobs/rerun`, { Id: job.Id, MemoryLimitMiB: memoryRerun.MemoryMiB, RequestId: memoryRequestId });
                if (answer.ok) {
                    await poll.refresh();
                } else if (answer.status !== 401) {
                    say(nodeRefusedPlanText(answer) || runRefusalText(answer.status));
                }
            });
            memoryItem.hidden = true;

            async function cancel() {
                say('');
                const id = job.Id;
                if (!confirmNodeCancel(name.textContent)) {
                    return;
                }

                // The wire name of UserNodeJobCancelParameter.
                const answer = await postNodeJson(`${baseUrl()}/user/nodes/jobs/cancel`, { Id: id });
                if (!answer.ok && answer.status !== 401) {
                    say('The run could not be cancelled. Try again.');
                }

                await poll.refresh();
            }

            const cancelItem = menu.add('Cancel the run', cancel);
            const planNote = menu.addHint();

            const deleteButton = createDeleteRunButton('jobs', function () { return job; }, function () {
                return `Delete this run of "${name.textContent}"? Its log, result and files are removed for good, also files you marked Keep. This cannot be undone.`;
            }, say);

            // A script cannot be paused, so its cancel stands in the column where a workflow has Pause.
            const cancelButton = createNodeIconButton('cancel', 'Cancel this run', cancel, 'digi-node-cancel');

            const actions = createNodeElement('span', 'digi-node-row-actions');
            actions.append(menu.element, cancelButton, deleteButton, toggle.element);
            head.append(dot, title, actions);
            row.append(head, line, approval.element, refusal, details.element);

            function update(item) {
                job = item.value;
                row.setAttribute('data-job-id', job.Id || '');
                dot.setAttribute('data-run', String(job.Status));

                const machineId = job.ClaimedNodeId || job.NodeId;
                const machineName = machineId ? context.machineOf(machineId) : job.Target === 4 ? 'Chosen machines' : 'Any machine';
                const info = context.packageOf(job.PackageId) || {};
                const packageName = nodeTitle(info.displayName || nodeTitles.get(`package:${info.name}`), info.name || job.PackageId || 'Script', info.version);

                // A job waiting for its machine names it in the status already.
                name.textContent = packageName;
                state.textContent = [job.Status === 5 ? '' : machineName, nodeJobStatusText(job, machineName, true), formatAge(job.CreatedAt)].filter(Boolean).join(' \u00b7 ');
                badge.textContent = nodeStartedByText(job);
                badge.hidden = !badge.textContent;
                // A request that waits shows its answer card in the row itself (19 §5).
                approval.element.hidden = job.Status !== 6;
                if (job.Status === 6) {
                    approval.show(job);
                }
                if (!details.element.hidden) {
                    details.refresh(job);
                }

                // An ended run folds to its two lines, whatever its end was; the rest is under the arrow.
                const isEnded = job.Status >= 10;
                const total = job.ProgressTotal;
                const current = job.ProgressCurrent;
                progress.hidden = isEnded || !(Number.isFinite(total) && total > 0 && Number.isFinite(current));
                if (!progress.hidden) {
                    const percent = Math.round((current / total) * 100);
                    const meaning = `${current.toLocaleString()} of ${total.toLocaleString()} (${percent} %)`;
                    bar.setAttribute('aria-valuemax', String(total));
                    bar.setAttribute('aria-valuenow', String(current));
                    bar.setAttribute('aria-label', meaning);
                    bar.title = meaning;
                    fill.style.width = `${percent}%`;
                    numbers.textContent = `${current.toLocaleString()}/${total.toLocaleString()}`;
                }

                message.textContent = isEnded ? '' : job.ProgressMessage || '';
                message.hidden = !message.textContent;
                line.hidden = progress.hidden && message.hidden;
                menu.button.setAttribute('aria-label', `Actions for ${packageName}`);
                saveItem.hidden = !isEnded;
                cancelItem.hidden = !(job.Status === 1 || job.Status === 2 || job.Status === 3 || job.Status === 4);
                cancelButton.hidden = cancelItem.hidden;
                rerunItem.hidden = !(job.Status === 11 || job.Status === 12 || job.Status === 13);
                setNodePlanReason(rerunItem, planNote, rerunItem.hidden ? '' : nodePlanText([info.name]));
                // A job of a workflow goes with its workflow.
                deleteButton.hidden = !(isEnded && !job.WorkflowId);
                if (!isMemory()) {
                    showMemory(null);
                }

                menu.refresh();
            }

            return { element: row, update: update, open: function () { toggle.setOpen(true); } };
        }

        // Only a workflow with a step that makes building tiles has something to draw on a map.
        function showMapLink(link) {
            const definition = definitionOf(link.dataset.workflow, link.dataset.version);
            const hasTiles = !!definition && (definition.Steps || []).some(function (step) { return step.PackageName === 'server.gis.buildingtiles'; });
            link.hidden = !hasTiles || link.dataset.waiting === 'true';
        }

        // The definition of a workflow in the version that ran, or in another one when the server no longer lists it.
        function definitionOf(name, version) {
            const definitions = (choices || []).map(function (choice) { return choice.definition; })
                .filter(function (definition) { return !!definition && definition.Name === name; });
            return definitions.find(function (item) { return item.Version === version; }) || definitions[0] || null;
        }

        function createWorkflowRow() {
            let workflow = {};
            // The series whose current or latest run this is, or null; with isSeriesRow the row stands for the series.
            let series = null;
            let isSeriesRow = false;
            let details = null;
            // The repeat of a start that has no definite answer yet keeps its requestId.
            let pendingRun = null;

            const row = createNodeElement('div', 'digi-node-job');
            const head = createNodeElement('div', 'digi-node-job-head');
            const title = createNodeElement('span', 'digi-node-job-title');
            const name = createNodeElement('span', 'digi-node-name');
            const state = createNodeElement('span', 'digi-node-job-state');
            const badge = createNodeElement('span', 'digi-node-badge');
            const trialBadge = createNodeElement('span', 'digi-node-badge');
            trialBadge.textContent = 'Trial';
            trialBadge.hidden = true;
            const repeatBadge = createNodeElement('span', 'digi-node-badge');
            repeatBadge.textContent = 'Repeats';
            repeatBadge.hidden = true;
            const dot = createNodeElement('span', 'digi-node-dot');
            dot.setAttribute('aria-hidden', 'true');
            title.append(name, repeatBadge, trialBadge, badge, state);
            const approval = createNodeApprovalCard('workflow', function () { poll.refresh(); });

            // What everything would need, asked for once per trial and only when its details are opened: an estimate
            // counts against the allowance of an hour, so only a fresh trial asks for one.
            let trialEstimate = null;
            let trialRequestId = '';

            async function readTrialEstimate(value, parametersJson) {
                if (Date.now() - Date.parse(value.FinishedAt || '') > 24 * 60 * 60 * 1000) {
                    return [];
                }

                const answer = await postNodeJson(`${baseUrl()}/user/nodes/estimates`, {
                    Workflow: value.Name, Version: value.Version, ParametersJson: parametersJson, ...nodeTargetMembers(value)
                });
                if (!answer.ok || !answer.data) {
                    // Asked for again the next time Details is opened.
                    trialEstimate = null;
                    return [];
                }

                return nodeEstimateLines(answer.data, false);
            }

            function isTrialFailed() {
                return workflow.Status !== 10 || workflow.FailedCount > 0;
            }

            // A finished trial (25 §3.3): whether it succeeded, and what everything would need.
            function trialOf(value, answer) {
                if (!value.IsTrial || value.Status < 10) {
                    return null;
                }

                trialEstimate = trialEstimate || readTrialEstimate(value, answer.ParametersJson);
                return {
                    warning: value.Status === 12 ? 'The trial was cancelled before it finished.'
                        : isTrialFailed() ? 'The trial did not succeed. Check what failed before running everything.' : '',
                    estimate: trialEstimate
                };
            }

            const panel = createNodeWorkflowDetails(context, false, trialOf);
            // The details of a run of a series tell the series too.
            function detailed() {
                return series ? Object.assign({}, workflow, { SeriesResult: series }) : workflow;
            }

            const toggle = createRunToggle('Summary of the workflow', panel, function () { panel.refresh(detailed(), details); });

            const progress = createNodeElement('div', 'digi-node-job-progress');
            const bar = createNodeElement('div', 'digi-load-bar');
            bar.setAttribute('role', 'meter');
            bar.setAttribute('aria-valuemin', '0');
            bar.setAttribute('aria-valuemax', '100');
            const fill = createNodeElement('div', 'digi-load-fill');
            fill.setAttribute('data-level', 'low');
            bar.appendChild(fill);
            const numbers = createNodeElement('span', 'digi-node-load-number');
            progress.append(bar, numbers);

            const message = createNodeElement('div', 'digi-node-job-message');
            const line = createNodeElement('div', 'digi-node-job-line');
            line.append(progress, message);

            const refusal = createNodeElement('p', 'digi-node-reason');
            refusal.setAttribute('role', 'status');
            refusal.hidden = true;

            function say(text) {
                refusal.textContent = text;
                refusal.hidden = !text;
            }

            const menu = createRunMenu(function () { }, function () { return createNodeWorkflowDetails(context, true, trialOf); }, function () {
                return { title: `${name.textContent}${workflow.IsTrial ? ' \u00b7 Trial' : ''}`, state: state.textContent, items: [detailed(), details] };
            });

            const mapLink = menu.addLink('Show on map');
            mapLink.classList.add('digi-node-map-link');
            mapLink.hidden = true;

            const saveItem = menu.add('Save as setup', async function () {
                say('');
                const id = workflow.Id;
                openSetupDialog(function () { return { WorkflowId: id }; }, say);
            });

            // The same workflow with the same parameters: the server reuses what it already has, so
            // only what is missing is calculated (D101). After a trial it is the whole run.
            const rerunItem = menu.add('Run again', async function () {
                say('');
                if (workflow.IsTrial && isTrialFailed() && !window.confirm('Some of the trial failed. Run everything anyway?')) {
                    return;
                }

                const read = await fetchNodeJson(`${baseUrl()}/user/nodes/workflows/item?id=${encodeURIComponent(workflow.Id)}`);
                if (!read.ok || !read.data) {
                    say('The workflow could not be read. Try again later.');
                    return;
                }

                const body = { Name: workflow.Name, Version: workflow.Version, ParametersJson: read.data.ParametersJson, ...nodeTargetMembers(workflow) };

                const run = JSON.stringify(body);
                if (workflow.IsTrial) {
                    // One requestId for the trial: everything is run once after it, however often this is chosen.
                    trialRequestId = trialRequestId || newNodeRequestId();
                    body.RequestId = trialRequestId;
                } else {
                    if (!pendingRun || pendingRun.run !== run) {
                        pendingRun = { run: run, requestId: newNodeRequestId() };
                    }

                    body.RequestId = pendingRun.requestId;
                }

                const result = await postNodeJson(`${baseUrl()}/user/nodes/workflows`, body);
                if (result.ok || (result.status >= 400 && result.status < 500)) {
                    pendingRun = null;
                }

                if (result.ok) {
                    say('Workflow started.');
                    await poll.refresh();
                } else if (result.status !== 401) {
                    say(nodeRefusedPlanText(result) || nodeWorkflowRefusalText(result.status));
                    if (nodeRefusedPlanText(result)) {
                        await refreshPlans();
                    }
                }
            });

            const cancelItem = menu.add('Cancel the run', async function () {
                say('');
                const id = workflow.Id;
                if (!confirmNodeCancel(name.textContent)) {
                    return;
                }

                // The wire name of UserNodeWorkflowCancelParameter.
                const answer = await postNodeJson(`${baseUrl()}/user/nodes/workflows/cancel`, { Id: id });
                if (!answer.ok && answer.status !== 401) {
                    say('The run could not be cancelled. Try again.');
                }

                await poll.refresh();
            });
            // In the row of a series these two take the place of Cancel the run.
            const stopItem = menu.add('Stop after this run', function () {
                return changeSeries(series.Id, 'stop', 'The repeated runs could not be stopped. Try again.', say);
            });
            const cancelSeriesItem = menu.add('Cancel now', function () {
                return cancelSeries(series.Id, name.textContent, say);
            });
            const planNote = menu.addHint();

            // Beside the menu, in the column of Delete, which only an ended run has. What runs is never stopped by it.
            const pauseButton = createNodeIconButton('pause', 'Pause this run', async function () {
                say('');
                // Pause holds the whole series. A run that was paused on its own is resumed on its own.
                if (series && (series.PausedAt || !workflow.PausedAt)) {
                    const isHeld = !!series.PausedAt;
                    await changeSeries(series.Id, isHeld ? 'resume' : 'pause', `The repeated runs could not be ${isHeld ? 'resumed' : 'paused'}. Try again.`, say);
                    return;
                }

                const isPaused = !!workflow.PausedAt;
                // The wire name of UserNodeWorkflowPauseParameter.
                const answer = await postNodeJson(`${baseUrl()}/user/nodes/workflows/${isPaused ? 'resume' : 'pause'}`, { Id: workflow.Id });
                if (!answer.ok && answer.status !== 401) {
                    say(answer.status === 409 ? 'This run has already ended.' : `The run could not be ${isPaused ? 'resumed' : 'paused'}. Try again.`);
                }

                await poll.refresh();
            }, 'digi-node-pause');
            let isPauseShown = false;

            function showPause() {
                pauseButton.hidden = series ? series.Status >= 10 : workflow.Status !== 3;
                const isPaused = !!workflow.PausedAt || !!(series && series.PausedAt);
                if (isPaused !== isPauseShown) {
                    isPauseShown = isPaused;
                    pauseButton.replaceChildren(createNodeIcon(isPaused ? 'resume' : 'pause'));
                }

                pauseButton.title = `${isPaused ? 'Resume' : 'Pause'} ${series ? 'the repeated runs' : 'this run'}`;
                pauseButton.setAttribute('aria-label', pauseButton.title);
            }

            // One Delete for both: the row of an ended series takes it off the list, while its runs stay.
            const deleteButton = createDeleteRunButton('workflows', function () { return workflow; }, function () {
                return `Delete this run of "${name.textContent}"? Its logs, results and files are removed for good, also files you marked Keep. Results already stored in the shared data stay. This cannot be undone.`;
            }, say, async function () {
                if (!isSeriesRow) {
                    return false;
                }

                if (window.confirm(`Remove the repeated runs of "${name.textContent}" from the list? Their runs, results and what is stored stay.`)) {
                    await changeSeries(series.Id, 'remove', 'The repeated runs could not be removed. Try again later.', say);
                }

                return true;
            });

            const actions = createNodeElement('span', 'digi-node-row-actions');
            actions.append(menu.element, pauseButton, deleteButton, toggle.element);
            head.append(dot, title, actions);
            row.append(head, line, approval.element, refusal, panel.element);

            function update(item) {
                workflow = item.value;
                series = item.series || null;
                isSeriesRow = !!item.isSeries;
                details = item.details || null;
                // A series that ended reads as any ended run does; why it ended is told under Details.
                const isSeriesEnded = isSeriesRow && series.Status >= 10;
                const next = isSeriesRow && !isSeriesEnded && workflow.Status >= 10 ? Date.parse(series.NextRunAt || '') : NaN;
                const isDelayed = next > Date.now() + 60 * 1000;
                if (isSeriesRow) {
                    row.removeAttribute('data-workflow-id');
                } else {
                    row.setAttribute('data-workflow-id', workflow.Id || '');
                }

                dot.setAttribute('data-run', isSeriesEnded ? String(series.Status)
                    : series && series.PausedAt ? 'paused'
                        : isSeriesRow ? (isDelayed ? '1' : '3')
                            : nodeWorkflowActivityDots[nodeWorkflowActivity(workflow, details)] || String(workflow.Status));
                if (series) {
                    row.setAttribute('data-series-id', series.Id || '');
                } else {
                    row.removeAttribute('data-series-id');
                }

                repeatBadge.hidden = !series;
                // Without its latest run a series does not say where it runs.
                const machines = !workflow.Target ? { text: '', title: '' } : nodeWorkflowMachines(workflow, details, context.machineOf);
                state.title = machines.title;
                name.textContent = nodeWorkflowTitle(workflow.Name, workflow.Version);
                state.textContent = [
                    series && !isSeriesEnded ? `Run ${(series.RunCount || 0).toLocaleString()}` : '',
                    'Workflow',
                    machines.text,
                    isSeriesEnded ? nodeWorkflowStatusTexts[series.Status] || 'Unknown'
                        : series && series.PausedAt ? 'Paused'
                            : isSeriesRow ? (isDelayed ? 'Waiting' : 'Running') : nodeWorkflowStatusText(workflow, true, details),
                    series && !isSeriesEnded && series.StoredCount > 0 ? `${series.StoredCount.toLocaleString()} stored` : '',
                    formatAge(isSeriesRow ? item.createdAt : workflow.CreatedAt)
                ].filter(Boolean).join(' \u00b7 ');
                badge.textContent = nodeStartedByText(workflow);
                badge.hidden = !badge.textContent;
                approval.element.hidden = workflow.Status !== 6;
                if (workflow.Status === 6) {
                    approval.show(workflow);
                }

                const value = nodeWorkflowProgress(workflow, details);
                progress.hidden = !value;
                if (value) {
                    bar.setAttribute('aria-valuenow', String(value.percent));
                    bar.setAttribute('aria-label', `${value.percent} %, ${value.text}`);
                    bar.title = `${value.percent} %`;
                    fill.style.width = `${value.percent}%`;
                    numbers.textContent = value.text;
                }

                message.textContent = isSeriesEnded ? ''
                    : series && series.IsStopRequested ? 'No further run starts after this one.'
                        : series && series.PausedAt ? 'Nothing new starts until you resume. A paused run must still end by its deadline.'
                            : isDelayed ? `${series.FailureCount > 0 ? 'The last run failed. ' : ''}The next run starts at ${new Date(next).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}.`
                                : nodeWorkflowActivityMessage(workflow, details);
                message.hidden = !message.textContent;
                line.hidden = progress.hidden && message.hidden;

                const isEnded = isSeriesRow ? isSeriesEnded : workflow.Status >= 10;
                const isRunEnded = !!workflow.Id && workflow.Status >= 10;
                menu.button.setAttribute('aria-label', `Actions for ${name.textContent}`);
                saveItem.hidden = !isRunEnded;
                // A waiting request is ended with Deny, on its card.
                cancelItem.hidden = workflow.Status !== 3 || !!series;
                stopItem.hidden = !series || series.Status >= 10 || !!series.IsStopRequested;
                cancelSeriesItem.hidden = !series || series.Status >= 10;
                showPause();
                // A trial is followed by "Run everything", never by a plain repeat.
                // A series that failed or was cancelled offers it too, also when its latest run succeeded.
                rerunItem.hidden = isSeriesRow ? !(isEnded && isRunEnded && (series.Status !== 10 || workflow.FailedCount > 0))
                    : workflow.IsTrial ? !isEnded : !(workflow.Status === 11 || workflow.Status === 12 || (workflow.Status === 10 && workflow.FailedCount > 0));
                rerunItem.textContent = workflow.IsTrial ? 'Run everything' : workflow.FailedCount > 0 ? 'Run missing' : 'Run again';
                setNodePlanReason(rerunItem, planNote, rerunItem.hidden ? '' : choicePlanText(`workflow:${workflow.Name}@${workflow.Version}`));
                deleteButton.hidden = !isEnded;
                deleteButton.title = isSeriesRow ? 'Remove from the list' : 'Delete this run';
                deleteButton.setAttribute('aria-label', deleteButton.title);
                trialBadge.hidden = !workflow.IsTrial;
                if (resultsMapUrl && workflow.Id) {
                    mapLink.href = `${resultsMapUrl}?id=${encodeURIComponent(workflow.Id)}`;
                    mapLink.dataset.workflow = workflow.Name || '';
                    mapLink.dataset.version = workflow.Version || '';
                    // A run that waits for approval has nothing to draw yet.
                    mapLink.dataset.waiting = workflow.Status === 6 ? 'true' : 'false';
                    showMapLink(mapLink);
                }

                if (!panel.element.hidden) {
                    panel.refresh(detailed(), details);
                }

                menu.refresh();
            }

            return { element: row, update: update, open: function () { toggle.setOpen(true); } };
        }

        // "Open job" of the Activity section: the job is opened here as a linked one is.
        document.addEventListener('digi:job-open', async function (event) {
            const jobId = ((event.detail || {}).jobId || '').toLowerCase();
            if (!jobId) {
                return;
            }

            revealNodeTab(listElement);
            linkedJobId = jobId;
            linkedJob = null;
            linkedMissing = false;
            linkedShown = false;
            await poll.refresh();
            if (linkedMissing && missingElement) {
                missingElement.scrollIntoView({ block: 'center' });
            }
        });

        document.addEventListener('digi:jobs-changed', function () { poll.refresh(); });

        for (const filter of [periodFilter, statusFilter]) {
            if (filter) {
                filter.addEventListener('change', function () { poll.refresh(); });
            }
        }

        if (moreButton) {
            moreButton.addEventListener('click', async function () {
                takeCount = Math.min(takeCount + 20, 200);
                moreButton.disabled = true;
                await poll.refresh();
                moreButton.disabled = false;
            });
        }

        // The run form. null means not read yet: the workflows and scripts, the machines, the verdicts of the chosen script.
        let choices = null;
        let choicesLoading = false;
        let overviews = null;
        let fits = null;
        let controls = null;
        let sending = false;
        let machineSignature = '';
        let preferredMachine = '';
        // The machines ticked under "Chosen machines", and the fields under "The fastest machines".
        const chosenMachines = new Set();
        const machinesElement = machineSelect ? createNodeElement('div', 'digi-node-machines') : null;
        const ruleElement = machineSelect ? createNodeElement('div', 'digi-node-machines') : null;
        const ruleFields = machineSelect ? createRuleFields() : null;
        if (machineSelect) {
            machinesElement.setAttribute('role', 'group');
            machinesElement.setAttribute('aria-label', 'Chosen machines');
            machinesElement.setAttribute('data-role', 'run-machines');
            machinesElement.hidden = true;
            ruleElement.setAttribute('data-role', 'run-rule');
            ruleElement.hidden = true;
            (machineSelect.closest('label') || machineSelect).after(machinesElement, ruleElement);
        }

        // The estimate the form shows belongs to this request; '' asks again.
        let estimateSignature = '';
        let estimateTimer = null;
        let estimateSequence = 0;
        let trialElementCount = null;
        // The setup the form was opened from, and the choice it was opened for.
        let openedSetup = null;
        let resolveFirstAnnouncement = null;
        const firstAnnouncement = new Promise(function (resolve) { resolveFirstAnnouncement = resolve; });

        // The fields of a rule, each with the member of MachineRequirement it fills.
        function createRuleFields() {
            const fields = createNodeElement('div', 'settings-fields');
            const number = function (text, maximum) {
                const label = createNodeElement('label', 'settings-field-label');
                const input = document.createElement('input');
                input.type = 'number';
                input.min = '1';
                input.max = String(maximum);
                input.step = '1';
                input.addEventListener('input', function () {
                    preferredMachine = '';
                    updateRun();
                });
                label.append(text, input);
                fields.appendChild(label);
                return input;
            };

            const result = {
                count: number('How many, at most', 100),
                processors: number('Threads, at least', 4096),
                memory: number('Memory in GB, at least', 65536),
                disk: number('Free disk in GB, at least', 1048576),
                speed: number('Speed, at least', 100000000)
            };
            result.count.value = '2';

            const gpuLabel = createNodeElement('label', 'digi-ai-check');
            result.gpu = document.createElement('input');
            result.gpu.type = 'checkbox';
            result.gpu.addEventListener('change', function () { updateRun(); });
            gpuLabel.append(result.gpu, ' With a graphics card');

            const hint = createNodeElement('p', 'settings-field-hint');
            hint.textContent = 'The fastest of your machines that are on when the run starts. A repeated run looks for them again each time. Speed is the multi-thread result of the machine\u2019s speed test.';
            ruleElement.append(fields, gpuLabel, hint);
            return result;
        }

        // The NodeSelection of the form, or why there is none.
        function readSelection(machineValue) {
            if (machineValue === 'SelectedNodes') {
                const own = ownOverviews().map(function (overview) { return (overview.Node || {}).Id; });
                const ids = Array.from(chosenMachines).filter(function (id) { return own.includes(id); }).sort();
                return ids.length > 0 ? { selection: { NodeIds: ids } } : { error: 'Choose at least one machine.' };
            }

            const inputs = [ruleFields.count, ruleFields.processors, ruleFields.memory, ruleFields.disk, ruleFields.speed];
            if (!inputs.every(function (input) { return input.validity.valid; })) {
                return { error: 'The values for the fastest machines must be whole numbers from 1.' };
            }

            const values = inputs.map(function (input) { return input.value === '' ? undefined : Number(input.value); });
            const requirement = {
                LogicalProcessors: values[1],
                MemoryMiB: values[2] === undefined ? undefined : values[2] * 1024,
                FreeDiskGiB: values[3],
                BenchmarkMultiThread: values[4],
                Gpu: ruleFields.gpu.checked ? true : undefined
            };
            const hasRequirement = Object.values(requirement).some(function (value) { return value !== undefined; });
            if (values[0] === undefined && !hasRequirement) {
                return { error: 'Say how many machines, or what they need at least.' };
            }

            return { selection: { MachineCount: values[0], Requirement: hasRequirement ? requirement : undefined } };
        }

        // Fills the fields from a stored selection; returns the value of the machine list that shows them.
        function setSelection(selection) {
            const value = selection || {};
            if (Array.isArray(value.NodeIds)) {
                chosenMachines.clear();
                value.NodeIds.forEach(function (id) { chosenMachines.add(id); });
                machineSignature = '';
                return 'SelectedNodes';
            }

            const requirement = value.Requirement || {};
            const text = function (number) { return number > 0 ? String(number) : ''; };
            ruleFields.count.value = text(value.MachineCount);
            ruleFields.processors.value = text(requirement.LogicalProcessors);
            ruleFields.memory.value = text(Math.ceil((requirement.MemoryMiB || 0) / 1024));
            ruleFields.disk.value = text(requirement.FreeDiskGiB);
            ruleFields.speed.value = text(requirement.BenchmarkMultiThread);
            ruleFields.gpu.checked = !!requirement.Gpu;
            return 'Rule';
        }

        // The chosen workflow ({definition}) or script ({nodePackage}).
        function selectedChoice() {
            return (choices || []).find(function (choice) { return choice.value === scriptSelect.value; }) || null;
        }

        function selectedPackage() {
            return (selectedChoice() || {}).nodePackage || null;
        }

        function showMessage(lines, isError) {
            if (!messageElement) {
                return;
            }

            messageElement.textContent = '';
            if (!Array.isArray(lines)) {
                messageElement.hidden = true;
                showNodeBanner(isError ? 'error' : 'success', lines);
                return;
            }

            // A list stays in the page, in one panel by the Run button.
            const texts = lines.filter(Boolean);
            messageElement.hidden = texts.length === 0;
            if (texts.length === 0) {
                return;
            }

            const panel = createNodeElement('div', `digi-message digi-message-${isError ? 'error' : 'info'}`);
            setNodeMessageText(panel, texts[0]);
            for (const line of texts.slice(1)) {
                const paragraph = document.createElement('div');
                paragraph.textContent = line;
                panel.appendChild(paragraph);
            }

            messageElement.appendChild(panel);
        }

        // The verdict of one machine for the chosen script, or null while it is not known.
        function fitOf(machineId) {
            const fit = (fits || []).find(function (item) { return item.NodeId === machineId; });
            return fit ? (fit.Fit || null) : null;
        }

        function ownOverviews() {
            return (overviews || []).filter(function (overview) { return overview.Role !== 2; });
        }

        // The scripts a choice of the form, or a definition of a workflow, runs on a machine.
        function choicePackageNames(choice) {
            if (!choice) {
                return [];
            }

            return choice.definition
                ? (choice.definition.Steps || []).map(function (step) { return step.PackageName; })
                : [((choice.nodePackage || {}).Manifest || {}).Name];
        }

        function choicePlanText(value) {
            return nodePlanText(choicePackageNames((choices || []).find(function (choice) { return choice.value === value; })));
        }

        // Read again after a run or a refusal: a grant may have ended, or a trial used a calculation.
        async function refreshPlans() {
            const [packages, definitions] = await Promise.all([
                fetchNodeJson(`${baseUrl()}/user/nodes/packages`),
                fetchNodeJson(`${baseUrl()}/user/nodes/workflows/definitions`)
            ]);
            rememberNodePlans(packages.data);
            rememberNodePlans(definitions.data);
            updateRun();
            showSetups();
        }

        function updateRun() {
            if (!runButton) {
                return;
            }

            const machineValue = machineSelect ? machineSelect.value : 'OwnNodes';
            const isSelection = machineValue === 'SelectedNodes' || machineValue === 'Rule';
            if (machineSelect) {
                machinesElement.hidden = machineValue !== 'SelectedNodes';
                ruleElement.hidden = machineValue !== 'Rule';
            }

            let reason = '';
            if (sending) {
                reason = 'Sending\u2026';
            } else if (choices === null) {
                reason = 'The scripts are not loaded yet.';
            } else if (choices.length === 0) {
                reason = 'Nothing to run yet.';
            } else if (nodePlanText(choicePackageNames(selectedChoice()))) {
                reason = nodePlanText(choicePackageNames(selectedChoice()));
            } else if (isSelection && readSelection(machineValue).error) {
                reason = readSelection(machineValue).error;
            } else if (machineSelect && machineSelect.value === 'OwnNodes' && selectedPackage()) {
                const verdicts = ownOverviews().map(function (overview) { return fitOf((overview.Node || {}).Id); });
                if (verdicts.length > 0 && verdicts.every(function (verdict) { return verdict && verdict.NodeFit === 3; })) {
                    const messages = verdicts.flatMap(function (verdict) { return (verdict.NodeFitItems || []).map(function (item) { return item.Message; }); }).filter(Boolean);
                    reason = `None of your machines meets this script's minimum${messages.length > 0 ? ` (${Array.from(new Set(messages)).join('; ')})` : ''}.`;
                }
            }

            setNodeDisabledReason(runButton, reasonElement, reason);

            const choice = choices === null ? null : selectedChoice();
            const isTrialable = !!(choice && choice.trial);
            if (isTrialable && !reason) {
                runButton.title = 'Run everything';
            }

            if (trialButton) {
                trialButton.hidden = !isTrialable;
                setNodeDisabledReason(trialButton, null, reason);
                if (!reason) {
                    const noun = (choice.definition.Steps || []).some(function (step) { return step.PackageName === 'server.gis.buildingtiles'; }) ? 'tile' : 'part';
                    trialButton.title = trialElementCount === 1 ? `Try 1 ${noun} first` : `Try ${trialElementCount || 'a few'} ${noun}s first`;
                }
            }

            scheduleEstimate();
        }

        // What the form would send, without the request's own members; null while nothing is chosen.
        function formContent() {
            const choice = scriptSelect && choices !== null ? selectedChoice() : null;
            if (!choice) {
                return null;
            }

            const input = readInput();
            const machineValue = machineSelect ? machineSelect.value : 'OwnNodes';
            // Target is the number of the NodeJobTarget.
            const isSelection = machineValue === 'SelectedNodes' || machineValue === 'Rule';
            const target = machineValue === 'OwnNodes' ? 2 : isSelection ? 4 : 1;
            const chosen = isSelection ? readSelection(machineValue) : {};
            return {
                choice: choice,
                definition: choice.definition || null,
                json: input.json,
                errors: input.errors.concat(chosen.error ? [chosen.error] : []),
                target: target,
                nodeId: target === 1 ? machineValue : undefined,
                selection: chosen.selection
            };
        }

        // The members of NodeEstimateRequest and of the content of NodeRunSetupRequest, the same for both.
        function contentBody(content) {
            return content.definition
                ? { Workflow: content.definition.Name, Version: content.definition.Version, ParametersJson: content.json, Target: content.target, NodeId: content.nodeId, Selection: content.selection }
                : { PackageId: content.choice.value, ParametersJson: content.json, Target: content.target, NodeId: content.nodeId, Selection: content.selection };
        }

        function estimateKey() {
            // A form hidden for want of a machine asks for nothing.
            const content = formElement && formElement.hidden ? null : formContent();
            return !content || content.errors.length > 0 ? '' : JSON.stringify(contentBody(content));
        }

        function hideEstimate() {
            estimateElement.textContent = '';
            estimateElement.hidden = true;
        }

        // The server creates nothing for an estimate but counts it against an allowance of an hour, so
        // it is asked once the form has stood still, and only when what it would send changed.
        function scheduleEstimate() {
            if (!estimateElement) {
                return;
            }

            window.clearTimeout(estimateTimer);
            estimateTimer = window.setTimeout(readEstimate, 1000);
        }

        async function readEstimate() {
            const content = formContent();
            const key = estimateKey();
            if (!key) {
                estimateSignature = '';
                estimateSequence += 1;
                hideEstimate();
                return;
            }

            if (key === estimateSignature) {
                return;
            }

            estimateSignature = key;
            const sequence = ++estimateSequence;
            const result = await postNodeJson(`${baseUrl()}/user/nodes/estimates`, JSON.parse(key));
            if (sequence !== estimateSequence) {
                return;
            }

            hideEstimate();
            if (!result.ok || !result.data) {
                // A lost answer is asked for again with the next change or round.
                if (result.status === 0 || result.status >= 500) {
                    estimateSignature = '';
                }

                return;
            }

            // Only one named machine (1) leaves nothing to choose among.
            const warnings = content.target !== 1 ? nodeTargetWarnings(result.data) : [];
            const isRule = !!content.selection && !content.selection.NodeIds;
            const found = (result.data.Targets || []).map(function (target) { return target.Name || 'a machine'; });
            if (isRule && found.length === 0) {
                warnings.push('None of your machines that are on now meets this. Lower the values, or choose the machines yourself.');
            }

            for (const text of warnings) {
                estimateElement.appendChild(createNodeMessage('warning', text));
            }

            const foundLines = isRule && found.length > 0 ? [`Now these are: ${found.join(', ')}.`] : [];
            for (const text of foundLines.concat(nodeEstimateLines(result.data, !!content.choice.trial))) {
                // The warning above already says why no machine is counted.
                if (warnings.length > 0 && text === 'No machine is free for it now.') {
                    continue;
                }

                const paragraph = document.createElement('p');
                paragraph.textContent = text;
                estimateElement.appendChild(paragraph);
            }

            estimateElement.hidden = false;
        }

        function renderMachines() {
            if (!machineSelect) {
                return;
            }

            const own = ownOverviews();
            const choices = own.map(function (overview) {
                const machine = overview.Node || {};
                const verdict = fitOf(machine.Id);
                const mark = verdict ? nodeFitMarks[verdict.NodeFit] : null;
                const reasons = verdict ? (verdict.NodeFitItems || []).map(function (item) { return item.Message; }).filter(Boolean).join('; ') : '';

                // A machine that gets no job now (never seen, update or Windows too old, sandbox, off).
                const status = [2, 3, 4, 5, 7, 8].indexOf(overview.Status) !== -1 ? (nodeStatusTexts[overview.Status] || '').toLowerCase() : '';
                return {
                    id: machine.Id,
                    name: nodeDisplayName(machine),
                    mark: mark ? mark.mark : '',
                    meaning: mark ? mark.meaning : '',
                    reasons: reasons,
                    blocked: status || (verdict && verdict.NodeFit === 3 ? (reasons || 'below a minimum') : ''),
                    isDefault: !!overview.IsDefault
                };
            });

            const signature = JSON.stringify(choices);
            const wanted = preferredMachine || machineSelect.value || 'OwnNodes';

            // Rebuilt only on a change, so an open list is not reset by every round.
            if (signature !== machineSignature || machineSelect.options.length === 0) {
                machineSignature = signature;
                // What the machines can take now changed with them, so the estimate is asked for again.
                estimateSignature = '';
                machineSelect.textContent = '';

                const preferred = choices.find(function (choice) { return choice.isDefault; });
                machineSelect.appendChild(new Option(preferred ? `Any of my machines (${preferred.name} first)` : 'Any of my machines', 'OwnNodes'));

                if (choices.length > 0) {
                    const group = document.createElement('optgroup');
                    group.label = 'My machines';
                    for (const choice of choices) {
                        const option = new Option(`${choice.mark} ${choice.name}${choice.blocked ? ` \u2014 ${choice.blocked}` : ''}`.trim(), choice.id);
                        option.disabled = !!choice.blocked;
                        option.title = choice.reasons || choice.meaning;
                        group.appendChild(option);
                    }

                    machineSelect.appendChild(group);
                }

                // With one machine there is nothing to choose among, unless a setup was made when there were more.
                if (choices.length > 1 || wanted === 'SelectedNodes' || wanted === 'Rule') {
                    const group = document.createElement('optgroup');
                    group.label = 'Several machines';
                    group.append(new Option('Chosen machines\u2026', 'SelectedNodes'), new Option('The fastest machines\u2026', 'Rule'));
                    machineSelect.appendChild(group);
                }

                // A box the user is on keeps the focus through a new round.
                const focusedId = machinesElement.contains(document.activeElement) ? document.activeElement.value : '';
                machinesElement.textContent = '';
                for (const choice of choices) {
                    const label = createNodeElement('label', 'digi-ai-check');
                    const box = document.createElement('input');
                    box.type = 'checkbox';
                    box.value = choice.id;
                    box.checked = chosenMachines.has(choice.id);
                    // One that was ticked before can still be taken out.
                    box.disabled = !!choice.blocked && !box.checked;
                    box.addEventListener('change', function () {
                        if (box.checked) {
                            chosenMachines.add(choice.id);
                        } else {
                            chosenMachines.delete(choice.id);
                        }

                        preferredMachine = '';
                        updateRun();
                    });
                    label.title = choice.reasons || choice.meaning;
                    label.append(box, ` ${choice.mark} ${choice.name}${choice.blocked ? ` \u2014 ${choice.blocked}` : ''}`.replace(/\s+/g, ' '));
                    machinesElement.appendChild(label);
                    if (choice.id === focusedId) {
                        box.focus({ preventScroll: true });
                    }
                }

                if (fitList) {
                    fitList.textContent = '';
                    for (const choice of choices.filter(function (item) { return item.mark; })) {
                        const line = document.createElement('li');
                        line.textContent = `${choice.mark} ${choice.name}${choice.reasons ? ` \u2014 ${choice.reasons}` : ''}`;
                        line.title = choice.meaning;
                        fitList.appendChild(line);
                    }
                }
            }

            const option = Array.from(machineSelect.options).find(function (item) { return item.value === wanted && !item.disabled; });
            machineSelect.value = option ? wanted : 'OwnNodes';
            if (option && wanted === preferredMachine && fits !== null) {
                preferredMachine = '';
            }

            updateRun();
        }

        async function loadFits() {
            const packageId = scriptSelect.value;
            if (!packageId) {
                return;
            }

            // The marks and their reasons are the server's verdicts (NodeFit), never computed here.
            const result = await fetchNodeJson(`${baseUrl()}/user/nodes/packages/fit?packageId=${encodeURIComponent(packageId)}`);
            if (scriptSelect.value !== packageId) {
                return;
            }

            fits = result.ok && result.data ? (result.data.NodeMachineFits || []) : null;
            machineSignature = '';
            renderMachines();
        }

        function showScript() {
            const manifest = ((selectedPackage() || {}).Manifest) || {};
            const definition = (selectedChoice() || {}).definition || null;
            const fields = nodeParameterFields(definition ? definition.ParametersJson : manifest.ParametersJson);
            controls = fields === null ? null : fields.map(createNodeParameterControl);

            if (requiredNoteElement) {
                requiredNoteElement.hidden = !(fields || []).some(function (field) { return field.required && field.kind !== 'boolean'; });
            }

            if (parametersElement) {
                parametersElement.textContent = '';
                for (const control of controls || []) {
                    parametersElement.appendChild(control.element);
                }
            }

            if (jsonElement) {
                jsonElement.hidden = controls !== null;
            }

            openedSetup = null;
            showSetupNotice(null);
            if (estimateElement) {
                estimateSequence += 1;
                estimateSignature = '';
                hideEstimate();
            }

            if (descriptionElement) {
                descriptionElement.textContent = (definition ? definition.Description : manifest.Description) || '';
                descriptionElement.hidden = !descriptionElement.textContent;
            }

            if (requirementsElement) {
                requirementsElement.textContent = definition ? nodeWorkflowStepsText(definition) : nodeRequirementsText(manifest.Requirements);
                requirementsElement.hidden = !requirementsElement.textContent;
            }

            // Ticked for each workflow anew: its work is meant to go on until nothing is left.
            if (repeatField && repeatBox) {
                repeatField.hidden = !(definition && definition.Repeatable);
                repeatBox.checked = !repeatField.hidden;
            }

            showMessage('');
            fits = null;
            machineSignature = '';
            renderMachines();
            // A workflow has no verdict of its own: its steps choose their machines one by one.
            if (!definition) {
                loadFits();
            }
        }

        async function loadChoices() {
            if (choicesLoading) {
                return;
            }

            choicesLoading = true;
            const [result, definitionResult] = await Promise.all([
                fetchNodeJson(`${baseUrl()}/user/nodes/packages`),
                fetchNodeJson(`${baseUrl()}/user/nodes/workflows/definitions`)
            ]);
            choicesLoading = false;
            // A service without workflows answers 404: the scripts are offered all the same.
            if (!result.ok || !result.data || (!definitionResult.ok && definitionResult.status !== 404)) {
                updateRun();
                return;
            }

            rememberNodePlans(result.data);
            rememberNodePlans(definitionResult.data);
            rememberNodeTitles(definitionResult.data, result.data);

            const trials = (definitionResult.data && definitionResult.data.TrialWorkflows) || [];
            trialElementCount = (definitionResult.data && definitionResult.data.TrialElementCount) || null;
            const workflows = ((definitionResult.data && definitionResult.data.NodeWorkflows) || []).map(function (definition) {
                const key = `${definition.Name}@${definition.Version}`;
                return { value: `workflow:${key}`, label: nodeWorkflowTitle(definition.Name, definition.Version), definition: definition, trial: trials.indexOf(key) !== -1 };
            });
            const scripts = (result.data.NodePackages || []).map(function (nodePackage) {
                const manifest = nodePackage.Manifest || {};
                return { value: nodePackage.Id || '', label: nodeTitle(manifest.DisplayName, manifest.Name || 'Script', manifest.Version), nodePackage: nodePackage };
            });
            choices = workflows.concat(scripts);

            scriptSelect.textContent = '';
            for (const group of [{ label: 'Workflows', items: workflows }, { label: 'Scripts', items: scripts }]) {
                if (group.items.length === 0) {
                    continue;
                }

                // Without a workflow the list stays a plain list of scripts.
                const parent = workflows.length === 0 ? scriptSelect : scriptSelect.appendChild(document.createElement('optgroup'));
                if (parent !== scriptSelect) {
                    parent.label = group.label;
                }

                for (const choice of group.items) {
                    parent.appendChild(new Option(choice.label, choice.value));
                }
            }

            showScript();
            showSetups();
            openLinkedRun();
            // Rows drawn before the names arrived are drawn again.
            if (runsSignature !== null) {
                poll.refresh();
            }
            // The list may have arrived before the definitions.
            if (listElement) {
                listElement.querySelectorAll('.digi-node-map-link').forEach(showMapLink);
            }
        }

        function announced(list) {
            const ids = function (value) { return (value || []).map(function (overview) { return (overview.Node || {}).Id; }).join(','); };
            const changed = overviews !== null && ids(overviews) !== ids(list);
            overviews = list;

            for (const overview of list) {
                const machine = overview.Node || {};
                machineNames[machine.Id] = nodeDisplayName(machine);
            }

            showSetups();

            // Nothing to run on: the form gives way to a pointer to the Machines section.
            if (formElement && noMachineElement) {
                formElement.hidden = list.length === 0;
                noMachineElement.hidden = list.length > 0;
            }

            if (changed && scriptSelect && selectedPackage()) {
                loadFits();
            }

            renderMachines();
            resolveFirstAnnouncement();
        }

        function readInput() {
            if (controls === null) {
                const raw = (inputArea && inputArea.value.trim()) || '{}';
                try {
                    const parsed = JSON.parse(raw);
                    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
                        ? { json: raw, errors: [] }
                        : { json: null, errors: ['The input must be a JSON object.'] };
                } catch (error) {
                    return { json: null, errors: ['The input is not valid JSON.'] };
                }
            }

            const input = {};
            const errors = [];
            for (const control of controls) {
                const answer = control.read();
                if (answer.error) {
                    errors.push(answer.error);
                } else if (answer.value !== undefined) {
                    input[control.name] = answer.value;
                }
            }

            return { json: JSON.stringify(input), errors: errors };
        }

        function runRefusalText(status) {
            return status === 400 ? 'The server refused the input. Check the values.'
                : status === 403 ? 'You may not run this script.'
                    : status === 404 ? 'This script or machine is no longer available. Reload the page.'
                        : status === 409 ? 'This version of the script is disabled. Reload the page to get the current one.'
                            : status === 413 ? 'The input is too large. Choose fewer values.'
                                : status === 429 ? 'Too many jobs are waiting, running or were created in the last hour. Try again later.'
                                    : 'No answer from the server. Press Run again: the same job is not created twice.';
        }

        document.addEventListener('digi:nodes', function (event) { announced(event.detail || []); });

        if (scriptSelect) {
            // Without the Machines section on the page, the form reads the list itself.
            if (!nodeListAnnounced) {
                fetchNodeJson(`${baseUrl()}/user/nodes`).then(function (result) {
                    if (result.ok && result.data) {
                        announced(result.data.NodeOverviews || []);
                    }
                });
            }

            scriptSelect.addEventListener('change', showScript);

            // "Can run" of a machine opens the form with the script and that machine chosen (10 §2.1.1).
            document.addEventListener('digi:node-run', function (event) {
                const detail = event.detail || {};
                if (!(choices || []).some(function (choice) { return choice.value === detail.packageId; })) {
                    return;
                }

                preferredMachine = detail.nodeId || '';
                if (scriptSelect.value !== detail.packageId) {
                    scriptSelect.value = detail.packageId;
                    showScript();
                } else {
                    renderMachines();
                }

                revealNodeTab(scriptSelect);
                scriptSelect.scrollIntoView({ block: 'center' });
                scriptSelect.focus({ preventScroll: true });
            });
        }

        // A message is about what was sent or refused; it goes as soon as the form is changed.
        if (formElement) {
            const changed = function () {
                showMessage('');
                if (estimateElement && estimateKey() !== estimateSignature) {
                    estimateSequence += 1;
                    estimateSignature = '';
                    hideEstimate();
                }

                scheduleEstimate();
            };

            formElement.addEventListener('input', function (event) {
                // The name of a setup and the search of a county are not values of the run.
                if (event.target.type !== 'search' && !event.target.closest('.digi-node-setup-save')) {
                    changed();
                }
            });
            formElement.addEventListener('change', function (event) {
                if (event.target !== scriptSelect && event.target.type !== 'file' && !event.target.closest('.digi-node-setup-save')) {
                    changed();
                }
            });
        }

        if (machineSelect) {
            machineSelect.addEventListener('change', function () {
                preferredMachine = '';
                updateRun();
            });
        }

        // The run that has no definite answer yet: clicking again with the same choice repeats its
        // requestId, so the server answers with the job it may already have created.
        let pendingRun = null;

        if (runButton) {
            updateRun();
            runButton.addEventListener('click', function () { startRun(false); });
        }

        if (trialButton) {
            trialButton.addEventListener('click', function () { startRun(true); });
        }

        if (saveElement) {
            saveElement.appendChild(createNodeSetupSaver(context, function () {
                const content = formContent();
                if (!content) {
                    return null;
                }

                if (content.errors.length > 0) {
                    showMessage(content.errors, true);
                    return null;
                }

                return contentBody(content);
            }));
        }

        // Sends what the form holds: the whole run, or a trial of a few tiles (25 §3.3).
        async function startRun(trial) {
            const content = formContent();
            if (!content || sending) {
                return;
            }

            if (content.errors.length > 0) {
                showMessage(content.errors, true);
                return;
            }

            // The wire names of the upstream's NodeJobCreateRequest (PackageId, InputJson) and
            // NodeWorkflowCreateRequest (Name, Version, ParametersJson, Trial, Repeat), both with Target,
            // NodeId, Selection, RequestId, SetupId and SetupConfirmed; the inputs travel as JSON text.
            const definition = content.definition;
            const body = definition
                ? { Name: definition.Name, Version: definition.Version, Target: content.target, ParametersJson: content.json }
                : { PackageId: content.choice.value, Target: content.target, InputJson: content.json };

            if (content.target === 1) {
                body.NodeId = content.nodeId;
            } else if (content.target === 4) {
                body.Selection = content.selection;
            }

            // A trial is never repeated.
            if (!trial && repeatField && repeatBox && !repeatField.hidden && repeatBox.checked) {
                body.Repeat = true;
            }

            if (trial) {
                body.Trial = true;
            } else if (openedSetup && openedSetup.value === content.choice.value) {
                // The user saw what differs of the setup: the run counts as its next one.
                body.SetupId = openedSetup.id;
                body.SetupConfirmed = true;
            }

            const run = JSON.stringify(body);
            if (!pendingRun || pendingRun.run !== run) {
                pendingRun = { run: run, requestId: newNodeRequestId() };
            }

            body.RequestId = pendingRun.requestId;

            sending = true;
            showMessage('');
            updateRun();
            const result = await postNodeJson(`${baseUrl()}/user/nodes/${definition ? 'workflows' : 'jobs'}`, body);
            sending = false;
            updateRun();

            // A lost answer and a server failure say nothing about the job; anything else does.
            if (result.ok || (result.status >= 400 && result.status < 500)) {
                pendingRun = null;
            }

            if (result.ok) {
                markRunSaved.forEach(function (markSaved) { markSaved(); });
                if (body.SetupId) {
                    openedSetup = null;
                    showSetupNotice(null);
                }

                await focusRun(definition ? 'workflow' : 'job', result.data && result.data.Id);
                if (body.SetupId) {
                    await loadSetups();
                }

                await refreshPlans();
            } else if (result.status !== 401) {
                const planText = nodeRefusedPlanText(result);
                showMessage(planText || (definition ? nodeWorkflowRefusalText(result.status) : runRefusalText(result.status)), true);
                if (planText) {
                    await refreshPlans();
                }
            }
        }

        // After a run was started here: the Jobs tab, with the new run open, in view and focused.
        async function focusRun(kind, id) {
            if (!listElement) {
                return;
            }

            // A status that would leave the new run out is taken back.
            if (statusFilter && statusFilter.value !== 'active') {
                statusFilter.value = '';
            }

            revealNodeTab(listElement);
            await poll.refresh();
            const row = rows && id ? rows.get(`${kind}:${id}`) : null;
            if (!row) {
                return;
            }

            row.open();
            row.element.tabIndex = -1;
            row.element.addEventListener('blur', function () { row.element.removeAttribute('tabindex'); }, { once: true });
            row.element.focus({ preventScroll: true });
            row.element.scrollIntoView({ block: 'center' });
        }

        // The dialog Load opens, around the list of saved setups; null while it is closed.
        let setupsSheet = null;

        // What went wrong stands in the dialog: a banner of the page would stay behind it.
        function showSetupsMessage(text) {
            if (!setupsMessageElement) {
                return;
            }

            setupsMessageElement.textContent = '';
            setupsMessageElement.hidden = !text;
            if (text) {
                setupsMessageElement.appendChild(createNodeMessage('error', text));
            }
        }

        function openSetups() {
            if (!setupsPanel || setupsSheet) {
                return;
            }

            const home = setupsPanel.parentElement;
            showSetupsMessage('');
            setupsSheet = openNodeDialog(section, 'Load a saved setup', 'digi-node-setups-sheet', function () {
                setupsSheet = null;
                setupsPanel.hidden = true;
                home.appendChild(setupsPanel);
            });
            setupsSheet.state.textContent = 'Play starts a setup at once. Open fills the form.';
            setupsPanel.hidden = false;
            setupsSheet.body.appendChild(setupsPanel);
            // The ages and the last results of the list are those of now.
            loadSetups();
        }

        function closeSetups() {
            if (setupsSheet) {
                setupsSheet.close();
            }
        }

        if (loadButton) {
            loadButton.addEventListener('click', openSetups);
        }

        // The saved setups (25 §6).
        const setupRows = setupsElement ? createNodeRows(setupsElement, createSetupRow) : null;

        async function loadSetups() {
            if (!setupRows) {
                return;
            }

            const result = await fetchNodeJson(`${baseUrl()}/user/nodes/setups`);
            if (!result.ok || !result.data) {
                // A service without setups has nothing to load.
                if (result.status === 404 && loadButton) {
                    closeSetups();
                    loadButton.hidden = true;
                }

                return;
            }

            setups = result.data.NodeRunSetups || [];
            showSetups();
        }

        function showSetups() {
            if (!setupRows) {
                return;
            }

            setupRows.show(setups, function (item) { return item.NodeRunSetup.Id; });
            if (setupsEmptyElement) {
                setupsEmptyElement.hidden = setups.length > 0;
            }
        }

        function showSetupNotice(item, unused) {
            if (!item) {
                showFormNotice('', []);
                return;
            }

            const lines = (item.Differences || []).map(function (difference) { return difference.Message; }).concat(unusedLines(unused));
            const text = `Opened from the saved setup \u201c${item.NodeRunSetup.Name}\u201d. Check it, then run.`;
            showFormNotice(lines.length > 1 ? `Check this setup before you run. ${text}` : text, lines);
        }

        function unusedLines(unused) {
            return (unused || []).length > 0 ? [`No longer used: ${unused.join(', ')}.`] : [];
        }

        // What the form was filled from, above it, with what needs a look in one panel; nothing without a heading.
        function showFormNotice(text_Heading, lines, isError) {
            if (!setupNotice) {
                return;
            }

            setupNotice.textContent = '';
            setupNotice.hidden = !text_Heading || lines.length === 0;
            if (!text_Heading) {
                return;
            }

            // Without a list there is nothing to keep by the form.
            if (lines.length === 0) {
                showNodeBanner(isError ? 'error' : 'info', text_Heading);
                return;
            }

            const level = isError ? 'error' : 'warning';
            const panel = createNodeElement('div', `digi-message digi-message-${level}`);
            setupNotice.appendChild(panel);

            // A single note says what is the matter, so it leads; several follow the heading as a list.
            if (lines.length === 1 && !isError) {
                const note = document.createElement('strong');
                note.textContent = lines[0];
                panel.append(note, ` ${text_Heading}`);
                return;
            }

            panel.append(...createNodeMessage(level, text_Heading).childNodes);
            const list = document.createElement('ul');
            for (const text of lines) {
                const line = document.createElement('li');
                line.textContent = text;
                list.appendChild(line);
            }

            panel.appendChild(list);
        }

        // Fills the run form with a setup: the newest version, its values, its machine, and marks on
        // what needs a look. False when what it runs is no longer offered.
        function openSetup(item) {
            const setup = item.NodeRunSetup;
            const value = setup.WorkflowName ? `workflow:${setup.WorkflowName}@${item.Version}` : item.PackageId;
            if (!(choices || []).some(function (choice) { return choice.value === value; })) {
                return false;
            }

            preferredMachine = setup.Target === 1 ? setup.NodeId : setup.Target === 4 ? setSelection(setup.Selection) : 'OwnNodes';
            // NewVersion is the server's NodeRunSetupChange 1.
            const unused = fillRunForm(value, setup.ParametersJson, (item.Differences || []).some(function (difference) { return difference.Change === 1; }));

            openedSetup = { id: setup.Id, value: value };
            showSetupNotice(item, unused);
            // Before the form takes the focus: a closing dialog gives it back to Load.
            closeSetups();
            revealRunForm();
            return true;
        }

        function openLinkedRun() {
            if (linkedRun === null || choices === null || !scriptSelect) {
                return;
            }

            const run = linkedRun;
            linkedRun = null;
            const exact = choices.find(function (choice) { return choice.value === `workflow:${run.name}@${run.version}`; });
            const choice = exact || choices.find(function (item) { return !!item.definition && item.definition.Name === run.name; });
            if (!choice) {
                showMessage('This workflow can no longer be run.');
                return;
            }

            preferredMachine = run.nodeId || 'OwnNodes';
            const unused = fillRunForm(choice.value, run.parametersJson, !exact);
            showFormNotice('Filled from the results map. Check it, then run.',
                (exact ? [] : [`Version ${run.version} is no longer offered.`]).concat(unusedLines(unused)));
            revealRunForm();
        }

        function revealRunForm() {
            updateRun();
            formElement.scrollIntoView({ block: 'start' });
            scriptSelect.focus({ preventScroll: true });
        }

        // Chooses a script or workflow and fills its form with saved values, marking what needs a look. The names of
        // the values it no longer asks for.
        function fillRunForm(value, parametersJson, isNewVersion) {
            scriptSelect.value = value;
            showScript();

            let values = {};
            try {
                values = JSON.parse(parametersJson || '{}') || {};
            } catch (error) {
                values = {};
            }

            let unused = [];
            if (controls === null) {
                if (inputArea) {
                    inputArea.value = parametersJson || '{}';
                }
            } else {
                const names = new Set(controls.map(function (control) { return control.name; }));
                unused = Object.keys(values).filter(function (name) { return !names.has(name); });
                for (const control of controls) {
                    if (Object.prototype.hasOwnProperty.call(values, control.name)) {
                        if (!control.set(values[control.name])) {
                            control.mark(`The saved value ${JSON.stringify(values[control.name])} cannot be chosen here: check it.`);
                        } else if (control.read().error) {
                            control.mark(control.read().error);
                        }
                    } else if (control.read().error) {
                        control.mark('Needs an answer.');
                    } else if (isNewVersion && control.read().value !== undefined) {
                        control.mark('Not in the setup: check the value.');
                    }
                }
            }

            return unused;
        }

        // What a settings file says it is; a later shape of the file gets a higher version.
        const settingsFormat = 'digi-node-run-settings';
        const settingsFormatVersion = 1;

        // The name and version a choice of the form is known by outside this account.
        function choiceIdentity(choice) {
            const source = choice.definition || (choice.nodePackage || {}).Manifest || {};
            return { kind: choice.definition ? 'workflow' : 'script', name: source.Name || '', version: source.Version || '' };
        }

        // Saves the values of the form as a file. A form with a mistake is not exported: the file would
        // silently lack the value.
        function exportSettings() {
            const content = formContent();
            if (!content) {
                showMessage('There is nothing to export yet.', true);
                return;
            }

            if (content.errors.length > 0) {
                showMessage(['The settings were not exported:'].concat(content.errors), true);
                showNodeBanner('error', 'The settings were not exported. The reasons are by the Run button.');
                return;
            }

            const identity = choiceIdentity(content.choice);
            const settings = {
                format: settingsFormat,
                formatVersion: settingsFormatVersion,
                kind: identity.kind,
                name: identity.name,
                version: identity.version,
                // A machine's id, a word, or the NodeSelection of several.
                target: content.target === 1 ? content.nodeId : content.target === 4 ? content.selection : 'OwnNodes',
                parameters: JSON.parse(content.json)
            };

            const link = document.createElement('a');
            link.href = URL.createObjectURL(new Blob([JSON.stringify(settings, null, 2)], { type: 'application/json' }));
            link.download = `${identity.name}-${identity.version}-settings.json`.replace(/[^A-Za-z0-9._-]+/g, '_');
            link.click();
            window.setTimeout(function () { URL.revokeObjectURL(link.href); }, 1000);
        }

        function importFailed(fileName, reason) {
            showFormNotice(`\u201c${fileName}\u201d was not imported. ${reason} The form is unchanged.`, [], true);
        }

        // Fills the form from a file, and says every value that did not arrive as the file has it.
        async function importSettings(file) {
            showMessage('');
            if (choices === null) {
                importFailed(file.name, 'The scripts are not loaded yet.');
                return;
            }

            // A settings file is a few hundred bytes; this only keeps a wrong file out of the memory.
            if (file.size > 1024 * 1024) {
                importFailed(file.name, 'It is too large to be a settings file.');
                return;
            }

            let settings = null;
            try {
                settings = JSON.parse(await file.text());
            } catch (error) {
                importFailed(file.name, 'It cannot be read as JSON.');
                return;
            }

            const isObject = function (value) { return !!value && typeof value === 'object' && !Array.isArray(value); };
            if (!isObject(settings) || settings.format !== settingsFormat || !isObject(settings.parameters)) {
                importFailed(file.name, 'It is not a settings file of DiGi Node.');
                return;
            }

            if (settings.formatVersion !== settingsFormatVersion) {
                importFailed(file.name, 'It was made by another version of this page, which this one cannot read.');
                return;
            }

            const offered = choices.filter(function (choice) {
                const identity = choiceIdentity(choice);
                return identity.kind === settings.kind && identity.name === settings.name;
            });
            const exact = offered.find(function (choice) { return choiceIdentity(choice).version === settings.version; });
            const choice = exact || offered[0];
            if (!choice) {
                importFailed(file.name, `The ${settings.kind === 'script' ? 'script' : 'workflow'} \u201c${settings.name}\u201d is not offered to your account.`);
                return;
            }

            const problems = [];
            if (!exact) {
                problems.push(`It was made with version ${settings.version}, which is not offered; version ${choiceIdentity(choice).version} is used.`);
            }

            const target = settings.target || 'OwnNodes';
            const isSelection = isObject(target) && (Array.isArray(target.NodeIds) || target.MachineCount > 0 || isObject(target.Requirement));
            const goneCount = isSelection && Array.isArray(target.NodeIds)
                ? target.NodeIds.filter(function (id) { return !ownOverviews().some(function (overview) { return (overview.Node || {}).Id === id; }); }).length
                : 0;
            const hasMachine = isSelection || target === 'OwnNodes' || ownOverviews().some(function (overview) { return (overview.Node || {}).Id === target; });
            preferredMachine = isSelection ? setSelection(target) : hasMachine ? target : 'OwnNodes';
            if (goneCount > 0) {
                problems.push(`${goneCount} of the ${target.NodeIds.length} chosen machines of the file ${goneCount === 1 ? 'is' : 'are'} not yours and ${goneCount === 1 ? 'was' : 'were'} left out.`);
            }

            if (!hasMachine) {
                problems.push('The machine of the file is not one of yours; \u201cAny of my machines\u201d is chosen.');
            }

            fillRunForm(choice.value, JSON.stringify(settings.parameters), false);

            // Each value is read back from its field, so one the field changed or dropped is found too.
            if (controls !== null) {
                const byName = new Map(controls.map(function (control) { return [control.name, control]; }));
                for (const [name, value] of Object.entries(settings.parameters)) {
                    const control = byName.get(name);
                    if (!control) {
                        problems.push(`\u201c${name}\u201d was left out: this ${settings.kind} has no such setting.`);
                        continue;
                    }

                    const answer = control.read();
                    const label = control.element.getAttribute('data-label');
                    if (answer.error) {
                        // The control's own message names its field.
                        problems.push(answer.error);
                    } else if (JSON.stringify(answer.value) !== JSON.stringify(value)) {
                        problems.push(`${label}: the value ${JSON.stringify(value)} of the file could not be set.`);
                    }
                }

                for (const control of controls) {
                    if (!Object.prototype.hasOwnProperty.call(settings.parameters, control.name) && control.read().error) {
                        problems.push(`${control.element.getAttribute('data-label')}: the file has no value for it.`);
                    }
                }
            }

            openedSetup = null;
            showFormNotice(problems.length === 0
                ? `Imported from \u201c${file.name}\u201d. Check it, then run.`
                : `Imported from \u201c${file.name}\u201d, but not everything could be loaded. Check these before you run:`,
                problems, problems.length > 0);
            updateRun();
        }

        if (exportButton) {
            exportButton.addEventListener('click', exportSettings);
        }

        if (importButton && importInput) {
            importButton.addEventListener('click', function () { importInput.click(); });
            importInput.addEventListener('change', async function () {
                const file = importInput.files[0];
                // Cleared, so choosing the same file again is a change too.
                importInput.value = '';
                if (file) {
                    await importSettings(file);
                }
            });
        }

        function createSetupRow() {
            let item = {};
            // The repeat of a start that has no definite answer yet keeps its requestId.
            let pendingSetupRun = null;

            const row = createNodeElement('div', 'digi-node-job');
            const head = createNodeElement('div', 'digi-node-job-head');
            const title = createNodeElement('span', 'digi-node-job-title digi-node-setup-title');
            const name = createNodeElement('span', 'digi-node-name');
            const state = createNodeElement('span', 'digi-node-job-state');
            title.append(name, state);
            const last = createNodeElement('p', 'digi-node-reason');
            // The panel and the list a run's Details show under Parameters.
            const parameters = createNodeElement('div', 'digi-node-job-details digi-node-setup-details');
            parameters.hidden = true;
            const parametersElement = createNodeElement('div', 'digi-node-job-facts');
            const parametersBlock = createNodeBlock('Parameters', parametersElement);
            parametersBlock.element.hidden = false;
            parameters.appendChild(parametersBlock.element);
            let parametersShown = null;
            const planNote = createNodeElement('p', 'digi-node-reason');
            planNote.hidden = true;

            function say(text) {
                if (setupsSheet) {
                    showSetupsMessage(text);
                } else {
                    showNodeBanner('error', text);
                }
            }

            function open() {
                if (choices === null) {
                    say('The scripts are not loaded yet.');
                } else if (!openSetup(item)) {
                    say('This script or workflow can no longer be run.');
                }
            }

            const runButton_Setup = createNodeIconButton('resume', 'Run this setup', async function () {
                // Without SetupConfirmed the request must be the setup as it is, and the server refuses
                // it with 409 when anything differs from the last run.
                const setup = item.NodeRunSetup;
                const body = setup.WorkflowName
                    ? { Name: setup.WorkflowName, Version: item.Version, ParametersJson: setup.ParametersJson }
                    : { PackageId: item.PackageId, InputJson: setup.ParametersJson };
                Object.assign(body, nodeTargetMembers(setup));
                body.SetupId = setup.Id;
                const run = JSON.stringify(body);
                if (!pendingSetupRun || pendingSetupRun.run !== run) {
                    pendingSetupRun = { run: run, requestId: newNodeRequestId() };
                }

                body.RequestId = pendingSetupRun.requestId;
                showSetupsMessage('');
                const result = await postNodeJson(`${baseUrl()}/user/nodes/${setup.WorkflowName ? 'workflows' : 'jobs'}`, body);
                if (result.ok || (result.status >= 400 && result.status < 500)) {
                    pendingSetupRun = null;
                }

                if (result.ok) {
                    closeSetups();
                    await focusRun(setup.WorkflowName ? 'workflow' : 'job', result.data && result.data.Id);
                    await loadSetups();
                    return;
                }

                if (result.status === 409) {
                    // Something differs since the list was read: the form says what.
                    await loadSetups();
                    if ((item.Differences || []).length > 0) {
                        open();
                        return;
                    }
                }

                if (result.status !== 401) {
                    say(nodeRefusedPlanText(result) || (setup.WorkflowName ? nodeWorkflowRefusalText(result.status) : runRefusalText(result.status)));
                }
            });

            const menu = createNodeRowMenu(function () { });
            menu.button.title = 'More actions';
            menu.button.setAttribute('aria-label', 'More actions');
            const openItem = menu.add('Open', async function () { open(); });
            menu.add('Delete', async function () {
                const setup = item.NodeRunSetup;
                if (!window.confirm(`Delete the saved setup "${setup.Name}"? Runs made from it stay.`)) {
                    return;
                }

                // The wire name of UserNodeSetupRemoveParameter.
                const result = await postNodeJson(`${baseUrl()}/user/nodes/setups/remove`, { Id: setup.Id });
                if (result.ok || result.status === 404) {
                    if (openedSetup && openedSetup.id === setup.Id) {
                        openedSetup = null;
                        showSetupNotice(null);
                    }

                    await loadSetups();
                } else if (result.status !== 401) {
                    say('The setup could not be deleted. Try again later.');
                }
            });

            const toggle = createNodeElement('button', 'digi-node-icon digi-node-toggle');
            toggle.type = 'button';
            toggle.appendChild(createNodeIcon('chevron'));
            toggle.setAttribute('aria-label', 'Parameters of the setup');
            toggle.title = 'Parameters';
            toggle.setAttribute('aria-expanded', 'false');
            toggle.addEventListener('click', function () {
                parameters.hidden = !parameters.hidden;
                toggle.setAttribute('aria-expanded', parameters.hidden ? 'false' : 'true');
            });

            const actions = createNodeElement('span', 'digi-node-row-actions');
            actions.append(menu.element, runButton_Setup, toggle);
            head.append(title, actions);
            row.append(head, last, planNote, parameters);

            // The amber "!" after the name says why the setup cannot be run. Rebuilt only on a change, so that a poll
            // does not close what is being read.
            let reasonShown = '';
            let reasonMark = null;

            function showSetupReason(reason) {
                const text = reason ? `${item.NodeRunSetup.Name}\n${reason}` : '';
                if (text === reasonShown) {
                    return;
                }

                reasonShown = text;
                if (reasonMark) {
                    reasonMark.remove();
                    reasonMark = null;
                }

                if (reason) {
                    reasonMark = createNodeHelp(item.NodeRunSetup.Name, reason);
                    reasonMark.classList.add('digi-node-help-warning');
                    const button = reasonMark.querySelector('button');
                    button.replaceChildren(createNodeIcon('error'));
                    button.setAttribute('aria-label', `Why ${item.NodeRunSetup.Name} cannot be run`);
                    title.insertBefore(reasonMark, state);
                }
            }

            function update(value) {
                item = value;
                const setup = item.NodeRunSetup;
                const differences = item.Differences || [];
                row.setAttribute('data-setup-id', setup.Id);
                name.textContent = setup.Name;
                const machine = nodeTargetText(setup, context.machineOf);
                const title = setup.WorkflowName
                    ? nodeWorkflowTitle(setup.WorkflowName, setup.Version)
                    : nodeTitle(nodeTitles.get(`package:${setup.PackageName}`), setup.PackageName, setup.Version);
                state.textContent = `${title} \u00b7 ${machine}`;

                if (item.LastRunAt) {
                    const lastDetails = item.LastWorkflowStatus === 3 ? workflowDetails.get(setup.LastWorkflowId) : null;
                    const activity = lastDetails && lastDetails.NodeWorkflow ? nodeWorkflowActivityText(lastDetails.NodeWorkflow, lastDetails) : '';
                    const result = activity || nodeWorkflowStatusTexts[item.LastWorkflowStatus] || nodeJobStatusTexts[item.LastJobStatus] || '';
                    const took = item.LastRunFinishedAt ? `took ${formatDuration(Date.parse(item.LastRunFinishedAt) - Date.parse(item.LastRunAt))}` : '';
                    last.textContent = [`Last run ${formatAge(item.LastRunAt)}`, result, took].filter(Boolean).join(' \u00b7 ');
                } else {
                    last.textContent = 'Not run yet.';
                }

                showSetupReason(differences.map(function (difference) { return difference.Message; }).join(' '));
                // A setup that differs from its last run is only opened, so the user sees what changed.
                const planReason = choicePlanText(setup.WorkflowName ? `workflow:${setup.WorkflowName}@${item.Version}` : item.PackageId);
                setNodePlanReason(runButton_Setup, planNote, planReason);
                const isChanged = differences.length > 0;
                runButton_Setup.dataset.blocked = isChanged ? 'true' : '';
                runButton_Setup.disabled = isChanged || !!planReason;
                runButton_Setup.title = planReason || (isChanged ? 'Open this setup first: it changed' : 'Run this setup');
                // Unavailable is the server's NodeRunSetupChange 6.
                openItem.hidden = differences.some(function (difference) { return difference.Change === 6; });
                showSetupParameters();
            }

            // Rebuilt only on a change, so county names do not flash back to identifiers. The titles come from the
            // schema, which may arrive after the setup itself.
            function showSetupParameters() {
                const setup = item.NodeRunSetup;
                const schemaJson = setup.WorkflowName
                    ? context.schemaOf(setup.WorkflowName, item.Version)
                    : scriptSchemaOf(item.PackageId, setup.PackageName);
                const signature = JSON.stringify([setup.ParametersJson, schemaJson]);
                if (signature === parametersShown) {
                    return;
                }

                parametersShown = signature;
                if (!showNodeParameters(parametersElement, setup.ParametersJson, schemaJson) || !parametersElement.hasChildNodes()) {
                    parametersElement.textContent = 'No parameters.';
                }
            }

            // The schema of a script as the run form offers it: the version the setup runs, or another of the same name.
            function scriptSchemaOf(packageId, packageName) {
                const packages = (choices || []).filter(function (choice) { return !!choice.nodePackage; });
                const choice = packages.find(function (choice) { return choice.value === packageId; })
                    || packages.find(function (choice) { return (choice.nodePackage.Manifest || {}).Name === packageName; });
                return choice ? (choice.nodePackage.Manifest || {}).ParametersJson || null : null;
            }

            return { element: row, update: update };
        }

        poll.start();
    }

    // The channels a category always uses, whatever was chosen (17 §6, the server's NodeNotificationChannels):
    // Security every one, Decisions the bell and the tray, the operator's alarms the bell.
    const nodeFixedChannels = { 1: [1, 2, 3], 2: [1, 2], 8: [1] };
    const nodeChannelTexts = { 1: 'Bell', 2: 'Tray', 3: 'E-mail' };

    /**
     * Wires the "Notification settings" dialog of the Activity section: where each category of event
     * also goes, and how long a job may wait before "cannot start" is reported (24 §3). The
     * preferences are read when the dialog opens and written as a whole; the minutes are one setting
     * of user/nodes/settings, read with them, written only when they changed and reset to the default
     * with their own button. The server owns the range and refuses a value outside it.
     *
     * Expected hooks inside the section: [data-role="notifications-open"] (button),
     * [data-role="notifications-dialog"] (dialog) holding [data-role="notifications"],
     * [data-role="notifications-message"], [data-role="notifications-save"],
     * [data-role="notifications-reset"] (optional) and [data-role="notifications-close"] (buttons).
     *
     * @param {HTMLElement} section - The Activity section.
     */
    function setupNodeNotifications(section) {
        const openButton = section.querySelector('[data-role="notifications-open"]');
        const dialog = section.querySelector('[data-role="notifications-dialog"]');
        const element = section.querySelector('[data-role="notifications"]');
        const messageElement = section.querySelector('[data-role="notifications-message"]');
        const saveButton = section.querySelector('[data-role="notifications-save"]');
        const resetButton = section.querySelector('[data-role="notifications-reset"]');
        const closeButton = section.querySelector('[data-role="notifications-close"]');
        if (!openButton || !dialog || !element || !saveButton) {
            return;
        }

        const settingKey = 'notify.cannotStartMinutes';

        // The preferences on screen; null while they could not be read, so nothing is written over them.
        let preferences = null;
        // The setting behind the minutes field; null while it could not be read or the upstream does not
        // answer the key, so its row is not offered either.
        let setting = null;

        function say(message, isError) {
            if (messageElement) {
                messageElement.textContent = message;
                messageElement.classList.toggle('text-danger', !!isError);
                messageElement.hidden = !message;
            }
        }

        // The reset button only makes sense while the minutes field is on screen.
        function setResetDisabled(disabled) {
            if (resetButton) {
                resetButton.disabled = disabled;
            }
        }

        // The range a user may pick from, as the server gave it (24 §6): down to the user minimum, up to
        // the maximum. Allowed is deliberately not the cap here - for a free choice it is the default,
        // which would close the field at the default.
        function settingRange() {
            if (!setting) {
                return null;
            }

            return {
                minimum: Number.isFinite(setting.UserMinimum) ? setting.UserMinimum : setting.Minimum,
                maximum: setting.Maximum
            };
        }

        // The minutes field (24 §3): its label, value and range all come from the setting the server
        // answered - the page owns no limit of its own.
        function settingRow() {
            const range = settingRange();
            if (!setting || !range) {
                return null;
            }

            const row = createNodeElement('div', 'digi-node-setting');
            row.setAttribute('data-setting', setting.Key);

            const label = createNodeElement('label', 'digi-node-setting-key');
            label.textContent = 'Say that a job cannot start after';

            const input = document.createElement('input');
            input.type = 'number';
            input.step = '1';
            input.min = String(range.minimum);
            input.max = String(range.maximum);
            input.value = Number.isFinite(setting.Value) ? String(setting.Value) : '';
            input.id = `setting-${setting.Key.replace('.', '-')}`;
            label.htmlFor = input.id;

            const span = createNodeElement('span', 'digi-node-setting-range');
            span.textContent = `minutes (${range.minimum}\u2013${range.maximum})`;

            row.append(label, input, span);
            return row;
        }

        // Re-reads the setting so the field shows what counts now (24 §6). A failed read is dropped:
        // the value already written stays on screen rather than being written back to the old one.
        async function reloadSetting() {
            const result = await fetchNodeJson(`${baseUrl()}/user/nodes/settings`);
            if (!result.ok || !result.data) {
                return;
            }

            const settings = result.data.NodeSettingResults || [];
            setting = settings.find(function (item) { return item.Key === settingKey; }) || null;
        }

        function show() {
            element.textContent = '';
            for (const preference of preferences || []) {
                const line = createNodeElement('fieldset', 'digi-node-notification');
                line.setAttribute('data-category', String(preference.Category));
                const legend = document.createElement('legend');
                legend.textContent = nodeCategoryTexts[preference.Category] || 'Unknown';
                line.appendChild(legend);

                for (const channel of [1, 2, 3]) {
                    const fixed = (nodeFixedChannels[preference.Category] || []).indexOf(channel) !== -1;
                    const checkbox = document.createElement('input');
                    checkbox.type = 'checkbox';
                    checkbox.value = String(channel);
                    checkbox.checked = fixed || (preference.Channels || []).indexOf(channel) !== -1;
                    // E-mail is not sent yet (D40); the stored choice is kept and written back unchanged.
                    checkbox.disabled = fixed || channel === 3;
                    if (fixed) {
                        checkbox.title = 'Always on';
                    }

                    const label = createNodeElement('label', 'digi-node-check');
                    label.append(checkbox, document.createTextNode(nodeChannelTexts[channel]));
                    line.appendChild(label);
                }

                element.appendChild(line);
            }

            const row = settingRow();
            if (row) {
                element.appendChild(row);
            }
        }

        openButton.addEventListener('click', async function () {
            preferences = null;
            setting = null;
            saveButton.disabled = true;
            setResetDisabled(true);
            element.textContent = 'Loading\u2026';
            say('');
            dialog.showModal();

            // The categories and the minutes value live on two routes; both must answer, or nothing is
            // offered - a half-read dialog would write over what it could not see.
            const [notificationsResult, settingsResult] = await Promise.all([
                fetchNodeJson(`${baseUrl()}/user/nodes/notifications`),
                fetchNodeJson(`${baseUrl()}/user/nodes/settings`)
            ]);
            if (!notificationsResult.ok || !notificationsResult.data || !settingsResult.ok || !settingsResult.data) {
                element.textContent = '';
                say('The notification settings could not be loaded. Close and try again.', true);
                return;
            }

            preferences = notificationsResult.data.NodeNotificationPreferences || [];
            const settings = settingsResult.data.NodeSettingResults || [];
            setting = settings.find(function (item) { return item.Key === settingKey; }) || null;

            saveButton.disabled = false;
            setResetDisabled(!setting);
            show();
        });

        saveButton.addEventListener('click', async function () {
            if (!preferences) {
                return;
            }

            // The minutes field is refused here with the range the server gave, before anything is written.
            const range = settingRange();
            const minutes = setting ? element.querySelector(`[data-setting="${settingKey}"] input`) : null;
            if (minutes && range) {
                const value = Number(minutes.value);
                if (minutes.value === '' || !Number.isInteger(value) || value < range.minimum || value > range.maximum) {
                    say(`Say that a job cannot start after: choose ${range.minimum} to ${range.maximum} minutes.`, true);
                    return;
                }
            }

            const body = {
                NodeNotificationPreferences: preferences.map(function (preference) {
                    const line = element.querySelector(`[data-category="${preference.Category}"]`);
                    const channels = line ? Array.from(line.querySelectorAll('input:checked')).map(function (checkbox) { return Number(checkbox.value); }) : [];
                    return { Category: preference.Category, Channels: channels };
                })
            };

            saveButton.disabled = true;
            setResetDisabled(true);
            say('');
            const result = await postNodeJson(`${baseUrl()}/user/nodes/notifications`, body);
            if (!result.ok) {
                saveButton.disabled = false;
                setResetDisabled(!setting);
                say('Saving failed. Try again.', true);
                return;
            }

            // The server answers what counts now.
            if (result.data && result.data.NodeNotificationPreferences) {
                preferences = result.data.NodeNotificationPreferences;
            }

            // The one setting, only when it changed: the upstream takes one key at a time and the first
            // refusal stops the round (24 §6). What it accepted stands, so the field keeps that value
            // even when the re-read below does not answer.
            if (setting && minutes && Number(minutes.value) !== setting.Value) {
                const written = Number(minutes.value);
                const settingResult = await postNodeJson(`${baseUrl()}/user/nodes/settings`, { Key: setting.Key, Value: written });
                if (!settingResult.ok) {
                    saveButton.disabled = false;
                    setResetDisabled(!setting);
                    say(refusalText(settingResult.status), true);
                    return;
                }

                setting.Value = written;
                await reloadSetting();
            }

            saveButton.disabled = false;
            setResetDisabled(!setting);
            show();
            say('Saved.');
        });

        // No value returns the setting to its default; the upstream deletes the row (24 §6).
        if (resetButton) {
            resetButton.addEventListener('click', async function () {
                if (!setting) {
                    return;
                }

                resetButton.disabled = true;
                saveButton.disabled = true;
                say('');

                const result = await postNodeJson(`${baseUrl()}/user/nodes/settings`, { Key: setting.Key, Value: null });
                if (!result.ok) {
                    resetButton.disabled = false;
                    saveButton.disabled = false;
                    say(refusalText(result.status), true);
                    return;
                }

                setting.Value = setting.DefaultValue;
                await reloadSetting();

                resetButton.disabled = !setting;
                saveButton.disabled = false;
                show();
                say('Reset to the default.');
            });
        }

        if (closeButton) {
            closeButton.addEventListener('click', function () { dialog.close(); });
        }
    }

    /**
     * Wires the Activity section of the Nodes tab: every event the server still keeps (90 days by
     * default), newest first, filterable by machine, job and category - the filtering is the
     * server's - and by period (today, 24 hours by default, one week, all), which the page cuts
     * itself; each with who did it and what can be done about it. The newest page is polled;
     * "Show older" adds the page before it. Also the notification settings dialog.
     *
     * Expected hooks inside sectionId: [data-role="list"], [data-role="empty"], [data-role="status"],
     * [data-role="filter-node"] (select), [data-role="filter-job"] (input), [data-role="filter-category"]
     * (select), [data-role="filter-period"] (select), [data-role="period-note"], [data-role="older"]
     * (button), [data-role="message"] (the outcome of an action) and the hooks of
     * setupNodeNotifications.
     *
     * @param {string} sectionId - The id of the element holding the activity section.
     */
    function setupNodeActivity(sectionId) {
        const section = document.getElementById(sectionId);
        if (!section) {
            return;
        }

        const listElement = section.querySelector('[data-role="list"]');
        const emptyElement = section.querySelector('[data-role="empty"]');
        const nodeFilter = section.querySelector('[data-role="filter-node"]');
        const jobFilter = section.querySelector('[data-role="filter-job"]');
        const categoryFilter = section.querySelector('[data-role="filter-category"]');
        const readFilter = section.querySelector('[data-role="filter-read"]');
        const periodFilter = section.querySelector('[data-role="filter-period"]');
        const periodNote = section.querySelector('[data-role="period-note"]');
        const readAllButton = section.querySelector('[data-role="read-all"]');
        const olderButton = section.querySelector('[data-role="older"]');
        createNodeBannerHost();

        if (categoryFilter && categoryFilter.options.length === 0) {
            categoryFilter.appendChild(new Option('Every category', ''));
            for (const key of Object.keys(nodeCategoryTexts)) {
                categoryFilter.appendChild(new Option(nodeCategoryTexts[key], nodeCategoryNames[key]));
            }
        }

        const rows = listElement ? createNodeRows(listElement, createEventRow) : null;
        const poll = createNodePoll(section, 30 * 1000, load);
        keepNodePeriod(periodFilter, 'digi-node-activity-period');

        // The events on screen by id, read under the filters of shownFilters; olderCursor asks for the
        // page before the oldest of them.
        let shown = new Map();
        let shownFilters = null;
        let olderCursor = null;
        let olderRead = false;

        // The signed-in user's machines by id; null while they are not known.
        let machines = null;
        let disputedMachines = new Set();

        function say(message, isError) {
            showNodeBanner(isError ? 'error' : 'success', message);
        }

        function filters() {
            const parameters = ['take=50'];
            if (nodeFilter && nodeFilter.value) {
                parameters.push(`nodeId=${encodeURIComponent(nodeFilter.value)}`);
            }

            if (jobFilter && jobFilter.value.trim()) {
                parameters.push(`jobId=${encodeURIComponent(jobFilter.value.trim())}`);
            }

            if (categoryFilter && categoryFilter.value) {
                parameters.push(`category=${encodeURIComponent(categoryFilter.value)}`);
            }

            if (readFilter && readFilter.value) {
                parameters.push(`isRead=${readFilter.value}`);
            }

            return parameters.join('&');
        }

        function render() {
            if (shownFilters === null) {
                return;
            }

            // The server filters by read state; an event marked since its page was read is dropped here.
            const isRead = readFilter && readFilter.value ? readFilter.value === 'true' : null;
            const start = nodePeriodStart(periodFilter);
            const isBefore = function (event) { return start !== null && (Date.parse(event.CreatedAt) || 0) < start; };
            const events = Array.from(shown.values()).filter(function (event) {
                return (isRead === null || !!event.ReadAt === isRead) && !isBefore(event);
            }).sort(function (first, second) {
                return (Date.parse(second.CreatedAt) || 0) - (Date.parse(first.CreatedAt) || 0);
            });

            if (rows) {
                rows.show(events, function (event) { return event.Id || ''; });
            }

            // The pages run from the newest event to the oldest, so once one is before the period no older
            // page can add to the list.
            const isCut = Array.from(shown.values()).some(isBefore);

            if (emptyElement) {
                const nothing = isRead === null ? 'Nothing' : isRead ? 'No read messages' : 'Nothing unread';
                const span = start === null ? '' : { today: ' today', day: ' in the last 24 hours', week: ' in the last week' }[periodFilter.value];
                emptyElement.hidden = events.length > 0;
                emptyElement.textContent = start === null && isRead === null ? 'Nothing has happened yet.' : `${nothing}${span}.`;
            }

            // The unread count of the bell takes no notice of the period, so the list says that it holds more.
            if (periodNote) {
                periodNote.hidden = !isCut;
            }

            if (olderButton) {
                olderButton.hidden = !olderCursor || isCut;
            }
        }

        async function load() {
            const parameters = filters();
            const result = await fetchNodeJson(`${baseUrl()}/user/nodes/events?${parameters}`);
            if (!result.ok) {
                return null;
            }

            // The filters changed while this page was read: the round that follows reads under the new ones.
            if (parameters !== filters()) {
                return 30 * 1000;
            }

            const page = (result.data && result.data.NodeEvents) || [];

            // With older pages on screen the newest one is added to them, unless so much is new that
            // there would be a gap between the two.
            const gap = page.length >= 50 && !page.some(function (event) { return shown.has(event.Id); });
            if (parameters !== shownFilters || !olderRead || gap) {
                shown = new Map();
                olderCursor = (result.data && result.data.OlderCursor) || null;
                olderRead = false;
                shownFilters = parameters;
            }

            for (const event of page) {
                shown.set(event.Id, event);
            }

            render();
            return 30 * 1000;
        }

        if (olderButton) {
            olderButton.addEventListener('click', async function () {
                const parameters = shownFilters;
                const cursor = olderCursor;
                if (!cursor) {
                    return;
                }

                olderButton.disabled = true;
                say('');
                const result = await fetchNodeJson(`${baseUrl()}/user/nodes/events?${parameters}&before=${encodeURIComponent(cursor)}`);
                olderButton.disabled = false;
                if (parameters !== shownFilters || cursor !== olderCursor) {
                    return;
                }

                if (!result.ok || !result.data) {
                    say('Older events could not be read. Try again.', true);
                    return;
                }

                for (const event of result.data.NodeEvents || []) {
                    shown.set(event.Id, event);
                }

                olderCursor = result.data.OlderCursor || null;
                olderRead = true;
                render();
            });
        }

        function filterChanged() {
            say('');
            poll.refresh();
        }

        function showMachines(overviews) {
            const found = new Map((overviews || []).map(function (overview) {
                const machine = overview.Node || {};
                return [machine.Id, machine.DisplayName || machine.MachineName || 'Machine'];
            }));
            const changed = JSON.stringify(Array.from(found)) !== JSON.stringify(Array.from(machines || []));
            machines = found;
            disputedMachines = new Set((overviews || []).map(function (overview) { return overview.Node || {}; })
                .filter(function (machine) { return machine.DisputedAt; })
                .map(function (machine) { return machine.Id; }));

            if (nodeFilter && changed) {
                const selected = nodeFilter.value;
                nodeFilter.textContent = '';
                nodeFilter.appendChild(new Option('Every machine', ''));
                for (const [id, name] of found) {
                    nodeFilter.appendChild(new Option(name, id));
                }

                nodeFilter.value = found.has(selected) ? selected : '';
                if (nodeFilter.value !== selected) {
                    filterChanged();
                }
            }

            // Which events still name a machine of the account is now known.
            render();
        }

        if (nodeFilter) {
            nodeFilter.appendChild(new Option('Every machine', ''));
            nodeFilter.addEventListener('change', filterChanged);
        }

        document.addEventListener('digi:nodes', function (event) { showMachines(event.detail); });

        // Without the Machines section on the page, the section reads the list itself.
        if (!nodeListAnnounced) {
            fetchNodeJson(`${baseUrl()}/user/nodes`).then(function (result) {
                if (result.ok && result.data) {
                    showMachines(result.data.NodeOverviews);
                }
            });
        }

        if (jobFilter) {
            jobFilter.addEventListener('change', filterChanged);
        }

        if (categoryFilter) {
            categoryFilter.addEventListener('change', filterChanged);
        }

        if (readFilter) {
            readFilter.addEventListener('change', filterChanged);
        }

        // The period narrows what is already read, so nothing is asked of the server again.
        if (periodFilter) {
            periodFilter.addEventListener('change', function () {
                say('');
                render();
            });
        }

        if (readAllButton) {
            readAllButton.addEventListener('click', async function () {
                readAllButton.disabled = true;
                say('');

                // Up to the newest event the server holds now, whatever the filters show: its own time, so a
                // wrong clock of this computer marks neither more nor less.
                const newest = await fetchNodeJson(`${baseUrl()}/user/nodes/events?take=1`);
                const event_Newest = newest.ok && newest.data ? (newest.data.NodeEvents || [])[0] : null;
                const result = event_Newest
                    ? await postNodeJson(`${baseUrl()}/user/nodes/events/read`, { UpTo: event_Newest.CreatedAt })
                    : newest;
                readAllButton.disabled = false;
                if (!result.ok) {
                    say('The messages could not be marked as read. Try again.', true);
                    return;
                }

                const readAt = new Date().toISOString();
                for (const event of shown.values()) {
                    event.ReadAt = event.ReadAt || readAt;
                }

                olderRead = false;
                render();
                say(event_Newest ? 'All messages are marked as read.' : '');
                document.dispatchEvent(new CustomEvent('digi:events-read'));
                await poll.refresh();
            });
        }

        function rerunRefusalText(status) {
            return status === 404 ? 'This job or its script no longer exists.'
                : status === 409 ? 'This job cannot be run again, or its script is disabled.'
                    : status === 429 ? 'Too many jobs are waiting, running or were created in the last hour. Try again later.'
                        : 'Running the job again failed. Try again.';
        }

        function createEventRow() {
            let event = {};

            const row = createNodeElement('div', 'digi-node-event');
            const head = createNodeElement('div', 'digi-node-event-head');
            const time = createNodeElement('span', 'digi-node-event-time');
            const who = createNodeElement('span', 'digi-node-event-actor');
            head.append(time, who);

            // The text is the server's own (17 §4): what happened, in the words the service chose.
            const text = createNodeElement('div', 'digi-node-event-text');

            const actions = createNodeElement('div', 'digi-node-event-actions');

            const openButton = createNodeButton('Open job', function () {
                document.dispatchEvent(new CustomEvent('digi:job-open', { detail: { jobId: event.JobId } }));
            }, 'gis-button-secondary');

            const machineButton = createNodeButton('Open machine', async function () {
                document.dispatchEvent(new CustomEvent('digi:node-open', { detail: { nodeId: event.NodeId } }));
            }, 'gis-button-secondary');

            const rerunButton = createNodeButton('Run again', async function () {
                const result = await postNodeJson(`${baseUrl()}/user/nodes/jobs/rerun`, { Id: event.JobId });
                say(result.ok ? 'The job is queued again.' : nodeRefusedPlanText(result) || rerunRefusalText(result.status), !result.ok);
                if (result.ok) {
                    document.dispatchEvent(new CustomEvent('digi:jobs-changed'));
                    await poll.refresh();
                }
            }, 'gis-button-secondary');

            const disownButton = createNodeButton('This wasn\u2019t me', async function () {
                const name = (machines && machines.get(event.NodeId)) || 'this machine';
                if (!window.confirm(`This wasn't you? '${name}' is removed now: it stops running jobs and must be connected again to come back.`)) {
                    return;
                }

                const result = await postNodeJson(`${baseUrl()}/user/nodes/remove`, { Id: event.NodeId });
                say(result.ok ? `'${name}' was removed. Change your password too.` : 'The machine could not be removed. Try again, or remove it under Machines.', !result.ok);
                if (result.ok) {
                    document.dispatchEvent(new CustomEvent('digi:nodes-changed'));
                    await poll.refresh();
                }
            }, 'settings-button-danger digi-node-disown');

            const readButton = createNodeIconButton('check', 'Mark as read', async function () {
                // The wire name of the upstream's NodeEventReadRequest.
                const result = await postNodeJson(`${baseUrl()}/user/nodes/events/read`, { Ids: [event.Id] });
                if (!result.ok) {
                    say('The event could not be marked as read. Try again.', true);
                    return;
                }

                // An older page is not polled, so the row is told here.
                event.ReadAt = event.ReadAt || new Date().toISOString();
                update(event);
                document.dispatchEvent(new CustomEvent('digi:events-read'));
                await poll.refresh();
            }, 'digi-node-read');

            // The notice "a token asked to cancel" (NodeEventType 49) has its button here (19 §5).
            const cancelAskedButton = createNodeButton('Cancel the job', async function () {
                const isWorkflow = !!event.WorkflowId;
                if (!window.confirm(`Cancel this ${isWorkflow ? 'workflow' : 'job'}? It stops and cannot be resumed.`)) {
                    return;
                }

                const result = await postNodeJson(`${baseUrl()}/user/nodes/${isWorkflow ? 'workflows' : 'jobs'}/cancel`, { Id: isWorkflow ? event.WorkflowId : event.JobId });
                say(result.ok ? 'It is being cancelled.' : 'It could not be cancelled. It may have ended already.', !result.ok);
                if (result.ok) {
                    document.dispatchEvent(new CustomEvent('digi:jobs-changed'));
                    await poll.refresh();
                }
            }, 'gis-button-secondary');

            const body = createNodeElement('div', 'digi-node-event-body');
            body.append(text, head);
            actions.append(disownButton, cancelAskedButton, rerunButton, machineButton, openButton, readButton);
            row.append(body, actions);

            function update(value) {
                event = value;
                time.textContent = formatAge(event.CreatedAt);
                time.title = formatDateTime(event.CreatedAt);
                who.textContent = nodeActorTexts[event.Actor] || 'Unknown';
                text.textContent = event.Text || '';
                openButton.hidden = !event.JobId;
                cancelAskedButton.hidden = !(event.Type === 49 && (event.JobId || event.WorkflowId));
                cancelAskedButton.textContent = event.WorkflowId ? 'Cancel the workflow' : 'Cancel the job';
                // A Warning (NodeEventSeverity 3) about a machine that is marked disputed, or the clearing of such a
                // mark (NodeEventType 45), leads to the machine's row.
                machineButton.hidden = !(nodeListAnnounced && event.NodeId
                    && ((event.Severity === 3 && disputedMachines.has(event.NodeId)) || (event.Type === 45 && machines !== null && machines.has(event.NodeId))));
                // A job that failed, was cancelled or expired (the server's NodeEventType 10, 11, 12).
                rerunButton.hidden = !(event.JobId && (event.Type === 10 || event.Type === 11 || event.Type === 12));
                // A Security event (NodeEventSeverity 5) about a machine that is still the account's; a removal
                // (NodeEventType 2) has nothing left to remove.
                disownButton.hidden = !(event.Severity === 5 && event.NodeId && event.Type !== 2 && (machines === null || machines.has(event.NodeId)));
                readButton.hidden = !!event.ReadAt;
                row.classList.toggle('digi-node-event-unread', !event.ReadAt);
            }

            return { element: row, update: update };
        }

        setupNodeNotifications(section);
        poll.start();
    }

    // What a row of the bell is about, by the server's NodeEventSeverity.
    const nodeBellTexts = { 1: 'Activity', 2: 'Notice', 3: 'Warning', 4: 'Decision', 5: 'Security' };

    /**
     * Wires the bell of the site header (10 §2.5, D62, D166): the count of unread events, a short
     * list of them loaded when it is opened, and the same count on the "Nodes" tab of the settings.
     * It polls every 60 seconds while the visitor is signed in and the page is visible.
     *
     * The server says whether the bell is wanted at all: on poll: false the page asks once and shows
     * no bell.
     *
     * A collapsed header is moved off screen and takes everything inside it along, so the list and a
     * second, corner bell are moved to the body. The corner bell shows only over a collapsed header
     * while a Decision or Security event is unread ("pinned"); node-bell.css decides that.
     *
     * Expected hooks inside elementId: [data-role="bell-button"] holding [data-role="bell-count"],
     * and [data-role="bell-panel"] holding [data-role="bell-list"].
     *
     * @param {string} elementId - The id of the bell element in the header.
     */
    function setupNodeBell(elementId) {
        const element = document.getElementById(elementId);
        if (!element) {
            return;
        }

        const button = element.querySelector('[data-role="bell-button"]');
        const panel = element.querySelector('[data-role="bell-panel"]');
        const listElement = element.querySelector('[data-role="bell-list"]');
        if (!button || !panel || !listElement) {
            return;
        }

        const corner = button.cloneNode(true);
        corner.className = 'digi-node-bell-corner';
        corner.setAttribute('data-role', 'bell-corner');
        corner.hidden = true;
        document.body.append(corner, panel);

        // The bell the list was opened from, and the unread count of the last summary.
        let anchor = null;
        let unread = 0;

        const poll = createNodePoll(element, 60 * 1000, load);

        function showCount(countElement) {
            countElement.textContent = unread > 99 ? '99+' : String(unread);
            countElement.hidden = unread === 0;
        }

        // Nodes in the Profile menu and the Activity tab of its page carry the same count.
        function tabCounts() {
            for (const tab of document.querySelectorAll('#gis-user-menu [href$="/settings/nodes"], .digi-node-tab[href$="#activity"]')) {
                if (!tab.querySelector('[data-role="bell-tab-count"]')) {
                    const count = createNodeElement('span', 'digi-node-tab-count');
                    count.setAttribute('data-role', 'bell-tab-count');
                    tab.appendChild(count);
                }
            }

            return Array.from(document.querySelectorAll('[data-role="bell-tab-count"]'));
        }

        function show(summary) {
            unread = summary.Unread || 0;
            element.hidden = false;
            corner.hidden = false;
            corner.setAttribute('data-pinned', summary.Pinned ? 'true' : 'false');

            const label = unread > 0 ? `Notifications, ${unread} unread` : 'Notifications';
            for (const bell of [button, corner]) {
                bell.setAttribute('aria-label', label);
                showCount(bell.querySelector('[data-role="bell-count"]'));
            }

            tabCounts().forEach(showCount);
        }

        function hide() {
            close(false);
            element.hidden = true;
            corner.hidden = true;
            for (const count of document.querySelectorAll('[data-role="bell-tab-count"]')) {
                count.hidden = true;
            }
        }

        async function load() {
            if (!isLoggedIn()) {
                hide();
                poll.stop();
                return 60 * 1000;
            }

            const result = await fetchNodeJson(`${baseUrl()}/user/nodes/events/summary`);
            // Still signed in but refused by the node service: no bell until it answers again.
            if (result.status === 401) {
                hide();
            }

            if (!result.ok || !result.data) {
                return null;
            }

            if (!result.data.Poll) {
                // The server's decision (D62): this page asked once and shows no bell.
                hide();
                poll.stop();
                return 60 * 1000;
            }

            show(result.data);
            return 60 * 1000;
        }

        // Under the bell it was opened from, and inside the window wherever that bell stands.
        function place() {
            const rectangle = anchor.getBoundingClientRect();
            const width = document.documentElement.clientWidth;
            panel.style.top = `${Math.max(8, rectangle.bottom + 4)}px`;
            panel.style.right = `${Math.max(8, Math.min(width - rectangle.right, width - panel.offsetWidth - 8))}px`;
        }

        function close(focus) {
            if (panel.hidden || !anchor) {
                return;
            }

            panel.hidden = true;
            anchor.setAttribute('aria-expanded', 'false');
            if (focus) {
                anchor.focus();
            }

            anchor = null;
        }

        function note(message) {
            const line = createNodeElement('div', 'digi-node-bell-note');
            line.textContent = message;
            listElement.appendChild(line);
        }

        function row(event) {
            const link = createNodeElement('a', 'digi-node-bell-event');
            link.href = event.JobId
                ? `${baseUrl()}/settings/nodes?job=${encodeURIComponent(event.JobId)}`
                : `${baseUrl()}/settings/nodes#activity`;
            link.setAttribute('data-severity', String(event.Severity));

            const meta = createNodeElement('span', 'digi-node-bell-meta');
            meta.textContent = `${nodeBellTexts[event.Severity] || 'Activity'} \u00b7 ${formatAge(event.CreatedAt)}`;
            const text = createNodeElement('span');
            text.textContent = event.Text || '';
            link.append(meta, text);

            // A link to a part of the page already open does not leave the page.
            link.addEventListener('click', function () { close(false); });
            return link;
        }

        // A request of an AI model that still waits (NodeEventType 48) is answered in the list itself (19 §5).
        function requestCard(event) {
            const kind = event.WorkflowId ? 'workflow' : 'job';
            const card = createNodeApprovalCard(kind);
            card.element.hidden = true;

            const route = kind === 'job' ? 'jobs' : 'workflows';
            const id = kind === 'job' ? event.JobId : event.WorkflowId;
            fetchNodeJson(`${baseUrl()}/user/nodes/${route}/item?id=${encodeURIComponent(id)}`).then(function (result) {
                const value = result.data && (kind === 'job' ? result.data.NodeJob : result.data.NodeWorkflow);
                if (value && value.Status === 6) {
                    card.element.hidden = false;
                    card.show(value);
                }
            });

            return card.element;
        }

        async function open(bell) {
            close(false);
            anchor = bell;
            listElement.textContent = '';
            note('Loading\u2026');
            panel.hidden = false;
            anchor.setAttribute('aria-expanded', 'true');
            place();

            const result = await fetchNodeJson(`${baseUrl()}/user/nodes/events?take=50`);
            if (anchor !== bell) {
                return;
            }

            listElement.textContent = '';
            if (!result.ok) {
                note('The events could not be loaded.');
                return;
            }

            // What the server counts: the unread events.
            const events = ((result.data && result.data.NodeEvents) || [])
                .filter(function (event) { return !event.ReadAt; })
                .slice(0, 10);
            for (const event of events) {
                listElement.appendChild(row(event));
                if (event.Type === 48 && (event.JobId || event.WorkflowId)) {
                    listElement.appendChild(requestCard(event));
                }
            }

            if (unread > events.length) {
                note(`${unread - events.length} more under All activity.`);
            } else if (events.length === 0) {
                note('Nothing unread.');
            }
        }

        for (const bell of [button, corner]) {
            bell.addEventListener('click', function () {
                if (anchor === bell) {
                    close(false);
                } else {
                    open(bell);
                }
            });
        }

        // In the capture phase: the header's own menus stop their clicks from reaching the document.
        document.addEventListener('click', function (event) {
            if (anchor && !panel.contains(event.target) && !anchor.contains(event.target)) {
                close(false);
            }
        }, true);

        document.addEventListener('keydown', function (event) {
            if (event.key === 'Escape') {
                close(true);
            }
        });

        window.addEventListener('resize', function () { close(false); });

        document.addEventListener('digi:events-read', function () { poll.refresh(); });

        document.addEventListener('digi:signed-out', function () {
            hide();
            poll.stop();
        });

        poll.start();
    }

    // The settings the "Limits and storage" card shows, in its order, by the server's key.
    const nodeSettingTexts = {
        'nodes.maxPerAccount': { label: 'Machines', editable: false },
        'jobs.maxActive': { label: 'Jobs running or waiting', editable: false },
        'workflows.maxRunning': { label: 'Workflows', editable: false },
        'jobs.maxPerHour': { label: 'New jobs this hour', editable: false },
        'artifacts.quotaGB': { label: 'Stored files', editable: false, unit: 'GB' },
        'retention.jobDays': { label: 'Keep finished jobs for', editable: true },
        'retention.outputDays': { label: 'Keep output files for', editable: true, note: 'pinned files stay' }
    };

    /**
     * Wires the "Limits and storage" card of the Nodes tab: what the account uses of its limits and
     * how long its jobs and files are kept, from the settings relay (24 §3). The limits only the
     * Superuser changes are shown with their use; the two retention times have one Save and one
     * Reset to default. The server owns the ranges and refuses a value outside them.
     *
     * Expected hooks inside sectionId: [data-role="list"], [data-role="empty"] and [data-role="status"].
     *
     * @param {string} sectionId - The id of the element holding the settings card.
     */
    function setupNodeSettings(sectionId) {
        const section = document.getElementById(sectionId);
        if (!section) {
            return;
        }

        const listElement = section.querySelector('[data-role="list"]');
        const emptyElement = section.querySelector('[data-role="empty"]');
        const statusElement = section.querySelector('[data-role="status"]');

        function showStatus(text, isError) {
            if (!statusElement) {
                return;
            }

            statusElement.textContent = text;
            statusElement.classList.toggle('text-danger', !!isError);
            statusElement.hidden = !text;
        }

        async function load() {
            const result = await fetchNodeJson(`${baseUrl()}/user/nodes/settings`);
            if (!result.ok) {
                showStatus('The settings could not be loaded. Try again later.', true);
                return;
            }

            const settings = (result.data && result.data.NodeSettingResults) || [];
            const usages = (result.data && result.data.NodeSettingUsages) || [];

            const shown = Object.keys(nodeSettingTexts).map(function (key) {
                return settings.find(function (setting) { return setting.Key === key; });
            }).filter(Boolean);

            if (emptyElement) {
                emptyElement.hidden = shown.length > 0;
            }

            if (!listElement) {
                return;
            }

            listElement.textContent = '';

            const limits = createNodeElement('div', 'digi-node-limits digi-meters');
            for (const setting of shown.filter(function (item) { return !nodeSettingTexts[item.Key].editable; })) {
                limits.appendChild(limitRow(setting, usages));
            }

            listElement.appendChild(limits);

            const retention = shown.filter(function (item) { return nodeSettingTexts[item.Key].editable; });
            if (retention.length > 0) {
                listElement.appendChild(retentionForm(retention));
            }
        }

        // A limit of the account: told with its use where the server counts it, not offered for change.
        function limitRow(setting, usages) {
            const card = nodeSettingTexts[setting.Key];
            const usage = usages.find(function (item) { return item.Key === setting.Key; });
            const meter = createMeter({ label: card.label, used: usage && Number.isFinite(usage.Value) ? usage.Value : null, limit: setting.Value, unit: card.unit });
            meter.setAttribute('data-setting', setting.Key);
            return meter;
        }

        function retentionForm(settings) {
            const form = createNodeElement('form', 'digi-node-retention');
            form.noValidate = true;

            const fields = settings.map(function (setting) {
                const card = nodeSettingTexts[setting.Key];
                // The range a user may pick from: down to the user minimum, up to what is allowed (24 §3).
                const minimum = Number.isFinite(setting.UserMinimum) ? setting.UserMinimum : setting.Minimum;
                const maximum = Number.isFinite(setting.Allowed) ? setting.Allowed : setting.Maximum;

                const row = createNodeElement('div', 'digi-node-setting');
                row.setAttribute('data-setting', setting.Key);

                const label = createNodeElement('label', 'digi-node-setting-key');
                label.textContent = card.label;
                const input = document.createElement('input');
                input.type = 'number';
                input.step = '1';
                input.min = String(minimum);
                input.max = String(maximum);
                input.value = Number.isFinite(setting.Value) ? String(setting.Value) : '';
                input.id = `setting-${setting.Key.replace('.', '-')}`;
                label.htmlFor = input.id;

                const range = createNodeElement('span', 'digi-node-setting-range');
                range.textContent = `days (${minimum}\u2013${maximum})${card.note ? ` \u00b7 ${card.note}` : ''}`;
                row.append(label, input, range);
                form.appendChild(row);

                return { setting: setting, label: card.label, input: input, minimum: minimum, maximum: maximum };
            });

            const saveButton = createNodeElement('button', 'gis-button');
            saveButton.type = 'submit';
            saveButton.textContent = 'Save';
            const resetButton = createNodeElement('button', 'gis-button gis-button-secondary');
            resetButton.type = 'button';
            resetButton.textContent = 'Reset to default';
            const buttons = createNodeElement('div', 'settings-actions');
            buttons.append(resetButton, saveButton);
            form.appendChild(buttons);

            // The upstream takes one setting at a time; the first refusal stops the round.
            async function write(changes, done) {
                saveButton.disabled = true;
                resetButton.disabled = true;
                showStatus('');

                let refused = 0;
                let written = false;
                for (const change of changes) {
                    // The wire names of the upstream's NodeUserSettingRequest: Key, Value.
                    const result = await postNodeJson(`${baseUrl()}/user/nodes/settings`, { Key: change.key, Value: change.value });
                    if (!result.ok) {
                        refused = result.status || -1;
                        break;
                    }

                    written = true;
                }

                saveButton.disabled = false;
                resetButton.disabled = false;
                if (written) {
                    await load();
                }

                showStatus(refused ? refusalText(refused) : done, !!refused);
            }

            form.addEventListener('submit', function (event) {
                event.preventDefault();

                const wrong = fields.find(function (field) {
                    const value = Number(field.input.value);
                    return field.input.value === '' || !Number.isInteger(value) || value < field.minimum || value > field.maximum;
                });
                if (wrong) {
                    showStatus(`${wrong.label}: choose ${wrong.minimum} to ${wrong.maximum} days.`, true);
                    return;
                }

                const changes = fields
                    .filter(function (field) { return Number(field.input.value) !== field.setting.Value; })
                    .map(function (field) { return { key: field.setting.Key, value: Number(field.input.value) }; });
                if (changes.length === 0) {
                    showStatus('Nothing changed.');
                    return;
                }

                write(changes, 'Saved.');
            });

            // No value returns a setting to its default.
            resetButton.addEventListener('click', function () {
                write(fields.map(function (field) { return { key: field.setting.Key, value: null }; }), 'Reset to the default.');
            });

            return form;
        }

        load();
    }

    /**
     * Wires the download page of DiGi Node (10 §7): the version, size and checksum of the current
     * release, the periods of "What DiGi Node collects", and, away from Windows, the sentence that
     * replaces the download button. Nothing about a release is typed into the page: when the relay
     * does not answer, the page says so and shows no checksum.
     *
     * Expected hooks inside sectionId: [data-role="release"], [data-role="release-error"],
     * [data-role="button"], [data-role="elsewhere"], [data-role="checksum"] (details) holding
     * [data-role="sha256"] (input), [data-role="copy"] and [data-role="copy-message"], and any
     * number of [data-setting="retention.…"] elements.
     *
     * @param {string} sectionId - The id of the element holding the download card.
     */
    function setupNodeDownload(sectionId) {
        const section = document.getElementById(sectionId);
        if (!section) {
            return;
        }

        const releaseElement = section.querySelector('[data-role="release"]');
        const errorElement = section.querySelector('[data-role="release-error"]');
        const button = section.querySelector('[data-role="button"]');
        const elsewhereElement = section.querySelector('[data-role="elsewhere"]');
        const checksumElement = section.querySelector('[data-role="checksum"]');
        const checksumField = section.querySelector('[data-role="sha256"]');
        const copyButton = section.querySelector('[data-role="copy"]');
        const copyMessage = section.querySelector('[data-role="copy-message"]');

        // The installer runs on Windows only; a phone or a Mac is told where to open the page instead.
        const platform = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.userAgent || '';
        if (button && elsewhereElement && !/windows/i.test(platform)) {
            button.hidden = true;
            elsewhereElement.hidden = false;
        }

        // The link "What DiGi Node collects" of the Nodes tab arrives at the opened table.
        if (window.location.hash === '#collects') {
            const collects = document.getElementById('collects');
            if (collects) {
                collects.open = true;
                collects.scrollIntoView({ block: 'start' });
            }
        }

        if (copyButton && checksumField) {
            copyButton.addEventListener('click', async function () {
                const copied = await copyFieldText(checksumField);
                if (copyMessage) {
                    copyMessage.textContent = copied ? 'Copied.' : 'The browser did not allow copying. The value is selected: press Ctrl+C.';
                    copyMessage.hidden = false;
                }
            });
        }

        async function loadRelease() {
            const result = await fetchNodeJson(`${baseUrl()}/user/nodes/release`);
            const release = (result.ok && result.data) || null;
            if (!release || !release.Sha256) {
                if (errorElement) {
                    errorElement.hidden = false;
                }

                return;
            }

            if (releaseElement) {
                const released = Date.parse(release.ReleasedAt);
                releaseElement.textContent = [
                    release.Version ? `Version ${release.Version}` : null,
                    Number.isNaN(released) ? null : new Date(released).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }),
                    release.Size > 0 ? `${Math.round(release.Size / 1048576)} MB` : null,
                    'Windows 11, 64-bit'
                ].filter(Boolean).join(' \u00b7 ');
                releaseElement.hidden = false;
            }

            if (checksumElement && checksumField) {
                // Get-FileHash prints capitals.
                checksumField.value = String(release.Sha256).toUpperCase();
                checksumElement.hidden = false;
            }
        }

        async function loadPeriods() {
            const result = await fetchNodeJson(`${baseUrl()}/user/nodes/settings`);
            const settings = (result.ok && result.data && result.data.NodeSettingResults) || [];
            for (const element of section.querySelectorAll('[data-setting]')) {
                const setting = settings.find(function (item) { return item.Key === element.getAttribute('data-setting'); });
                if (setting && Number.isFinite(setting.Value)) {
                    element.textContent = `${setting.Value} days`;
                }
            }
        }

        loadRelease();
        loadPeriods();
    }

    function setup() {
        setupHeader();
        setupKeepAlive();
        setupSessionChecks();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', setup);
    } else {
        setup();
    }

    return {
        endSession: endSession,
        fetchWithAuth: fetchWithAuth,
        getUser: getUser,
        isLoggedIn: isLoggedIn,
        logout: logout,
        refresh: refresh,
        registerUnsavedWork: registerUnsavedWork,
        saveWithAuth: saveWithAuth,
        sessionRefusedText: sessionRefusedText,
        setupLoginForm: setupLoginForm,
        setupAccessTokens: setupAccessTokens,
        setupAiPermissions: setupAiPermissions,
        setupSettingsForm: setupSettingsForm,
        setupPasswordForm: setupPasswordForm,
        createMeter: createMeter,
        nodeWorkflowActivityText: nodeWorkflowActivityText,
        setupNodeTabs: setupNodeTabs,
        setupNodes: setupNodes,
        setupNodePairing: setupNodePairing,
        setupNodeJobs: setupNodeJobs,
        setupNodeActivity: setupNodeActivity,
        setupNodeBell: setupNodeBell,
        setupNodeSettings: setupNodeSettings,
        setupNodeDownload: setupNodeDownload,
        signIn: signIn,
        signInAgain: signInAgain,
        signInUrl: signInUrl,
        writeMessage: writeMessage
    };
})();
