// Owner: DiGi.GLTF.WebAPI (DiGi.GLTF.WebAPI/wwwroot/js/gltf-edit-panels.js). Edit this file ONLY here: every
// host receives a build-time copy (CopyGLTFViewerAssets target, DiGi.GLTF.WebAPI README.md), so an edit made
// in a copy is overwritten by the next build.
//
// DiGi.GLTF.WebAPI - the Create and Modify panels of the 3D View edit mode (DiGi.GLTF.WebAPI#3), rendered from a
// CommandRegistry: one icon button per group; a group with one command runs it on click; a group with several
// shows a corner marker and opens a drop-down flyout listing every command with its own icon and label (the
// Rhino toolbar flyout). Tooltip = label + command name; the running command's button is highlighted; Tab and
// Enter reach every button, arrow keys move in an open flyout and Esc closes it.

import { editIcon } from 'gltf-edit-icons';
import { CREATE_GROUPS, MODIFY_GROUPS } from 'gltf-edit-commands';

// Renders both panels into the host elements and returns { dispose() }.
// options: { createElementId, modifyElementId, registry, runner, createGroups?, modifyGroups? }
export function initEditPanels({ createElementId, modifyElementId, registry, runner, createGroups = CREATE_GROUPS, modifyGroups = MODIFY_GROUPS } = {}) {
    const panels = [];
    const create = document.getElementById(createElementId);
    if (create) {
        panels.push(renderPanel(create, 'Create', createGroups, registry, runner));
    }
    const modify = document.getElementById(modifyElementId);
    if (modify) {
        panels.push(renderPanel(modify, 'Modify', modifyGroups, registry, runner));
    }

    const onStart = (event) => panels.forEach((panel) => panel.highlight(event.detail?.name ?? null));
    const onEnd = () => panels.forEach((panel) => panel.highlight(null));
    runner?.addEventListener('commandstart', onStart);
    runner?.addEventListener('commandend', onEnd);

    const onDocumentPointerDown = (event) => {
        panels.forEach((panel) => panel.closeFlyoutsExcept(event.target));
    };
    // A fixed flyout would drift from its button: close it when anything scrolls or the window resizes.
    const onScrollOrResize = (event) => {
        panels.forEach((panel) => panel.closeFlyoutsExcept(event.target === document ? null : event.target));
    };
    document.addEventListener('pointerdown', onDocumentPointerDown, true);
    document.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);

    return {
        dispose() {
            runner?.removeEventListener('commandstart', onStart);
            runner?.removeEventListener('commandend', onEnd);
            document.removeEventListener('pointerdown', onDocumentPointerDown, true);
            document.removeEventListener('scroll', onScrollOrResize, true);
            window.removeEventListener('resize', onScrollOrResize);
            panels.forEach((panel) => panel.dispose());
        }
    };
}

