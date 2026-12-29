// One set of account, assignment and skill controls for both product surfaces.
export function securityElements(){
  const el = (tag, text, cls) => { const node = document.createElement(tag); if (text !== undefined) node.textContent = text; if (cls) node.className = cls; return node; };
  const display = (value, formatDate = false) => {
    if (value === null || value === undefined || Array.isArray(value) && value.length === 0) return 'None';
    if (Array.isArray(value) && value.every(v => typeof v !== 'object')) return value.join('\n');
    if (formatDate && typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value))) return new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'long'}).format(new Date(value));
    return typeof value === 'object' ? JSON.stringify(value,null,2) : String(value);
  };
  const fields = (values, formatDates = false) => { const dl = el('dl',undefined,'security-fields'); for (const [name,value] of Object.entries(values)) { const dd=el('dd',display(value,formatDates)); if(typeof value==='string') dd.title=value; dl.append(el('dt',name),dd); } return dl; };
  const table = (headers, rows) => { const table = el('table', undefined, 'security-table'), head = el('thead'), tr = el('tr'), body = el('tbody'); headers.forEach(name => { const th = el('th', name); th.scope = 'col'; tr.append(th); }); head.append(tr); table.append(head, body); for (const row of rows) { const r = el('tr'); row.forEach((value, i) => { const td = el('td'); td.dataset.label = headers[i]; if (value instanceof Node) td.append(value); else { td.textContent = display(value,headers[i]==='Expiry'); if(typeof value==='string') td.title=value; } r.append(td); }); body.append(r); } return table; };
  return {el,fields,table};
}

function assistantChoices(request){
  const listAssistants = async () => {
    const {assistants} = await request('/api/admin/v1/assistants');
    return assistants.map(item => {
      const active = item.activeProfile ?? item.profiles?.find(profile => profile.status === 'active');
      const name = active?.displayName || item.displayName || item.profiles?.at(-1)?.displayName || 'Untitled Assistant';
      return {id:item.assistantId, name, active:!!active};
    }).sort((a,b) => a.name.localeCompare(b.name));
  };
  return listAssistants();
}

