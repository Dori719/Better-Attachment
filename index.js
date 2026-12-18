import { collectAttachments, formatSize, getImageSource, removeAttachments } from './attachments.js';

const MENU_ID = 'better_attachment_menu';
const KIND_LABELS = { file: 'File', image: 'Image', video: 'Video', audio: 'Audio' };
const KIND_ICONS = { file: 'fa-file-lines', image: 'fa-image', video: 'fa-film', audio: 'fa-file-audio' };
let activePopup = null;
let generationActive = false;

function getContext() {
    return globalThis.SillyTavern.getContext();
}

function element(tag, className = '', text = '') {
    const node = document.createElement(tag);
    node.className = className;
    if (text) node.textContent = text;
    return node;
}

function button(text, className = '') {
    const node = element('button', `menu_button ${className}`, text);
    node.type = 'button';
    return node;
}

function icon(className) {
    const node = element('i', `fa-solid ${className}`);
    node.setAttribute('aria-hidden', 'true');
    return node;
}

function chatIdentity(context) {
    return JSON.stringify([context.groupId ?? null, context.characterId ?? null, context.chatId ?? context.getCurrentChatId?.() ?? null]);
}

function isGenerating() {
    return generationActive;
}

async function showImagePreview(entry, source) {
    const context = getContext();
    const root = element('section', 'ba-manager ba-image-viewer');
    const header = element('header', 'ba-header');
    const heading = element('h3', 'ba-image-title', entry.name);
    heading.id = 'ba-image-heading';
    heading.title = entry.name;
    header.append(heading, element('p', 'ba-metadata', `${entry.author} · Message #${entry.messageIndex}`));

    const toolbar = element('div', 'ba-image-toolbar');
    const dimensions = element('span', 'ba-metadata');
    const zoom = button('Actual size (100%)', 'ba-image-zoom');
    zoom.disabled = true;
    zoom.setAttribute('aria-pressed', 'false');
    toolbar.append(dimensions, zoom);

    const stage = element('div', 'ba-image-stage');
    stage.tabIndex = 0;
    stage.setAttribute('role', 'region');
    stage.setAttribute('aria-label', 'Image preview. In actual size, scroll to see the full image.');
    stage.setAttribute('aria-busy', 'true');
    const image = element('img', 'ba-full-image');
    image.alt = entry.name;
    image.decoding = 'async';
    image.hidden = true;
    const state = element('p', 'ba-image-state', 'Loading image…');
    state.setAttribute('role', 'status');
    stage.append(image, state);
    root.append(header, toolbar, stage);

    image.addEventListener('load', () => {
        dimensions.textContent = `${image.naturalWidth} × ${image.naturalHeight}`;
        stage.setAttribute('aria-busy', 'false');
        state.hidden = true;
        image.hidden = false;
        zoom.disabled = false;
    });
    image.addEventListener('error', () => {
        stage.setAttribute('aria-busy', 'false');
        state.textContent = 'This image could not be loaded. The file may be missing or unavailable.';
        state.hidden = false;
        image.hidden = true;
        zoom.disabled = true;
    });
    zoom.addEventListener('click', () => {
        const actualSize = stage.classList.toggle('ba-actual-size');
        zoom.textContent = actualSize ? 'Fit to window' : 'Actual size (100%)';
        zoom.setAttribute('aria-pressed', String(actualSize));
        stage.scrollTo(0, 0);
    });

    const popup = new context.Popup(root, context.POPUP_TYPE.TEXT, '', {
        wide: true,
        okButton: 'Back to attachments',
    });
    popup.dlg.classList.add('ba-popup', 'ba-image-popup');
    popup.dlg.setAttribute('aria-labelledby', heading.id);
    const shown = popup.show();
    image.src = source;
    await shown;
}

