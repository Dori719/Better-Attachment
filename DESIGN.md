# Better Attachment UI

This popup extends SillyTavern's existing interface. Its visual authority is the host application's popup, wand menu, `text_pole` inputs, `menu_button` buttons, Font Awesome icons, and `SmartTheme` variables.

The surface is a task interface: heading and explanation, filename search and type filter, explicit selection controls, attachments grouped by message, and a removal action with a selection count. Message sender, zero-based message ID, and a short text excerpt establish which attachment occurrence is being edited.

Use the host font and theme colors. Selection uses `SmartThemeQuoteColor`; quieter text mixes the body and background colors. Names wrap, the attachment list scrolls, and controls stack on small screens. Focus outlines and native checkboxes support keyboard use. Announce operation results through a live status region. Keep empty, filtered-empty, busy, generation, and chat-change states explicit.

The wand entry uses the host's native `div.list-group-item` markup with button semantics and keyboard activation. Keep its background transparent at rest, on hover, during touch activation, and while focused; reserve the outline for visible keyboard focus.

Image attachments show uncropped thumbnails with a separate View button, outside the selection label. Their native popup viewer fits the whole image by default and offers an actual-size scrollable view. Preserve the original image URL for local resources and animation. Loading and unavailable-image states remain readable, and returning to the attachment list preserves selections.