export function installUserDirectory({$,auth,request,el,visible}){
  const listAssistants=()=>assistantChoices(request);
  const users = $('security-users'), form = $('security-user-form'), username = $('security-username');
  const password = $('security-password'), starting = $('security-start-assistant'), retry = $('security-users-retry');
  const feedback = $('security-users-feedback'), directory = $('security-account-list');
  const notify = (text, kind = '') => {
    feedback.textContent = text; feedback.dataset.kind = kind;
    if (kind) feedback.focus();
  };
  const fieldError = (field, text) => {
    $(field.id + '-error').textContent = text;
    if (text) { field.setAttribute('aria-invalid','true'); field.focus(); }
    else field.removeAttribute('aria-invalid');
  };
  for (const field of [username,password]) field.oninput = () => fieldError(field,'');
  let usersVersion = 0, busy = false;
  const canShowUsers = () => !!auth.session && visible() && document.documentElement.dataset.audienceProtected !== 'true';
  const current = ticket => ticket === usersVersion && canShowUsers();
  const resetUsers = () => {
    ++usersVersion;
    users.hidden = retry.hidden = true; users.inert = false;
    directory.removeAttribute('aria-busy'); directory.replaceChildren(); starting.replaceChildren();
    form.reset(); fieldError(username,''); fieldError(password,''); notify('');
    busy = false;
  };
  const handleDenial = error => {
    if (error.status !== 401 && error.status !== 403 && error.code !== 'effective_context_stale') return false;
    resetUsers();
    notify(error.code === 'system_administrator_required' ? 'Sign in as a system administrator to manage users.' :
      'Access has changed. Sign out and sign back in to manage users.', 'error');
    return true;
  };

  const sharingPath = '/api/auth/v1/appearance-sharing';
  function appearanceChoices(account, state, ticket) {
    const section = el('section',undefined,'appearance-sharing');
    section.append(el('h4','Appearances'));
    if (state.unavailable) {
      section.append(el('small','Appearance access is unavailable right now.'));
      return section;
    }
    const choices = state.sharing.packages;
    section.append(el('small',choices.length
      ? 'Choose which appearances ' + account.username + ' can use in Daily. They pick their own look.'
      : 'Only Constellation is installed. Everyone can use it.'));
    const note = el('small');
    note.setAttribute('role','status');
    for (const item of choices) {
      const row = el('div',undefined,'appearance-item');
      const action = el('button');
      action.type = 'button';
      const refresh = () => {
        const shared = item.principalIds.includes(account.principalId);
        action.textContent = shared ? 'Remove access' : 'Share';
        action.className = shared ? 'secondary' : '';
        action.setAttribute('aria-label',shared ? 'Remove ' + item.label + ' from ' + account.username :
          'Share ' + item.label + ' with ' + account.username);
      };
      refresh();
      state.refresh.push(refresh);
      action.onclick = async () => {
        if (!current(ticket) || busy || !row.isConnected) return;
        const shared = !item.principalIds.includes(account.principalId);
        busy = true;
        directory.setAttribute('aria-busy','true');
        action.disabled = true;
        note.textContent = 'Saving…';
        try {
          const {sharing} = await request(sharingPath,{principalId:account.principalId,
            id:item.id,digest:item.digest,shared,expectedRevision:state.sharing.revision});
          if (!current(ticket)) return;
          for (const choice of choices) {
            const updated = sharing.packages.find(p=>p.id===choice.id && p.digest===choice.digest);
            if (!updated) throw Error();
            choice.principalIds = updated.principalIds;
          }
          if (item.principalIds.includes(account.principalId) !== shared) throw Error();
          state.sharing.revision = sharing.revision;
          state.refresh.forEach(fn=>fn());
          note.textContent = shared ? 'Shared ' + item.label + ' with ' + account.username + '.' :
            'Removed ' + account.username + '’s access to ' + item.label + '.';
        } catch (error) {
          if (!current(ticket) || handleDenial(error)) return;
          await loadUsers('Couldn’t confirm the change. Check the current appearance access.','error',account.principalId);
        } finally {
          if (current(ticket)) {
            busy = false;
            directory.removeAttribute('aria-busy');
            action.disabled = false;
          }
        }
      };
      row.append(el('span',item.label),action);
      section.append(row);
    }
    section.append(note);
    return section;
  }

  function renderAccount(account, assistants, ticket, state, expanded) {
    const admin = account.systemAdministrator;
    const appearances = !account.disabled && !account.owner && (state.sharing || state.unavailable);
    const editable = !account.disabled && ((!admin && assistants.length) || appearances);
    const row = el(editable ? 'details' : 'div', undefined, 'user-row');
    const name = el(editable ? 'summary' : 'strong', account.username + (account.principalId === auth.session.principalId ? ' (you)' : ''));
    const included = assistants.filter(a => account.assistantIds.includes(a.id));
    const label = account.disabled ? 'Disabled' : admin ? 'System administrator · All Assistants' :
      included.map(a => a.name + (account.administeredAssistantIds.includes(a.id) ? ' (manage)' : '')).join(', ') || 'No Assistant access';
    row.append(name);
    if (!editable) { row.append(el('small',label)); return row; }
    name.append(el('span','Edit access','access-action'),el('small',label));
    row.open = expanded;
    if (!admin && assistants.length) row.append(el('small','Use allows chat. Manage also allows changes to the Assistant for everyone.'));
    for (const item of admin ? [] : assistants) {
      const access = account.administeredAssistantIds.includes(item.id) ? 'admin' : account.assistantIds.includes(item.id) ? 'use' : 'none';
      if (!item.active && access === 'none') continue;
      const group = el('form',undefined,'user-access'), field = el('label',item.name + (item.active ? '' : ' (inactive)'));
      const select = el('select'), save = el('button','Save','secondary');
      select.setAttribute('aria-label',item.name + ' access for ' + account.username);
      select.add(new Option('No access','none'));
      if (item.active || access === 'use') select.add(new Option('Use','use'));
      select.add(new Option('Manage','admin'));
      select.value = access; save.disabled = true;
      select.onchange = () => { save.disabled = select.value === access; };
      group.onsubmit = event => {
        event.preventDefault();
        if (!current(ticket) || !group.isConnected || access === select.value) return;
        void submit('/api/auth/v1/permissions', {principalId:account.principalId, assistantId:item.id, access:select.value},
          () => 'Updated ' + account.username + '’s access to ' + item.name + '.');
      };
      field.append(select); group.append(field,save); row.append(group);
    }
    if (appearances) row.append(appearanceChoices(account,state,ticket));
    return row;
  }

  async function loadUsers(message = '', kind = '', selectedUser = null) {
    resetUsers();
    if (!canShowUsers()) return;
    const ticket = usersVersion;
    notify(message || 'Loading users…');
    try {
      const [{accounts}, assistants, state] = await Promise.all([
        request('/api/auth/v1/accounts'),listAssistants(),
        auth.session.owner ? request(sharingPath).catch(()=>({unavailable:true})) : {}
      ]);
      state.refresh = [];
      if (!current(ticket)) return;
      const active = assistants.filter(a => a.active);
      starting.replaceChildren(...active.map(a => new Option(a.name,a.id)));
      $('security-start').hidden = !active.length;
      $('security-no-assistant').hidden = !!active.length;
      const others = accounts.filter(account => !account.owner && !account.disabled);
      const expanded = selectedUser ?? (others.length === 1 ? others[0].principalId : null);
      directory.replaceChildren(...accounts.map(account =>
        renderAccount(account,assistants,ticket,state,account.principalId===expanded)));
      users.hidden = false;
      notify(message,kind);
    } catch (error) {
      if (!current(ticket) || handleDenial(error)) return;
      retry.hidden = false;
      notify((message ? message + ' ' : '') + 'Couldn’t load the current user list. Try again.', 'error');
    }
  }
  retry.onclick = () => void loadUsers();

  async function submit(path, body, success) {
    if (!canShowUsers() || busy || users.hidden) return;
    const ticket = usersVersion;
    busy = true;
    users.inert = true;
    password.value = '';
    notify('Saving…');
    try {
      const result = await request(path, body);
      if (!current(ticket)) return;
      await loadUsers(success(result),'success',body.principalId ?? result.principalId);
    } catch (error) {
      if (!current(ticket) || handleDenial(error)) return;
      users.inert = false;
      notify('');
      if (error.code === 'account_exists') fieldError(username,'That username is taken. Choose another.');
      else if (error.code === 'invalid_account') fieldError(username,'Choose a valid username.');
      else if (error.code === 'password_too_short') fieldError(password,'Enter at least 12 characters.');
      else if (error.code === 'password_too_long') fieldError(password,'Enter at most 1,024 characters.');
      else if (error.code === 'active_assistant_required') await loadUsers('This Assistant is no longer active. Review the updated choices and try again.','error');
      else await loadUsers('Couldn’t confirm the change. Check the user list before trying again.','error');
    } finally {
      if (current(ticket)) busy = false;
    }
  }
  form.onsubmit = event => {
    event.preventDefault();
    if (!canShowUsers() || busy || users.hidden) return;
    const name = username.value.trim();
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]{2,63}$/.test(name)) return fieldError(username,'Enter a valid username using the format above.');
    if ([...password.value].length < 12) return fieldError(password,'Enter at least 12 characters.');
    if ([...password.value].length > 1024) return fieldError(password,'Enter at most 1,024 characters.');
    const assistantId = starting.value, assistantName = starting.selectedOptions[0]?.text;
    void submit('/api/auth/v1/accounts', {username:name,password:password.value,...(assistantId ? {assistantId} : {})}, result =>
      assistantId && result.assistantPermissions?.includes(assistantId)
        ? result.username + ' can now sign in and chat with ' + assistantName + '.'
        : result.username + ' can now sign in. Add Assistant access to start chatting.');
  };

  return {refresh:loadUsers,clear:resetUsers};
}

