# Apple MCP suite

Six independently enabled MCP servers for WhatsApp, Apple Notes, Apple Mail, Reminders, Messages, and Calendar. They run over stdio on the Mac that has the app data and permissions.

## Set up

1. Install Node.js 22.18 or later, then run `npm ci`.
2. Make `remindctl` and `imsg` available on the MCP client's PATH. Grant Reminders access to `remindctl` and Full Disk Access to the process that reads Messages history. Enable macOS Automation for the processes that control Mail, Notes, Calendar, or Messages.
3. Copy the server entries you want from [the client config example](docs/mcp.example.json). Replace the example absolute paths and use the MCP client's normal syntax for a local stdio server. For a remote client, run the server on the Mac through its supported local-process connection.
4. Set `APPLE_MCP_WHATSAPP_DB` to the bridge's local `messages.db`. For sends, set `APPLE_MCP_WHATSAPP_COMMAND` to the existing local WhatsApp MCP command. Run the bridge on loopback or behind a firewall that blocks access from other devices. The baseline bridge API has no authentication.
5. For attachment downloads, apply the [bridge patch](docs/patches/whatsapp-bridge-download.patch) from the existing bridge's `whatsapp-bridge` directory with `git apply /absolute/path/to/apple-mcp/docs/patches/whatsapp-bridge-download.patch`, then rebuild and restart that bridge. The patch binds to loopback and adds a download endpoint that verifies file hashes and caches attachments by message. If the bridge listens on a port other than 8080, set `APPLE_MCP_WHATSAPP_DOWNLOAD_PORT`.

Notes and Mail start the pinned local `apple-notes-mcp` and `apple-mail-mcp` packages on demand. Set `APPLE_MCP_NOTES_COMMAND` or `APPLE_MCP_MAIL_COMMAND` to a JSON object with `command`, `args`, and optional `cwd` to point at an existing local install. The Mail adapter uses Mail.app and preserves the upstream's configured `APPLE_MAIL_MCP_MODE`. The process that launches this project must be allowed to run macOS Automation. Repo files can be shared. Keep machine paths, databases, sessions, and credentials in local configuration.

## Tools

| Server | Tools |
| --- | --- |
| Calendar | `calendar_list_calendars`, `calendar_list_events`, `calendar_search`, `calendar_read`, `calendar_create`, `calendar_update`, `calendar_delete` |
| Mail | `mail_list_mailboxes`, `mail_list_messages`, `mail_search`, `mail_read`, `mail_create_draft`, `mail_send`, `mail_reply`, `mail_list_attachments` |
| Messages | `messages_list_chats`, `messages_history`, `messages_search`, `messages_send` |
| Notes | `notes_list_folders`, `notes_search`, `notes_read`, `notes_create`, `notes_update`, `notes_delete` |
| Reminders | `reminders_list_lists`, `reminders_list`, `reminders_search`, `reminders_read`, `reminders_create`, `reminders_update`, `reminders_complete`, `reminders_delete` |
| WhatsApp | `whatsapp_search_contacts`, `whatsapp_list_chats`, `whatsapp_list_messages`, `whatsapp_message_context`, `whatsapp_send_text`, `whatsapp_send_file`, `whatsapp_send_voice`, `whatsapp_download_attachment` |

Each name maps to one workflow. For example, find a WhatsApp chat with `whatsapp_list_chats`, pass its ID as `chatId` to `whatsapp_list_messages`, then use a message ID with the same chat ID to read its context or download an attachment. To edit a note, pass the ID and `contentHash` from `notes_read` as `id` and `expectedContentHash`.

Successful calls return their result in `structuredContent.data` and as text for clients without structured rendering. If a write times out, check its state in the app before retrying.

## Current limits

- Calendar uses exact, unique calendar names. AppleScript returns the events exposed by Calendar, which can include recurrence rules on series masters. The adapter does not expand recurrence instances or manage invitations. Dates for event searches and writes require a UTC offset.
- Calendar scans across multiple accounts can take longer than a client's default tool timeout. Use a single calendar for faster reads, or allow up to 90 seconds for multi-calendar queries.
- Messages sends to a specific conversation, phone number, or email. WhatsApp sends to a phone number or chat JID. Quoted replies depend on the underlying clients and the suite currently exposes conversation sends. The installed `imsg` CLI rejects search terms and message bodies that start with a hyphen.
- WhatsApp reads reflect the bridge's local sync state. A file must be accessible on the same Mac before the suite can send it. The patched bridge stores verified downloads alongside the database in `mcp-media-v2`.
- Notes body updates replace the existing body. The Notes server may refuse the update if it cannot preserve rich content. Mail search covers sender, subject, dates, and read status through Mail.app. Use a date window to narrow search results. A Mail reply creates a draft unless `send` is explicitly true.

## Verify

```sh
npm run check
npm test
node scripts/verify-live.ts
```

The fixture suite has no dependence on the live apps. The live script redacts account records and runs reads by default. Add `--write-test` only when you want it to create, verify, and remove disposable items in Notes, Reminders, and Calendar. You can pass app names to select checks. Run Calendar checks outside any sandbox that blocks macOS Automation. Set `APPLE_MCP_TEST_CALENDAR` to choose the disposable event's calendar.

See [the design](docs/design.md) for the adapter boundaries, [the baseline inventory](BASELINE.md) for the source integrations, and [the verification image](docs/verification.png) for the recorded test run.
