# generational-prompter-mod

A free mod for Claude Code. You type what you want the way you would say it. One click turns it into the prompt an expert would write, and shows you the 3 expert words you were reaching for.

## Install (one line)

In a Claude Code terminal session, type:

```text
/plugin install generational-prompter-mod --marketplace ydarwish1/generational-prompter-mod
```

Press `y` to add the marketplace, then Enter for the user scope. Done. Start a new session (or type `/reload-plugins`) and the bar shows above your prompt.

Other ways, same result:

- **From a shell:**

  ```bash
  claude plugin install generational-prompter-mod --marketplace ydarwish1/generational-prompter-mod
  ```

- **In the Claude desktop app:** click **+** next to the prompt box, then **Plugins**, **Add marketplace**, type `ydarwish1/generational-prompter-mod`, then **Add plugin**.

**This repository is private.** It installs only if your GitHub account was invited to it, and your computer can sign in to GitHub with git. If the install says it cannot find or clone the repository, run these two lines once, then install again:

```bash
gh auth login
```

```bash
gh auth setup-git
```

You need Claude Code 2.1.287 or later, where mods load by default. You do **not** need pstack: the two skills it uses ship inside this repository, in `pstack/`.

### For an agent installing this for someone

Run these in a shell, in order. Each line says what must be true before the next one.

```bash
# 1. GitHub sign-in must work (the repository is private).
gh auth status
# 2. Let git use that sign-in, so Claude Code can clone the private repository.
gh auth setup-git
# 3. Add the marketplace and install the mod at user scope, in one step.
claude plugin install generational-prompter-mod --marketplace ydarwish1/generational-prompter-mod
# 4. Check: the mod is listed and enabled.
claude plugin list | grep generational-prompter-mod
```

Then tell the person: "Start a new Claude Code session (or type `/reload-plugins`). The bar with the Generational Prompter button shows above the prompt box." If step 1 fails, ask the person to run `gh auth login` themselves (it needs their browser), then go on. If step 3 says the repository was not found, their GitHub account has no access yet: ask the owner for an invite.

To remove it: `claude plugin uninstall generational-prompter-mod@generational-prompter-mod`.

## What it does

It adds one bar above your prompt:

```text
○ 9% context  ○ 5% 5h  ◑ 42% 7d  ● warm 53m cache      0: ✦ Generational Prompter  9: Compact
```

- **context**: how full the context window is.
- **5h** and **7d**: how much of your 5-hour and 7-day usage you have used.
- **cache**: whether the prompt cache is warm (with the minutes left) or cold. It counts one hour from the last request.
- **✦ Generational Prompter**: turns your messy draft into an expert prompt.
- **Compact**: runs `/compact`. It hides while Claude works. From 70% context it becomes **Compact now**, the main button.

After a rewrite, a second row shows up:

```text
Expert words  speed ramp  easing curve  non-linear editor (NLE)      8: Original draft
Hover a word to see what it means.
```

- **Expert words**: the 3 words your draft taught. Hover one to see what it means in one line.
- **Original draft**: puts your draft back in the box. Press it again (it now says **Expert prompt**) to get the expert prompt back. If you edited either one, your edit is kept.
- The row goes away when you send a message.

In the Desktop app each meter is a ring. The buttons follow the Versed design system: Generational Prompter is the one light, filled button with a wand icon; the expert words are thin-line chips, and the word under your pointer takes its own colour. While it writes, a band of colour passes across the button, then it is plain again. In the terminal each meter is a circle that fills by quarters, and the button has rainbow letters.

## How it works

1. Type your prompt in the box. Do not send it. Messy is fine: "make the car go boom but not dumb boom, like way better".
2. Press **Generational Prompter**.
3. Wait while the colour passes across the button (about 15 seconds). Claude Opus 5.5, at medium effort, runs two skills from [pstack](https://github.com/cursor/plugins/tree/main/pstack) on your draft:
   - **reframe** finds the expert words for what you mean, and the words neighboring fields use for the same problem.
   - **sharpen** makes the task deeper, not bigger: what a top professional would do, the raw material they would start from, their methods, and how you would know it is right.
4. Only the expert prompt goes in the box. Read it, change what you like, then send.

It uses the same model whatever your chat runs, and it sees only your draft, not the chat. The model gets no tools, so reframe's step that opens links to real projects is left out: the prompt names no paper or URL it could not check.

Your draft stays as it is when the box is empty, when the rewrite fails, or when you change the draft while Claude writes.

How to press it:

- **Desktop app:** click it.
- **Terminal:** press `ctrl+x` then `tab` to move to the bar, then `0` (`8` swaps the draft back). With fullscreen rendering you can also click it, and hover the words.

## /ultra

The Ultrathink button is gone, but `/ultra` still works:

- **Before you send:** type `/ultra`, and your next message runs at `xhigh` effort.
- **While Claude works:** type `/ultra`, and the rest of that turn runs at `xhigh`.
- **Type it again** to cancel.

It never changes your `/effort` setting, never lowers your level, and leaves subagents at their own level. Opus 4.6 and Sonnet 4.6 have no `xhigh`, so they get `high`.

## Install from a folder

If you have this folder on your computer and want edits to show at once:

```bash
claude plugin marketplace add /path/to/generational-prompter-mod
```

```bash
claude plugin install generational-prompter-mod@generational-prompter-mod
```

## Other bars

Each mod draws its own row above the prompt. If another mod also draws usage there (ultrathink-mod, master-prompt-mod, the skins mod), turn that one off so you see one bar:

```bash
claude plugin disable ultrathink-mod@ultrathink-mod
```

## Tests

```bash
claude plugin test .
```

## Credit and license

The reframe and sharpen skills in `pstack/` are from **pstack by Lauren Tan (poteto)**, copied as they are from pstack 0.15.51, under the MIT License. Their copyright notice is in `pstack/LICENSE`. The name Generational Prompter comes from poteto's post about xQc's prompting.

The rest of this mod is MIT, by Yusif Darwish (see `LICENSE`).
