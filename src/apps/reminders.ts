import { z } from 'zod';
import { options, text, tool } from '../core.ts';
import type { Runtime } from '../core.ts';

// remindctl also accepts row numbers and abbreviated IDs. Use the full ID to avoid selecting a different reminder.
const reminderId = z.string().regex(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i, 'Use the full UUID returned by Reminders');
const listId = reminderId.optional();
const reference = z.object({ id: reminderId });
const fields = z.object({
  title: text, listId, notes: z.string().max(16_000).optional(), due: text.optional(),
  priority: z.enum(['none', 'low', 'medium', 'high']).optional(),
});

function run(runtime: Runtime, verb: string, args: string[] = []) {
  return runtime.command('remindctl', [verb, '--json', '--no-input', ...args]);
}

async function mutate(runtime: Runtime, verb: string, id: string, args: string[] = []) {
  const target = await run(runtime, 'info', [id]);
  if (target === null || typeof target !== 'object' || !('id' in target)
    || typeof target.id !== 'string' || target.id.toLowerCase() !== id.toLowerCase()) {
    throw new Error('Reminders did not resolve that exact ID.');
  }
  return run(runtime, verb, [id, ...args]);
}

export const reminders = {
  reminders_list_lists: tool('List reminder lists and their IDs.', 'read', z.object({}), runtime => run(runtime, 'list')),
  reminders_list: tool('List reminders in a specified list.', 'read',
    z.object({ listId: reminderId }), (runtime, args) => run(runtime, 'list', options({ 'list-id': args.listId }))),
  reminders_search: tool('Search reminder titles, notes, and URLs. By default only open reminders are returned.', 'read',
    z.object({ query: text, listId, includeCompleted: z.boolean().default(false) }),
    (runtime, args) => run(runtime, 'search', [...options({ 'list-id': args.listId, completed: args.includeCompleted }), '--', args.query])),
  reminders_read: tool('Read one reminder by full ID.', 'read', reference,
    (runtime, args) => run(runtime, 'info', [args.id])),
  reminders_create: tool('Create a reminder, optionally in a specific list and with a due date.', 'write', fields,
    (runtime, { listId, ...args }) => run(runtime, 'add', options({ ...args, 'list-id': listId }))),
  reminders_update: tool('Update a reminder. Set due to null to clear its due date.', 'write',
    fields.partial().extend({ id: reminderId, due: text.nullable().optional() }).refine(
      ({ id: _id, ...changes }) => Object.values(changes).some(value => value !== undefined), 'Supply at least one change'),
    (runtime, { id, listId, due, ...args }) => mutate(runtime, 'edit', id,
      options({ ...args, 'list-id': listId, due: due ?? undefined, 'clear-due': due === null }))),
  reminders_complete: tool('Mark a reminder complete by full ID.', 'write', reference,
    (runtime, args) => mutate(runtime, 'complete', args.id)),
  reminders_delete: tool('Delete a reminder by full ID.', 'delete', reference,
    (runtime, args) => mutate(runtime, 'delete', args.id, ['--force'])),
};
