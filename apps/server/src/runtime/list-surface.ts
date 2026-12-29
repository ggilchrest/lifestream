import { randomUUID } from 'node:crypto';
import type { Database } from '@lifestream/storage-sqlite';
import { executeList, describeItem, type ListItem, type ListProgress } from './personal-lists.ts';

export const chatCatalog = 'https://a2ui.org/specification/v0_8/standard_catalog_definition.json';
type Node = {id:string;component:object};

const literal = (id:string,literalString:string) => ({id,component:{Text:{text:{literalString}}}});
const group = (id:string,kind:'Column'|'Row',explicitList:string[]) =>
  ({id,component:{[kind]:{children:{explicitList}}}});
function card(surfaceId:string,components:Node[],root='root') {
  return [{surfaceUpdate:{surfaceId,components}},{beginRendering:{surfaceId,root,catalogId:chatCatalog}}];
}

// All cells carry their own labels. Linear reading, a small display and voice
// use the same order and no off-device chart or table component is needed.
export function listOverviewSurface(heading:string,rows:readonly ListProgress[]) {
  if (rows.length<1 || rows.length>2) throw Error('Invalid list summary.');
  const components:Node[]=[literal('heading',heading)];
  const children=['heading'];
  for (const [i,row] of rows.entries()) {
    const id='summary-'+i;
    const cells=[row.name,row.open+' open',row.completed+' done',row.cancelled+' cancelled']
      .map((value,j)=>literal(id+'-'+j,value));
    components.push(...cells,group(id,'Row',cells.map(cell=>cell.id)));
    children.push(id);
  }
  components.push(group('root','Column',children));
  return card(randomUUID(),components);
}

export function listSurface(
  heading: string,
  items: ListItem[],
  zone?: string,
  next?: string,
  surfaceId: string = randomUUID(),
  confirmation?:string,
) {
  const children = ['heading'];
  const text = literal;
  const components:Node[]=[text('heading',heading)];
  if (confirmation) {
    children.push('confirmation');
    components.push(text('confirmation',confirmation));
  }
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
  return card(surfaceId,components);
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
  return card(surfaceId,components,'notice');
}

export function reminderForm(title: string) {
  const surfaceId = randomUUID();
  const text = literal;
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
    ...([
      ['save', 'save-time', 'time'],
      ['shop', 'shop-label', 'shop'],
      ['away', 'away-label', 'departure'],
    ] as const).map(([id, child, kind]) => ({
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
  return card(surfaceId,components);
}

export function personalListReply(
  db: Database,
  owner: string,
  command: Parameters<typeof executeList>[2],
  key: string,
  zone: string,
  now: number,
  requestDigest?:string,
  current?:()=>boolean,
  attachDelivery?:Parameters<typeof executeList>[8],
) {
  if (command.kind === 'remind' && !command.cue && !command.clock)
    return {
      text: 'Choose a date and time, or tell me when to remind you.',
      messages: reminderForm(command.title),
    };
  const result = executeList(db, owner, command, key, zone, now,requestDigest,current,attachDelivery);
  if (command.kind==='overview' && result.overview) {
    return {
      text:result.text,
      messages:listOverviewSurface(result.heading,result.overview),
      listPresentation:{intro:'',fallbackText:result.text},
    };
  }
  const intro = ({
    batch: "I've added the items to your list.", add: "I've added the item to your list.",
    create: 'Your list is ready.', show: "Here's your list.", left: "Here's what is left.",
    done: 'Marked it done.', reopen: 'Reopened the item.', edit: 'Updated the item.',
    remind: 'Set the reminder.', snooze: 'Snoozed the reminder.', reschedule: 'Rescheduled the reminder.',
    cancel: 'Canceled the reminder.', overview: 'List progress.',
  } as const)[command.kind];
  const confirmation = command.kind==='show'||command.kind==='left'?undefined:intro;
  const text=confirmation?confirmation+' '+result.text:result.text;
  return {
    text,list:result.list,
    messages:listSurface(result.heading,result.items,zone,result.next,undefined,confirmation),
    listPresentation:{intro:confirmation?'':intro,fallbackText:text},
  };
}