export function installSkillDirectory({$,base,request,el,fields,button,status,run}){
  let editingSkill=null;
  const refreshSkills = async () => {
    const result = await request(`${base()}/skills`); $('security-skills').replaceChildren();
    if (!result.skills.length) $('security-skills').append(el('p','No Skill revisions. Save a draft to begin.'));
    for (const skill of result.skills) { const row = el('section', undefined, 'card'); row.append(el('h4', `${skill.name} · revision ${skill.revision} · ${skill.status}`), fields({ 'Skill ID': skill.skillId, Version: skill.version, Description: skill.description }));
      button(row,'Edit as new draft',async () => { editingSkill = { id: skill.skillId, revision: skill.revision }; $('security-skill').value = JSON.stringify({ ...skill, status: 'draft', activationRef: null }, null, 2); $('security-skill').focus(); status('Editing an inert draft. The active Skill remains unchanged until activation.'); });
      if (skill.status === 'draft') button(row,'Activate reviewed Skill', async () => { await request(`${base()}/skills/${skill.skillId}/activate`, { expectedRevision: skill.revision }); await refreshSkills(); });
      button(row,'Show revision history',async () => { const pre = el('pre', JSON.stringify(await request(`${base()}/skills/${skill.skillId}/history`), null, 2)); row.append(pre); }); $('security-skills').append(row);
    }
  };
  $('security-save-skill').onclick = run(async () => { const draft = JSON.parse($('security-skill').value); await request(editingSkill ? `${base()}/skills/${editingSkill.id}/revisions` : `${base()}/skills`, { skill: draft, ...(editingSkill ? { expectedRevision: editingSkill.revision } : {}) }); editingSkill = null; await refreshSkills(); status('Inert Skill draft saved; activation and tool authority are separate.'); });
  $('security-refresh-skills').onclick = run(refreshSkills);
  return {refresh:refreshSkills,clear(){editingSkill=null;}};
}

