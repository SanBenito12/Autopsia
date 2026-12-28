# Desktop app

English · [Español](desktop.es.md)

The same check as in the terminal, in a window. It comes in English and Spanish, and follows your system's light or dark theme.

## Download

| Your computer | File |
|---|---|
| Mac with Apple silicon (M1 or later) | `Autopsia-0.9.0-arm64.dmg` |
| Mac with an Intel processor | `Autopsia-0.9.0.dmg` |
| 64-bit Linux | `Autopsia-0.9.0.AppImage` |

They are in the [latest GitHub release](https://github.com/SanBenito12/Autopsia/releases/latest). There is no Windows version yet; use [the terminal](commands.md) there.

Not sure which Mac you have? Apple menu → **About This Mac**.

## Install on a Mac

1. Open the `.dmg` and drag **Autopsia** to **Applications**.
2. Open it. The first time macOS blocks it: go to **System Settings → Privacy & Security** and click **Open Anyway**.

The app is not signed with an Apple certificate yet, so macOS warns you. If it says the app “is damaged”, it is not: that is how macOS blocks downloaded files. Run this and open it again:

```bash
xattr -cr /Applications/Autopsia.app
```

## Install on Linux

```bash
chmod +x Autopsia-0.9.0.AppImage
./Autopsia-0.9.0.AppImage
```

If your distribution has no FUSE, add `--appimage-extract-and-run` at the end.

## Using it

1. Choose **Open project** or drop the folder on the window.
2. **Summary** answers whether you can publish and what to fix first. **Check everything** also runs your types, lint, tests and build, and is the only thing that can say "Ready for production".
   - The first time you ask for it, because it runs the project's scripts. From then on it runs by itself when you open the project or the code changes, and keeps the result for the next time. Turn it off in the **⋯** menu, **Check everything on open**.
   - Press a beat to see the first errors, run only that check again or copy them for your AI. If your computer lacks something, such as the dependencies or the Prisma client, a button gets it ready.
   - Building Android takes several minutes: it never starts by itself.
3. **Findings** puts what blocks the release at the top. Each one says what happens, where and how to fix it. From there you can open the file in your editor or copy the context to ask an AI for help; if the code contains a secret, it is not copied. If you look at a possible bug and it is fine, **I checked it, it is fine** accepts only that one, without running your tests again.
4. **Release** compares your branch with production and gives you [the steps in order](publish.md#release). It only reads.
5. **Map** draws your files by layer and the imports that should not be there.
6. In **Settings** you choose your layers. The **⋯** menu has the web report, comparing with an earlier report and **Analyze on save**.

### Branches

The open branch is at the top right. Press it to see the others, on your computer and on GitHub:

| Action | What it does |
|---|---|
| **Switch to this branch** | Moves your folder with `git switch` and analyzes it. With uncommitted changes it does not move: it tells you how many files there are |
| **Review without switching** | Analyzes that branch in a temporary folder. Your folder does not change. To run its types and tests you have to switch to it |
| **Check GitHub** | `git fetch`: updates what is known about the branches without touching your files |
| **Bring commits** | Brings your branch up to date, only when there is nothing to merge |

If you switch branches or edit outside the app, it notices when you come back to its window. It never forces, merges or deletes branches, and never uploads anything.

The list on the left remembers your projects and how each one ended up. Everything works with the keyboard, and the text gets larger with Ctrl and + (⌘ and + on Mac).

The app reads your project on your computer. It only writes to it when you save a configuration, accept findings, export a report, get the computer ready or switch branches, and always because you ask.
