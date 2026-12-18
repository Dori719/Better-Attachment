# Better Attachment UI

This popup extends SillyTavern's existing interface. Its visual authority is the host application's popup, wand menu, `text_pole` inputs, `menu_button` buttons, Font Awesome icons, and `SmartTheme` variables.

The surface is a task interface: heading and explanation, filename search and type filter, explicit selection controls, attachments grouped by message, and a removal action with a selection count. Message sender, zero-based message ID, and a short text excerpt establish which attachment occurrence is being edited.

Use the host font and theme colors. Selection uses `SmartThemeQuoteColor`; quieter text mixes the body and background colors. Names wrap, the attachment list scrolls, and controls stack on small screens. Focus outlines and native checkboxes support keyboard use. Announce operation results through a live status region. Keep empty, filtered-empty, busy, generation, and chat-change states explicit.