async function openAttachmentManager() {
    if (activePopup) {
        activePopup.dlg.focus();
        return;
    }

    const context = getContext();
    if (!context.chatId && !context.getCurrentChatId?.()) {
        globalThis.toastr?.info('Open a chat to manage its message attachments.', 'Better Attachment');
        return;
    }

    const identity = chatIdentity(context);
    const originalChat = context.chat;
    const selected = new Set();
    const subscriptions = [];
    let entries = [];
    let visibleEntries = [];
    let busy = false;
    let invalidated = false;
    let disposed = false;
    const checkboxes = new Map();

    const root = element('section', 'ba-manager');
    const header = element('header', 'ba-header');
    const heading = element('h3', '', 'Message attachments');
    heading.id = 'ba-heading';
    const description = element('p', 'ba-description', 'Choose attachments to remove from this chat. Message text and uploaded files are kept.');
    const count = element('p', 'ba-count');
    header.append(heading, description, count);

    const tools = element('div', 'ba-tools');
    const searchLabel = element('label', 'ba-search');
    const search = element('input', 'text_pole');
    search.type = 'search';
    search.placeholder = 'Search filename, sender, or message…';
    search.setAttribute('aria-label', 'Search attachments');
    searchLabel.append(search);
    const filter = element('select', 'text_pole ba-filter');
    filter.setAttribute('aria-label', 'Attachment type');
    for (const [value, label] of Object.entries({ all: 'All types', ...KIND_LABELS })) {
        const option = element('option', '', label);
        option.value = value;
        filter.append(option);
    }
    const refresh = button('Refresh', 'ba-refresh');
    refresh.prepend(icon('fa-arrows-rotate'));
    tools.append(searchLabel, filter, refresh);

    const selectionBar = element('div', 'ba-selection-bar');
    const selectLabel = element('label', 'ba-select-all');
    const selectAll = element('input');
    selectAll.type = 'checkbox';
    selectLabel.append(selectAll, document.createTextNode('Select shown'));
    const selectionCount = element('span', 'ba-selection-count');
    const clear = button('Clear selection', 'ba-clear');
    selectionBar.append(selectLabel, selectionCount, clear);

    const list = element('div', 'ba-list');
    list.setAttribute('aria-label', 'Attachments grouped by message');
    const empty = element('div', 'ba-empty');
    const emptyTitle = element('strong');
    const emptyDescription = element('p');
    empty.append(icon('fa-paperclip'), emptyTitle, emptyDescription);

    const footer = element('div', 'ba-footer');
    const status = element('p', 'ba-status');
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    const remove = button('Remove selected', 'ba-remove');
    remove.prepend(icon('fa-trash-can'));
    footer.append(status, remove);
    root.append(header, tools, selectionBar, list, empty, footer);

    function stillInChat() {
        const current = getContext();
        return !invalidated && current.chat === originalChat && chatIdentity(current) === identity;
    }

    function updateSelection() {
        const selectedShown = visibleEntries.filter(entry => selected.has(entry.id)).length;
        const hidden = selected.size - selectedShown;
        selectionCount.textContent = `${selected.size} selected${hidden ? ` · ${hidden} hidden by filters` : ''}`;
        selectAll.checked = visibleEntries.length > 0 && selectedShown === visibleEntries.length;
        selectAll.indeterminate = selectedShown > 0 && selectedShown < visibleEntries.length;
        selectAll.disabled = busy || invalidated || !visibleEntries.length;
        clear.disabled = busy || !selected.size;
        remove.disabled = busy || invalidated || !selected.size || isGenerating();
        remove.replaceChildren(icon('fa-trash-can'), document.createTextNode(busy ? 'Removing…' : `Remove selected${selected.size ? ` (${selected.size})` : ''}`));
        remove.title = isGenerating() ? 'Wait for the reply to finish before removing attachments.' : '';
        for (const [id, checkbox] of checkboxes) {
            checkbox.checked = selected.has(id);
            checkbox.disabled = busy || invalidated;
        }
    }

    function render() {
        const query = search.value.trim().toLocaleLowerCase();
        visibleEntries = entries.filter(entry => (filter.value === 'all' || entry.kind === filter.value)
            && `${entry.name} ${entry.author} ${entry.messageIndex} ${entry.excerpt} ${entry.url || ''}`.toLocaleLowerCase().includes(query));
        const messageCount = new Set(entries.map(entry => entry.messageIndex)).size;
        count.textContent = `${entries.length} attachment${entries.length === 1 ? '' : 's'} in ${messageCount} message${messageCount === 1 ? '' : 's'}${visibleEntries.length < entries.length ? ` · ${visibleEntries.length} shown` : ''}`;
        checkboxes.clear();
        const fragment = document.createDocumentFragment();
        let lastMessageIndex = null;
        let group;
        for (const entry of visibleEntries) {
            if (entry.messageIndex !== lastMessageIndex) {
                group = element('section', 'ba-message');
                const groupHeading = element('div', 'ba-message-heading');
                groupHeading.append(element('strong', 'ba-author', entry.author), element('span', 'ba-message-id', `Message #${entry.messageIndex}`));
                group.append(groupHeading);
                if (entry.excerpt) group.append(element('p', 'ba-excerpt', entry.excerpt));
                fragment.append(group);
                lastMessageIndex = entry.messageIndex;
            }

            const row = element('div', 'ba-attachment');
            const choice = element('label', 'ba-attachment-choice');
            const checkbox = element('input');
            checkbox.type = 'checkbox';
            checkbox.setAttribute('aria-label', `Select ${entry.name}, message ${entry.messageIndex}`);
            checkbox.addEventListener('change', () => {
                if (checkbox.checked) selected.add(entry.id);
                else selected.delete(entry.id);
                updateSelection();
            });
            checkboxes.set(entry.id, checkbox);
            const details = element('span', 'ba-attachment-details');
            const name = element('span', 'ba-name', entry.name);
            name.title = entry.name;
            const metadata = [KIND_LABELS[entry.kind], formatSize(entry.size)].filter(Boolean).join(' · ');
            details.append(name, element('span', 'ba-metadata', metadata));
            choice.append(checkbox, icon(KIND_ICONS[entry.kind]), details);
            row.append(choice);
            const imageSource = getImageSource(entry);
            if (imageSource) {
                const preview = button('', 'ba-preview');
                preview.title = 'View full image';
                preview.setAttribute('aria-label', `View image ${entry.name}, message ${entry.messageIndex}`);
                const thumbnail = element('img', 'ba-thumbnail');
                thumbnail.alt = '';
                thumbnail.loading = 'lazy';
                thumbnail.decoding = 'async';
                const fallback = icon('fa-image');
                fallback.hidden = true;
                thumbnail.addEventListener('error', () => {
                    thumbnail.hidden = true;
                    fallback.hidden = false;
                });
                thumbnail.src = imageSource;
                preview.append(thumbnail, fallback, element('span', '', 'View'));
                preview.addEventListener('click', async () => {
                    try {
                        await showImagePreview(entry, imageSource);
                    } catch (error) {
                        console.error('[Better Attachment]', error);
                        status.textContent = 'Could not open the image preview. Try again.';
                        status.classList.add('ba-error');
                    } finally {
                        if (preview.isConnected) preview.focus({ preventScroll: true });
                    }
                });
                row.append(preview);
            }
            group.append(row);
        }
        list.replaceChildren(fragment);
        list.hidden = !visibleEntries.length;
        empty.hidden = visibleEntries.length > 0;
        emptyTitle.textContent = entries.length ? 'No matching attachments' : 'No message attachments';
        emptyDescription.textContent = entries.length ? 'Try another search or choose a different type.' : 'Attachments added to messages in this chat will appear here.';
        updateSelection();
    }

    function rescan() {
        if (disposed || busy) return;
        if (!stillInChat()) {
            invalidated = true;
            selected.clear();
            status.textContent = 'The chat changed. Close this window and open it again in the chat you want to edit.';
            status.classList.add('ba-error');
            updateSelection();
            return;
        }
        entries = collectAttachments(originalChat);
        const available = new Set(entries.map(entry => entry.id));
        for (const id of selected) if (!available.has(id)) selected.delete(id);
        render();
    }

    search.addEventListener('input', render);
    filter.addEventListener('change', render);
    refresh.addEventListener('click', rescan);
    clear.addEventListener('click', () => { selected.clear(); updateSelection(); });
    selectAll.addEventListener('change', () => {
        for (const entry of visibleEntries) {
            if (selectAll.checked) selected.add(entry.id);
            else selected.delete(entry.id);
        }
        updateSelection();
    });

    remove.addEventListener('click', async () => {
        if (busy || !selected.size || isGenerating()) return;
        if (!stillInChat()) { rescan(); return; }
        // Preserve an open message editor rather than letting its stale copy restore an attachment.
        if (document.querySelector('#chat .mes .mes_edit_textarea')) {
            status.textContent = 'Finish editing the open message, then remove the attachments.';
            return;
        }

        busy = true;
        refresh.disabled = true;
        status.classList.remove('ba-error');
        status.textContent = 'Updating messages…';
        updateSelection();
        let transaction;
        let saved = false;
        try {
            transaction = removeAttachments(originalChat, entries.filter(entry => selected.has(entry.id)));
            await getContext().saveChat();
            saved = true;
            selected.clear();
            if (stillInChat()) {
                const current = getContext();
                for (const message of transaction.changedMessages.values()) {
                    const messageIndex = current.chat.indexOf(message);
                    if (messageIndex < 0) continue;
                    // Core re-renders its own file/media containers; it also handles unloaded messages.
                    current.updateMessageBlock(messageIndex, message, { rerenderMessage: false });
                    if (current.eventTypes.MESSAGE_UPDATED) {
                        await current.eventSource.emit(current.eventTypes.MESSAGE_UPDATED, messageIndex);
                    }
                }
                status.textContent = `Removed ${transaction.removed} attachment${transaction.removed === 1 ? '' : 's'} from ${transaction.changedMessages.size} message${transaction.changedMessages.size === 1 ? '' : 's'}.`;
            }
        } catch (error) {
            if (!saved) transaction?.rollback();
            console.error('[Better Attachment]', error);
            status.classList.add('ba-error');
            status.textContent = saved
                ? 'Attachments were removed. Close this window and reload the chat to refresh its display.'
                : `Could not remove attachments. ${error.message || 'Try again.'}`;
        } finally {
            busy = false;
            refresh.disabled = false;
            rescan();
        }
    });

    const popup = new context.Popup(root, context.POPUP_TYPE.TEXT, '', {
        wide: true,
        okButton: 'Close',
        allowVerticalScrolling: true,
        onClosing: () => !busy,
    });
    popup.dlg.classList.add('ba-popup');
    popup.dlg.setAttribute('aria-labelledby', heading.id);
    activePopup = popup;

    function subscribe(name, handler) {
        const type = context.eventTypes[name];
        if (!type) return;
        context.eventSource.on(type, handler);
        subscriptions.push([type, handler]);
    }
    for (const event of ['CHAT_CHANGED', 'CHAT_LOADED', 'MESSAGE_SENT', 'MESSAGE_RECEIVED', 'MESSAGE_UPDATED', 'MESSAGE_EDITED', 'MESSAGE_DELETED', 'MESSAGE_SWIPED', 'MESSAGE_FILE_EMBEDDED']) {
        subscribe(event, rescan);
    }
    for (const event of ['GENERATION_STARTED', 'GENERATION_ENDED', 'GENERATION_STOPPED']) {
        subscribe(event, updateSelection);
    }

    rescan();
    try {
        await popup.show();
    } finally {
        disposed = true;
        for (const [type, handler] of subscriptions) context.eventSource.removeListener(type, handler);
        activePopup = null;
    }
}

