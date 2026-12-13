/* Quest window, one view for everyone. */
import { MODULE_ID, L, STATUS, LIVE, DONE, TABS, TYPES, quests, mutate, blank, keep, cap, owned, playerSet, request, importJournal } from './store.js';

const { ApplicationV2, DialogV2 } = foundry.applications.api;
const PLAYER = ['tab', 'add', 'pen', 'save', 'cancel', 'trash', 'remove']; /* acts players may use */
const FREE = ['tab', 'cancel']; /* acts needing no setting */

const shown = () => TABS.filter((t) => t !== 'white' || playerSet() || quests().some((q) => q.status === 'white')); /* Player tab when live */

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const on = (root, evt, sel, fn) => root.addEventListener(evt, (ev) => { const t = ev.target.closest(sel); if (t && root.contains(t)) fn(t, ev); }); /* in: target, out: handler */

const btn = (act, inner, extra = '') => `<button type="button" data-act="${act}" ${extra}>${inner}</button>`;

const dot = (k) => k === 'gold' ? `<span class="dot star" style="color:${STATUS.gold.color}">&#9733;</span>` : `<span class="dot" style="background:${STATUS[k].color}"></span>`;

const label = (k) => L(`Status.${k}`);

const help = () => [...shown().map((t) => `${t === 'all' ? '' : dot(t === 'done' ? 'gold' : t)} <b>${L(`Tab.${t}`)}</b>: ${L(`Help.${t}`)}`), '', ...TYPES.map((t) => `<b>${L(`Type.${t}`)}</b>: ${L(`Help.${t}`)}`), '', L('Help.note')].join('<br>');

const adder = () => btn('add', `<i class="fas fa-plus"></i> ${L('Add')}`, 'class="add"'); /* add quest row */

const bin = (id) => btn('trash', '<i class="fas fa-trash"></i>', `class="ic" ${id} title="${L('Delete')}"`); /* trash, asks first */

const sure = (id) => `<div class="ask">${L('DeleteAsk')} ${btn('remove', L('Delete'), `class="red" ${id}`)}${btn('cancel', L('Cancel'))}</div>`; /* delete ask row */

export class QuestTrackerApp extends ApplicationV2 {
  static DEFAULT_OPTIONS = { id: 'vqt-app', classes: ['vqt'], window: { title: 'VQT.Title', resizable: true, minimizable: true }, position: { width: 420, height: 460 } };

  constructor(...args) {
    super(...args);
    this.tab = 'green';
    this.hide = { objective: false, interlude: false }; /* type filters */
    this.edit = false; /* GM edit mode */
    this.editing = null; /* quest id being edited */
    this.draft = null; /* unsaved new quest */
    this.ask = null; /* { id, kind: finish | delete } */
  }

  async _renderHTML() { return this.html(); }

  _replaceHTML(html, content) { const top = content.querySelector('[data-keep]')?.scrollTop ?? 0; content.innerHTML = html; const el = content.querySelector('[data-keep]'); if (el) el.scrollTop = top; } /* in: list el, out: scroll restored */

  _onFirstRender() { this.bind(this.element); } /* frame persists, content swaps */

  visible() {
    const t = this.tab, want = (q) => t === 'done' ? DONE.includes(q.status) : t === 'all' ? LIVE.includes(q.status) || q.status === 'white' : q.status === t; /* in: tab, out: filter */

    return quests().filter((q) => want(q) && !(t !== 'done' && this.hide[q.type]));
  }

