// Runs entry.js against a stand-in for the Tavo API. Run with: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const dir = path.join(__dirname, '..', 'nsfw-level');
const source = fs.readFileSync(path.join(dir, 'entry.js'), 'utf8');
const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
const schema = manifest.contributes.settings.schema;

function load({ config = {}, chat = {}, pick = null } = {}) {
  const defaults = Object.fromEntries(schema.map((field) => [field.key, field.default]));
  const settings = { ...defaults, ...config };
  const app = { chat: { ...chat }, toasts: [], emitted: [], picker: null, hooks: {}, actions: {} };
  const tavo = {
    plugin: {
      config: { get: (key) => settings[key] ?? null },
      on: (type, handler) => { app.hooks[type] = handler; },
      emit: (type, data) => { app.emitted.push({ type, ...data }); },
      onInputAction: (id, handler) => { app.actions[id] = handler; },
    },
    variable: {
      get: async (name) => app.chat[name],
      set: async (name, value) => { app.chat[name] = value; },
      unset: async (name) => delete app.chat[name],
    },
    utils: {
      select: async (options, title, selected) => { app.picker = { options, title, selected }; return pick; },
      toast: (text) => { app.toasts.push(text); },
    },
  };
  new Function('tavo', source)(tavo);
  app.prepare = async () => {
    const added = [];
    await app.hooks['generation:prepare']({ text: 'hi', addContext: (context) => added.push(context) });
    assert.equal(added.length, 1);
    return added[0];
  };
  return app;
}

const values = schema[0].options.map((option) => option.value);

test('every input action in the manifest has a handler', () => {
  const app = load();
  assert.deepEqual(Object.keys(app.actions), manifest.contributes.inputActions.map((action) => action.id));
});

test('picker levels match the settings options', async () => {
  const app = load();
  await app.actions['set-level']();
  assert.deepEqual(
    app.picker.options.slice(1).map(({ value, label }) => ({ value, label })),
    schema[0].options,
  );
});

test('each level sends its own instruction, always with the adults-only rule', async () => {
  const texts = [];
  for (const defaultLevel of values) texts.push((await load({ config: { defaultLevel } }).prepare()).text);
  assert.equal(new Set(texts).size, values.length);
  for (const text of texts) assert.match(text, /Only adults \(18\+\)/);
});

test('instruction goes in as a system block just before the latest message', async () => {
  const { role, position } = await load().prepare();
  assert.equal(role, 'system');
  assert.deepEqual(position, { type: 'atDepth', depth: 1 });
});

test('chat level wins over the default level', async () => {
  const both = await load({ config: { defaultLevel: 'explicit' }, chat: { nsfwLevel: 'sfw' } }).prepare();
  const sfw = await load({ config: { defaultLevel: 'sfw' } }).prepare();
  assert.equal(both.text, sfw.text);
});

test('unknown stored levels fall back', async () => {
  const sfw = (await load().prepare()).text;
  assert.equal((await load({ config: { defaultLevel: 'nope' } }).prepare()).text, sfw);
  assert.equal((await load({ chat: { nsfwLevel: 'nope' } }).prepare()).text, sfw);
});

test('picking a level saves it for the chat', async () => {
  const app = load({ pick: 'mature' });
  await app.actions['set-level']();
  assert.equal(app.picker.selected, 'default');
  assert.equal(app.chat.nsfwLevel, 'mature');
  assert.deepEqual(app.toasts, ['NSFW level: 3 · Mature']);
});

test('picking the default clears the chat level', async () => {
  const app = load({ config: { defaultLevel: 'romance' }, chat: { nsfwLevel: 'mature' }, pick: 'default' });
  await app.actions['set-level']();
  assert.equal(app.picker.selected, 'mature');
  assert.equal('nsfwLevel' in app.chat, false);
  assert.deepEqual(app.toasts, ['NSFW level: 1 · Romance']);
});

test('cancelling the picker changes nothing', async () => {
  const app = load({ chat: { nsfwLevel: 'mature' }, pick: null });
  await app.actions['set-level']();
  assert.equal(app.chat.nsfwLevel, 'mature');
  assert.deepEqual(app.toasts, []);
});

test('never-include topics are listed only when set', async () => {
  assert.doesNotMatch((await load().prepare()).text, /Never include/);
  const { text } = await load({ config: { neverInclude: ' gore \n\nspiders\n' } }).prepare();
  assert.match(text, /^Never include: gore; spiders\.$/m);
});

test('without addContext the instruction is put before the message text', async () => {
  const event = { text: 'hi' };
  await load().hooks['generation:prepare'](event);
  assert.match(event.text, /^\[Content level[\s\S]+\n\nhi$/);
});

test('the badge gets the level of the chat', async () => {
  const app = load({ config: { defaultLevel: 'romance' }, chat: { nsfwLevel: 'explicit' } });
  await app.hooks['badge-ready']();
  assert.equal(app.emitted.at(-1).type, 'level-changed');
  assert.equal(app.emitted.at(-1).label, '4 · Explicit');
});

test('the badge follows a newly picked level', async () => {
  const app = load({ pick: 'mature' });
  await app.hooks['open-picker']();
  assert.equal(app.emitted.at(-1).label, '3 · Mature');
});

test('the manifest only references files that exist', () => {
  const files = [manifest.entry, ...manifest.contributes.htmlFragments.map((fragment) => fragment.src)];
  for (const file of files) assert.ok(fs.existsSync(path.join(dir, file)), file);
});
