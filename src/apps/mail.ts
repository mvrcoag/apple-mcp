import { z } from 'zod';
import { body, id, limit, page, path, remote, text } from '../core.ts';

const account = z.strictObject({ account: text.optional() });
const mailbox = account.extend({ mailbox: text.optional() });
const listing = mailbox.extend({ limit, page });
const reference = mailbox.extend({ id });
const recipients = z.array(z.email()).min(1).max(30);
const compose = account.extend({
  to: recipients, cc: recipients.optional(), bcc: recipients.optional(),
  subject: text, body, attachments: z.array(path).max(10).optional(),
});

export const mail = {
  mail_list_mailboxes: remote('mail', 'list-mailboxes', 'List Mail.app mailboxes in an optional account.', 'read', account),
  mail_list_messages: remote('mail', 'list-messages', 'List messages in a mailbox with page-based navigation.', 'read',
    listing,
    ({ page, limit, ...args }) => ({ ...args, limit, offset: page * limit })),
  mail_search: remote('mail', 'search-messages', 'Search Mail.app by sender or subject, date window, or read status.', 'read',
    mailbox.extend({
      query: text.optional(), dateFrom: z.iso.date().optional(), dateTo: z.iso.date().optional(),
      isRead: z.boolean().optional(), limit,
    }).refine(args => args.query || args.dateFrom || args.dateTo || args.isRead !== undefined, 'Supply a search filter')
      .refine(args => !args.dateFrom || !args.dateTo || args.dateFrom <= args.dateTo, 'dateFrom must be on or before dateTo')),
  mail_read: remote('mail', 'get-message', 'Read a Mail.app message by ID.', 'read', reference),
  mail_create_draft: remote('mail', 'create-draft', 'Save a new message to Mail.app Drafts for review.', 'write', compose),
  mail_send: remote('mail', 'send-email', 'Send a new email through Mail.app. Check recipients before calling.', 'send',
    compose, args => ({ ...args, transport: 'applescript' })),
  mail_reply: remote('mail', 'reply-to-message', 'Reply through Mail.app. Set send to true to send. Otherwise save a draft.', 'send',
    reference.extend({ body, replyAll: z.boolean().default(false), send: z.boolean().default(false) }),
    args => ({ ...args, transport: 'applescript' })),
  mail_list_attachments: remote('mail', 'list-attachments', 'List attachments for a Mail.app message.', 'read', z.object({ id })),
};
