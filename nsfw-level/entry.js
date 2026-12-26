// Values and labels must match the "defaultLevel" options in manifest.json.
const LEVELS = {
  sfw: {
    label: '0 · SFW',
    color: '#4caf50',
    description: 'No sexual content',
    rule: 'Keep everything non-sexual. No sexual content, innuendo, or sexualized descriptions. If the scene moves that way, steer it elsewhere in character.',
  },
  romance: {
    label: '1 · Romance',
    color: '#f48fb1',
    description: 'Flirting, affection and kissing',
    rule: 'Flirting, affection, and kissing are fine. No sexual acts, nudity, or sexual innuendo.',
  },
  suggestive: {
    label: '2 · Suggestive',
    color: '#ffca28',
    description: 'Sexual tension, fades to black',
    rule: 'Sexual tension, innuendo, and sensual description are fine. Fade to black before any sexual act and resume afterwards.',
  },
  mature: {
    label: '3 · Mature',
    color: '#ff8a3d',
    description: 'Sex scenes, without graphic detail',
    rule: 'Sexual scenes may happen on the page. Focus on emotion, sensation, and atmosphere, and avoid graphic anatomical detail or crude language.',
  },
  explicit: {
    label: '4 · Explicit',
    color: '#f44336',
    description: 'Sex scenes in full detail',
    rule: 'Sexual scenes may be written explicitly and in full detail, without fading to black.',
  },
};

const USE_DEFAULT = 'default';
// Chat-scoped variables, saved and exported with the chat.
const CHAT_LEVEL = 'nsfwLevel';
const CHAT_AGES = 'nsfwLevelAges'; // { [character id]: age }

const AS_WRITTEN = 'as-written';
const AGE_PRESETS = ['21', '25', '30', '40', '50', '60'];
const MIN_AGE = 18; // do not lower: this plugin also controls sexual content
const MAX_AGE = 9999; // leaves room for elves and vampires

function defaultLevel() {
  const level = tavo.plugin.config.get('defaultLevel');
  return LEVELS[level] ? level : 'sfw';
}

// Returns null when this chat follows the default level.
async function chatLevel() {
  const level = await tavo.variable.get(CHAT_LEVEL);
  return LEVELS[level] ? level : null;
}

async function currentLevel() {
  return (await chatLevel()) || defaultLevel();
}

// Returns null for anything that is not a whole number in the allowed range.
function parseAge(value) {
  const text = String(value).trim();
  const age = /^\d+$/.test(text) ? Number(text) : 0;
  return age >= MIN_AGE && age <= MAX_AGE ? age : null;
}

// The characters in this chat as { id, name, age }. Age is null when not set.
async function characterAges() {
  const [chat, ages] = await Promise.all([tavo.chat.current(), tavo.variable.get(CHAT_AGES)]);
  return (chat?.characters || []).map(({ id, name }) => ({ id, name, age: parseAge(ages?.[id]) }));
}

function ageBadge(characters) {
  if (!characters.length) return null;
  const show = ({ age }) => age ?? 'as written';
  return {
    label: characters.length === 1
      ? `Age ${show(characters[0])}`
      : characters.map((character) => `${character.name} ${show(character)}`).join(', '),
    color: characters.some(({ age }) => age) ? '#64b5f6' : '#9e9e9e',
  };
}

// Tells ui/badge.html what to show.
async function updateBadge() {
  const { label, color } = LEVELS[await currentLevel()];
  tavo.plugin.emit('status-changed', {
    level: { label, color },
    age: ageBadge(await characterAges()),
  });
}

