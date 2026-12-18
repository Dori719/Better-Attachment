import assert from 'node:assert/strict';
import test from 'node:test';
import { collectAttachments, formatSize, getImageSource, removeAttachments } from '../attachments.js';

const file = (name = 'notes.txt', url = `/user/files/${name}`) => ({ name, url, size: 2048 });
const media = (url, type = 'image') => ({ url, type });
const message = extra => ({ name: 'Alice', mes: 'Keep this message exactly as written.', extra });

test('scans modern files and media throughout the chat, without changing it', () => {
    const chat = [message({}), message({ files: [file()], media: [media('/one.png'), media('/two.mp4', 'video'), media('/three.mp3', 'audio')] })];
    const before = structuredClone(chat);
    const entries = collectAttachments(chat);
    assert.deepEqual(entries.map(entry => entry.kind), ['file', 'image', 'video', 'audio']);
    assert.ok(entries.every(entry => entry.messageIndex === 1));
    assert.deepEqual(chat, before);
});

test('supports older single attachments and deduplicates the current image swipe', () => {
    const chat = [message({ file: file(), image: '/one.png', image_swipes: ['/one.png', '/two.png'], video: '/movie.mp4', audio: '/audio.mp3' })];
    assert.deepEqual(collectAttachments(chat).map(entry => entry.source), ['file', 'image', 'image', 'video', 'audio']);
});

test('does not invoke or delete modern non-configurable legacy aliases', () => {
    const extra = { files: [file()], media: [media('/one.png')] };
    for (const key of ['file', 'image', 'video']) {
        Object.defineProperty(extra, key, { get() { throw new Error('Compatibility getter invoked'); }, configurable: false });
    }
    const chat = [message(extra)];
    const entries = collectAttachments(chat);
    assert.equal(entries.length, 2);
    removeAttachments(chat, entries);
    assert.deepEqual(extra.files, []);
    assert.deepEqual(extra.media, []);
    assert.equal(Object.getOwnPropertyDescriptor(extra, 'file').configurable, false);
});

test('removes just the selected occurrence when a URL is shared across messages', () => {
    const shared = file();
    const chat = [message({ files: [shared, file('keep.txt')] }), message({ files: [shared] })];
    const result = removeAttachments(chat, [collectAttachments(chat)[0]]);
    assert.equal(result.removed, 1);
    assert.equal(result.changedMessages.size, 1);
    assert.deepEqual(chat[0].extra.files.map(item => item.name), ['keep.txt']);
    assert.equal(chat[1].extra.files[0], shared);
    assert.equal(chat[0].mes, 'Keep this message exactly as written.');
});

test('removes several array indices without accidentally removing their neighbors', () => {
    const chat = [message({ files: ['a', 'b', 'c', 'd'].map(name => file(name)) })];
    const entries = collectAttachments(chat);
    removeAttachments(chat, [entries[2], entries[0]]);
    assert.deepEqual(chat[0].extra.files.map(item => item.name), ['b', 'd']);
});

test('retains the selected gallery item when earlier media is removed', () => {
    const chat = [message({ media: ['/a.png', '/b.png', '/c.png'].map(url => media(url)), media_index: 2 })];
    removeAttachments(chat, [collectAttachments(chat)[0]]);
    assert.equal(chat[0].extra.media_index, 1);
    assert.equal(chat[0].extra.media[1].url, '/c.png');
});

test('chooses a valid remaining gallery item when the selected item is removed', () => {
    const chat = [message({ media: ['/a.png', '/b.png', '/c.png'].map(url => media(url)), media_index: 2 })];
    removeAttachments(chat, [collectAttachments(chat)[2]]);
    assert.equal(chat[0].extra.media_index, 1);
});

test('clears stale media metadata when the final media item is removed', () => {
    const chat = [message({ media: [media('/a.png')], media_index: 0, media_display: 'gallery', inline_image: false, title: 'Image title', append_title: true, reasoning: 'Keep reasoning' })];
    removeAttachments(chat, collectAttachments(chat));
    assert.deepEqual(chat[0].extra, { media: [], reasoning: 'Keep reasoning' });
});

test('clears the file content length cache without removing unrelated media', () => {
    const chat = [message({ file: file(), fileLength: 5000, image: '/a.png', title: 'Keep title' })];
    removeAttachments(chat, [collectAttachments(chat)[0]]);
    assert.equal(chat[0].extra.file, undefined);
    assert.equal(chat[0].extra.fileLength, undefined);
    assert.equal(chat[0].extra.image, '/a.png');
    assert.equal(chat[0].extra.title, 'Keep title');
});

test('updates the current legacy image when it is removed from image swipes', () => {
    const chat = [message({ image: '/a.png', image_swipes: ['/a.png', '/b.png'], inline_image: true })];
    removeAttachments(chat, [collectAttachments(chat)[0]]);
    assert.equal(chat[0].extra.image, '/b.png');
    assert.deepEqual(chat[0].extra.image_swipes, ['/b.png']);
    removeAttachments(chat, collectAttachments(chat));
    assert.deepEqual(chat[0].extra, {});
});

