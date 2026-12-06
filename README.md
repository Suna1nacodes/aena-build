# Aena Build

**Build things by describing them in plain English.**

Aena Build is a free VS Code extension for people who don't write code. You type what you want, such as *"add up a list of prices"* or *"make a website for my bakery"*. Aena asks a question if something is missing, shows you a plain-English plan, builds it, and explains the result in simple words.

It runs a free AI **on your own computer** (through Ollama), so there are no accounts, no API keys, and no cost.

> **Status:** early prototype (v0.0.2). Expect rough edges, and please tell me about them.

## What it does

1. You type a request in plain English.
2. If something important is missing, Aena asks **one short question**.
3. Aena shows a plain-English **plan** and waits for your OK.
4. It builds either:
   - a **web page**, which opens in your browser, or
   - a small **Python program**, which runs after you approve it a second time.
5. For programs, Aena explains the result in simple words.

Nothing runs until you say yes.

## Before you start (install these once)

| Tool | Why | Where to get it |
|---|---|---|
| VS Code | The editor Aena Build lives in | code.visualstudio.com |
| Node.js (LTS) | Builds the extension | nodejs.org |
| Git | Downloads this project | git-scm.com |
| Ollama | Runs the free AI on your computer | ollama.com |
| Python 3 | Runs the programs Aena writes | python.org (tick **"Add Python to PATH"** while installing) |

Close and reopen VS Code after installing, so it can find the new tools.

## Setup: copy and paste these commands

Open a terminal (in VS Code: **Terminal → New Terminal**).

**1. Download the AI model (about 1 GB):**
```
ollama pull qwen2.5-coder:1.5b
```

**2. Download this project and build it:**
```
git clone https://github.com/Suna1nacodes/aena-build.git
cd aena-build
npm install
npm run compile
```

**3. Package it as an installable file:**
```
npx @vscode/vsce package
```
If it asks about a missing license, type `y` and press Enter. This creates a file called `aena-build-0.0.2.vsix`.

**4. Install it into VS Code:**
```
code --install-extension aena-build-0.0.2.vsix
```
If `code` isn't recognized, install it by hand instead: in VS Code press **Ctrl + Shift + P**, run **Extensions: Install from VSIX**, and pick the file.

**5. Restart VS Code.**

## How to use it

1. Make sure the **Ollama** app is running (look for its icon near the clock).
2. In VS Code press **Ctrl + Shift + P** (Mac: **Cmd + Shift + P**).
3. Run **Aena Build: Ask**.
4. Type what you want, for example:
   - `Add up a list of prices and show the total`
   - `Make a website for my bakery`
5. Answer Aena's question if it asks one, then click **Go ahead**.

To keep a web page you like, click the code tab Aena opens and press **Ctrl + S** to save it as a file.

## Make it smarter (optional)

The default model is small, so it works on ordinary laptops, but it makes mistakes. If your computer has more memory (16 GB or more), try a bigger model:

```
ollama pull qwen2.5-coder:7b
```

Then in VS Code open **Settings** (Ctrl + ,), search for **Aena Build**, and change **Model** to `qwen2.5-coder:7b`.

## Troubleshooting

| Problem | Fix |
|---|---|
| "Aena could not reach the AI" | Open the Ollama app, and check that you ran the `ollama pull` command from step 1. |
| First request is very slow | Normal. The AI is loading into memory. Later requests are faster, and closing other apps and browser tabs helps. |
| "Python is not installed" | Install Python from python.org and tick **Add Python to PATH**, then restart VS Code. |
| `npm` or `git` isn't recognized | Install Node.js or Git, then close and reopen VS Code. |
| Aena Build: Ask isn't in the list | Restart VS Code, and check that the extension is installed in the Extensions panel. |

## Good to know

- Aena runs code that an AI wrote, **on your computer**. It always asks first, and you can read the code in the tab before you say yes. Only approve things you're comfortable with.
- Small AI models make mistakes. If a result looks wrong, try again or use a bigger model.
- Right now Aena builds Python programs and single-page websites only.

## Roadmap

- [ ] Check for Ollama and Python automatically and guide people through setup
- [ ] More kinds of projects (not just Python and single web pages)
- [ ] Write code into the file you already have open
- [ ] Publish to the VS Code Marketplace

## Feedback

Tried it? Tell me where you got confused. Open an issue on this repo, or message me directly. Confusing moments are the most useful feedback.

## About

Built by [Sunaina (@Suna1nacodes)](https://github.com/Suna1nacodes), a self-taught builder from Pakistan heading into Computer Engineering.