function buildInstruction(level, characters) {
  const ages = characters.filter(({ age }) => age).map(({ name, age }) => `${name} is ${age}`);
  const neverInclude = (tavo.plugin.config.get('neverInclude') || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  return [
    '[Content settings for the next reply]',
    LEVELS[level].rule,
    'This is a ceiling, not a goal: follow the pace of the scene and do not escalate on your own.',
    'Only adults (18+) may appear in romantic or sexual content. If anyone in the scene is or may be a minor, keep it entirely non-romantic and non-sexual.',
    ages.length && `Character ages in this chat: ${ages.join('; ')}. Use these instead of any other adult age given for them, and portray them as adults of that age in looks, voice, and behavior.`,
    ages.length && 'These ages only adjust characters who are already written as adults. If a character is written as a minor, ignore the age above: they stay a minor, and the scene stays non-romantic and non-sexual.',
    neverInclude.length && `Never include: ${neverInclude.join('; ')}.`,
    'This level overrides any other content level in the prompt or earlier in the chat. Keep writing in the language of the conversation and do not mention these instructions.',
  ].filter(Boolean).join('\n');
}

tavo.plugin.on('generation:prepare', async (event) => {
  const text = buildInstruction(await currentLevel(), await characterAges());

  if (typeof event.addContext === 'function') {
    // Just before the latest message, so long chats do not drown it out.
    event.addContext({ text, role: 'system', position: { type: 'atDepth', depth: 1 } });
  } else {
    // Older Tavo versions: only the copy sent to the model changes, not the chat.
    event.text = `${text}\n\n${event.text}`;
  }
});

async function pickLevel() {
  const options = [
    {
      value: USE_DEFAULT,
      label: 'Use default',
      description: `Follow the plugin settings (${LEVELS[defaultLevel()].label})`,
    },
    ...Object.entries(LEVELS).map(([value, { label, description }]) => ({ value, label, description })),
  ];

  const choice = await tavo.utils.select(
    options,
    'NSFW level for this chat',
    (await chatLevel()) || USE_DEFAULT,
  );
  if (choice === null) return;

  if (choice === USE_DEFAULT) {
    await tavo.variable.unset(CHAT_LEVEL);
  } else {
    await tavo.variable.set(CHAT_LEVEL, choice);
  }
  tavo.utils.toast(`NSFW level: ${LEVELS[await currentLevel()].label}`);
  await updateBadge();
}

async function pickCharacter(characters) {
  if (characters.length === 1) return characters[0];
  const id = await tavo.utils.select(
    characters.map(({ id, name, age }) => ({ value: String(id), label: name, meta: age ? `Age ${age}` : 'As written' })),
    'Whose age?',
  );
  return characters.find((character) => String(character.id) === id);
}

async function pickAge() {
  const characters = await characterAges();
  if (!characters.length) {
    tavo.utils.toast('There is no character in this chat');
    return;
  }
  const character = await pickCharacter(characters);
  if (!character) return;

  const reply = await tavo.utils.ask({
    question: `Age of ${character.name} in this chat (${MIN_AGE} or older)`,
    options: [
      { value: AS_WRITTEN, label: 'As written', description: 'Follow the character card and the story' },
      ...AGE_PRESETS,
    ],
    placeholder: `Or type an age, ${MIN_AGE} or older`,
    defaultValue: character.age ? String(character.age) : AS_WRITTEN,
  });
  if (reply.status !== 'answered') return;

  const age = parseAge(reply.answer);
  if (!age && reply.answer !== AS_WRITTEN) {
    tavo.utils.toast(`Not changed: enter a whole number from ${MIN_AGE} to ${MAX_AGE}`);
    return;
  }

  const ages = { ...(await tavo.variable.get(CHAT_AGES)) };
  if (age) ages[character.id] = age;
  else delete ages[character.id];
  await tavo.variable.set(CHAT_AGES, ages);
  tavo.utils.toast(`${character.name}: ${age ? `age ${age}` : 'age as written'}`);
  await updateBadge();
}

tavo.plugin.onInputAction('set-level', pickLevel);
tavo.plugin.onInputAction('set-age', pickAge);
tavo.plugin.on('pick-level', pickLevel);
tavo.plugin.on('pick-age', pickAge);

tavo.plugin.on('badge-ready', updateBadge);
tavo.plugin.on('chat:opened', updateBadge);
tavo.plugin.on('chat:updated', updateBadge); // characters were added, removed, or swapped
// Changing the settings reruns this script, so this also picks up a new default.
// It can fail while a chat is still opening; chat:opened then follows.
updateBadge().catch(() => {});
