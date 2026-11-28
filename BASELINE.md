# Local integration baseline

| App | Existing integration | How the suite uses it |
| --- | --- | --- |
| WhatsApp | Local MCP launched by `uv`, with a local bridge and SQLite store | The new read adapter queries the bridge store for chats, messages, context, and contact matches. Send tools call the local MCP. Attachment downloads use the confined loopback endpoint added by the included bridge patch. |
| Apple Notes | Local `apple-notes-mcp` 2.15.1 | Maps folder listing, search, note reads, and revision-checked writes to the local MCP. |
| Apple Mail | Local `apple-mail-mcp` 2.20.65 | Maps mailbox and message reads, drafts, and native Mail.app sends and replies to the local MCP. |
| Apple Reminders | `remindctl` 0.3.1 | Builds JSON CLI calls for listing, reading, searching, creating, editing, completing, and deleting reminders. |
| Messages | `imsg` 0.11.1 | Builds JSON CLI calls for conversations, history, search, and sending. |
| Apple Calendar | `/usr/bin/osascript` with Calendar's native scripting dictionary | Runs the suite's JavaScript for Automation script on the local Calendar app. |