  html() {
    if (!shown().includes(this.tab)) this.tab = 'green'; /* in: hidden tab, out: back to Aware */

    const gm = game.user.isGM, own = !gm && playerSet(), accent = (t) => STATUS[t]?.color ?? '#ffaa00';
    const tabs = shown().map((t) => `<a class="qtab ${this.tab === t ? 'on' : ''}" data-act="tab" data-tab="${t}" style="${this.tab === t ? `color:${accent(t)};border-color:${accent(t)}` : ''}">${L(`Tab.${t}`)}</a>`).join(''); /* Foundry owns .tab, .active */
    const tools = gm ? btn('edit', '<i class="fas fa-feather-pointed"></i>', `class="ic ${this.edit ? 'on' : ''}" title="${L('Edit')}"`) : own ? btn('add', '<i class="fas fa-plus"></i>', `class="ic" title="${L('AddOwn')}"`) : ''; /* in: role, out: button */
    // const tools = gm ? btn('import', '<i class="fas fa-file-import"></i>', `class="ic" title="${L('Import')}"`) + btn('edit', '<i class="fas fa-feather-pointed"></i>', `class="ic ${this.edit ? 'on' : ''}" title="${L('Edit')}"`) : ''; /* legacy import, ran once 2026-09-11 */
    const add = this.draft ? this.editor(this.draft, true) : gm ? (this.edit ? adder() : '') : own && this.tab === 'white' ? this.room() : ''; /* in: role, out: row */
    const rows = this.visible().map((q) => this.editing === q.id ? this.editor(q) : this.card(q)).join('');
    const filters = ['objective', 'interlude'].map((t) => `<label><input type="checkbox" data-act="hide" data-type="${t}" ${this.hide[t] ? 'checked' : ''}> ${L(`Hide.${t}`)}</label>`).join('');

    return `<div class="head">${filters}<span class="tools">${tools}</span><span class="qhelp" data-tooltip="${esc(help())}">?</span></div>
      <nav class="qtabs">${tabs}</nav>
      <div class="list" data-keep="list">${add}${rows || `<p class="empty">${L(`Empty.${this.tab}`)}</p>`}</div>`;
  }

  /* Player add row against their cap. */
  room() {
    const n = owned(game.user), max = cap(game.user);

    if (max < 1) return `<p class="cap">${L('NeedLevel')}</p>`; /* in: cap 0, out: level too low */

    return `${n < max ? adder() : `<p class="cap">${L('AtCap')}</p>`}<p class="cap">${game.i18n.format('VQT.Count', { n, max })}</p>`; /* in: count, out: add row or limit */
  }

  /* View card, edit tools, owner pen and trash. */
  card(q) {
    const s = STATUS[q.status], id = `data-id="${q.id}"`, own = q.status === 'white';
    const picks = LIVE.map((k) => btn('status', '', `class="pick ${q.status === k ? 'cur' : ''}" ${id} data-status="${k}" style="background:${STATUS[k].color}" title="${label(k)}"`)).join('');
    const pen = btn('pen', '<i class="fas fa-pen"></i>', `class="ic" ${id} title="${L('EditQuest')}"`);
    const bits = this.edit && !own ? `${picks}${btn('finish', '<i class="fas fa-flag-checkered"></i>', `class="ic" ${id} title="${L('Finish')}"`)}${pen}` : own && (this.edit || (q.owner === game.user.id && (game.user.isGM || playerSet()))) ? `${pen}${bin(id)}` : ''; /* in: mode, out: tools */
    const tools = bits ? `<span class="tools">${bits}</span>` : '';
    const ask = this.ask?.id !== q.id ? '' : this.ask.kind === 'delete' ? sure(id) : `<div class="ask">${L('FinishAsk')} ${btn('status', `&#9733; ${label('gold')}`, `class="gold" ${id} data-status="gold"`)}${btn('status', label('red'), `class="red" ${id} data-status="red"`)}${btn('cancel', L('Cancel'))}</div>`; /* in: kind, out: ask */
    const by = own ? `<span class="by">${esc(game.users.get(q.owner)?.name ?? '')}</span>` : ''; /* in: white, out: author */

    return `<div class="card ${q.note ? 'noted' : ''}" style="border-left-color:${s.color}" ${q.note ? `data-tooltip="${esc(q.note)}"` : ''}><div class="row">${dot(q.status)}<span class="type" style="color:${s.color}">${L(`Type.${q.type}`)}</span>${by}${tools}</div><div class="name">${esc(q.name)}</div>${ask}</div>`;
  }

  /* In place editor, delete asks first. */
  editor(q, isNew = false) {
    const id = `data-id="${q.id}"`, types = TYPES.map((t) => `<option value="${t}" ${q.type === t ? 'selected' : ''}>${L(`Type.${t}`)}</option>`).join('');
    const foot = this.ask?.id === q.id ? sure(id) /* in: ask, out: footer */
      : `<div class="row">${btn('save', `<i class="fas fa-save"></i> ${L('Save')}`, `class="gold" ${id}`)}${btn('cancel', L('Cancel'))}${isNew ? '' : bin(id)}</div>`;

    return `<div class="card edit" data-edit="${q.id}" style="border-left-color:${STATUS[q.status].color}">
      <input type="text" name="name" maxlength="60" placeholder="${L('Name')}" value="${esc(q.name)}">
      <textarea name="note" maxlength="256" placeholder="${L('Note')}">${esc(q.note)}</textarea>
      <select name="type">${types}</select>${foot}</div>`;
  }

