/**
 * Session helpers for the header of a DiGi web host (gis.digiproject.uk, digi.digiproject.uk).
 *
 * Owned by DiGi.User.WebAPI.UI and copied into each host by a build target: edit it there, never in a host's
 * wwwroot. The host's layout supplies the elements looked up by id below (gis-user-login, gis-user-toggle,
 * gis-user-menu, gis-user-name, gis-user-email, gis-user-logout), its sign-in view the form ones
 * (gis-login-error, gis-login-submit) and its settings view the settings ones (gis-settings-email,
 * gis-settings-status, gis-settings-submit).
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
     * Read off the header the server rendered rather than guessed at in script - the page cannot see the
     * cookie that decides it.
     *
     * @returns {boolean} True when a session is being shown.
     */
    function isLoggedIn() {
        const toggle = document.getElementById('gis-user-toggle');
        return !!toggle && !toggle.hidden;
    }

    /**
     * Swaps the header back to its signed-out form.
     *
     * Both forms are rendered by the layout with one of them hidden, so this only changes which is visible
     * and never builds markup.
     */
    function signOut() {
        const login = document.getElementById('gis-user-login');
        const toggle = document.getElementById('gis-user-toggle');
        const menu = document.getElementById('gis-user-menu');

        if (menu) {
            menu.hidden = true;
        }

        if (toggle) {
            toggle.hidden = true;
            toggle.setAttribute('aria-expanded', 'false');
        }

        if (login) {
            login.hidden = false;
        }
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
    async function refresh() {
        const response = await fetch(`${baseUrl()}/user/session/refresh`, jsonPost());
        return response.ok;
    }

    /**
     * Ends the session.
     *
     * The server clears the cookie and asks the authentication service to revoke the token; the header is
     * swapped back either way. If the request itself could not be made the cookie is still there and a
     * reload will show the session again - which is honest, and the token expires by itself within the hour.
     */
    async function logout() {
        try {
            await fetch(`${baseUrl()}/user/logout`, jsonPost());
        } catch (error) {
            console.error('Error signing out:', error);
        }

        signOut();
    }

    /**
     * Performs a request that needs the session, retrying once through a refresh if the token is spent.
     *
     * One retry and no more. A token that has already expired cannot be refreshed - the service issues the
     * new one for the identity carried by the old - so after an hour away, or after the service restarts and
     * regenerates its signing key, both calls answer 401. Signing out is then the correct outcome, not a
     * fault worth retrying.
     *
     * @param {string} url - The URL to request.
     * @param {Object} [options] - Fetch options.
     * @returns {Promise<Response>} The response, after at most one refresh and retry.
     */
    async function fetchWithAuth(url, options) {
        const response = await fetch(url, options);
        if (response.status !== 401) {
            return response;
        }

        const refreshed = await refresh();
        if (!refreshed) {
            signOut();
            return response;
        }

        const response_Retry = await fetch(url, options);
        if (response_Retry.status === 401) {
            signOut();
        }

        return response_Retry;
    }

    /**
     * Reads the stored record of the signed-in visitor.
     *
     * A signed-out visitor is answered with 204 rather than an error, so absence and failure both come back
     * as null and neither is worth reporting on a page that is otherwise working.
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
        // over and fetchWithAuth has swapped the header back, so there is nothing left to show.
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
                window.location.assign(form.dataset.returnUrl || window.AppBaseUrl || '/');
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
     * UserSettingsParameter. A visitor whose session is over is sent to the sign-in page, which returns here.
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

        const signInAgain = function () {
            const returnUrl = window.location.pathname + window.location.search;
            window.location.assign(`${baseUrl()}/login?returnUrl=${encodeURIComponent(returnUrl)}`);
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

        setBusy(true);
        getUser().then(function (user) {
            if (!user) {
                signInAgain();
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

                showStatus('Saved.', false);
                return;
            }

            const status = response ? response.status : 0;

            if (status === 401) {
                signInAgain();
                return;
            }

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

        const signInAgain = function () {
            const returnUrl = window.location.pathname + window.location.search;
            window.location.assign(`${baseUrl()}/login?returnUrl=${encodeURIComponent(returnUrl)}`);
        };

        const failure = function (status, what) {
            if (status === 401) {
                signInAgain();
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
                text.appendChild(document.createTextNode(` - ${token.Scope || ''}, expires ${formatDate(token.ExpiresAt)}`));
                item.appendChild(text);

                const revokeButton = document.createElement('button');
                revokeButton.type = 'button';
                revokeButton.className = 'gis-button';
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
                return;
            }

            failure(response ? response.status : 0, 'revoke');
        };

        if (copyButton && secretInput) {
            copyButton.addEventListener('click', async function () {
                // The asynchronous clipboard API is refused when the document is not focused, in an embedded
                // browser or outside a secure context. Selecting the field alone copies nothing, so the refusal
                // falls back to the synchronous copy of the selected field, still inside the click.
                let copied = false;
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    try {
                        await navigator.clipboard.writeText(secretInput.value);
                        copied = true;
                    } catch (error) {
                        copied = false;
                    }
                }

                if (!copied) {
                    secretInput.focus();
                    secretInput.select();
                    secretInput.setSelectionRange(0, secretInput.value.length);
                    try {
                        copied = document.execCommand('copy');
                    } catch (error) {
                        copied = false;
                    }
                }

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
                    try {
                        const data = await response.json();
                        secret = data && typeof data.Token === 'string' ? data.Token : '';
                    } catch (error) {
                        secret = '';
                    }

                    if (secretPanel && secretInput) {
                        secretInput.value = secret;
                        secretPanel.hidden = false;
                        if (copyButton) {
                            copyButton.textContent = 'Copy';
                        }
                    }

                    if (nameInput) {
                        nameInput.value = '';
                    }

                    showStatus('Token created. Copy it now - it is not shown again.', false);
                    await load();
                    return;
                }

                failure(response ? response.status : 0, 'create');
            });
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

    /**
     * Reads when the current token expires, from the server's introspection of the session cookie.
     *
     * @returns {Promise<number|null>} The expiry as milliseconds since the epoch, or null when there is no readable session.
     */
    async function readExpiresAt() {
        try {
            const response = await fetch(`${baseUrl()}/user/session`, { method: 'GET' });
            if (response.status === 204 || !response.ok) {
                return null;
            }

            let data = await response.json();
            data = Array.isArray(data) ? data[0] : data;
            const value = data ? (data.ExpiresAt || data.expiresAt) : null;
            const time = value ? Date.parse(value) : NaN;
            return Number.isNaN(time) ? null : time;
        } catch (error) {
            return null;
        }
    }

    /**
     * Exchanges the token when it is within the lead time of expiring and the visitor has been active, then
     * schedules the next check. A refused exchange is left to fetchWithAuth, which signs out on the next 401.
     */
    async function keepAlive() {
        if (!isLoggedIn()) {
            return;
        }

        if (expiresAt === null) {
            expiresAt = await readExpiresAt();
        }

        if (expiresAt === null) {
            return;
        }

        const due = expiresAt - refreshLeadTime;
        const active = Date.now() - lastActivity < activeWindow;

        if (Date.now() >= due && active && Date.now() < expiresAt) {
            if (await refresh()) {
                expiresAt = await readExpiresAt();
            } else {
                return;
            }
        }

        scheduleKeepAlive();
    }

    function scheduleKeepAlive() {
        window.clearTimeout(refreshTimer);

        if (expiresAt === null) {
            return;
        }

        // Wake at the refresh point, or again in a minute when that has passed without the visitor being active,
        // so that returning to the tab inside the token's last minutes still renews it.
        const wait = Math.max(expiresAt - refreshLeadTime - Date.now(), 60 * 1000);
        refreshTimer = window.setTimeout(keepAlive, wait);
    }

    function setupKeepAlive() {
        const markActive = function () {
            lastActivity = Date.now();
        };

        ['pointerdown', 'keydown', 'scroll', 'visibilitychange'].forEach(function (name) {
            window.addEventListener(name, markActive, { passive: true });
        });

        keepAlive();
    }

    function setup() {
        setupHeader();
        setupKeepAlive();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', setup);
    } else {
        setup();
    }

    return {
        fetchWithAuth: fetchWithAuth,
        getUser: getUser,
        isLoggedIn: isLoggedIn,
        logout: logout,
        refresh: refresh,
        setupLoginForm: setupLoginForm,
        setupAccessTokens: setupAccessTokens,
        setupSettingsForm: setupSettingsForm,
        signIn: signIn
    };
})();
