# Better Attachment for SillyTavern

Find and remove attachments from messages in the current chat, all from the wand menu.

## Install

For a local installation, copy this folder into `public/scripts/extensions/third-party/Better-Attachment/` in your SillyTavern installation and reload. The folder must contain `manifest.json`, `index.js`, `attachments.js`, and `style.css` directly.

Requires SillyTavern **1.13.4 or newer**. There is no build step, server plugin, or Extras API requirement.

Once the extension files have been published to this GitHub repository, you can also use **Extensions → Install extension** with:

```text
https://github.com/Dori719/Better-Attachment
```

Reload SillyTavern after installation.

## Use

1. Open a character or group chat.
2. Open the **wand menu → Message attachments**.
3. Select attachments individually, or search/filter and use **Select shown**.
4. Click **Remove selected**. The extension updates the messages, refreshes their attachments, and asks SillyTavern to save the chat.

Selections stay selected when filtered out; the selection count tells you how many are hidden. **Clear selection** clears every selection. Closing the popup without clicking Remove makes no changes.

Images have a thumbnail and a **View** button. Open one to see the full image in a popup, then use **Actual size (100%)** to inspect details by scrolling or **Fit to window** to see the whole image. **Back to attachments** returns to the list with your selections intact. Viewing an image does not select it for removal.

Supports files, images, video, and audio in modern attachment lists, plus older single-file/image/video fields and image swipes. It scans the entire current chat, including messages that are not currently visible. Message numbers match SillyTavern's zero-based message IDs.

Removal edits attachment data on the messages and their active swipe copies. Message text stays intact, and uploaded files stay on the server so that other chats can still use them. Inactive alternative message swipes, Markdown/HTML embedded in message text, and Data Bank attachments are outside this extension's scope.

Finish any active reply or open message edit before removing attachments. If the chat changes while the popup is open, reopen it in the intended chat. Saving uses SillyTavern's own save mechanism and connection-error notifications.

## Development

```sh
npm test
npm run check
```

The tests use Node's built-in test runner; there are no runtime or development dependencies.
