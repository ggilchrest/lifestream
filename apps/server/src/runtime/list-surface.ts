import { randomUUID } from 'node:crypto';
import type { Database } from '@lifestream/storage-sqlite';
import { executeList, describeItem, type ListItem } from './personal-lists.ts';

export function listSurface(
  heading: string,
  items: ListItem[],
  zone?: string,
  next?: string,
  surfaceId: string = randomUUID(),
) {
  const children = ['heading'];
  const text = (id: string, literalString: string) => ({
    id,
    component: { Text: { text: { literalString } } },
  });
  const components: Array<{ id: string; component: object }> = [text('heading', heading)];
  for (const item of items) {
    children.push(item.id);
    components.push(text(item.id, describeItem(item, zone)));
    for (const name of [
      item.done ? 'reopen' : 'done',
      ...(!item.done && item.delivery === 'delivered' ? ['snooze'] : []),
    ]) {
      const id = name + '-' + item.id,
        child = id + '-label';
      children.push(id);
      components.push(
        text(child, name === 'done' ? 'Done' : name === 'reopen' ? 'Reopen' : 'Snooze 10 minutes'),
        {
          id,
          component: {
            Button: {
              child,
              action: {
                name,
                context: [
                  { key: 'item', value: { literalString: item.id } },
                  { key: 'revision', value: { literalNumber: item.revision } },
                ],
              },
            },
          },
        },
      );
    }
  }
  if (!items.length) {
    children.push('empty');
    components.push(text('empty', 'No items.'));
  }
  if (next) {
    children.push('next');
    components.push(text('next-label', 'Next page'), {
      id: 'next',
      component: {
        Button: {
          child: 'next-label',
          action: { name: 'page', context: [{ key: 'command', value: { literalString: next } }] },
        },
      },
    });
  }
  components.push({ id: 'root', component: { Column: { children: { explicitList: children } } } });
  return [{ surfaceUpdate: { surfaceId, components } }, { beginRendering: { surfaceId, root: 'root' } }];
}

export function reminderSurface(item: ListItem, disclosure: 'private' | 'generic') {
  const surfaceId = 'reminder-' + item.id + '-' + item.revision;
  if (disclosure === 'private')
    return listSurface(
      'Reminder',
      [{ ...item, delivery: 'delivered' }],
      undefined,
      undefined,
      surfaceId,
    );
  const components = [
    { id: 'notice', component: { Text: { text: { literalString: 'A personal reminder is ready' } } } },
  ];
  return [
    { surfaceUpdate: { surfaceId, components } },
    { beginRendering: { surfaceId, root: 'notice' } },
  ];
}

export function reminderForm(title: string) {
  const surfaceId = randomUUID();
  const text = (id: string, literalString: string) => ({
    id,
    component: { Text: { text: { literalString } } },
  });
  const components = [
    text('title', 'When should I remind you to ' + title + '?'),
    text('time-label', 'Date and time'),
    text('save-time', 'Set reminder'),
    text('shop-label', 'Next time in the shop'),
    text('away-label', 'Next departure from home'),
    {
      id: 'time',
      component: { DateTimeInput: { value: { path: '/when' }, enableDate: true, enableTime: true } },
    },
    ...[
      ['save', 'save-time', 'time'],
      ['shop', 'shop-label', 'shop'],
      ['away', 'away-label', 'departure'],
    ].map(([id, child, kind]) => ({
      id,
      component: {
        Button: {
          child,
          action: {
            name: 'schedule',
            context: [
              { key: 'title', value: { literalString: title } },
              { key: 'kind', value: { literalString: kind } },
              ...(kind === 'time' ? [{ key: 'when', value: { path: '/when' } }] : []),
            ],
          },
        },
      },
    })),
    {
      id: 'root',
      component: {
        Column: { children: { explicitList: ['title', 'time-label', 'time', 'save', 'shop', 'away'] } },
      },
    },
  ];
  return [{ surfaceUpdate: { surfaceId, components } }, { beginRendering: { surfaceId, root: 'root' } }];
}

export function personalListReply(
  db: Database,
  owner: string,
  command: Parameters<typeof executeList>[2],
  key: string,
  zone: string,
  now: number,
  requestDigest?:string,
) {
  if (command.kind === 'remind' && !command.cue && !command.clock)
    return {
      text: 'Choose a date and time, or tell me when to remind you.',
      messages: reminderForm(command.title),
    };
  const result = executeList(db, owner, command, key, zone, now,requestDigest);
  const intro = ({batch: "I've added the items to your list.", add: "I've added the item to your list.", create: 'Your list is ready.', show: "Here's your list.", left: "Here's what is left.", done: 'Marked it done.', reopen: 'Reopened the item.', edit: 'Updated the item.', remind: 'Set the reminder.', snooze: 'Snoozed the reminder.', reschedule: 'Rescheduled the reminder.', cancel: 'Canceled the reminder.'} as const)[command.kind];
  return { text: result.text, list:result.list, messages: listSurface(result.heading, result.items, zone, result.next), ...(command.kind==='remind'?{}:{listPresentation:{intro,fallbackText:result.text}}) };
}