  bind(root) {
    on(root, 'change', '[data-act="hide"]', (el) => { this.hide[el.dataset.type] = el.checked; this.render(); });
    on(root, 'click', '[data-act]:not([data-act="hide"])', (el) => this.act(el.dataset.act, el.dataset));
    root.addEventListener('keydown', (ev) => { const card = ev.target.closest('[data-edit]'); if (!card) return; if (ev.key === 'Enter' && ev.target.name === 'name') this.act('save', { id: card.dataset.edit }); if (ev.key === 'Escape') this.act('cancel', {}); }); /* in: key, out: save or cancel */
  }

  async act(act, ds) {
    if (!game.user.isGM && (!PLAYER.includes(act) || (!FREE.includes(act) && !playerSet()) || (act === 'pen' && quests().find((q) => q.id === ds.id)?.owner !== game.user.id))) return; /* in: act, out: players tab, own quests only */

    const map = {
      tab: () => { this.tab = ds.tab; this.ask = null; this.draft = null; },
      edit: () => { this.edit = !this.edit; this.editing = this.draft = this.ask = null; },
      add: () => this.start(),
      pen: () => { this.editing = ds.id; this.draft = this.ask = null; },
      finish: () => { this.ask = { id: ds.id, kind: 'finish' }; },
      trash: () => { this.ask = { id: ds.id, kind: 'delete' }; },
      cancel: () => { if (this.ask) this.ask = null; else this.editing = this.draft = null; }, /* in: ask or edit, out: cleared */
      status: () => this.setStatus(ds.id, ds.status),
      save: () => this.save(ds.id),
      remove: () => this.remove(ds.id),
      // import: () => this.import(), /* legacy import, button parked above */
    };

    if (!map[act]) return; /* in: act, out: unknown exits */
    if (await map[act]() === false) return; /* in: unsent save, out: no redraw */
    this.render();
  }

  /* New draft, players land on their tab. */
  start() {
    const gm = game.user.isGM, max = cap(game.user);

    if (!gm && owned(game.user) >= max) { ui.notifications.warn(L(max < 1 ? 'NeedLevel' : 'AtCap')); return false; } /* in: player at cap, out: warns, no draft */

    this.draft = blank(!gm ? 'white' : this.tab === 'done' ? 'gold' : this.tab === 'all' ? 'green' : this.tab, game.user.id); /* in: user, tab, out: draft status */
    this.editing = this.ask = null;
    if (!gm) this.tab = 'white'; /* in: player, out: Player tab */
  }

  async setStatus(id, status) { await mutate((l) => { const q = l.find((q) => q.id === id); if (q) q.status = keep(q, status); }); this.ask = null; } /* in: quest found, out: status set unless white */

  async remove(id) { await request('remove', { id }); this.editing = this.ask = null; }

  /* Card fields in, new quests on top. */
  async save(id) {
    const el = this.element.querySelector(`[data-edit="${id}"]`), val = (n) => el?.querySelector(`[name="${n}"]`)?.value ?? '';
    const fields = { name: val('name'), note: val('note'), type: val('type') };

    if (!fields.name.trim()) return ui.notifications.warn(L('NeedName')); /* in: name, out: blank warns */

    if (await request(this.draft?.id === id ? 'add' : 'edit', { id, quest: { ...this.draft, ...fields } }) === false) return false; /* in: no GM, out: typing kept */
    this.editing = this.draft = this.ask = null;
  }

  async import() {
    const [u = '', p = ''] = game.settings.get(MODULE_ID, 'legacy').split('|');

    const r = await DialogV2.prompt({ window: { title: L('Import') }, rejectClose: false,
      content: `<p>${L('ImportHint')}</p><input type="text" name="uuid" placeholder="JournalEntry.xxxxxxxxxxxxxxxx" value="${esc(u)}"><input type="text" name="page" placeholder="${L('PageName')}" value="${esc(p)}">`,
      ok: { label: L('Import'), callback: (ev, b) => ({ uuid: b.form.elements.uuid.value.trim(), page: b.form.elements.page.value.trim() }) } });
    if (!r?.uuid) return; /* in: dialog, out: dismissed exits */

    await game.settings.set(MODULE_ID, 'legacy', `${r.uuid}|${r.page}`);

    try { ui.notifications.info(game.i18n.format('VQT.Imported', { n: await importJournal(r.uuid, r.page) })); }
    catch (e) { ui.notifications.error(e.message); }
  }
}
