# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Product Purpose

A SillyTavern extension that adds a wand-menu popup to find message attachments, let the user select attachments, and edit the messages to remove those attachments.

## Operating Context

Runs inside SillyTavern character and group chats. The user supplies the chat and its attachments. The extension is plain browser JavaScript and CSS, distributed as a SillyTavern extension with a manifest.

## Capabilities and Constraints

The requested workflow is locate, select, remove, and save. The popup inherits SillyTavern's controls and the user's theme. It edits message attachment data; message text and uploaded server files are preserved. All processing stays inside the existing SillyTavern session.
