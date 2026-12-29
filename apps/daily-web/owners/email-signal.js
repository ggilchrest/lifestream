export const emailPath = '/api/runtime/v1/email/';

export function emailRequest(api, operation, body, signal) {
  return api(emailPath + operation, {
    cache: 'no-store',
    ...(signal ? {signal} : {}),
    ...(body === undefined ? {} : {method: 'POST', body: JSON.stringify(body)}),
  });
}

export function mailDate(value) {
  const date = new Date(value);
  return value && Number.isFinite(date.getTime()) ? date.toLocaleString(undefined, {dateStyle: 'medium', timeStyle: 'short'}) : '';
}

/** Coverage uses half-open offsets in the decoded plain text. The server
 * rechecks that exact source before supplying an optional match range. */
export function coverageNotice(signal) {
  const value=signal?.coverage;
  if (!value?.partial) return '';
  const count=value.end-value.start;
  const scoped=Number.isSafeInteger(value.start)&&value.start>=0&&Number.isSafeInteger(value.end)&&
    count>=0&&count<=4096&&Number.isSafeInteger(value.sourceLength)&&value.sourceLength>=value.end;
  return scoped?'Partial review · '+count.toLocaleString()+' of '+value.sourceLength.toLocaleString()+
    ' characters checked. Open the original for the full message.':'Partial review. Open the original for the full message.';
}

export function showEmailText(target,original) {
  const text=original.text,range=original.actionRange;
  target.textContent=text;
  if(typeof text!=='string'||!range||!Number.isSafeInteger(range.start)||!Number.isSafeInteger(range.end)||
     range.start<0||range.end<=range.start||range.end>text.length||range.end-range.start>280)return;
  const mark=target.ownerDocument.createElement('mark');
  mark.textContent=text.slice(range.start,range.end);
  target.replaceChildren(text.slice(0,range.start),mark,text.slice(range.end));
  return mark;
}

const signalsPerPage = 2;

function pendingUrgentDeadline(signal) {
  if (signal.classification !== 'urgent' || signal.deadlinePending !== true) return Infinity;
  const deadline = Date.parse(signal.deadline);
  return Number.isFinite(deadline) ? deadline : Infinity;
}

function compareSignals(a, b) {
  const aDeadline = pendingUrgentDeadline(a), bDeadline = pendingUrgentDeadline(b);
  if (aDeadline !== bDeadline) return aDeadline - bDeadline;
  const actionable = signal => ['no_signal','review'].includes(signal.classification) ? 0 : 1;
  const received = signal => Date.parse(signal.receivedAt) || 0;
  return actionable(b) - actionable(a) || received(b) - received(a);
}

