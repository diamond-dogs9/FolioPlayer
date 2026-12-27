# Tests

Browser tests for FolioPlayer. They open the real app from `public/` in Chromium through Playwright:

- **as a phone inside the Android app** (412 × 915, touch). The Android plugins are replaced by a fake in `lib.py`: five short songs, a player that keeps time, and plugins that record what they are asked to do.
- **as a computer** (a browser window). Three songs are added from generated files.

Each test performs what a person would do (taps, swipes, holds) and checks the result. A test also fails if the page throws a script error or breaks the content security policy.

## Run them

```
python3 -m pip install -r tests/requirements.txt
python3 -m playwright install chromium
python3 tests/run.py                  # everything, about 4 minutes
python3 tests/run.py lyrics menus     # only test_lyrics.py and test_menus.py
```

`run.py` serves `public/` itself on port 8790. Set `FOLIO_URL` to test a copy that is already running somewhere else.

They also run on GitHub for every pull request and every push to main (the **Tests** workflow). A failed check names the test and what it expected.

## What is covered

| File | What it checks |
|---|---|
| `test_nowplaying.py` | Opening by tap and by pulling the bar, closing by Back and swipe, the shape of the motion, the page underneath not drawn while covered |
| `test_lyrics.py` | The Lyrics sheet, closing by header or hold and drag, lines returning to the sung line after 1 s, song changes under the sheet, soft focus and light mode |
| `test_panels.py` | Up next (swipe up, tap beside, hold and pull), Info sliding up as a solid sheet |
| `test_menus.py` | Menu buttons that toggle, More in the bar, where the Search menu opens |
| `test_touch.py` | Taps right after a swipe, no hover left on touch screens |
| `test_translate.py` | Translate on the first press, and turning off when the last language is unpicked |
| `test_concert.py` | ImConcert venues reaching the player |
| `test_player.py` | Play, seek, pause, the phone's own Next, reopening the app mid-song |
| `test_meter.py` | The frame meter and the storage list in Settings |
| `test_files.py` | Tags, lyrics and covers written into every format (checked with mutagen, sound compared sample by sample), a song that plays is written later, deleting, Android's permission |
| `test_changes.py` | Notes that keep up with quick presses, closing a song and Undo, Up next with played songs, the plain duration bar, fading between songs, alphabetical order, tag search |
| `test_desktop.py` | Now Playing on computers, hinted DM Sans on ordinary screens, shuffle and repeat, the website |

## On real Android

`tests/phone/run.py` installs the APK on an emulator, saves tags into real files through Android's own permission dialog, and compares the files. The browser tests fake the Android plugins, so only this one can tell whether the Java side works. It runs on GitHub (the **Phone** workflow) when something that touches files changes.

## Adding a test

Add an `async def test_something(t)` to a `test_*.py` file. Its first line of documentation is the name shown in the report. `await t.phone()` or `await t.desktop()` gives a page with helpers (`tap`, `swipe`, `tapsel`, `js`, `check`). Use `p.check(condition, 'what should be true', detail)` for each expectation.

## Large library benchmark

`python3 tests/bench_library.py /path/to/songs` turns every FLAC, AAC, MP3 and Ogg file in a folder into a song on the fake phone. It prints the scan time, how many megabytes were read, what is stored afterwards, memory, and how smoothly Home, Library, Albums and Artists scroll on a CPU 4× slower. It is not part of the test run.
