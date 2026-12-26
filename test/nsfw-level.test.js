// Runs entry.js against a stand-in for the Tavo API. Run with: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const dir = path.join(__dirname, '..', 'nsfw-level');
const source = fs.readFileSync(path.join(dir, 'entry.js'), 'utf8');
const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
const schema = manifest.contributes.settings.schema;

const ALICE = { id: 12, name: 'Alice' };
const LEE = { id: 7, name: 'Lee' };

// `chat` holds the chat variables, `pick` and `answer` are what the user chooses.
function load({ config = {}, chat = {}, characters = [ALICE], pick = null, answer = null } = {}) {
  const defaults = Object.fromEntries(schema.map((field) => [field.key, field.default]));
  const settings = { ...defaults, ...config };
  const app = { chat: { ...chat }, toasts: [], emitted: [], picker: null, question: null, hooks: {}, actions: {} };
  const tavo = {
    plugin: {
      config: { get: (key) => settings[key] ?? null },
      on: (type, handler) => { app.hooks[type] = handler; },
      emit: (type, data) => { app.emitted.push({ type, ...data }); },
      onInputAction: (id, handler) => { app.actions[id] = handler; },
    },
    chat: { current: async () => ({ id: 1, characters }) },
    variable: {
      get: async (name) => app.chat[name],
      set: async (name, value) => { app.chat[name] = value; },
      unset: async (name) => delete app.chat[name],
    },
    utils: {
      select: async (options, title, selected) => { app.picker = { options, title, selected }; return pick; },
      ask: async (question) => {
        app.question = question;
        return answer === null ? { status: 'cancelled' } : { status: 'answered', answer };
      },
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
  assert.match(event.text, /^\[Content settings[\s\S]+\n\nhi$/);
});

test('the badge gets the level of the chat', async () => {
  const app = load({ config: { defaultLevel: 'romance' }, chat: { nsfwLevel: 'explicit' } });
  await app.hooks['badge-ready']();
  assert.equal(app.emitted.at(-1).type, 'status-changed');
  assert.equal(app.emitted.at(-1).level.label, '4 · Explicit');
});

test('the badge follows a newly picked level', async () => {
  const app = load({ pick: 'mature' });
  await app.hooks['pick-level']();
  assert.equal(app.emitted.at(-1).level.label, '3 · Mature');
});

test('the manifest only references files that exist', () => {
  const files = [manifest.entry, ...manifest.contributes.htmlFragments.map((fragment) => fragment.src)];
  for (const file of files) assert.ok(fs.existsSync(path.join(dir, file)), file);
});

test('picking an age saves it, tells the model, and updates the badge', async () => {
  const app = load({ answer: ' 28 ' });
  assert.doesNotMatch((await app.prepare()).text, /Character ages/);
  await app.actions['set-age']();
  assert.equal(app.question.defaultValue, 'as-written');
  assert.deepEqual(app.chat.nsfwLevelAges, { 12: 28 });
  assert.equal(app.emitted.at(-1).age.label, 'Age 28');
  assert.match((await app.prepare()).text, /Character ages in this chat: Alice is 28\./);
});

test('ages under 18 and other invalid input are refused', async () => {
  for (const answer of ['17', '0', '-20', '17.9', '18.5', '1e3', '0x20', 'twenty', '10000', '']) {
    const app = load({ chat: { nsfwLevelAges: { 12: 30 } }, answer });
    await app.actions['set-age']();
    assert.deepEqual(app.chat.nsfwLevelAges, { 12: 30 }, answer);
    assert.match(app.toasts[0], /^Not changed/, answer);
  }
});

test('a stored age under 18 is ignored', async () => {
  const app = load({ chat: { nsfwLevelAges: { 12: 15 } } });
  assert.doesNotMatch((await app.prepare()).text, /Character ages|15/);
  await app.hooks['badge-ready']();
  assert.equal(app.emitted.at(-1).age.label, 'Age as written');
});

test('an age never applies to a character written as a minor', async () => {
  for (const defaultLevel of values) {
    const { text } = await load({ config: { defaultLevel }, chat: { nsfwLevelAges: { 12: 28 } } }).prepare();
    assert.match(text, /If a character is written as a minor, ignore the age above: they stay a minor/);
    assert.match(text, /Only adults \(18\+\)/);
  }
});

test('as written removes the age, cancelling keeps it', async () => {
  const removed = load({ chat: { nsfwLevelAges: { 12: 28 } }, answer: 'as-written' });
  await removed.actions['set-age']();
  assert.equal(removed.question.defaultValue, '28');
  assert.deepEqual(removed.chat.nsfwLevelAges, {});
  const kept = load({ chat: { nsfwLevelAges: { 12: 28 } } });
  await kept.actions['set-age']();
  assert.deepEqual(kept.chat.nsfwLevelAges, { 12: 28 });
});

test('in a group each character has its own age', async () => {
  const app = load({ characters: [ALICE, LEE], chat: { nsfwLevelAges: { 12: 28, 99: 40 } }, pick: '7', answer: '45' });
  await app.hooks['pick-age']();
  assert.deepEqual(app.picker.options.map(({ label, meta }) => `${label}: ${meta}`), ['Alice: Age 28', 'Lee: As written']);
  assert.equal(app.emitted.at(-1).age.label, 'Alice 28, Lee 45');
  assert.match((await app.prepare()).text, /: Alice is 28; Lee is 45\. /);
});

test('without characters there is no age badge and nothing to pick', async () => {
  const app = load({ characters: [] });
  await app.hooks['badge-ready']();
  assert.equal(app.emitted.at(-1).age, null);
  await app.actions['set-age']();
  assert.equal(app.question, null);
});
