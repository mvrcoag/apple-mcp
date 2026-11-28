import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { id, instant, limit, text, tool } from '../core.ts';
import type { Runtime } from '../core.ts';

const script = fileURLToPath(new URL('../native/calendar.js', import.meta.url));
const scope = z.object({ calendarName: text });
const reference = scope.extend({ eventId: id });
const fields = z.object({
  title: text, start: instant, end: instant, allDay: z.boolean().optional(),
  location: z.string().max(4_000).optional(), notes: z.string().max(12_000).optional(),
});
function ordered(args: { start?: string; end?: string }) {
  return !args.start || !args.end || Date.parse(args.start) < Date.parse(args.end);
}
async function run(runtime: Runtime, action: string, args: Record<string, unknown>) {
  return runtime.command('/usr/bin/osascript', ['-l', 'JavaScript', script, action, JSON.stringify(args)],
    action === 'list' ? 90_000 : undefined);
}
const list = z.object({ calendarName: text.optional(), start: instant, end: instant, limit });

export const calendar = {
  calendar_list_calendars: tool('List Apple calendar names and whether they are writable and uniquely named.', 'read',
    z.object({}), (runtime, args) => run(runtime, 'calendars', args)),
  calendar_list_events: tool('List Apple Calendar events overlapping a time range.', 'read',
    list.refine(ordered, 'start must be earlier than end'), (runtime, args) => run(runtime, 'list', args)),
  calendar_search: tool('Find events by title, location, or notes within a time range.', 'read',
    list.extend({ query: text }).refine(ordered, 'start must be earlier than end'), (runtime, args) => run(runtime, 'list', args)),
  calendar_read: tool('Read an Apple Calendar event by its calendar name and event ID.', 'read',
    reference, (runtime, args) => run(runtime, 'read', args)),
  calendar_create: tool('Create an event in a writable calendar.', 'write',
    scope.merge(fields).refine(ordered, 'start must be earlier than end'), (runtime, args) => run(runtime, 'create', args)),
  calendar_update: tool('Update event fields in a writable calendar.', 'write',
    reference.merge(fields.partial()).refine(ordered, 'start must be earlier than end')
      .refine(({ calendarName: _calendar, eventId: _event, ...changes }) => Object.values(changes).some(value => value !== undefined),
        'Supply at least one change'), (runtime, args) => run(runtime, 'update', args)),
  calendar_delete: tool('Delete the specified event from its writable calendar.', 'delete',
    reference, (runtime, args) => run(runtime, 'delete', args)),
};
