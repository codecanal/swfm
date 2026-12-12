# Mod request template

This is the default mod template for a game that has successfully passed the
decompiling, investigation, and generalization steps. The modding step is
optional — it is performed only when the user asks for it.

## How to use

1. Fill in every `UPPERCASE_PLACEHOLDER` below with the value that applies to
   your game and the mod you want.
2. List one numbered function per cheat/feature, following the example line.
   Add or remove lines as needed.
3. Hand the completed file back to the agent. It will locate the relevant
   scripts using each script's `DFC` and `DFCR` catalog properties and modify
   only that subset.

## Template

```text
Generate a mod menu for the game `GAME_TITLE` inside the directory
`OUTPUT_DIRECTORY`. The mod menu must appear in the `MENU_POSITION` of the
game window and must be opened or closed by clicking `TRIGGER_BUTTON`.

The menu must provide the following functions:

1. `FUNCTION_TITLE`: `DESCRIPTION` — triggered by pressing `KEY_TO_TRIGGER`.
2. `FUNCTION_TITLE`: `DESCRIPTION` — triggered by pressing `KEY_TO_TRIGGER`.
3. ...

Every function must display an ON or OFF indicator showing its current
trigger state.
```

## Placeholder reference

| Placeholder        | Meaning                                                             |
| ------------------ | ------------------------------------------------------------------- |
| `GAME_TITLE`       | Name of the target game                                             |
| `OUTPUT_DIRECTORY` | The game's output directory (where `generalized_scripts.md` lives)  |
| `MENU_POSITION`    | Where the mod menu appears on screen (e.g. top-left, center)        |
| `TRIGGER_BUTTON`   | Mouse button or UI element that opens/closes the mod menu           |
| `FUNCTION_TITLE`   | Short name of one mod function (e.g. Infinite Ammo)                 |
| `DESCRIPTION`      | What that function does to the game                                 |
| `KEY_TO_TRIGGER`   | Keyboard key that toggles that function while playing               |

## Requirements

- Every function must have a visible **ON/OFF** state indicator so the user
  can verify whether it is currently active.
- The mod menu must be togglable and must not obstruct normal gameplay when
  closed.

## Note
After you build the final SWF, you should ask the user whether :
- To leave the rest for him to test the modded file and report back if necessary.
- Or to test the game yourself, that will require the tool called 'Ruffle'
  to be present within the device.
  Ruffle : A software for running SWFs and doing all sorts of operations on them.
