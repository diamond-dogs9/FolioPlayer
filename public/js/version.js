// One place for the version and the change log. Read by the page and by the service worker.
// To release: add an entry at the top, deploy. Installed apps update themselves and show it once.
self.FOLIO_RELEASES = [
  {
    version: '1.9.1',
    date: '2026-12-12',
    tag: 'Patch · latest nightly',
    note: 'A patch update for Windows. Android is not updated.',
    new: [
      'A right click in the lyrics box pastes what you copied, with no menu in between',
    ],
    fixed: [
      'Immersive: buttons no longer stay hidden or half-faded after you turn it off. The Immersive and Lyrics buttons stay readable and brighten when you move the pointer',
      'Translation keeps every part of a line: in "(words) na na na" the part after the brackets is translated too',
      'Translating into Indonesian is much faster: a song is translated in one go and kept on this device, so it opens at once next time. Languages without a direct route to Indonesian go through English',
      'The language download starts from your click, so the first try no longer fails in Edge. The button shows the download in percent',
    ],
  },
  {
    version: '1.9.0',
    date: '2026-12-12',
    note: 'Windows only. Android stays a beta and is not updated in this version.',
    new: [
      'Every album has its own page: the cover, Play, Shuffle, Add to playlist, Edit tags, the songs and more by the same artist',
      'Every artist has a page with a photo and a short introduction, looked up from MusicBrainz and Wikipedia and kept on this device. You can choose your own photo, or turn this off in Settings › Lyrics',
      'In Now Playing and Lyrics, the artist and album names open their pages. Search still plays a song when you choose it',
      'Translate lyrics into English or Indonesian with the browser\'s own translator (Chrome 138 or Edge 148 and newer). It works on this device; the first use downloads the language once',
      'Edit tags: fix the title, artist, album, year, track and cover by hand, or find them on MusicBrainz. The music files are not changed',
      'Immersive: one button leaves only the artwork and the words. In Now Playing the waveform and the song stay; the buttons fade until you need them, and the pointer hides when still',
    ],
    fixed: [
      'M4A and ALAC songs now show their own title, artist, album, cover and lyrics instead of the file and folder name',
      'Older MP3 tags (ID3v2.2 and ID3v1) are read, so those songs get the right cover and lyrics',
      'Songs that showed another album\'s cover get their own the next time the library is scanned',
    ],
  },
  {
    version: '1.8.1',
    date: '2026-12-09',
    tag: 'Patch',
    note: 'A patch update for Windows. Android is not updated.',
    new: [],
    fixed: [
      'Animations no longer flicker as they finish: a picture is handed over only once it is ready, and switching to Black no longer shows the old page for a frame',
      'Animations are lighter: the moving artwork is only moved and scaled, never re-laid out, and lyric lines rise on their own layer',
      'Go to album and Go to artist land on the right one the first time, centred on screen (on the song itself when you came from a song)',
      'A right click on the search field, or anywhere without something to act on, no longer opens the browser menu',
    ],
  },
  {
    version: '1.8.0',
    date: '2026-12-09',
    note: 'Windows only. Android stays a beta and is not updated in this version.',
    new: [
      'Search finds artists and albums too, not only songs; an artist or album opens right where it is in Artists or Albums',
      'In search the highlight follows your pointer, and a click gives a small press you can see',
      'Right click a song, an album or an artist (in search or in any list) for Play next, Add to Up next, Add to playlist, Go to album and more. A right click never plays anything',
      'Themes: White, Black, or Custom from three colours of your own (background, text, accent), or a whole theme built from one accent. Keep up to three custom presets',
      'Each theme arrives in its own way: White spreads from where you clicked, Black closes in to it, a custom preset sweeps in from the corner',
      'FolioPlayer has its own pointer, drawn in your theme\'s colours',
    ],
    fixed: [],
  },
  {
    version: '1.7.0',
    date: '2026-12-09',
    note: 'A Folio Engine update. Windows only; Android stays a beta and is not updated in this version.',
    new: [
      'Folio Engine writes lyrics from 28 languages in Latin letters, each with its official system: Chinese (Pinyin), Russian, Ukrainian, Belarusian, Bulgarian, Serbian, Macedonian, Greek, Arabic, Persian, Urdu, Hebrew, Hindi, Marathi, Nepali, Bengali, Punjabi, Gujarati, Odia, Tamil, Telugu, Kannada, Malayalam, Thai, Armenian and Georgian, next to Japanese and Korean',
      'Settings › Language › Dictionaries: what comes with the app is at the top, already downloaded; Chinese (0.3 MB) downloads when you want it and can be removed again',
      'Settings are grouped into cards: Library, Lyrics, Language, Playback, Display and sound, About',
      'Now Playing to Lyrics: the artwork moves, the song details lift away and the lyric lines rise in one by one',
    ],
    fixed: [
      'Arabic, Persian, Urdu and Hebrew do not write short vowels, so those are guessed; vowel marks are used when the lyrics have them',
    ],
  },
  {
    version: '1.6.1',
    date: '2026-12-09',
    note: 'Windows only. Android stays a beta and is not updated in this version.',
    new: [
      'Make a whole album into a playlist in one step: it takes the album name and cover, both changeable later',
      'Reorder a playlist: drag a song by the handle on its left, or focus the handle and use the arrow keys',
      'Every song now shows its quality (16/44.1, 24/96 and so on), and the album column lines up on every row',
      'Shuffle and repeat are in Lyrics too, next to play',
    ],
    fixed: [
      'Playlists open and play again (they could be added to but not opened when the app was installed from the download page)',
      'Between Now Playing and Lyrics only the artwork moves; the buttons no longer slide around',
      'Artist and title text with doubled, invisible or odd separator spaces is cleaned up; several artists are joined by commas',
      '"Make it", "Find other lyrics" and a few icons now sit exactly in the middle',
    ],
  },
  {
    version: '1.6.0',
    date: '2026-12-09',
    note: 'Windows only. Android stays a beta and is not updated in this version.',
    new: [
      'Playlists: make as many as 200, each with its own name and picture, up to 2,000 songs each',
      'Add any song, a whole album or the song playing now to a playlist, or start a new playlist on the spot',
      'Now Playing and Lyrics feel like one page: the artwork and the play controls move to their new place and only the words change',
    ],
    fixed: [
      'Closing Now Playing no longer leaves the controls and waveform floating over the page for a moment',
      'Album pictures no longer blink out and back in when Now Playing opens, closes or changes song',
      'Animations no longer snap into place when they finish, and the line being sung no longer shifts as it settles',
    ],
  },
  {
    version: '1.5.0',
    date: '2026-12-07',
    note: 'The Windows version is now stable. Android stays a beta for now: see its known issues below.',
    new: [
      'Find other lyrics: even when a song already has lyrics in its tags, look for a better match and keep the one you choose',
      'The Japanese romaji dictionary installs together with the app, so romaji works offline from the start',
      'Lyrics are easier to read: more space between lines, and lines away from the one being sung soften more',
    ],
    fixed: [
      'Play and pause no longer jump or shift when pressed: the icon simply fades from one to the other',
      'The play button keeps its size with every interface size',
    ],
  },
  {
    version: '1.0.2',
    date: '2026-12-07',
    note: 'FolioPlayer is now an Android app, with a real phone layout. On Windows it stays an app you install from Chrome or Edge.',
    new: [
      'Android app: finds the music on your phone by itself, no folder picking needed',
      'Shuffle, and repeat for the whole queue or one song',
      'Lyrics: lines before and after the one being sung soften slightly',
      'Android: leave out any folder, at any depth, from a folder tree (keep Music/Telegram, drop Music/Recordings)',
      'Android: waveforms are read by the phone\'s own decoder, so long and hi-res songs get one too',
      'Album pictures on Android also come from cover.jpg or folder.jpg next to the songs',
      'Volume levelling now also works for songs without ReplayGain tags: Folio measures them',
      'Interface size: small, medium or large, in Settings',
      'Up next: add any song with the queue button, reorder by dragging, remove or clear',
      'Lyrics timing: shift a song\'s lyrics earlier or later in half seconds, remembered per song',
      'Volume levelling with ReplayGain: album gain for whole albums, track gain otherwise',
      'Gapless playback: the next song waits, loaded, and starts as this one ends',
      'Phones: swipe the mini player up, pull Now Playing down, swipe the cover for next or previous',
      'Big libraries open right away and fill in while they are read; a stopped scan picks up where it left off',
    ],
    fixed: [
      'Closing Lyrics returns to Now Playing',
      'The phone\'s Back button closes Now Playing and panels instead of changing pages',
      'The player only runs as an installed app; the web page is now only the download page, for Windows or Android',
      'On phones, the web version is replaced by the Android app',
      'A calmer, stricter layout everywhere: one grid, equal edges, everything centred where it should be',
      'Smoother on phones: less work while music plays and while the library is read',
      'On Android 15 and 16 the screens sit below the status bar instead of under it',
      'The website and the installed app pick up a new build right away',
      'Phone lyrics start near the top, and the line being sung never runs off the screen',
      'A short read error no longer stops a song; a song that really cannot play is skipped with its name',
      'Changing the interface size no longer leaves a scrollbar; wide desktop screens are filled edge to edge',
      'No more text selection, right-click menu or long-press actions in the app',
      'Reading MP3 and Ogg files is much faster on phones',
    ],
  },
  {
    version: '1.0.1',
    date: '2026-12-07',
    note: 'FolioPlayer is coming to phones. The design for Android is done, and the same Folio Engine will run there.',
    new: [
      'Folio Engine: find lyrics by title and artist, then save them on this device',
      'Saved lyrics follow the song even after it moves, and move between devices with Export and Import',
      'Song info: file details, where the lyrics came from, hidden duplicate copies',
      'Romaji works fully offline: the Japanese dictionary now ships with the app',
      'Search understands romaji: typing hoshi finds 星',
    ],
    fixed: [
      'Romaji no longer depends on an outside server',
    ],
  },
  {
    version: '1.0.0',
    date: '2026-12-06',
    new: [
      'Romaji for Japanese and Korean lyrics',
      'Bigger cover in the Lyrics view',
      'Search: type a song, press Enter, it plays',
      'Library, Albums, Artists and Folders list every song, one click plays',
      'Duplicate songs are detected and only the best copy is shown',
      'Waveforms come from the song itself, softened to stay calm',
    ],
    fixed: [
      'Play and pause icons no longer overlap',
      'The installed window can be moved again',
      'After installing, Refresh opens the player straight away',
    ],
  },
];
self.FOLIO_VERSION = self.FOLIO_RELEASES[0].version;

// Android is a beta. Shown on the download page and once inside the Android app.
self.FOLIO_ANDROID_KNOWN = [
  'Romaji is not available yet: the Japanese dictionary cannot be downloaded on Android',
  'Animations are heavy on some phones, and very fast gestures can make the app stutter',
  'Some screens still clip or overlap: the header, scrolling sections and their edges do not always line up',
  'Some songs stop after a few seconds and show an error',
  'The waveform appears late, so jumping around a song is not smooth yet',
  'Album pictures are sometimes missing',
  'Android does not see Folio as a music app yet: no media controls in the notification or the phone\'s dynamic bar, and playback in the background is not reliable',
];