export function mountEmailSignals({root, request, scope, canAlert = () => true, interval = 10000}) {
  const doc = root.ownerDocument;
  const element = (tag, text) => {
    const node = doc.createElement(tag);
    node.textContent = text;
    return node;
  };
  const button = (label, click) => {
    const node = element('button', label);
    node.type = 'button';
    node.onclick = click;
    return node;
  };
  const heading = element('h2', 'Email signals');
  heading.tabIndex = -1;
  const notice = element('p', '');
  notice.setAttribute('role', 'alert');
  const cards = element('div', '');
  const paging = element('nav', '');
  paging.className = 'email-signal-paging';
  paging.setAttribute('aria-label', 'Email signal pages');
  const range = element('p', '');
  range.setAttribute('role', 'status');
  const first = button('Show first signals', () => goToPage(0));
  const previous = button('Previous signals', () => goToPage(page - 1));
  const more = button('Show more signals', () => goToPage(page + 1));
  paging.append(range, first, previous, more);
  const dialog = element('dialog', '');
  dialog.className = 'email-original';
  dialog.setAttribute('aria-label', 'Original email');
  root.append(heading, notice, cards, paging, dialog);
  root.hidden = true;
  let binding = null, generation = 0, selection = null, busy = false;
  let controller = new AbortController();
  const call = (operation, body) => request(operation, body, controller.signal);
  const claimed = new Set();
  const signals = new Map();
  const feedback = new Map();
  const rows = new Map();
  let page = 0, readNumber = 0, highlightedAlert = null, noticeKey = null;
  function clearOriginal(restoreFocus = false) {
    const prior = selection;
    selection = null;
    dialog.replaceChildren();
    if (dialog.open) dialog.close();
    if (restoreFocus && prior) {
      render();
      (prior.trigger.isConnected ? prior.trigger : heading).focus({preventScroll: true});
    }
  }
  function retire() {
    generation++;
    controller.abort();
    controller = new AbortController();
    binding = null;
    busy = false;
    rows.clear();
    claimed.clear();
    highlightedAlert = null;
    noticeKey = null;
    signals.clear();
    feedback.clear();
    page = 0;
    readNumber = 0;
    range.textContent = '';
    clearOriginal();
    cards.replaceChildren();
    notice.textContent = '';
    root.hidden = true;
  }
  function current(ticket) {
    if (ticket !== generation || binding === null) return false;
    if (scope() === binding) return true;
    retire();
    return false;
  }
  function fail(error, ticket, status, message) {
    if (!current(ticket)) return;
    if ([401, 403, 409].includes(error?.status)) retire();
    else status.textContent = message;
  }
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    clearOriginal(true);
  });
  dialog.addEventListener('close', () => {
    if (!dialog.open && selection) clearOriginal(true);
  });
  async function open(signal, trigger) {
    const ticket = generation;
    const key = keyOf(signal);
    if (!current(ticket) || !trigger.isConnected || !signals.has(key)) return;
    clearOriginal();
    const view = {trigger, key};
    selection = view;
    const back = button('Back to conversation', () => clearOriginal(true));
    const status = element('p', 'Loading original…');
    status.setAttribute('role', 'status');
    dialog.append(element('h2', 'Original email'), back, status);
    dialog.showModal();
    back.focus({preventScroll: true});
    try {
      const original = await call('original', reference(signal));
      if (!current(ticket) || selection !== view) return;
      const text = element('p', original.text);
      text.className = 'email-original-text';
      const match=showEmailText(text,original);
      if(match){text.tabIndex=0;text.setAttribute('aria-label','Original message text');}
      status.replaceWith(
        element('h3', original.subject),
        element('p', original.sender),
        element('p', [original.accountLabel, mailDate(original.receivedAt)].filter(Boolean).join(' · ')),
        text,
        element('p', 'Read-only view. Remote content is blocked and opening the message preserves its read status.'),
      );
      if(match&&selection===view)match.scrollIntoView({block:'center'});
    } catch (error) {
      if (selection === view) fail(error, ticket, status, 'Original unavailable.');
    }
  }
  const reference = signal => ({accountId: signal.accountId, signalId: signal.id});
  const keyOf = signal => JSON.stringify([signal.accountId, signal.id]);
  function createCard(signal) {
    const card = element('article', '');
    card.className = 'email-signal-card';
    const urgency = element('span', 'Urgent');
    urgency.className = 'email-signal-urgency';
    const subject = element('h3', '');
    const sender = element('p', '');
    const metadata = element('p', '');
    metadata.className = 'email-signal-meta';
    const why = element('p', '');
    const coverage = element('p','');
    coverage.className='email-coverage';
    const deadline = element('p', '');
    const status = element('p', '');
    status.setAttribute('role', 'status');
    const actions = element('div', '');
    actions.className = 'email-signal-actions';
    const original = button('Show original', () => open(signal, original));
    original.className = 'email-original-action';
    const key = keyOf(signal);
    const choices = new Map();
    function updateChoices() {
      const edit = feedback.get(key);
      const saved = edit?.acceptedAt === undefined ? signals.get(key)?.feedback : edit.value;
      for (const [value, choice] of choices) {
        choice.disabled = edit?.pending === true;
        choice.setAttribute('aria-pressed', String(value === saved));
      }
      const message = edit?.message ?? '';
      if (status.textContent !== message) status.textContent = message;
    }
    for (const [value, label] of [['important', 'Important'], ['not_important', 'Not important']]) {
      const choice = button(label, async () => {
        const ticket = generation;
        if (!current(ticket) || feedback.get(key)?.pending || !signals.has(key)) return;
        const edit = {...feedback.get(key), pending: true, message: ''};
        feedback.set(key, edit);
        updateChoices();
        try {
          const result = await call('feedback', {...reference(signal), value});
          if (!current(ticket) || feedback.get(key) !== edit) return;
          edit.value = result.feedback;
          edit.acceptedAt = readNumber;
          edit.message = 'Feedback saved.';
        } catch (error) {
          if (!current(ticket) || feedback.get(key) !== edit) return;
          if ([401, 403, 409].includes(error?.status)) retire();
          else edit.message = 'Feedback could not be saved.';
        } finally {
          if (feedback.get(key) === edit) {
            edit.pending = false;
            rows.get(key)?.updateChoices();
          }
        }
      });
      choice.className = 'secondary';
      choices.set(value, choice);
    }
    const feedbackActions = element('div', '');
    feedbackActions.className = 'email-signal-feedback';
    feedbackActions.setAttribute('role', 'group');
    feedbackActions.setAttribute('aria-label', 'Email importance');
    feedbackActions.append(...choices.values());
    actions.append(original, feedbackActions);
    card.append(urgency, subject, sender, metadata, why, coverage, deadline, actions, status);
    return {card, updateChoices, update(next) {
      urgency.hidden = next.classification !== 'urgent';
      subject.textContent = next.subject;
      sender.textContent = next.sender;
      metadata.textContent = [next.accountLabel, mailDate(next.receivedAt)].filter(Boolean).join(' · ');
      why.textContent = next.why;
      coverage.textContent=coverageNotice(next);
      coverage.hidden=!coverage.textContent;
      const due = mailDate(next.deadline);
      deadline.textContent = due ? 'Due ' + due : '';
      deadline.hidden = !due;
      updateChoices();
    }};
  }
  function goToPage(next) {
    if (!current(generation) || dialog.open) return;
    page = next;
    render();
    heading.focus({preventScroll: true});
  }
  function render() {
    if (!current(generation) || dialog.open) return;
    const ordered = [...signals].sort(([aKey, a], [bKey, b]) =>
      Number(b.alert === true) - Number(a.alert === true) ||
      compareSignals(a, b) || (aKey < bKey ? -1 : aKey > bKey ? 1 : 0));
    const lastPage = Math.max(0, Math.ceil(ordered.length / signalsPerPage) - 1);
    page = Math.min(page, lastPage);
    const start = page * signalsPerPage;
    const visible = ordered.slice(start, start + signalsPerPage);
    const keys = new Set(visible.map(([key]) => key));
    const focused = doc.activeElement;
    const focusInCards = cards.contains(focused) || paging.contains(focused);
    for (const [key, row] of rows) {
      if (keys.has(key)) continue;
      row.card.remove();
      rows.delete(key);
    }
    for (const [index, [key, signal]] of visible.entries()) {
      if (!rows.has(key)) rows.set(key, createCard(signal));
      const row = rows.get(key);
      row.update(signal);
      if (cards.children[index] !== row.card) cards.insertBefore(row.card, cards.children[index] ?? null);
    }
    root.hidden = ordered.length === 0;
    paging.hidden = lastPage === 0;
    const summary = ordered.length ? `Showing ${start + 1}–${start + visible.length} of ${ordered.length} email signals` : '';
    if (range.textContent !== summary) range.textContent = summary;
    first.hidden = page === 0;
    previous.hidden = page === 0;
    more.hidden = page === lastPage;
    if (noticeKey !== highlightedAlert && (!highlightedAlert || canAlert())) {
      noticeKey = highlightedAlert;
      notice.textContent = noticeKey ? 'Urgent email signal available in this private session.' : '';
    }
    if (focusInCards && !root.hidden && (doc.activeElement !== focused || focused.hidden)) {
      (focused.isConnected && !focused.closest('[hidden]') ? focused : heading).focus({preventScroll: true});
    }
    for (const [key, signal] of ordered.slice(0, signalsPerPage)) {
      if (signal.alert === true) void claim(signal, key, generation);
    }
  }
  async function claim(signal, key, ticket) {
    if (!current(ticket) || !canAlert() || dialog.open || root.closest('[hidden],[inert]') || claimed.has(key)) return;
    claimed.add(key);
    try {
      const {alert} = await call('acknowledge', reference(signal));
      if (!alert || !current(ticket) || !signals.has(key)) return;
      highlightedAlert = key;
      if (canAlert()) render();
    } catch (error) {
      if (current(ticket) && [401, 403, 409].includes(error?.status)) retire();
    }
  }
  async function sync() {
    const next = scope();
    if (binding !== next) retire();
    if (next === null || busy) return;
    binding = next;
    busy = true;
    const ticket = generation, read = ++readNumber;
    try {
      const result = await call('signals');
      if (!current(ticket)) return;
      signals.clear();
      for (const signal of result.signals) {
        const key = keyOf(signal);
        if (!signals.has(key)) signals.set(key, signal);
      }
      for (const key of claimed) {
        if (!signals.has(key)) claimed.delete(key);
      }
      if (highlightedAlert && !signals.has(highlightedAlert)) highlightedAlert = null;
      for (const [key, edit] of feedback) {
        if (!signals.has(key)) feedback.delete(key);
        else if (!edit.pending && edit.acceptedAt < read) edit.acceptedAt = undefined;
      }
      if (selection && !signals.has(selection.key)) clearOriginal(true);
      else render();
    } catch {
      if (current(ticket)) retire();
    } finally {
      if (current(ticket)) busy = false;
    }
  }
  const clock = setInterval(sync, interval);
  return {sync, retire, dispose() {clearInterval(clock); retire();}};
}
