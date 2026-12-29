import {emailRequest, mailDate, coverageNotice, showEmailText} from '/daily/owners/email-signal.js';

const providerLabels = {imap: 'Other email (IMAP)', gmail: 'Gmail', outlook: 'Outlook'};
const statuses = {connected: 'Connected', syncing: 'Syncing', paused: 'Paused',
  reconnect: 'Reconnect required', stale: 'Sync is stale', error: 'Sync failed'};
const previewDeadlineFormat = new Intl.DateTimeFormat(undefined, {
  year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
});
const previewStatuses = {not_run: 'Not run', running: 'Scanning', complete: 'Complete', incomplete: 'Incomplete'};

export function installEmailSettings({root, api, scope}) {
  const node = (tag, text = '') => {
    const element = document.createElement(tag);
    element.textContent = text;
    return element;
  };
  const button = (text, action, disabled = false, style = 'secondary') => {
    const element = node('button', text);
    element.type = 'button';
    element.className = style;
    element.disabled = disabled;
    element.onclick = action;
    return element;
  };
  const title = node('h2', 'Email connections');
  title.tabIndex = -1;
  const status = node('p');
  status.setAttribute('role', 'status');
  const content = node('div');
  root.replaceChildren(title, node('p', 'Connect a read-only mailbox and review a 30-day preview before enabling delivery.'), status, content);
  let generation = 0, workVersion = 0, accounts = [], providers = {}, selected = null, preview = null;
  let setup = null, testResult = null, busy = false, timer;
  let controller = new AbortController();
  const badge = (label, tone = 'neutral') => {
    const chip = node('span', label);
    chip.className = 'email-badge';
    chip.dataset.tone = tone;
    return chip;
  };
  const mailboxName = mailbox => mailbox.label?.trim() || mailbox.address;
  const distinctAddress = mailbox => mailboxName(mailbox).trim().toLowerCase() === mailbox.address.trim().toLowerCase() ? '' : mailbox.address;
  const request = (operation, body) => {
    const signal = controller.signal;
    return emailRequest((path, options) => api(path, {...options, signal}), operation, body);
  };
  const current = ticket => ticket === generation && !!scope();
  function retire() {
    generation++;
    controller.abort();
    controller = new AbortController();
    clearTimeout(timer);
    accounts = [];
    providers = {};
    selected = preview = setup = testResult = null;
    busy = false;
    content.replaceChildren();
    status.textContent = '';
  }
  async function load(ticket) {
    const result = await request('accounts');
    if (!current(ticket)) return;
    applyAccounts(result);
  }
  function applyAccounts(result) {
    accounts = result.accounts;
    providers = result.providers;
    if (!accounts.some(account => account.id === selected)) {
      selected = null;
      preview = null;
    }
  }
  async function run(label, work, focus = true) {
    if (!scope() || busy) return;
    busy = true;
    workVersion++;
    const ticket = generation;
    content.inert = true;
    status.textContent = label;
    try {
      await work(ticket);
      if (current(ticket) && status.textContent === label) status.textContent = '';
    } catch (error) {
      if (current(ticket)) {
        if ([401, 403].includes(error.status)) {
          retire();
          status.textContent = 'Email access is unavailable in this session.';
          return;
        }
        status.textContent = label === 'Testing connection…'
          ? 'Connection could not be verified. Check the secure server, port and mailbox credentials.'
          : 'Email request could not be completed. Refresh and try again.';
      }
    } finally {
      if (current(ticket)) {
        busy = false;
        content.inert = false;
        render(focus);
      }
    }
  }
  function schedule() {
    clearTimeout(timer);
    const account = accounts.find(item => item.id === selected);
    const previewPending = preview && account &&
      (preview.status === 'running' || preview.status !== account.previewStatus);
    if (!previewPending && !accounts.some(item => item.status === 'syncing' || item.previewStatus === 'running')) return;
    timer = setTimeout(pollProgress, 2500);
  }
  async function pollProgress() {
    if (!scope()) { retire(); return; }
    if (busy || setup) { schedule(); return; }
    const ticket = generation, version = workVersion, accountId = selected;
    const isCurrent = () => current(ticket) && version === workVersion && accountId === selected;
    try {
      let result = await request('accounts');
      if (!isCurrent()) return;
      const account = result.accounts.find(item => item.id === accountId);
      let page;
      const previousStatus = accounts.find(item => item.id === accountId)?.previewStatus;
      if (account && (previousStatus === 'running' || account.previewStatus === 'running' ||
        (preview && preview.status !== account.previewStatus))) {
        page = await request('preview', {accountId});
        if (!isCurrent()) return;
        if (page.status !== account.previewStatus) {
          result = await request('accounts');
          if (!isCurrent()) return;
        }
      }
      applyAccounts(result);
      if (page && selected === accountId) preview = page;
      render(false, true);
    } catch (error) {
      if (!isCurrent()) return;
      if ([401, 403].includes(error.status)) {
        retire();
        status.textContent = 'Email access is unavailable in this session.';
      } else {
        schedule();
      }
    }
  }
  async function loadPreview(ticket, accountId, after) {
    const page = await request('preview', {accountId, ...(after ? {after} : {})});
    if (!current(ticket) || selected !== accountId) return;
    const merge = (previous, rows) => Array.from(new Map([...previous, ...rows].map(row => [row.id, row])).values());
    preview = after && preview ? {...page,
      signals: merge(preview.signals, page.signals),
      suppressed: merge(preview.suppressed, page.suppressed),
      review: merge(preview.review??[],page.review??[]),
    } : page;
  }
  function manage(account, action) {
    return run('Updating mailbox…', async ticket => {
      if (['pause', 'disconnect', 'preview'].includes(action)) {
        preview = null;
        content.replaceChildren();
      }
      await request('manage', {accountId: account.id, revision: account.revision, action});
      if (!current(ticket)) return;
      await load(ticket);
      if (action === 'preview' && current(ticket) && selected === account.id) {
        await loadPreview(ticket, account.id);
        if (current(ticket) && preview && preview.status !== accounts.find(item => item.id === account.id)?.previewStatus) {
          await load(ticket);
        }
      }
    });
  }
  function oauth(provider, accountId) {
    return run('Preparing sign-in…', async ticket => {
      const {authorizationUrl} = await request('oauth/start', {provider, ...(accountId ? {accountId} : {})});
      if (!current(ticket)) return;
      const url = new URL(authorizationUrl, location.href);
      const trusted = {gmail: 'accounts.google.com', outlook: 'login.microsoftonline.com'};
      if (url.username || url.password || !(url.origin === location.origin || url.protocol === 'https:' && url.hostname === trusted[provider])) throw Error('Unexpected sign-in destination');
      location.assign(url.href);
    });
  }
  function imap(account) {
    workVersion++;
    selected = account?.id ?? null;
    preview = null;
    testResult = null;
    setup = {accountId: account?.id, address: account?.address ?? '', host: '', port: '993'};
    render(true);
  }
  function setupPanel() {
    const panel = node('section');
    panel.className = 'email-panel';
    const heading = node('h3', setup.accountId ? 'Reconnect IMAP' : providerLabels.imap);
    heading.dataset.emailFocus = '';
    heading.tabIndex = -1;
    const form = node('form');
    form.className = 'email-imap-form';
    const fields = {};
    for (const [key, labelText, type] of [['address', 'Email address', 'email'], ['host', 'IMAP server', 'text'], ['port', 'Port', 'number'], ['password', 'Mailbox password', 'password']]) {
      const label = node('label', labelText);
      label.dataset.emailField = key;
      const input = node('input');
      input.type = type;
      input.name = key;
      input.required = true;
      input.autocomplete = key === 'password' ? 'new-password' : 'off';
      if (key === 'port') { input.min = 1; input.max = 65535; }
      input.value = setup[key] ?? '';
      input.oninput = () => {
        if (key !== 'password') setup[key] = input.value;
        testResult = null;
        panel.querySelector('[data-email-tested]')?.remove();
      };
      fields[key] = input;
      label.append(input);
      form.append(label);
    }
    const submit = node('button', 'Test connection');
    submit.className = 'email-primary';
    submit.type = 'submit';
    const formActions = node('div');
    formActions.className = 'email-actions email-imap-actions';
    formActions.append(submit, button('Cancel', () => {setup = testResult = null; render(true);}));
    form.append(formActions);
    form.onsubmit = event => {
      event.preventDefault();
      if (busy || !scope()) return;
      const credentials = {provider: 'imap', address: fields.address.value.trim(), host: fields.host.value.trim(), port: Number(fields.port.value), password: fields.password.value};
      if (setup.accountId) credentials.accountId = setup.accountId;
      fields.password.value = '';
      testResult = null;
      void run('Testing connection…', async ticket => {
        const result = await request('test', credentials);
        if (current(ticket)) testResult = result;
      });
    };
    const layout = node('div');
    layout.className = 'email-setup-layout';
    const inputs = node('div');
    inputs.append(heading, node('p', 'TLS is required. Mailbox changes are disabled.'), form);
    layout.append(inputs);
    panel.append(layout);
    if (testResult) {
      const decision = node('section');
      decision.dataset.emailTested = '';
      decision.className = 'email-tested-panel';
      const passed = node('h3', 'Connection passed');
      heading.removeAttribute('data-email-focus');
      passed.dataset.emailFocus = '';
      passed.tabIndex = -1;
      const mailbox = node('p', [mailboxName(testResult), distinctAddress(testResult)].filter(Boolean).join(' · '));
      decision.append(passed, badge('Read only', 'verified'), mailbox,
        node('p', setup.accountId ? 'Save the tested connection to reconnect this mailbox.' : 'Save this mailbox to unlock the 30-day dry preview. Briefing and urgent alerts are off.'),
        button('Save mailbox', () => run('Saving mailbox…', async ticket => {
          const {account} = await request('connect', {testId: testResult.testId});
          if (!current(ticket)) return;
          selected = account.id;
          setup = testResult = null;
          await load(ticket);
        }), false, 'email-primary'));
      layout.append(decision);
    }
    return panel;
  }
  async function openPartial(account,signal,trigger) {
    if(busy||!scope()||!trigger.isConnected||selected!==account.id)return;
    const ticket=generation,review=preview,dialog=node('dialog');
    dialog.className='email-preview-original';
    dialog.setAttribute('aria-label','Original email');
    const close=button('Back to preview',()=>dialog.close());
    const pending=node('p','Loading original…');
    pending.setAttribute('role','status');
    const bar=node('div');bar.className='email-preview-header';
    bar.append(node('h3','Original email'),close);
    dialog.append(bar,pending);
    content.append(dialog);
    dialog.addEventListener('close',()=>{
      dialog.replaceChildren();dialog.remove();
      if(current(ticket)&&trigger.isConnected)trigger.focus({preventScroll:true});
    },{once:true});
    dialog.showModal();close.focus({preventScroll:true});
    const visible=()=>current(ticket)&&selected===account.id&&review===preview&&
      trigger.isConnected&&dialog.isConnected&&dialog.open;
    try{
      const original=await request('original',{accountId:account.id,signalId:signal.id});
      if(!visible())return;
      const value=node('p');value.className='email-original-text';
      value.tabIndex=0;value.setAttribute('aria-label','Original message text');
      const match=showEmailText(value,original);
      const summary=node('div');summary.className='email-preview-sender';
      summary.append(node('h4',original.subject),node('p',original.sender));
      pending.replaceWith(summary,value,node('p','Read only · This view leaves the mailbox read status unchanged.'));
      match?.scrollIntoView({block:'center'});
    }catch{
      if(visible())pending.textContent='The original is unavailable. Refresh the preview before trying again.';
    }
  }
  function renderPreview(account, panel) {
    const {scanned, total, unresolved, missed, legitimate} = preview;
    const measured = Number.isSafeInteger(legitimate) && legitimate > 0 && legitimate <= scanned &&
      Number.isSafeInteger(missed) && missed >= 0 && missed <= legitimate;
    panel.append(node('p', `${previewStatuses[preview.status] ?? 'Preview'} · ${scanned} of ${total ?? 'unknown'} scanned · ${unresolved} unresolved`),
      node('p', measured ? `${missed} of ${legitimate} actionable messages missed` : 'Miss rate unmeasured.'));
    if (!account.alertsEligible && unresolved > 0 && ['complete', 'incomplete'].includes(preview.status)) {
      panel.append(node('p', 'Quality approval requires full coverage. Review the available results, then run a fresh dry preview to resolve the remaining messages.'));
    }
    if(preview.partial)panel.append(node('p',preview.partial===1?
      '1 message was checked only in part.':preview.partial+' messages were checked only in part.'));
    const groups = node('div');
    groups.className = 'email-preview-groups';
    const sections=[['Likely signals',preview.signals],['Check for missed mail',preview.suppressed]];
    if(preview.review?.length)sections.splice(1,0,['Needs a full read',preview.review]);
    for (const [label, signals] of sections) {
      const group = node('section');
      group.append(node('h4', label));
      if (!signals.length) group.append(node('p', 'No messages in this group.'));
      for (const signal of signals) {
        if (signal.accountId !== account.id) continue;
        const row = node('article');
        row.dataset.emailSignal = signal.id;
        row.append(node('strong', signal.subject), node('p', [signal.sender, mailDate(signal.receivedAt)].join(' · ')), node('p', signal.why));
        if(signal.coverage?.partial){
          const notice=node('p',coverageNotice(signal));notice.className='email-coverage';
          const open=button('Review original',()=>openPartial(account,signal,open),preview.status!=='complete');
          row.append(notice,open);
        }
        if (typeof signal.deadline === 'string' && Number.isFinite(Date.parse(signal.deadline))) {
          const date = node('time', previewDeadlineFormat.format(new Date(signal.deadline)));
          date.dateTime = signal.deadline;
          const label = signal.deadlinePending === true ? 'Upcoming deadline' :
            signal.deadlinePending === false ? 'Past deadline' : 'Deadline';
          const deadline = node('p', label + ' · ');
          deadline.append(date);
          row.append(deadline);
        }
        for (const [value, caption] of [['important', 'Important'], ['not_important', 'Not important']]) {
          const choice = button(caption, () => run('Saving feedback…', async ticket => {
            const result = await request('feedback', {accountId: account.id, signalId: signal.id, value});
            if (current(ticket)) signal.feedback = result.feedback;
          }));
          choice.setAttribute('aria-pressed', String(signal.feedback === value));
          row.append(choice);
        }
        group.append(row);
      }
      groups.append(group);
    }
    panel.append(groups);
    if (preview.next) panel.append(button('Load more preview results', () => run('Loading preview…', ticket => loadPreview(ticket, account.id, preview.next))));
    if (!account.alertsEligible && unresolved === 0 && !preview.next && preview.status === 'complete') {
      if (measured) {
        panel.append(button('Confirm quality review', () => manage(account, 'reviewQuality')));
      } else {
        panel.append(node('p', 'Quality approval requires a measured miss rate for this preview.'));
      }
    }
  }
  function render(focus = false, preserveFocus = false) {
    const active = document.activeElement;
    const focusedButton = preserveFocus && content.contains(active) && active.matches('button') ? active : null;
    const focusedHeading = preserveFocus && content.contains(active) && active.matches('h3') ? active : null;
    const ownerPanel = (focusedButton ?? focusedHeading)?.closest('[data-email-account]');
    const activeAccount = ownerPanel?.dataset.emailAccount;
    const activeSignal = focusedButton?.closest('[data-email-signal]')?.dataset.emailSignal;
    content.replaceChildren();
    content.className = 'email-settings-content';
    const add = node('div');
    add.className = 'email-actions';
    if (providers.imap) add.append(button('Add IMAP mailbox', () => imap(), false, 'email-primary'));
    for (const provider of ['gmail', 'outlook']) if (providers[provider]) add.append(button('Connect ' + providerLabels[provider], () => oauth(provider)));
    add.append(button('Refresh mailboxes', () => run('Loading mailboxes…', load)));
    content.append(add);
    if (setup) content.append(setupPanel());
    if (!accounts.length) content.append(node('p', 'No mailboxes connected.'));
    for (const account of accounts) {
      const panel = node('section');
      panel.className = 'email-panel';
      panel.dataset.emailAccount = account.id;
      const selectedHere = selected === account.id && !setup;
      const reconnectRequiresRemoval = account.status === 'reconnect' && account.reconnectRequiresRemoval === true;
      const heading = node('h3', mailboxName(account));
      heading.tabIndex = -1;
      if (selectedHere) heading.dataset.emailFocus = '';
      const manageButton = button(selectedHere ? 'Close mailbox' : 'Manage', () => {
        workVersion++;
        selected = selectedHere ? null : account.id;
        setup = testResult = preview = null;
        render(true);
        if (selectedHere) [...content.querySelectorAll('[data-mailbox]')].find(b => b.dataset.mailbox === account.id)?.focus();
      });
      manageButton.dataset.mailbox = account.id;
      manageButton.setAttribute('aria-expanded', String(selectedHere));
      const header = node('div');
      header.className = 'email-mailbox-header';
      const identity = node('div');
      identity.append(heading, node('p', [providerLabels[account.provider], distinctAddress(account)].filter(Boolean).join(' · ')));
      const badges = node('div');
      badges.className = 'email-badges';
      const tone = account.status === 'connected' ? 'verified' : ['error', 'reconnect', 'stale'].includes(account.status) ? 'attention' : 'neutral';
      badges.append(badge(statuses[account.status] ?? 'Unavailable', tone), badge('Read only'));
      header.append(identity, badges);
      panel.append(header, node('p', 'Last successful sync: ' + (mailDate(account.lastSyncAt) || 'None')), manageButton);
      if (reconnectRequiresRemoval) {
        const provider = providerLabels[account.provider];
        panel.append(node('p', `Reconnect is unavailable because the previous ${provider} identity could not be verified. Choose Disconnect to remove this local connection, then choose Connect ${provider} and review a fresh dry preview.`));
      } else if (account.status === 'stale') {
        panel.append(node('p', account.error === 'stale_generation'
          ? 'Your mailbox changed since the previous scan. Choose Run dry preview to review the current mailbox.'
          : 'The last successful sync is out of date. Choose Run dry preview to check the mailbox again.'));
      } else if (account.status === 'error') {
        panel.append(node('p', 'A temporary sync error interrupted the mailbox check. Choose Refresh mailboxes to check its status, or choose Run dry preview to try again.'));
      } else if (account.error) {
        panel.append(node('p', 'Mailbox needs attention. Check its connection or try again.'));
      }
      if (selectedHere) {
        const controls = node('div');
        controls.className = 'email-actions';
        const delivery = node('div');
        delivery.className = 'email-actions';
        panel.append(node('p', '30-day dry run · ' + (previewStatuses[account.previewStatus] ?? 'Unavailable')),
          node('p', 'Briefing ' + (account.briefing ? 'on' : 'off') + ' · Urgent alerts ' + (account.urgent ? 'on' : 'off') + ' · Mailbox changes disabled'),
          controls, delivery);
        const unavailable = ['paused', 'reconnect'].includes(account.status);
        const completePreview = account.previewStatus === 'complete' && (!preview || preview.status === 'complete');
        controls.append(
          button('Run dry preview', () => manage(account, 'preview'), unavailable || account.previewStatus === 'running', 'email-primary'),
          button('Review preview', () => run('Loading preview…', ticket => loadPreview(ticket, account.id)), unavailable || account.previewStatus === 'not_run'),
        );
        delivery.append(
          button(account.briefing ? 'Turn briefing off' : 'Turn briefing on', () => manage(account, account.briefing ? 'disableBriefing' : 'enableBriefing'), !account.briefing && (unavailable || !completePreview)),
          button(account.urgent ? 'Turn urgent alerts off' : 'Turn urgent alerts on', () => manage(account, account.urgent ? 'disableUrgent' : 'enableUrgent'), !account.urgent && (unavailable || !account.alertsEligible || !account.briefing)),
          button(account.status === 'paused' ? 'Resume' : 'Pause', () => manage(account, account.status === 'paused' ? 'resume' : 'pause')),
          button('Disconnect', () => {
            if (window.confirm('Disconnect this mailbox and remove its local email signals?')) void manage(account, 'disconnect');
          }, false, 'quiet'),
        );
        if (account.status === 'reconnect' && !reconnectRequiresRemoval && providers[account.provider]) controls.append(button('Reconnect', () => account.provider === 'imap' ? imap(account) : oauth(account.provider, account.id)));
        if (preview) renderPreview(account, panel);
      }
      content.append(panel);
    }
    const defaultFocus = content.querySelector('[data-email-focus]') ?? title;
    if (focusedButton || focusedHeading) {
      const owner = activeAccount ? [...content.querySelectorAll('[data-email-account]')].find(
        panel => panel.dataset.emailAccount === activeAccount) : add;
      const group = activeSignal && owner
        ? [...owner.querySelectorAll('[data-email-signal]')].find(row => row.dataset.emailSignal === activeSignal)
        : owner;
      const candidates = group?.querySelectorAll(focusedButton ? 'button' : 'h3') ?? [];
      const match = [...candidates].find(item => !item.disabled && item.textContent === active.textContent);
      (match ?? defaultFocus).focus({preventScroll: true});
    } else if (focus) {
      defaultFocus.focus({preventScroll: true});
    }
    schedule();
  }
  return {
    refresh() {
      retire();
      content.inert = false;
      if (scope()) void run('Loading mailboxes…', load, false);
      else status.textContent = 'Open a private session with your own account to manage mailboxes.';
    },
    retire,
  };
}
