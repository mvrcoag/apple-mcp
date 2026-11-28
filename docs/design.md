# Design

The repo owns the tool names, input validation, app-specific routing, and response envelope. Each app has a separate catalog and stdio process. A client can register a single app or any combination of the six.

```mermaid
flowchart LR
  C[MCP client] -->|stdio| T[App tool]
  T --> V[Validate and route]
  V -->|argv| R[remindctl or imsg]
  V -->|argv and JSON| A[Calendar AppleScript]
  V -->|read-only SQL| D[Local WhatsApp store]
  V -->|stdio| M[Local Notes, Mail, or WhatsApp MCP]
  V -->|loopback HTTP| W[Patched WhatsApp media endpoint]
  R --> O[Structured MCP result]
  A --> O
  D --> O
  M --> O
  W --> O
  O --> C
```

Tool arguments remain structured until the adapter boundary. Native commands get argument arrays. Calendar gets JSON as a script argument. The WhatsApp store uses bound SQLite parameters and opens the database read-only. Attachment secrets and media keys stay out of message results.

Mail and Notes reuse the local services that already handle macOS integration. For Notes, the upstream revision hash protects edits and deletes from overwriting a newer version. Mail uses native Mail.app access and preserves any configured upstream restriction on sends or writes. WhatsApp sends preserve the local bridge's account session and report the bridge outcome. Downloads call the patched loopback endpoint and verify that its result is in the configured store and named for the requested message. Read calls use the same bridge's SQLite database directly so callers get durable chat and message identifiers.

Errors are returned with MCP's `isError` flag. Client cancellation propagates to the local command or upstream MCP. The suite does not retry writes automatically. When a caller wants to retry after an uncertain outcome, use the relevant read tool to check the state first.

## Tests

The fixture suite connects an MCP client to a process over stdio. It checks the tool catalog, argument mapping, invalid input, reported errors, and the actual read-only WhatsApp query logic against a disposable SQLite database. The live checks start the same servers a client uses and report only test steps. They exercise reads on the Mac and verify cleanup of disposable writes when explicitly enabled.
