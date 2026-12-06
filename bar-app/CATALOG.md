A cozy café table on your BUSY Bar, shared with up to five other BUSY Bar owners. Each of you is a little pixel critter (a cat, a bunny, a bear, a frog, a chick or a fox). It breathes while its person is at the table, and everything else it does, that person really did. It's body doubling: the quiet feeling of working alongside real people.

**See a full table right away:** on the first launch the front display shows DEMO? OK in its corner: press OK for a two-minute demo, sped up so that a second stands for a minute. Later, press Back, then OK: "watch the demo" is the menu's first entry. The demo is always labeled DEMO, and the screenshots with a full table are from it.

- **Every action is real.** When a critter fidgets, someone touched their bar. When it walks off, they went for a refill. Everyone's actions play back about 25 seconds later, with their real rhythm.
- **The focus timer is optional.** Just sit, or turn the wheel to pick 5 to 180 minutes. The minutes left stay in the corner of the front display, your coffee drains as the session runs, and when timers end together, mugs clink.
- **Small ways to be together:** raise your mug to the table, start a timer together ("25 min, starts in 2 min"), or nudge a sleepy regular ("still with us?").
- **A pastry for each session** you finish today, up to three on a little plate in front of you. Everyone sees everyone's.
- **Regulars you recognize.** Someone you've shared the table with on 3 different days wears a little scarf (on your bar), and the back screen says "the fox again, 5th day".
- **Each window shows that person's time of day**, so a regular far away sits under a night sky. A café cat naps on empty chairs.
- **Your usual table:** start a private table from the menu and share its 8-character code. Friends type it into Focus Cafe's settings on their bar's web page (Apps tab).
- **Alone?** It's a quiet morning, and you're the first one in. Dim silhouettes are regulars who were here earlier.

## Controls

- **Wheel:** turn to pick a focus length
- **OK:** start the timer; press again to pause; hold to end it early
- **Start:** raise your mug to the table; hold to go for a refill (hold again to come back)
- **Back:** the menu, on the back screen (demo, start together, nudge, your usual table, how to use); Back again leaves the café

Sounds (a door bell and a cup clink) are off by default and never play during your focus timer. Settings also have your usual focus length, a repeating rhythm (like 50 minutes on, 10 off), brightness, and the café's colors: Blue hour, Solarized, Teal study, Nord or Espresso.

## Privacy

While it's open, Focus Cafe talks to [focus-cafe.fly.dev](https://focus-cafe.fly.dev/privacy), run by the app's author, about every 10 seconds. It sends:

- a random seat ID and secret, made the first time the app runs (no account, name or email);
- your bar's UTC offset, rounded to half an hour, for your window's sky and to seat you with people who keep similar hours (a setting hides your sky from the table; the offset is still sent);
- what you do at the table, as fixed event types with a time: arrived, left, timer started (with its length) or ended (finished or stopped early), refill, fidget, raised mug, nudge, start-together invite and joining one;
- the code of a private table, if you entered one.

Who your regulars are is remembered on your bar only, as short hashes of seat IDs, and never sent. No location and no free text. The server's logs hold request paths and network addresses, to run the service. Events are deleted after 3 days, and unused seats and private tables after 30 days. Demo mode sends nothing. The server's code is in the app's repository, and the Cafe server setting can point the app at your own. Full details: [focus-cafe.fly.dev/privacy](https://focus-cafe.fly.dev/privacy).
