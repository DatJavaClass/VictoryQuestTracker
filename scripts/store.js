/* Shared constants, settings access, legacy journal import. */
export const MODULE_ID = 'victory-quest-tracker';
export const SOCKET = `module.${MODULE_ID}`; /* player request channel */

export const L = (k) => game.i18n.localize(`VQT.${k}`);

export const STATUS = { green: { color: '#66ff66', live: true }, yellow: { color: '#ffcc33', live: true }, orange: { color: '#ff9933', live: true }, gold: { color: '#66ff66' }, red: { color: '#ff6666' }, white: { color: '#ffffff' } }; /* gold draws green star */

export const LIVE = Object.keys(STATUS).filter((k) => STATUS[k].live); /* open statuses */
export const DONE = ['gold', 'red']; /* closed statuses */
export const TABS = [...LIVE, 'white', 'all', 'done']; /* window tab order */
export const TYPES = ['story', 'interlude', 'objective']; /* quest types */

export const quests = () => foundry.utils.deepClone(game.settings.get(MODULE_ID, 'quests'));

export const save = (list) => game.settings.set(MODULE_ID, 'quests', list);

export const gated = (user = game.user) => user.isGM || !game.settings.get(MODULE_ID, 'gate') || !!user.character?.items.some((i) => i.name === game.settings.get(MODULE_ID, 'gateItem'));

export const playerSet = () => game.settings.get(MODULE_ID, 'playerQuests'); /* players may write quests */

export const blank = (status = 'green', owner) => ({ id: foundry.utils.randomID(8), name: '', note: '', type: 'story', status, owner, created: Date.now() });

export const clean = (q) => ({ ...q, name: String(q.name ?? '').trim().slice(0, 60), note: String(q.note ?? '').trim().slice(0, 256), type: TYPES.includes(q.type) ? q.type : 'story', status: STATUS[q.status] ? q.status : 'green', owner: q.status === 'white' ? q.owner : undefined }); /* in: white, out: owner */

/* Player quests: level, cap, count, status lock. */
export const level = (user) => { const d = user?.character?.system?.details?.level; return Number(d?.value ?? d) || 0; }; /* in: level.value, out: number */

export const cap = (user) => user.isGM ? Infinity : Math.max(0, Math.floor(level(user) / 3)); /* in: GM, out: uncapped */

export const owned = (user) => quests().filter((q) => q.status === 'white' && q.owner === user.id).length;

export const keep = (q, s) => STATUS[s] && s !== 'white' && q.status !== 'white' ? s : q.status; /* in: white, out: unchanged */

/* One write per mutation, edits in place. */
export async function mutate(fn) { const list = quests(); fn(list); await save(list); return list; }

/* One door: GM writes, players ask the GM. */
export function request(op, data) {
  if (game.user.isGM) return apply({ op, ...data }, game.user); /* in: GM, out: direct write */
  if (!game.users.activeGM) { ui.notifications.warn(L('NoGM')); return false; } /* in: no GM, out: warns, false */
  game.socket.emit(SOCKET, { op, ...data, user: game.user.id });
}

/* GM side write, players rebuilt here, never trusted. */
export async function apply({ op, id, quest } = {}, user) {
  if (!user || !(user.isGM || playerSet())) return; /* in: sender, out: unknown or barred exits */

  const gm = user.isGM, mine = (q) => gm || (q.status === 'white' && q.owner === user.id); /* who may change */
  const fields = { name: quest?.name, note: quest?.note, type: quest?.type }; /* client fields only */
  const add = clean(gm ? { ...blank(), ...quest } : { ...blank('white', user.id), ...fields }); /* player status, owner forced */

  switch (op) { /* in: op, out: one write or none */
    case 'add': if (add.name && (gm || owned(user) < cap(user))) await mutate((l) => l.unshift(add)); break; /* in: name, cap, out: added or dropped */
    case 'edit': await mutate((l) => { const q = l.find((q) => q.id === id && mine(q)), c = q && clean({ ...q, ...fields }); if (c?.name) Object.assign(q, c); }); break; /* in: own quest, name, out: merged */
    case 'remove': await mutate((l) => l.findSplice((q) => q.id === id && mine(q))); break; /* in: own quest, out: removed */
  }
}

/* Legacy "Color/Type/Name/Note/" lines. >> finished, [Failed] red. */
const LEGACY = /(red|yellow|green)\/(story|interlude|objective)\/([^\/\n\r]+)\/?([^\/\n\r]*)?/i; /* legacy line pattern */
const COLOR = { red: 'orange', yellow: 'yellow', green: 'green' }; /* legacy color map */

export function parseLegacy(html) {
  const div = document.createElement('div'), out = [];

  div.innerHTML = html.replace(/<\/(p|h\d|li|div|br)>/gi, '\n');

  for (let line of div.textContent.split(/[\n\r]+/)) { /* in: line, out: quests pushed */
    line = line.trim();
    if (!line || /^(\/\/|\/\*|\*)/.test(line)) continue; /* in: blank or guide line, out: skips */
    const done = line.startsWith('>>'), m = (done ? line.slice(2) : line).match(LEGACY);
    if (!m) continue; /* in: match, out: skips junk */
    const failed = /^\s*\[failed\]/i.test(m[3]), name = m[3].replace(/^\s*\[failed\]\s*/i, '');
    out.push(clean({ ...blank(done ? (failed ? 'red' : 'gold') : COLOR[m[1].toLowerCase()]), name, note: m[4] ?? '', type: m[2].toLowerCase() }));
  }

  return out;
}

/* Import one journal page, skip names already tracked. */
export async function importJournal(uuid, pageName) {
  const journal = await fromUuid(uuid), page = journal?.pages?.find((p) => p.name === pageName) ?? journal?.pages?.contents[0];
  if (!page) throw new Error(`VQT: page "${pageName}" not found in ${uuid}`); /* in: page, out: throws if missing */

  const have = new Set(quests().map((q) => q.name.toLowerCase())), add = parseLegacy(page.text?.content ?? '').filter((q) => !have.has(q.name.toLowerCase()));
  if (add.length) await mutate((list) => list.push(...add)); /* in: new quests, out: appended */

  return add.length;
}
