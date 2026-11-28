import { z } from 'zod';
import { body, id, limit, remote, text } from '../core.ts';

const hash = z.string().regex(/^sha256:[0-9a-f]{64}$/);
const folder = z.object({ folder: text.optional(), account: text.optional() });

export const notes = {
  notes_list_folders: remote('notes', 'list-folders', 'List Apple Notes folders in an optional account.', 'read', folder.pick({ account: true })),
  notes_search: remote('notes', 'search-notes', 'Find notes by title or body. Returns note IDs.', 'read',
    folder.extend({ query: text, searchContent: z.boolean().default(true), limit })),
  notes_read: remote('notes', 'get-note-content', 'Read a note by ID, including the current content hash for edits.', 'read',
    z.object({ id })),
  notes_create: remote('notes', 'create-note', 'Create a plain-text note, preserving blank lines in its body.', 'write',
    folder.extend({ title: text, content: body }), args => ({ ...args, format: 'plaintext' })),
  notes_update: remote('notes', 'update-note', 'Replace a note body and optionally its title. Pass the content hash from the read.', 'write',
    z.object({ id, expectedContentHash: hash, title: text.optional(), content: body }),
    ({ title, content, ...args }) => ({ ...args, newTitle: title, newContent: content, format: 'plaintext' })),
  notes_delete: remote('notes', 'delete-note', 'Move the exact note revision to Recently Deleted.', 'delete',
    z.object({ id, expectedContentHash: hash })),
};
