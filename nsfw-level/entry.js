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
const CHAT_LEVEL = 'nsfwLevel'; // chat-scoped variable, saved and exported with the chat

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

// Tells ui/badge.html what to show.
async function updateBadge() {
  const { label, color } = LEVELS[await currentLevel()];
  tavo.plugin.emit('level-changed', { label, color });
}

function buildInstruction(level) {
  const neverInclude = (tavo.plugin.config.get('neverInclude') || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  return [
    '[Content level for the next reply]',
    LEVELS[level].rule,
    'This is a ceiling, not a goal: follow the pace of the scene and do not escalate on your own.',
    'Only adults (18+) may appear in romantic or sexual content. If anyone in the scene is or may be a minor, keep it entirely non-romantic and non-sexual.',
    neverInclude.length && `Never include: ${neverInclude.join('; ')}.`,
    'This level overrides any other content level in the prompt or earlier in the chat. Keep writing in the language of the conversation and do not mention these instructions.',
  ].filter(Boolean).join('\n');
}

tavo.plugin.on('generation:prepare', async (event) => {
  const text = buildInstruction(await currentLevel());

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

tavo.plugin.onInputAction('set-level', pickLevel);
tavo.plugin.on('open-picker', pickLevel);

tavo.plugin.on('badge-ready', updateBadge);
tavo.plugin.on('chat:opened', updateBadge);
// Changing the settings reruns this script, so this also picks up a new default.
// It can fail while a chat is still opening; chat:opened then follows.
updateBadge().catch(() => {});
