/* Settings, button, keybinding, refresh, module API. */
import { MODULE_ID, SOCKET, L, STATUS, quests, mutate, blank, clean, keep, apply, gated, importJournal } from './store.js';
import { QuestTrackerApp } from './app.js';

let app = null;
let line = Promise.resolve(); /* serial GM writes */

const open = () => (app ??= new QuestTrackerApp()).render(true);

const close = () => app?.rendered && app.close();

const toggle = () => (app?.rendered ? close() : open());

Hooks.once('init', () => {
  game.settings.register(MODULE_ID, 'quests', { scope: 'world', config: false, type: Array, default: [] });
  game.settings.register(MODULE_ID, 'legacy', { scope: 'world', config: false, type: String, default: '' });
  game.settings.register(MODULE_ID, 'gate', { name: 'VQT.Settings.Gate.Name', hint: 'VQT.Settings.Gate.Hint', scope: 'world', config: true, type: Boolean, default: true, onChange: () => ui.players.render() });
  game.settings.register(MODULE_ID, 'gateItem', { name: 'VQT.Settings.GateItem.Name', hint: 'VQT.Settings.GateItem.Hint', scope: 'world', config: true, type: String, default: 'Pocket Guide to Threshold', onChange: () => ui.players.render() });
  game.settings.register(MODULE_ID, 'playerQuests', { name: 'VQT.Settings.PlayerQuests.Name', hint: 'VQT.Settings.PlayerQuests.Hint', scope: 'world', config: true, type: Boolean, default: false, onChange: () => app?.rendered && app.render() }); /* off by default */
  game.settings.register(MODULE_ID, 'autoOpen', { name: 'VQT.Settings.AutoOpen.Name', hint: 'VQT.Settings.AutoOpen.Hint', scope: 'client', config: true, type: Boolean, default: true });
  game.keybindings.register(MODULE_ID, 'toggle', { name: 'VQT.Toggle', editable: [], onDown: () => { if (gated()) toggle(); return true; } }); /* in: key, out: toggle if gated */
});

/* Quest Log button atop the player list. */
Hooks.on('renderPlayerList', (list, html) => {
  const el = html instanceof HTMLElement ? html : html[0]; /* in: v12/v13, out: element */

  if (el.querySelector('.vqt-open') || !gated()) return; /* in: button present or ungated, out: skips */

  const b = document.createElement('button');
  b.type = 'button'; b.className = 'vqt-open'; b.innerHTML = `<i class="fas fa-scroll"></i> ${L('Open')}`;
  b.addEventListener('click', toggle);
  el.prepend(b);
});

/* Gate follows the item changing hands. */
const mine = (item) => !!item.parent && item.parent === game.user.character;

Hooks.on('createItem', (i) => mine(i) && ui.players.render());
Hooks.on('deleteItem', (i) => mine(i) && ui.players.render());

/* Setting change reaches every client, skip mid edit. */
Hooks.on('updateSetting', (s) => { if (s.key === `${MODULE_ID}.quests` && app?.rendered && !app.editing && !app.draft) app.render(); }); /* in: setting, out: render if idle */

/* Module API, active GM alone applies player requests. */
Hooks.once('ready', () => {
  if (!game.user.isGM && game.settings.get(MODULE_ID, 'autoOpen') && gated()) open(); /* in: player, autoOpen, gated, out: window opens */

  game.socket.on(SOCKET, (msg, sender) => { if (game.user === game.users.activeGM && msg?.user === sender) line = line.then(() => apply(msg, game.users.get(sender))).catch((e) => console.error('VQT |', e)); }); /* in: server sender id, out: queued write */

  game.modules.get(MODULE_ID).api = { open, close, toggle, quests, STATUS, importJournal,
    add: (q) => mutate((l) => l.unshift(clean({ ...blank(), ...q }))),
    set: (id, patch) => mutate((l) => { const q = l.find((q) => q.id === id); if (q) Object.assign(q, clean({ ...q, ...patch, status: keep(q, patch.status) })); }), /* in: found quest, out: patched, white locked */
    remove: (id) => mutate((l) => l.findSplice((q) => q.id === id)) };
  Hooks.callAll('vqt.ready', game.modules.get(MODULE_ID).api);
});
