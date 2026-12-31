/**
 * The card "AI models" of Settings, Integrations (Views/User/_UserModels.cshtml).
 *
 * Owned by DiGi.User.WebAPI.UI and copied into each host by a build target: edit it there, never in a host's
 * wwwroot. It adds digiUser.setupUserModels to the object of user.js, which must be loaded first.
 *
 * Models, settings and machines are read from this application's own /user endpoints. The services, the models
 * of a key and the test are routes of the host's assistant (harness/harnesschat): a host without them shows
 * the card with adding switched off. The API key a visitor types goes to this application's server only, which
 * seals it; no answer holds it, and the script keeps it no longer than the dialog is open. Every value from a
 * service is written with textContent or value, never innerHTML.
 */
(function () {
    'use strict';

    // The kinds of UserModelKind and the results of UserModelTestResult of DiGi.User; the words are those of the issue.
    const kindCloud = 1;
    const testResults = {
        1: 'Works, can use tools',
        2: 'Answers, but cannot use tools: chat only',
        3: 'The instructions do not fit: raise the model\u2019s context length',
        4: 'The key was refused',
        5: 'No answer'
    };

    const settingMaximum = 'assistant.maxOwnModels';
    const settingOwnDaily = 'assistant.ownMessagesPerDay';

    const modelNameLimit = 200;
    const shownNameLimit = 60;

    function baseUrl() {
        const base = window.AppBaseUrl || '/';
        return base.endsWith('/') ? base.slice(0, -1) : base;
    }

    function shortened(text) {
        const value = text || '';
        return value.length > shownNameLimit ? `${value.slice(0, shownNameLimit)}\u2026` : value;
    }

    function formatDay(value) {
        const date = new Date(value || '');
        return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
    }

    // The daily counts are of UTC days; the visitor reads when the next one begins on their own clock.
    function dailyResetText() {
        const now = new Date();
        const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
        return `Resets ${next.toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}`;
    }

    function element(tag, className, text) {
        const result = document.createElement(tag);
        if (className) {
            result.className = className;
        }

        if (text !== undefined) {
            result.textContent = text;
        }

        return result;
    }

    // Every button of a row is a secondary one; className marks the one that takes something away.
    function button(text, action, className) {
        const result = element('button', `gis-button ${className || 'gis-button-secondary'}`, text);
        result.type = 'button';
        result.addEventListener('click', action);
        return result;
    }

    // One read: the status is kept beside the data, so a failed read is never shown as an empty one.
    async function read(url) {
        const controller = new AbortController();
        const timer = window.setTimeout(function () { controller.abort(); }, 10 * 1000);

        try {
            const response = await digiUser.fetchWithAuth(url, { method: 'GET', signal: controller.signal });
            if (!response.ok) {
                return { ok: false, status: response.status, data: null };
            }

            return { ok: true, status: response.status, data: await response.json() };
        } catch (error) {
            console.error('Error reading the AI models card:', error);
            return { ok: false, status: 0, data: null };
        } finally {
            window.clearTimeout(timer);
        }
    }

    // One write. No time limit of its own: a test takes up to two minutes and is ended by its signal.
    async function post(url, body, signal) {
        try {
            const response = await digiUser.fetchWithAuth(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
                signal: signal
            });

            // A refusal is read too: the assistant's routes say why in it.
            let data = null;
            try {
                data = await response.json();
            } catch (error) {
                data = null;
            }

            return { ok: response.ok, status: response.status, data: data };
        } catch (error) {
            if (!signal || !signal.aborted) {
                console.error('Error changing the AI models card:', error);
            }

            return { ok: false, status: 0, data: null };
        }
    }

    // Why an assistant route refused, as its { Reason, Message } says it; the relay's refusals carry neither.
    function refusalMessage(result) {
        const message = result.data && result.data.Message;
        return typeof message === 'string' ? message : '';
    }

    // A test that could not tell names the kind of the service's answer instead of a result.
    function isServiceLimit(result) {
        const reason = result.data && result.data.Reason;
        return reason === 'LimitReached' || reason === 'TooManyRequests';
    }

    const serviceLimitText = 'The service asks to wait, or the account there has no credit left.';

    function setupUserModels(sectionId) {
        const section = document.getElementById(sectionId);
        if (!section) {
            return;
        }

        const part = function (role) { return section.querySelector(`[data-role="${role}"]`); };

        const addButton = part('add');
        const addReason = part('add-reason');
        const statusElement = part('status');
        const listElement = part('list');
        const emptyElement = part('empty');

        const limitsStatus = part('limits-status');
        const limitsElement = part('limits');
        const ownUsage = part('own-usage');
        const limitForm = part('limit-form');
        const limitValue = part('limit-value');
        const limitReset = part('limit-reset');
        const limitRange = part('limit-range');
        const limitOff = part('limit-off');
        const limitMessage = part('limit-message');
        const otherLimits = part('other-limits');

        const addDialog = part('add-dialog');
        const addForm = part('add-form');
        const serviceSelect = part('service');
        const keyInput = part('key');
        const keyLink = part('key-link');
        const fetchModelsButton = part('fetch-models');
        const modelSelect = part('model');
        const nameInput = part('name');
        const privacy = part('privacy');
        const confirmBox = part('confirm');
        const addMessage = part('add-message');
        const smallWarning = part('small-warning');
        const deleteDialog = part('delete-dialog');
        const deleteText = part('delete-text');
        const deleteRules = part('delete-rules');
        const deleteBox = part('delete-rules-too');
        const saveButton = part('save');
        const cancelButton = part('cancel');

        const keyDialog = part('key-dialog');
        const keyForm = part('key-form');
        const keyModel = part('key-model');
        const newKeyInput = part('new-key');
        const keyMessage = part('key-message');
        const keyCancel = part('key-cancel');
        const keySaveButton = keyForm.querySelector('button[type="submit"]');

        const state = {
            models: { ok: false, status: 0, data: null },
            settings: { ok: false, status: 0, data: null },
            nodes: { ok: false, status: 0, data: null },
            services: { ok: false, status: 0, data: null },
            digi: { ok: false, status: 0, data: null },
            loaded: false
        };

        // By connection id: the test that is running, and the last thing said about the row.
        const tests = new Map();
        const notes = new Map();

        let fetchSequence = 0;
        let loadSequence = 0;
        let loadLatest = null;
        // A save in flight, and which opening of the Add dialog it belongs to.
        let saving = false;
        let addOpening = 0;
        let nameTyped = false;
        let keyRow = null;

        const models = function () { return state.models.ok && Array.isArray(state.models.data) ? state.models.data : []; };
        const services = function () { return state.services.ok && Array.isArray(state.services.data) ? state.services.data : []; };
        const setting = function (key) {
            const all = (state.settings.ok && state.settings.data && state.settings.data.Settings) || [];
            return all.find(function (item) { return item.Key === key; }) || null;
        };

        const serviceName = function (provider) {
            const service = services().find(function (item) { return item.Name === provider; });
            return service ? service.DisplayName || service.Name : provider;
        };

        const machineName = function (nodeId) {
            if (!state.nodes.ok) {
                return 'machine name unknown';
            }

            const overviews = (state.nodes.data && state.nodes.data.NodeOverviews) || [];
            const overview = overviews.find(function (item) { return (item.Node || {}).Id === nodeId; });
            return overview ? overview.Node.DisplayName || overview.Node.MachineName || 'Machine' : null;
        };

        const show = function (target, text, isError) {
            target.replaceChildren(document.createTextNode(text || ''));
            target.classList.toggle('text-danger', !!isError);
            target.hidden = !text;
        };

        const signInLink = function () {
            const link = element('a', '', 'Sign in again');
            link.href = digiUser.signInUrl('fresh');
            return link;
        };

        // What a refused change says. The relay answers a refusal without its reason, so the words follow the status.
        const failureText = function (status, what, isModel) {
            if (status === 403) {
                return { text: `${what} needs a fresh sign-in.`, signIn: true };
            }

            if (status === 404) {
                return { text: isModel ? 'That model is no longer in your list.' : `${what} is not available on this site yet.`, signIn: false };
            }

            if (status === 0 || status === 503) {
                return { text: `${what} is not possible right now. Try again later.`, signIn: false };
            }

            return { text: `${what} failed (status ${status}).`, signIn: false };
        };

        const showFailure = function (target, failure) {
            show(target, failure.text, true);
            if (failure.signIn) {
                target.append(' ', signInLink());
            }
        };

        const isAtLimit = function () {
            const maximum = setting(settingMaximum);
            return !!maximum && state.models.ok && models().length >= maximum.Value;
        };

        const limitText = function () {
            return `You have ${models().length} models, the most an account can have. Remove one first.`;
        };

        const renderAdd = function () {
            let reason = '';
            if (!state.models.ok) {
                reason = 'Adding waits until your models can be read.';
            } else if (isAtLimit()) {
                reason = limitText();
            } else if (!state.services.ok) {
                reason = state.services.status === 404
                    ? 'Adding a model is not available on this site yet.'
                    : `The list of services could not be read (status ${state.services.status}).`;
            } else if (services().length === 0) {
                reason = 'No service is offered on this site yet.';
            }

            addButton.disabled = !!reason;
            show(addReason, reason, false);
        };

        const changeDefault = async function (id, isDefault) {
            const result = await post(`${baseUrl()}/user/models/default`, { id: id, isDefault: isDefault });
            if (!result.ok) {
                showFailure(statusElement, failureText(result.status, 'Changing the default', true));
                return;
            }

            await load();
        };

        // The AI permissions of the account (19 §4), or null where they cannot be read.
        const readPermissions = async function () {
            const result = await read(`${baseUrl()}/user/nodes/ai/permissions`);
            if (!result.ok) {
                return { permissions: null, isMissing: result.status === 404 };
            }

            const data = Array.isArray(result.data) ? result.data[0] : result.data;
            return { permissions: data || null, isMissing: false };
        };

        // The rules "Always allow" made for requests of one of the user's own models (D117).
        const rulesOf = function (permissions, id) {
            return ((permissions || {}).Subjects || []).map(function (subject) {
                const rules = ((subject.Settings || {}).Rules || []).filter(function (rule) { return rule.CreatedByModelId === id; });
                return { subject: subject, rules: rules };
            }).filter(function (item) { return item.rules.length > 0; });
        };

        // Asks before a model that rules began with is removed; answers null when it stays, else whether its rules go too.
        const askWithRules = function (model, found) {
            const count = found.reduce(function (sum, item) { return sum + item.rules.length; }, 0);
            deleteText.textContent = `Remove the model "${model.Name || model.Model}"? Its stored key is deleted with it. ${count === 1 ? 'This rule began' : 'These rules began'} with a request of this model:`;
            deleteRules.replaceChildren(...found.flatMap(function (item) {
                return item.rules.map(function (rule) {
                    return element('li', '', `Run ${rule.PackageName || 'any script'} without asking`);
                });
            }));
            deleteBox.checked = true;
            deleteDialog.returnValue = '';
            deleteDialog.showModal();

            return new Promise(function (resolve) {
                deleteDialog.addEventListener('close', function () {
                    resolve(deleteDialog.returnValue === 'delete' ? { isRules: deleteBox.checked } : null);
                }, { once: true });
            });
        };

        const remove = async function (model) {
            const { permissions, isMissing } = await readPermissions();
            const found = rulesOf(permissions, model.Id);
            let isRules = false;
            if (found.length > 0) {
                const answer = await askWithRules(model, found);
                if (!answer) {
                    return;
                }

                isRules = answer.isRules;
            } else {
                const unread = permissions || isMissing ? '' : ' Your AI permission rules could not be read; check them under AI permissions.';
                if (!window.confirm(`Remove the model "${model.Name || model.Model}"? Its stored key is deleted with it.${unread}`)) {
                    return;
                }
            }

            const result = await post(`${baseUrl()}/user/models/remove`, { id: model.Id });
            if (!result.ok) {
                showFailure(statusElement, failureText(result.status, 'Removing the model', true));
                return;
            }

            const running = tests.get(model.Id);
            if (running) {
                running.abort();
            }

            let isLeft = false;
            for (const item of isRules ? found : []) {
                const settings = item.subject.Settings;
                const written = await post(`${baseUrl()}/user/nodes/ai/permissions`, {
                    Subject: item.subject.Subject,
                    AccessTokenId: item.subject.AccessTokenId || null,
                    Settings: Object.assign({}, settings, { Rules: settings.Rules.filter(function (rule) { return rule.CreatedByModelId !== model.Id; }) }),
                    CancelJobs: false
                });
                isLeft = isLeft || !written.ok;
            }

            await load();
            if (isLeft) {
                show(statusElement, 'The model was removed, but its rules could not be deleted. Delete them under AI permissions.', true);
            }

            if (isRules) {
                document.dispatchEvent(new CustomEvent('digi:tokens-changed'));
            }
        };

        const runTest = async function (id) {
            const controller = new AbortController();
            tests.set(id, controller);
            notes.delete(id);
            renderList();

            // The harness/harnesschat routes of this script come from a host with the assistant; another host answers 404.
            const result = await post(`${baseUrl()}/harness/harnesschat/models/${encodeURIComponent(id)}/test`, {}, controller.signal);
            tests.delete(id);

            if (controller.signal.aborted) {
                notes.set(id, { text: 'Test cancelled.', signIn: false, isError: false });
            } else if (result.ok) {
                const outcome = testResults[result.data && result.data.TestResult];
                // A long test has already answered 200 when it turns out that it cannot tell (a limit at the service).
                notes.set(id, outcome
                    ? { text: `Test finished: ${outcome}.`, signIn: false, isError: false }
                    : { text: isServiceLimit(result) ? serviceLimitText : 'The test could not be completed. Try again later.', signIn: false, isError: true });
            } else if (result.status === 403) {
                notes.set(id, { text: 'A test needs a fresh sign-in.', signIn: true, isError: true });
            } else if (refusalMessage(result)) {
                notes.set(id, { text: refusalMessage(result), signIn: false, isError: true });
            } else if (isServiceLimit(result)) {
                notes.set(id, { text: serviceLimitText, signIn: false, isError: true });
            } else if (result.status === 404) {
                notes.set(id, { text: 'Testing is not available on this site yet.', signIn: false, isError: true });
            } else if (result.status === 409) {
                notes.set(id, { text: 'This model cannot be tested here. Enter its key again, or remove it and add it again.', signIn: false, isError: true });
            } else if (result.status === 429) {
                notes.set(id, { text: 'Too many tests this hour. Try again later.', signIn: false, isError: true });
            } else {
                const failure = failureText(result.status, 'The test');
                notes.set(id, { text: failure.text, signIn: failure.signIn, isError: true });
            }

            await load();
        };

        const askAndTest = function (model) {
            const where = model.Kind === kindCloud
                ? `your ${serviceName(model.Provider)} account and costs a little there`
                : (state.nodes.ok && machineName(model.NodeId)) || 'your machine';
            if (window.confirm(`The test sends the assistant's instructions and tool descriptions to ${where}.`)) {
                runTest(model.Id);
            }
        };

        const openKeyDialog = function (model) {
            keyRow = model;
            keyModel.textContent = `${model.Name} \u00b7 ${serviceName(model.Provider)} \u00b7 key \u2026${model.KeyHint || ''}`;
            newKeyInput.value = '';
            show(keyMessage, '', false);
            keyDialog.showModal();
        };

        const digiRow = function () {
            const configuration = state.digi.ok ? state.digi.data : null;
            if (!configuration || !configuration.Enabled) {
                return null;
            }

            // The user's own models are listed there too, as own:<id>; this row is DiGi's alone.
            const providers = (configuration.Providers || []).filter(function (item) { return !String(item.Name).startsWith('own:'); });
            if (providers.length === 0) {
                return null;
            }

            const provider = providers.find(function (item) { return item.Name === configuration.DefaultProviderName; }) || (providers.length === 1 ? providers[0] : null);
            const own = models().find(function (item) { return item.IsDefault; });

            const row = element('li', 'digi-model-row');
            const body = element('div', 'digi-model-body');
            const head = element('div', 'digi-model-head');
            head.append(element('strong', '', 'DiGi'));
            if (state.models.ok && !own) {
                head.append(element('span', 'digi-node-default', 'Default'));
            }

            // With an own default the host names that one as its default, so DiGi's model is known only when it is the one DiGi offers.
            const details = provider ? [shortened(provider.DisplayName || provider.Name)] : [];
            details.push('provided by DiGi');
            body.append(head, element('p', 'digi-model-detail', details.join(' \u00b7 ')));
            row.append(body);
            if (own) {
                const actions = element('div', 'digi-model-actions');
                actions.append(button('Set as default', function () { changeDefault(own.Id, false); }));
                row.append(actions);
            }

            return row;
        };

        const modelRow = function (model, hasDigiRow) {
            const isCloud = model.Kind === kindCloud;
            const row = element('li', 'digi-model-row');
            const body = element('div', 'digi-model-body');

            const head = element('div', 'digi-model-head');
            const name = element('strong', '', shortened(model.Name));
            name.title = model.Name || '';
            head.append(name);

            const modelName = element('p', 'digi-model-detail');
            modelName.title = model.Model || '';
            let isUnusable = false;
            if (isCloud) {
                modelName.textContent = `${serviceName(model.Provider)} \u00b7 ${shortened(model.Model)} \u00b7 key \u2026${model.KeyHint || ''}`;
                // Unusable only after the list of services was read and does not hold this one.
                isUnusable = state.services.ok && !services().some(function (item) { return item.Name === model.Provider; });
            } else {
                const machine = machineName(model.NodeId);
                modelName.textContent = machine === null
                    ? `Machine removed \u00b7 ${shortened(model.Model)}`
                    : `${shortened(model.Model)} on ${machine}`;
            }

            if (model.IsDefault) {
                head.append(element('span', 'digi-node-default', 'Default'));
            }

            body.append(head, modelName);
            row.append(body);

            const facts = [testResults[model.TestResult] || 'Not tested'];
            if (testResults[model.TestResult] && formatDay(model.TestedAt)) {
                facts.push(`tested ${formatDay(model.TestedAt)}`);
            }

            facts.push(formatDay(model.LastUsedAt) ? `last used ${formatDay(model.LastUsedAt)}` : 'never used');
            body.append(element('p', 'digi-model-facts', facts.join(' \u00b7 ')));

            if (isUnusable) {
                body.append(element('p', 'digi-model-facts text-danger', `${model.Provider} is no longer offered, so this model cannot be used.`));
            }

            const actions = element('div', 'digi-model-actions');
            const running = tests.get(model.Id);
            if (running) {
                actions.append(element('span', 'digi-model-testing', 'Testing\u2026 (up to 2 minutes)'));
                actions.append(button('Cancel', function () { running.abort(); }));
            } else {
                if (!model.IsDefault && !isUnusable) {
                    actions.append(button('Set as default', function () { changeDefault(model.Id, true); }));
                }

                // The DiGi row clears an own default; where there is none, the default's own row does.
                if (model.IsDefault && !hasDigiRow) {
                    actions.append(button('Remove default', function () { changeDefault(model.Id, false); }));
                }

                if (!isUnusable) {
                    actions.append(button('Test', function () { askAndTest(model); }));
                    if (isCloud) {
                        actions.append(button('Replace key', function () { openKeyDialog(model); }));
                    }
                }

                actions.append(button('Delete', function () { remove(model); }, 'settings-button-danger'));
            }

            row.append(actions);

            const note = notes.get(model.Id);
            if (note) {
                const line = element('p', note.isError ? 'digi-model-facts text-danger' : 'digi-model-facts', note.text);
                line.setAttribute('role', 'status');
                if (note.signIn) {
                    line.append(' ', signInLink());
                }

                body.append(line);
            }

            return row;
        };

        const renderList = function () {
            const rows = [];
            const digi = digiRow();
            if (digi) {
                rows.push(digi);
            }

            for (const model of models()) {
                rows.push(modelRow(model, !!digi));
            }

            listElement.replaceChildren(...rows);
            emptyElement.hidden = !state.models.ok || models().length > 0;
        };

        const renderLimits = function () {
            if (!state.settings.ok) {
                limitsElement.hidden = true;
                show(limitsStatus, `The limits could not be read (status ${state.settings.status}).`, true);
                return;
            }

            show(limitsStatus, '', false);
            limitsElement.hidden = false;

            const usage = (state.settings.data && state.settings.data.Usage) || [];
            const usageOf = function (isOwn) {
                return usage.find(function (item) { return item.OwnModel === isOwn; }) || { Messages: 0, Tokens: 0 };
            };

            const daily = setting(settingOwnDaily);
            const resets = dailyResetText();
            if (daily) {
                ownUsage.replaceChildren(digiUser.createMeter({ label: 'Messages today, your own models', used: usageOf(true).Messages, limit: daily.Value, note: resets }));
                const isOff = daily.Allowed < 1;
                limitForm.hidden = isOff;
                limitOff.hidden = !isOff;
                limitValue.min = String(Math.max(1, daily.Minimum));
                limitValue.max = String(daily.Allowed);
                limitRange.textContent = `${limitValue.min}\u2013${limitValue.max} messages a day`;
                if (document.activeElement !== limitValue) {
                    limitValue.value = String(daily.Value);
                }

                limitReset.hidden = daily.OwnValue === null || daily.OwnValue === undefined;
            } else {
                ownUsage.replaceChildren();
                limitForm.hidden = true;
            }

            // The limits only DiGi sets. The hour is counted by this site's assistant, not by the user service: a host
            // that does not answer HourMessages gets the limit without a bar.
            const meters = [];
            const add = function (key, options) {
                const item = setting(key);
                if (item) {
                    meters.push(digiUser.createMeter(Object.assign({ limit: item.Value }, options)));
                }
            };
            const hourMessages = state.digi.ok && state.digi.data ? state.digi.data.HourMessages : null;
            add('assistant.messagesPerHour', { label: 'Messages per hour, any model', used: Number.isFinite(hourMessages) ? hourMessages : null, note: 'Last 60 minutes on this site' });
            add('assistant.messagesPerDay', { label: 'Messages today, DiGi\u2019s model', used: usageOf(false).Messages, note: resets });
            add('assistant.tokensPerDay', { label: 'Tokens today, DiGi\u2019s model', used: usageOf(false).Tokens, note: resets, compact: true });
            add(settingMaximum, { label: 'Models of your own', used: state.models.ok ? models().length : null });
            otherLimits.replaceChildren(...meters);
        };

        const render = function () {
            if (state.models.ok) {
                show(statusElement, '', false);
            } else {
                show(statusElement, `Your models could not be read (status ${state.models.status}).`, true);
            }

            renderAdd();
            renderList();
            renderLimits();
        };

        // Every change and every finished test reads again: only the newest read is shown, and whoever waited
        // for an older one waits for that.
        const load = function () {
            const sequence = ++loadSequence;
            loadLatest = (async function () {
                const [modelsRead, settingsRead, nodesRead, servicesRead, digiRead] = await Promise.all([
                    read(`${baseUrl()}/user/models`),
                    read(`${baseUrl()}/user/assistant/settings`),
                    read(`${baseUrl()}/user/nodes`),
                    read(`${baseUrl()}/harness/harnesschat/services`),
                    read(`${baseUrl()}/harness/harnesschat/configuration`)
                ]);

                if (sequence !== loadSequence) {
                    return loadLatest;
                }

                state.models = modelsRead;
                state.settings = settingsRead;
                // The nodes relay may answer one object or a list holding one.
                state.nodes = { ok: nodesRead.ok, status: nodesRead.status, data: Array.isArray(nodesRead.data) ? nodesRead.data[0] : nodesRead.data };
                state.services = servicesRead;
                state.digi = digiRead;
                state.loaded = true;
                render();
            })();

            return loadLatest;
        };

        // --- Add a model ---

        const selectedService = function () {
            return services().find(function (item) { return item.Name === serviceSelect.value; }) || null;
        };

        const needsConfirmation = function () {
            return !models().some(function (item) { return item.Kind === kindCloud; });
        };

        const updateAddButtons = function () {
            fetchModelsButton.disabled = !serviceSelect.value || !keyInput.value.trim();
            saveButton.disabled = saving || !serviceSelect.value || !keyInput.value.trim() || !modelSelect.value || !nameInput.value.trim()
                || (needsConfirmation() && !confirmBox.checked);
        };

        const resetModelList = function () {
            fetchSequence++;
            modelSelect.replaceChildren();
            modelSelect.disabled = true;
            // A request whose answer will be dropped leaves no message behind.
            show(addMessage, '', false);
            updateAddButtons();
        };

        const showService = function () {
            const service = selectedService();
            const displayName = service ? service.DisplayName || service.Name : '';
            for (const target of addDialog.querySelectorAll('[data-role="service-name"]')) {
                target.textContent = displayName;
            }

            const isLink = !!service && /^https:\/\//i.test(service.KeyUri || '');
            keyLink.hidden = !isLink;
            if (isLink) {
                keyLink.href = service.KeyUri;
            }

            if (!nameTyped) {
                nameInput.value = service ? `My ${displayName}`.slice(0, shownNameLimit) : '';
            }

            // A confirmation is given for one service; another one asks again.
            confirmBox.checked = false;
            resetModelList();
        };

        const openAddDialog = function () {
            addForm.reset();
            nameTyped = false;
            serviceSelect.replaceChildren(...services().map(function (service) {
                const option = element('option', '', service.DisplayName || service.Name);
                option.value = service.Name;
                return option;
            }));
            privacy.hidden = !needsConfirmation();
            show(addMessage, '', false);
            showService();
            addDialog.showModal();

            // In the mode "Automatic on my machines" the page says so while a model is added (23 §6).
            smallWarning.hidden = true;
            readPermissions().then(function (result) {
                const assistant = ((result.permissions || {}).Subjects || []).find(function (subject) { return subject.Subject === 1; });
                smallWarning.hidden = !(assistant && assistant.Settings && assistant.Settings.Mode === 3);
            });
        };

        const fetchModels = async function () {
            resetModelList();
            const sequence = fetchSequence;
            show(addMessage, 'Asking the service for its models\u2026', false);
            fetchModelsButton.disabled = true;

            const result = await post(`${baseUrl()}/harness/harnesschat/models/available`, { provider: serviceSelect.value, key: keyInput.value.trim() });
            if (sequence !== fetchSequence || !addDialog.open) {
                return;
            }

            const names = ((result.data && result.data.Models) || []).filter(function (name) {
                return typeof name === 'string' && name.length > 0 && name.length <= modelNameLimit && !/[\u0000-\u001f\u007f-\u009f]/.test(name);
            });

            if (!result.ok && result.status !== 403 && refusalMessage(result)) {
                show(addMessage, refusalMessage(result), true);
            } else if (result.status === 422) {
                show(addMessage, 'The service refused this key.', true);
            } else if (result.status === 429) {
                show(addMessage, 'Too many tries this hour. Try again later.', true);
            } else if (!result.ok) {
                showFailure(addMessage, failureText(result.status, 'Reading the models'));
            } else if (names.length === 0) {
                show(addMessage, 'The service offered no model for this key.', true);
            } else {
                modelSelect.replaceChildren(...names.map(function (name) {
                    const option = element('option', '', shortened(name));
                    option.value = name;
                    return option;
                }));
                modelSelect.disabled = false;
                show(addMessage, '', false);
            }

            updateAddButtons();
        };

        const saveModel = async function (event) {
            event.preventDefault();
            if (saveButton.disabled) {
                return;
            }

            const opening = addOpening;
            const isOpen = function () { return opening === addOpening && addDialog.open; };
            // Said in the dialog while it is still the one that asked, else on the card.
            const fail = function (failure) {
                showFailure(isOpen() ? addMessage : statusElement, failure);
            };

            // What was sent cannot be taken back, so Cancel waits for the answer.
            saving = true;
            cancelButton.disabled = true;
            updateAddButtons();
            show(addMessage, '', false);

            const result = await post(`${baseUrl()}/user/models`, {
                kind: kindCloud,
                name: nameInput.value.trim(),
                provider: serviceSelect.value,
                model: modelSelect.value,
                key: keyInput.value
            });

            saving = false;
            cancelButton.disabled = false;

            if (!result.ok) {
                if (result.status === 409) {
                    await load();
                    fail({ text: isAtLimit() ? limitText() : 'A model with this name exists.', signIn: false });
                } else if (result.status === 503 || result.status === 0) {
                    fail({ text: 'A model cannot be added right now.', signIn: false });
                } else if (result.status === 400) {
                    fail({ text: 'The service refused these values. Check the name and the key.', signIn: false });
                } else {
                    fail(failureText(result.status, 'Adding a model'));
                }

                updateAddButtons();
                return;
            }

            // Escape can still close the dialog; a model added that way is not tested unasked.
            const isTested = isOpen();
            const id = result.data && (result.data.id || result.data.Id);
            if (isTested) {
                addDialog.close();
            }

            updateAddButtons();
            await load();
            if (id && isTested) {
                await runTest(id);
            }
        };

        const saveKey = async function (event) {
            event.preventDefault();
            // Kept here: closing the dialog while the request runs forgets keyRow.
            const row = keyRow;
            if (!row || keySaveButton.disabled) {
                return;
            }

            show(keyMessage, '', false);
            // One send per press: Enter does nothing either while the button is disabled.
            keySaveButton.disabled = true;
            const result = await post(`${baseUrl()}/user/models/update`, { id: row.Id, name: row.Name, model: row.Model, key: newKeyInput.value });
            keySaveButton.disabled = false;
            const isOpen = keyRow === row && keyDialog.open;
            if (!result.ok) {
                const failure = result.status === 400
                    ? { text: 'That key was refused. Check that it is the whole key.', signIn: false }
                    : failureText(result.status, 'Replacing the key', true);
                showFailure(isOpen ? keyMessage : statusElement, failure);
                return;
            }

            notes.set(row.Id, { text: 'Key replaced.', signIn: false, isError: false });
            if (isOpen) {
                keyDialog.close();
            }

            await load();
        };

        // --- Daily limit ---

        const saveLimit = async function (value) {
            show(limitMessage, '', false);
            const result = await post(`${baseUrl()}/user/assistant/settings`, { key: settingOwnDaily, value: value });
            if (!result.ok) {
                if (result.status === 400) {
                    show(limitMessage, `Give a value from ${limitValue.min} to ${limitValue.max}.`, true);
                } else {
                    showFailure(limitMessage, failureText(result.status, 'Changing the limit'));
                }

                return;
            }

            limitValue.blur();
            await load();
            show(limitMessage, 'Saved.', false);
        };

        addButton.addEventListener('click', openAddDialog);
        cancelButton.addEventListener('click', function () { addDialog.close(); });
        // Closing by any way, Escape included, forgets the key.
        addDialog.addEventListener('close', function () {
            addOpening++;
            keyInput.value = '';
            resetModelList();
        });
        addDialog.addEventListener('cancel', function (event) {
            if (saving) {
                event.preventDefault();
            }
        });
        serviceSelect.addEventListener('change', showService);
        keyInput.addEventListener('input', resetModelList);
        fetchModelsButton.addEventListener('click', fetchModels);
        modelSelect.addEventListener('change', updateAddButtons);
        nameInput.addEventListener('input', function () {
            nameTyped = true;
            updateAddButtons();
        });
        confirmBox.addEventListener('change', updateAddButtons);
        addForm.addEventListener('submit', saveModel);

        keyForm.addEventListener('submit', saveKey);
        keyCancel.addEventListener('click', function () { keyDialog.close(); });
        keyDialog.addEventListener('close', function () {
            newKeyInput.value = '';
            keyRow = null;
        });

        // A key typed and not sent yet: the dialogs forget it when they close, so it counts only while one is open.
        digiUser.registerUnsavedWork(function () { return !!(keyInput.value || newKeyInput.value); });

        limitForm.addEventListener('submit', function (event) {
            event.preventDefault();
            saveLimit(Number(limitValue.value));
        });
        limitReset.addEventListener('click', function () { saveLimit(null); });

        load();
    }

    digiUser.setupUserModels = setupUserModels;
})();
