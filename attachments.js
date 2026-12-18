// SillyTavern's modern singular fields are non-configurable compatibility getters.
// Inspect descriptors so scanning neither invokes nor attempts to delete them.
const ATTACHMENT_KEYS = [
    'file', 'files', 'fileLength', 'image', 'image_swipes', 'video', 'audio',
    'media', 'media_index', 'media_display', 'inline_image', 'title', 'append_title',
];

function ownValue(object, key) {
    return Object.getOwnPropertyDescriptor(object, key)?.value;
}

function deleteValue(object, key) {
    const descriptor = Object.getOwnPropertyDescriptor(object, key);
    if (descriptor?.configurable) delete object[key];
}

function fileName(url, fallback) {
    if (typeof url !== 'string' || url.startsWith('data:')) return fallback;
    const lastPart = url.split(/[?#]/, 1)[0].split(/[\\/]/).pop();
    try {
        return decodeURIComponent(lastPart) || fallback;
    } catch {
        return lastPart || fallback;
    }
}

function attachmentKind(value, fallback = 'file') {
    const type = typeof value === 'string' ? value.toLowerCase() : '';
    return ['image', 'video', 'audio'].find(kind => type === kind || type.startsWith(`${kind}/`)) || fallback;
}

/** Collect actual message attachments, including messages outside the rendered chat window. */
export function collectAttachments(chat) {
    const entries = [];
    if (!Array.isArray(chat)) return entries;

    chat.forEach((message, messageIndex) => {
        const extra = message?.extra;
        if (!extra || typeof extra !== 'object') return;

        function add(source, index, value, kind, url) {
            if (!value || (typeof value !== 'object' && typeof value !== 'string')) return;
            const metadata = typeof value === 'object' ? value : {};
            const name = metadata.name || metadata.title || fileName(url, `${kind[0].toUpperCase()}${kind.slice(1)} attachment`);
            entries.push({
                id: JSON.stringify([messageIndex, source, index, url || '', name]),
                message, messageIndex, extra, source, index, value, kind, url,
                swipeId: message.swipe_id,
                name: String(name),
                size: Number.isFinite(metadata.size) && metadata.size >= 0 ? metadata.size : null,
                author: String(message.name || (message.is_user ? 'You' : 'Character')),
                excerpt: String(message.mes || '').replace(/\s+/g, ' ').trim().slice(0, 160),
            });
        }

        const files = ownValue(extra, 'files');
        if (Array.isArray(files)) {
            files.forEach((file, index) => add('files', index, file, 'file', file?.url));
        }
        const media = ownValue(extra, 'media');
        if (Array.isArray(media)) {
            media.forEach((item, index) => add('media', index, item, attachmentKind(item?.type), item?.url));
        }
        const file = ownValue(extra, 'file');
        if (file) add('file', 0, file, 'file', file.url);

        const image = ownValue(extra, 'image');
        const imageSwipes = ownValue(extra, 'image_swipes');
        const images = new Set([image, ...(Array.isArray(imageSwipes) ? imageSwipes : [])]);
        for (const url of images) {
            if (typeof url === 'string' && url) add('image', 0, url, 'image', url);
        }
        for (const kind of ['video', 'audio']) {
            const url = ownValue(extra, kind);
            if (typeof url === 'string' && url) add(kind, 0, url, kind, url);
        }
    });
    return entries;
}

/** Use the original image URL so local host resources and animated images still work. */
export function getImageSource(entry) {
    if (typeof entry?.url !== 'string' || !entry.url.trim()) return null;
    const source = entry.url.trim();
    let url;
    try {
        url = new URL(source, 'https://attachment.invalid/');
    } catch {
        return null;
    }
    if (url.protocol === 'data:') return /^data:image\//i.test(source) ? source : null;
    if (!['http:', 'https:', 'blob:'].includes(url.protocol)) return null;
    const types = [entry.value?.type, entry.value?.mimeType, entry.value?.mime_type];
    const isImage = entry.kind === 'image' || types.some(type => attachmentKind(type) === 'image')
        || /\.(avif|bmp|gif|jpe?g|png|svg|webp)$/i.test(url.pathname);
    return isImage ? source : null;
}

function entryIsCurrent(chat, entry) {
    if (chat[entry.messageIndex] !== entry.message || entry.message.extra !== entry.extra
        || entry.message.swipe_id !== entry.swipeId) return false;
    const current = ownValue(entry.extra, entry.source);
    if (entry.source === 'image') {
        const swipes = ownValue(entry.extra, 'image_swipes');
        return current === entry.url || (Array.isArray(swipes) && swipes.includes(entry.url));
    }
    const value = ['files', 'media'].includes(entry.source) ? current?.[entry.index] : current;
    return value === entry.value && (typeof value !== 'object' || value?.url === entry.url);
}

function removeFromExtra(extra, entries) {
    for (const key of ['files', 'media']) {
        const removedIndices = new Set(entries.filter(entry => entry.source === key).map(entry => entry.index));
        if (!removedIndices.size) continue;
        const previous = ownValue(extra, key);
        const remaining = previous.filter((_, index) => !removedIndices.has(index));
        extra[key] = remaining;
        if (key === 'media' && remaining.length) {
            const current = Number.isInteger(extra.media_index) ? extra.media_index : 0;
            const retained = previous.map((_, index) => index).filter(index => !removedIndices.has(index));
            const nextIndex = retained.findIndex(index => index >= current);
            extra.media_index = nextIndex < 0 ? remaining.length - 1 : nextIndex;
        }
    }

    for (const key of ['file', 'video', 'audio']) {
        if (entries.some(entry => entry.source === key)) deleteValue(extra, key);
    }

    const removedImages = new Set(entries.filter(entry => entry.source === 'image').map(entry => entry.url));
    if (removedImages.size) {
        const swipes = ownValue(extra, 'image_swipes');
        const remaining = Array.isArray(swipes) ? swipes.filter(url => !removedImages.has(url)) : [];
        if (Array.isArray(swipes)) {
            if (remaining.length) extra.image_swipes = remaining;
            else deleteValue(extra, 'image_swipes');
        }
        if (removedImages.has(ownValue(extra, 'image'))) {
            if (remaining.length) extra.image = remaining[0];
            else deleteValue(extra, 'image');
        }
    }

    if (entries.some(entry => entry.kind === 'file')) deleteValue(extra, 'fileLength');

    const hasMedia = ownValue(extra, 'media')?.length || ownValue(extra, 'image')
        || ownValue(extra, 'image_swipes')?.length || ownValue(extra, 'video') || ownValue(extra, 'audio');
    if (!hasMedia) {
        for (const key of ['media_index', 'media_display', 'inline_image', 'title', 'append_title']) {
            deleteValue(extra, key);
        }
    }
}

/**
 * Remove exactly the selected occurrences. Validate the whole selection before editing.
 * Returns an attachment-only rollback for callers whose save fails.
 */
export function removeAttachments(chat, selected) {
    const entries = [...new Map(selected.map(entry => [entry.id, entry])).values()];
    if (entries.some(entry => !entryIsCurrent(chat, entry))) {
        throw new Error('The attachments changed. Refresh the list and select them again.');
    }

    const snapshots = new Map();
    const changedMessages = new Map();
    function remember(extra) {
        if (!snapshots.has(extra)) {
            snapshots.set(extra, new Map(ATTACHMENT_KEYS.map(key => [key, Object.getOwnPropertyDescriptor(extra, key)])));
        }
    }
    function rollback() {
        for (const [extra, descriptors] of snapshots) {
            for (const [key, descriptor] of descriptors) {
                if (descriptor) Object.defineProperty(extra, key, descriptor);
                else deleteValue(extra, key);
            }
        }
    }

    try {
        for (const entry of entries) changedMessages.set(entry.messageIndex, entry.message);
        for (const [messageIndex, message] of changedMessages) {
            remember(message.extra);
            removeFromExtra(message.extra, entries.filter(entry => entry.messageIndex === messageIndex));

            // The active swipe has a saved copy of extra; keep its attachments in sync.
            const swipe = message.swipe_info?.[message.swipe_id];
            if (swipe?.extra && swipe.extra !== message.extra && typeof swipe.extra === 'object') {
                remember(swipe.extra);
                for (const key of ATTACHMENT_KEYS) {
                    const descriptor = Object.getOwnPropertyDescriptor(message.extra, key);
                    if (descriptor && 'value' in descriptor) {
                        Object.defineProperty(swipe.extra, key, { ...descriptor, value: structuredClone(descriptor.value) });
                    } else {
                        deleteValue(swipe.extra, key);
                    }
                }
            }
        }
    } catch (error) {
        rollback();
        throw error;
    }

    return { removed: entries.length, changedMessages, rollback };
}

export function formatSize(bytes) {
    if (bytes === null || !Number.isFinite(bytes) || bytes < 0) return '';
    if (bytes < 1024) return `${bytes} B`;
    const unit = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), 3);
    return `${(bytes / (1024 ** unit)).toLocaleString(undefined, { maximumFractionDigits: 1 })} ${['B', 'KB', 'MB', 'GB'][unit]}`;
}