function initialize() {
    if (document.getElementById(MENU_ID)) return;
    const menu = document.getElementById('extensionsMenu');
    if (!menu) return;

    // Match native wand entries so themes and WebViews cannot add a button surface.
    const item = element('div', 'list-group-item flex-container flexGap5 ba-menu-item');
    item.setAttribute('role', 'button');
    item.tabIndex = 0;
    item.id = MENU_ID;
    item.title = 'Find and remove attachments from messages in the current chat';
    item.append(icon('fa-paperclip extensionsMenuExtensionButton'), element('span', '', 'Message attachments'));
    item.addEventListener('keydown', event => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) item.click();
    });
    item.addEventListener('click', () => {
        openAttachmentManager().catch(error => {
            console.error('[Better Attachment]', error);
            globalThis.toastr?.error('Could not open message attachments. See the browser console for details.', 'Better Attachment');
        });
    });
    menu.append(item);

    const context = getContext();
    const stopButton = document.getElementById('mes_stop');
    generationActive = Boolean(stopButton && stopButton.getClientRects().length);
    context.eventSource.on(context.eventTypes.GENERATION_STARTED, (_type, _options, dryRun) => {
        // Prompt-counting dry runs have no matching GENERATION_ENDED event.
        if (dryRun === true) return;
        generationActive = true;
    });
    context.eventSource.on(context.eventTypes.GENERATION_ENDED, () => { generationActive = false; });
    context.eventSource.on(context.eventTypes.GENERATION_STOPPED, () => { generationActive = false; });
}

globalThis.jQuery(initialize);
