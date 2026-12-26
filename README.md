# NSFW Level for Tavo

A [Tavo](https://tavoai.dev) plugin that sets how explicit roleplay replies may get, and how old the characters are.

| Level | What the model may write |
| --- | --- |
| 0 · SFW | No sexual content |
| 1 · Romance | Flirting, affection, kissing |
| 2 · Suggestive | Sexual tension, fades to black |
| 3 · Mature | Sex scenes, without graphic detail |
| 4 · Explicit | Sex scenes in full detail |

## Install

1. Run `./build.sh` to create `dist/nsfw-level.tpg` and get that file onto your phone.
2. In Tavo, turn on **Settings → Advanced Rendering**. Plugins need it.
3. Open **Settings → Plugins**, tap import, choose the file, and enable the plugin.

## Use

- **All chats:** open the plugin's settings and pick a **Default level**. It starts at SFW.
- **One chat:** open **+** next to the message box, tap **NSFW level**, and pick one. **Use default** removes it again.
- **Character age:** open **+** and tap **Character age**, then pick or type an age. In a group chat you pick the character first. **As written** goes back to the character card.
- **Badges:** show the current level and age in the chat. Tap one to change it, drag to move them. To hide them, turn off **Chat page** under **Display positions** in the plugin settings.
- **Never include:** topics to keep out at any level, one per line.

A change applies from the next reply.

## How it works

Before each reply, `entry.js` adds a hidden system instruction just before your latest message. Nothing in the saved chat changes.

- It steers the model. It cannot lift restrictions set by the model or API provider, and a weak model may ignore it.
- It covers normal, group, continued, and regenerated replies. Tavo does not run this hook for image generation, summaries, or other plugins' own requests.
- Sexual content is limited to adult characters at every level.
- Ages start at 18, apply to one chat, and leave the character card alone. They only adjust characters written as adults: a character written as a minor stays one, and the model is told to keep the scene non-sexual.

To change the wording of a level, edit its `rule` in `nsfw-level/entry.js`, raise `version` in `manifest.json`, and build again.

## Test

```bash
node --test
```