if(document.body.classList.contains('security-page')) {
  const $ = id => document.getElementById(id), auth = window.lifestreamAuth;
  const status = text => { $('security-status').textContent = text; };
  let epoch = 0, review = null;
  const {el,fields,table}=securityElements();
  const request = async (path, body) => {
    const ticket = epoch; await auth.ready;
    if (ticket !== epoch) throw new Error('Context changed. Review again.');
    const result = await auth.request(path, body, body !== undefined);
    if (ticket !== epoch) throw new Error('Context changed. Previous response discarded.');
    return result;
  };
  const assistant = () => { const id = $('security-assistant').value; if (!id) throw new Error('Choose a Current Assistant first.'); return id; };
  const base = () => `/api/authority/v1/assistants/${encodeURIComponent(assistant())}`;
  const run = fn => async event => {
    event?.preventDefault(); const ticket = epoch, control = event?.currentTarget;
    if (control?.tagName === 'BUTTON') control.disabled = true;
    try { await fn(); } catch (error) { if (ticket === epoch) status(error.message); }
    finally { if (control?.tagName === 'BUTTON' && control.id !== 'security-approve-proposal') control.disabled = false; }
  };
  const button = (parent, text, fn) => { const b = el('button', text); b.type = 'button'; b.onclick = run(fn); parent.append(b); return b; };
  const clear = () => {
    epoch++; skillDirectory.clear(); review = null;
    for (const id of ['security-proposal','security-skills']) $(id).replaceChildren();
    for (const id of ['security-skill','security-proposal-id']) $(id).value = '';
    $('security-approve-proposal').disabled = true; status('');
    window.dispatchEvent(new CustomEvent('lifestream-security-context'));
  };

  const from = new URLSearchParams(location.search).get('from');
  if (from === 'daily') {
    $('security-back').href = '/daily/';
    $('security-back').textContent = 'Back to Daily';
  } else if (['conversation','profile','voice','person','relationship','intake','records','settings','initiative','discovery','insights','lab','readiness','privacy','session','account','memory','adaptations'].includes(from)) {
    $('security-back').href = '/control/#' + from;
  }
  const listAssistants=()=>assistantChoices(request);
  const loadAssistants = async () => {
    const select = $('security-assistant'), previous = select.value, assistants = await listAssistants();
    select.replaceChildren(new Option('Choose an Assistant',''), ...assistants.map(a => new Option(a.name,a.id)));
    if (assistants.some(a => a.id === previous)) select.value = previous;
    else if (previous) clear();
  };
  $('security-assistant').onchange = clear;
  $('security-reload-assistants').onclick = run(loadAssistants);

  const {refresh:loadUsers,clear:resetUsers}=installUserDirectory({
    $,auth,request,el,visible:()=>location.hash==='#people'
  });

  const view = () => {
    const key = location.hash.slice(1), active = ['capabilities','people','skills','proposals'].includes(key) ? key : 'capabilities';
    if(from==='daily'){
      const query=new URLSearchParams({settings:active});
      const reviewId=new URLSearchParams(location.search).get('requestId');
      if(['capabilities','proposals'].includes(active)&&reviewId&&/^[a-zA-Z0-9_-]{1,128}$/.test(reviewId))query.set('requestId',reviewId);
      // Back to Daily always restores the original landing view. A separate
      // link opens the matching section without mutating the saved selection.
      let same=$('security-daily-section');
      if(!same){same=el('a');same.id='security-daily-section';$('security-navigation').append(same);}
      same.href='/daily/?'+query;same.textContent='Open this section in Daily';
    }
    for (const p of document.querySelectorAll('[data-security-panel]')) p.hidden = p.dataset.securityPanel !== active;
    for (const a of document.querySelectorAll('[data-security-view]')) {
      if (a.dataset.securityView === active) {
        a.setAttribute('aria-current','page');
        $('security-heading').textContent = a.textContent;
        document.title = a.textContent + ' · Lifestream';
      } else a.removeAttribute('aria-current');
    }
    $('security-context').hidden = !!auth.session && active !== 'capabilities' && $('auth-recovery-codes').hidden;
    $('security-tool-assistant').hidden = active === 'people' || active === 'proposals';
    status('');
    void loadUsers();
  };
  window.addEventListener('hashchange', () => { view(); $('security-heading').focus(); });
  for (const a of document.querySelectorAll('[data-security-view]')) a.onclick = () => {
    if (matchMedia('(max-width:760px)').matches) $('security-navigation').open = false;
  };
  document.querySelector('.skip-link').onclick = event => {event.preventDefault(); $('security-heading').focus();};
  window.addEventListener('lifestream-audience', () => void loadUsers());
  window.addEventListener('pagehide',resetUsers);
  window.addEventListener('pageshow',event => { if (event.persisted) void loadUsers(); });
  const skillDirectory=installSkillDirectory({$,base,request,el,fields,button,status,run});
  $('security-review-proposal').onclick = run(async () => { review = null; $('security-approve-proposal').disabled = true; const id = $('security-proposal-id').value, result = await request(`/api/auth/v1/proposals/${encodeURIComponent(id)}`); review = { id, digest: result.digest }; $('security-proposal').textContent = JSON.stringify(result.operation, null, 2); $('security-approve-proposal').disabled = result.status !== 'proposed'; });
  $('security-approve-proposal').onclick = run(async () => { if (!review) return; const selected = review; review = null; $('security-approve-proposal').disabled = true; await request(`/api/auth/v1/proposals/${encodeURIComponent(selected.id)}/approve`, { reviewedDigest: selected.digest, humanConfirmed: true }); status('The reviewed operation was submitted once through its normal validation and scope checks.'); });
  $('security-context-panels').append($('authentication-panel'), $('session-context-panel'));
  const mobile = matchMedia('(max-width:760px)'); const navigationSize = () => { $('security-navigation').open=!mobile.matches; }; mobile.addEventListener('change',navigationSize); navigationSize();
  const authChanged = () => {
    clear();
    $('security-assistant').replaceChildren(new Option('Choose an Assistant',''));
    $('security-context').open = !auth.session || !$('auth-recovery-codes').hidden;
    $('security-context').querySelector('summary').textContent = auth.session ? 'Session settings' : 'Sign in';
    const signOut = $('auth-sign-out');
    signOut.classList.add('secondary');
    signOut.hidden = !auth.session;
    document.querySelector('.security-header').append(signOut);
    view();
    if (auth.session) void run(loadAssistants)();
  };
  window.lifestreamSecurity = { request, assistant, base, el, fields, table, epoch: () => epoch };
  window.addEventListener('lifestream-auth',authChanged);
  window.addEventListener('lifestream-session-context',() => { clear(); void loadUsers(); });
  if (auth.mode !== 'unknown') authChanged();
}