function renderPanel(element, panelName, groupOrder, registry, runner) {
    const commands = registry.list(panelName);
    const groups = [...new Set([...groupOrder.filter((group) => commands.some((c) => c.group === group)), ...commands.map((c) => c.group)])];

    const grid = document.createElement('div');
    grid.className = 'gltf-edit-grid';
    grid.setAttribute('role', 'toolbar');
    grid.setAttribute('aria-label', `${panelName} tools`);

    const items = [];
    for (const group of groups) {
        const members = commands.filter((c) => c.group === group);
        const wrapper = document.createElement('div');
        wrapper.className = 'gltf-edit-group';

        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'gltf-edit-button';
        button.dataset.group = group;
        const single = members.length === 1;
        const label = single ? `${members[0].label} (${members[0].name})` : `${group}: ${members.map((c) => c.label).join(', ')}`;
        button.title = label;
        button.setAttribute('aria-label', single ? members[0].label : group);
        button.innerHTML = editIcon(single ? members[0].icon : `group${group}`);
        wrapper.appendChild(button);

        const item = { group, members, wrapper, button, flyout: null };
        if (single) {
            button.dataset.command = members[0].name;
            button.addEventListener('click', () => runner.start(members[0]));
        } else {
            button.classList.add('gltf-edit-button-flyout');
            button.setAttribute('aria-haspopup', 'menu');
            button.setAttribute('aria-expanded', 'false');

            const flyout = document.createElement('div');
            flyout.className = 'gltf-edit-flyout';
            flyout.setAttribute('role', 'menu');
            flyout.setAttribute('aria-label', group);
            flyout.hidden = true;
            for (const command of members) {
                const entry = document.createElement('button');
                entry.type = 'button';
                entry.className = 'gltf-edit-flyout-item';
                entry.setAttribute('role', 'menuitem');
                entry.dataset.command = command.name;
                entry.title = `${command.label} (${command.name})`;
                entry.innerHTML = `${editIcon(command.icon, 18)}<span>${escapeHtml(command.label)}</span>`;
                entry.addEventListener('click', () => {
                    close(item, true);
                    runner.start(command);
                });
                flyout.appendChild(entry);
            }
            flyout.addEventListener('keydown', (event) => onFlyoutKey(event, item));
            wrapper.appendChild(flyout);
            item.flyout = flyout;

            button.addEventListener('click', () => (item.flyout.hidden ? open(item) : close(item)));
            button.addEventListener('keydown', (event) => {
                if (event.key === 'ArrowDown') {
                    event.preventDefault();
                    open(item);
                }
            });
        }

        items.push(item);
        grid.appendChild(wrapper);
    }

    element.replaceChildren(grid);

    function open(item) {
        items.forEach((other) => other !== item && close(other));
        item.flyout.hidden = false;
        item.button.setAttribute('aria-expanded', 'true');
        // Fixed to the viewport below the button (a scrolling side panel would clip an absolute flyout),
        // shifted left or above to stay on screen.
        const button = item.button.getBoundingClientRect();
        const width = item.flyout.offsetWidth;
        const height = item.flyout.offsetHeight;
        const left = Math.max(4, Math.min(button.left, window.innerWidth - width - 4));
        const below = button.bottom + 4;
        const top = below + height > window.innerHeight - 4 ? Math.max(4, button.top - height - 4) : below;
        item.flyout.style.left = `${left}px`;
        item.flyout.style.top = `${top}px`;
        item.flyout.querySelector('button')?.focus();
    }

    function close(item, focusButton = false) {
        if (!item.flyout || item.flyout.hidden) {
            return;
        }
        item.flyout.hidden = true;
        item.button.setAttribute('aria-expanded', 'false');
        if (focusButton) {
            item.button.focus();
        }
    }

    function onFlyoutKey(event, item) {
        const entries = [...item.flyout.querySelectorAll('button')];
        const index = entries.indexOf(document.activeElement);
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            const next = (index + (event.key === 'ArrowDown' ? 1 : -1) + entries.length) % entries.length;
            entries[next].focus();
        } else if (event.key === 'Home' || event.key === 'End') {
            event.preventDefault();
            entries[event.key === 'Home' ? 0 : entries.length - 1].focus();
        } else if (event.key === 'Escape' || event.key === 'Tab') {
            if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
            }
            close(item, event.key === 'Escape');
        }
    }

    return {
        highlight(name) {
            for (const item of items) {
                const running = name !== null && item.members.some((c) => c.name === name);
                item.button.classList.toggle('gltf-edit-button-active', running);
                item.flyout?.querySelectorAll('button').forEach((entry) => entry.classList.toggle('gltf-edit-flyout-item-active', entry.dataset.command === name));
            }
        },
        closeFlyoutsExcept(target) {
            items.forEach((item) => {
                if (item.flyout && !(target instanceof Node && item.wrapper.contains(target))) {
                    close(item);
                }
            });
        },
        dispose() {
            element.replaceChildren();
        }
    };
}

function escapeHtml(text) {
    return String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
