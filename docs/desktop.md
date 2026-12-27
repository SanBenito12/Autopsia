# Desktop app

English · [Español](desktop.es.md)

The same check as in the terminal, in a window. It comes in English and Spanish, and follows your system's light or dark theme.

## Download

| Your computer | File |
|---|---|
| Mac with Apple silicon (M1 or later) | `Autopsia-0.1.0-arm64.dmg` |
| Mac with an Intel processor | `Autopsia-0.1.0.dmg` |
| 64-bit Linux | `Autopsia-0.8.0.AppImage`, with the next version |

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
chmod +x Autopsia-0.8.0.AppImage
./Autopsia-0.8.0.AppImage
```

If your distribution has no FUSE, add `--appimage-extract-and-run` at the end.

## Using it

1. Choose **Open project** or drop the folder on the window.
2. If the project has no configuration, the app proposes one for you to review before saving.
3. **Diagnosis** lists the findings with the code that causes them. From there you can open the file in your editor or copy the context to ask an AI for help.
4. **X-ray** draws the graph by layer.
5. **Watch changes** checks again every time you save.

The app reads your project on your computer. It only writes when you save a configuration, accept findings or export a report.