test('syncs the active saved swipe while preserving alternative swipes and their text', () => {
    const extra = { files: [file()], reasoning: 'Live reasoning' };
    const chat = [{ ...message(extra), swipe_id: 0, swipes: ['First response', 'Other response'], swipe_info: [{ extra: { ...structuredClone(extra), reasoning: 'Saved reasoning' } }, { extra: structuredClone(extra) }] }];
    const inactiveBefore = structuredClone(chat[0].swipe_info[1]);
    removeAttachments(chat, collectAttachments(chat));
    assert.deepEqual(chat[0].swipe_info[0].extra.files, []);
    assert.equal(chat[0].swipe_info[0].extra.reasoning, 'Saved reasoning');
    assert.deepEqual(chat[0].swipe_info[1], inactiveBefore);
    assert.deepEqual(chat[0].swipes, ['First response', 'Other response']);
});

test('rolls back attachment edits, including the saved swipe, without losing other edits', () => {
    const extra = { files: [file()], fileLength: 500, media: [media('/a.png')], inline_image: true };
    const chat = [{ ...message(extra), swipe_id: 0, swipe_info: [{ extra: structuredClone(extra) }] }];
    const before = structuredClone(chat);
    const result = removeAttachments(chat, collectAttachments(chat));
    chat[0].extra.reasoning = 'An unrelated later update';
    result.rollback();
    const { reasoning, ...rest } = chat[0].extra;
    assert.equal(reasoning, 'An unrelated later update');
    assert.deepEqual(rest, before[0].extra);
    assert.deepEqual(chat[0].swipe_info, before[0].swipe_info);
});

test('rejects a stale selection atomically when an attachment is replaced', () => {
    const chat = [message({ files: [file('one'), file('two')] })];
    const selected = collectAttachments(chat);
    chat[0].extra.files[1] = file('replacement');
    assert.throws(() => removeAttachments(chat, selected), /attachments changed/);
    assert.equal(chat[0].extra.files.length, 2);
});

test('rejects changed message IDs, swipes, and URLs before editing', () => {
    const chat = [message({ files: [file()] })];
    const selected = collectAttachments(chat);
    chat.unshift(message({}));
    assert.throws(() => removeAttachments(chat, selected), /attachments changed/);
    chat.shift();
    chat[0].swipe_id = 1;
    assert.throws(() => removeAttachments(chat, selected), /attachments changed/);
    delete chat[0].swipe_id;
    chat[0].extra.files[0].url = '/replacement';
    assert.throws(() => removeAttachments(chat, selected), /attachments changed/);
});

test('recovers all earlier message edits if a later attachment cannot be changed', () => {
    const chat = [message({ files: [file('one')] }), message(Object.freeze({ files: [file('two')] }))];
    const before = structuredClone(chat);
    assert.throws(() => removeAttachments(chat, collectAttachments(chat)), TypeError);
    assert.deepEqual(chat, before);
});

test('handles missing metadata, encoded filenames, and inline data URLs safely', () => {
    const chat = [null, {}, message(null), message({ files: [null, file('', '/files/a%20b.txt?download=1'), file('', '/files/bad%encoding.txt')], media: [media('data:image/png;base64,AAAA')] })];
    assert.deepEqual(collectAttachments(chat).map(entry => entry.name), ['a b.txt', 'bad%encoding.txt', 'Image attachment']);
    assert.deepEqual(collectAttachments(null), []);
});

test('duplicate selections remove one occurrence and empty selections do nothing', () => {
    const chat = [message({ file: file() })];
    const [entry] = collectAttachments(chat);
    assert.equal(removeAttachments(chat, [entry, entry]).removed, 1);
    assert.equal(removeAttachments(chat, []).removed, 0);
});

test('formats attachment sizes without inventing missing sizes', () => {
    assert.equal(formatSize(null), '');
    assert.equal(formatSize(-1), '');
    assert.equal(formatSize(0), '0 B');
    assert.equal(formatSize(1024), '1 KB');
    assert.equal(formatSize(1024 ** 2), '1 MB');
});

test('previews modern, legacy, and image file attachments without changing their removal kind', () => {
    const chat = [message({ media: [media('/user/images/no-extension', 'image')], image: '/legacy.webp', files: [file('photo.png', '/user/files/photo.PNG?download=1'), { ...file('upload', '/opaque-resource'), mimeType: 'image/jpeg' }, file()] })];
    const entries = collectAttachments(chat);
    assert.deepEqual(entries.map(getImageSource), ['/user/files/photo.PNG?download=1', '/opaque-resource', null, '/user/images/no-extension', '/legacy.webp']);
    assert.deepEqual(entries.map(entry => entry.kind), ['file', 'file', 'file', 'image', 'image']);
});

test('preserves original inline, blob, encoded, and remote image sources', () => {
    for (const url of ['data:image/gif;base64,R0lGODlh', 'blob:https://example.com/image-id', '/user/images/a%20b.png', 'https://example.com/photo.webp?token=abc#view']) {
        assert.equal(getImageSource({ kind: 'image', url }), url);
    }
});

test('does not try to preview non-images, missing URLs, or executable URL schemes', () => {
    for (const url of [null, undefined, '', '  ', 'javascript:alert(1)', 'file:///photo.png', 'data:text/html,<script>alert(1)</script>']) {
        assert.equal(getImageSource({ kind: 'image', url }), null);
    }
    assert.equal(getImageSource({ kind: 'video', url: '/movie.mp4' }), null);
    assert.equal(getImageSource({ kind: 'file', url: '/report.pdf' }), null);
});
