# Commandeer

A desktop app for working across several Git repositories. Your repositories are on the left, and each one has its own live shell on the right.

![Commandeer with four sample repositories on the left. The selected one, storefront, is on the branch feature/checkout with 2 changed files. Its shell on the right shows a coloured Git log, Git status and file listing. An orange dot beside billing-api marks new output.](docs/screenshot.png)

*Sample repositories: `storefront` is selected with two changed files, while `billing-api` has new output waiting (the orange dot).*

## Features

- **One shell per repository.** Each keeps running while you work in another, and an orange dot marks new output.
- **Status at a glance.** See the branch, the number of changed files, and commits to push or pull.
- **Add many at once.** Choose Git folders, or a parent folder to add every repository directly inside it.
- **Your order.** Drag repositories up or down to sort them. The order is remembered.
- **A readable prompt.** PowerShell shows the folder and branch, and the arrow turns red after a command fails. If your profile sets its own prompt, that one is kept.

## Install

Commandeer is built for Windows. You need [Node.js](https://nodejs.org) 20 or later and [Git](https://git-scm.com).

```sh
git clone https://github.com/mrameezraja/commandeer.git
cd commandeer
npm install
npm run dist
```

Then run `dist/Commandeer-Setup.exe`. It adds Commandeer to your desktop and Start menu. The installer isn't code-signed, so Windows may show a warning.

To run it without installing, use `npm start`.

## Shortcuts

| Keys | Action |
|---|---|
| Ctrl+1 to Ctrl+9 | Switch repository |
| Ctrl+C | Copy the selected text, or interrupt the command if nothing is selected |
| Ctrl+V | Paste |
| Alt+Up, Alt+Down | Move a repository, while it has keyboard focus |

## Good to know

- Closing the window ends every shell and anything running in it.
- It uses PowerShell 7 if installed, then Windows PowerShell, then cmd. The code also starts your login shell on macOS and Linux, but that is untested.
- Prompt and syntax colours are in `shell-theme.ps1`. Other colours are at the top of `renderer/style.css` and `renderer/app.js`.

Built with [Electron](https://www.electronjs.org), [xterm.js](https://xtermjs.org) and [node-pty](https://github.com/microsoft/node-pty).

## License

[MIT](LICENSE)
