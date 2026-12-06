// The app: the owner's controls, the real table and the labeled demo, the menu, and the sync with the server.
//
// How it flows
//   input   main.ts passes every button and wheel event to onInput(). An open overlay (menu, help, nudge, code)
//           takes it first; otherwise it becomes one of the owner's actions (startFocus, endRefill, ...).
//   state   Every action is an event: emit() applies it to the TableModel at once and puts it in the outbox.
//           What must survive a restart (seat, timer, pastries, regulars) is in `saved`, kept in localStorage.
//   sync    About every 10 s syncOnce() uploads the outbox and downloads the table's events. They wait in the
//           ReplayScheduler, and tick() applies them 25 s after they happened, with their real gaps.
//   draw    Four times a second tick() asks the table for a scene, adds what only this bar knows (scarves,
//           offline echoes, labels) and hands the layers and the back screen's words to the Display.
//
// Controls
//   wheel          pick a focus length (shows the picker)
//   OK             start the timer; while it runs, pause / go on
//   hold OK        end the timer early
//   START          raise your mug to the table (a nod)
//   hold START     go for a refill (a break); again to come back
//   any touch      a fidget your table sees (at most one per 2 s, if fidgets are shared); it also answers a nudge
//   BACK           the menu (demo, start together, nudge, your usual table, how to use); BACK again leaves the café
//   OK, with an invite open: join the shared timer
//   in the demo    OK or BACK open the menu; nothing else does anything (the demo's "you" is part of the recording)
import type { EventData, EventType, TableEvent } from "./core/events.ts";
import { ReplayScheduler } from "./core/replay.ts";
import { isEcho, layers, skyAt } from "./core/scene.ts";
import type { SceneState } from "./core/scene.ts";
import { ANIM_MS, spriteFor } from "./core/sprites.ts";
import { TableModel, durationWords, rosterSeat } from "./core/table.ts";
import type { RosterSeat, Sound } from "./core/table.ts";
import { CUP_ROWS, cupFill, cupLayer } from "./core/backart.ts";
import { HELP_LAST_TOP, codeText, cornerLabel, countdownWords, demoText, firstRunText, helpText, menuText, nudgeText, pastryWords, pickerText, spacedCode, tableText, timerWords } from "./core/backtext.ts";
import type { BackText, Overlay } from "./core/backtext.ts";
import { colorsAt } from "./core/palette.ts";
import type { Brightness, Theme } from "./core/palette.ts";
import { DEMO_CLINK_WINDOW_MS, DEMO_DELAY_MS, DEMO_MINUTE_MS, DEMO_NAMES, DEMO_SYNC_MS, DEMO_YOU, DemoFeed, demoScene } from "./core/demo.ts";
import { Regulars, SCARF_DAYS, loadBook, regularLine } from "./core/regulars.ts";
import type { RegularBook } from "./core/regulars.ts";
import { isDone, nextDuration, remainingMs, startTimer, togglePause } from "./core/timer.ts";
import type { FocusTimer } from "./core/timer.ts";
import { MAX_UPLOADS } from "./core/wire.ts";
import { Display } from "./display.ts";
import type { TextItem } from "./display.ts";
import { Net } from "./net.ts";
import type { Credentials, SyncResult } from "./net.ts";
import { APP, api, report } from "./bar.ts";

/** Named for the app: one small JSON value holds everything that survives a restart. */
const STORE_KEY = "focuscafe.v1";
const REPLAY_DELAY_MS = 25000;
/** A difference between the roster and the table is taken over only after this long: longer than the replay delay. */
const ROSTER_GRACE_MS = REPLAY_DELAY_MS + 20000;
/** The owner's events that wait for the next sync: as many as one sync carries. */
const OUTBOX_MAX = MAX_UPLOADS;
const FIDGET_GAP_MS = 2000;
/** How long each overlay stays without a touch. */
const PICKER_MS = 8000;
const MENU_IDLE_MS = 20000;
const FIRST_RUN_MS = 30000;
const CODE_SHOW_MS = 90000;
/** How long a message of the moment stays on the back screen, and a short one. */
const NOTICE_MS = 20000;
const NOTICE_SHORT_MS = 4000;
/** "Start together" starts this long after the invite: time for the others to see it (25 s late) and join. */
const INVITE_LEAD_MS = 120000;
/** The server allows one nudge per person per 30 minutes: the menu does not offer more. */
const NUDGE_AGAIN_MS = 30 * 60000;
/** A nudge waits this long for an answer (any touch raises the owner's mug). */
const NUDGE_ANSWER_MS = 10 * 60000;
const SOUND_GAP_MS = 1500;
/** Several people arriving at once ring the bell once. */
const BELL_GAP_MS = 20000;
/** Without the server this long, nobody can say who is still at the table: the others show as still echoes. */
const OFFLINE_ECHO_MS = 60000;
/** The café opens: the lights come on one by one, then the owner walks in and sits down. */
const OPENING_STEP_MS = 260;
const OPENING_MS = 2400;
/** After a short Back everything is drawn again, and once more this much later (see onInput). */
const REDRAW_AFTER_BACK_MS = 500;
/** The server ignores a timer shorter than this, so one with less left is not announced again after a restart. */
const MIN_ANNOUNCED_MS = 60000;
/** The back screen's cup: where it sits, and how fast its steam sways. */
const CUP_X = 126;
const CUP_Y = 6;
const STEAM_FRAME_MS = 1400;

const BACK_BRIGHT = "#D0D0D0FF";
const BACK_MID = "#A0A0A0FF";
const BACK_DIM = "#707070FF";
const FRONT_CODE = "#E0C890FF";

export type Rhythm = "off" | "25-5" | "50-10" | "90-15";

export interface Settings {
  tableCode: string;
  demo: boolean;
  serverUrl: string;
  focusMinutes: number;
  rhythm: Rhythm;
  shareFidgets: boolean;
  showSky: boolean;
  bell: boolean;
  clink: boolean;
  brightness: Brightness;
  theme: Theme;
}

/** Work and refill lengths of a repeating rhythm, in minutes. */
function rhythmOf(r: Rhythm): [number, number] | null {
  if (r === "off") {
    return null;
  }
  const [work, rest] = r.split("-");
  return [Number(work), Number(rest)];
}

/** What survives a restart (a BUSY session quits the app: NOTES.md). Written on changes, never per tick. */
interface Saved {
  timer: FocusTimer | null;
  demoOffered: boolean;
  creds: Credentials | null;
  /** The code of a private table this bar made (settings' code, when set, wins). */
  localCode: string;
  /** A code the server refused (not found, full): not sent again until settings change. */
  rejectedCode: string;
  /** Sessions finished on the owner's local day `pastryDay` (days since 1970): a pastry each. */
  pastryDay: number;
  pastries: number;
  /** The people the owner keeps sitting with: core/regulars.ts. Kept on this bar only. */
  regulars: RegularBook;
}

function loadSaved(): Saved {
  const blank: Saved = { timer: null, demoOffered: false, creds: null, localCode: "", rejectedCode: "", pastryDay: 0, pastries: 0, regulars: {} };
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw !== null) {
      const s = JSON.parse(raw) as Partial<Saved>;
      return {
        timer: s.timer ?? null,
        demoOffered: s.demoOffered === true,
        creds: s.creds ?? null,
        localCode: s.localCode ?? "",
        rejectedCode: s.rejectedCode ?? "",
        pastryDay: s.pastryDay ?? 0,
        pastries: s.pastries ?? 0,
        regulars: loadBook(s.regulars),
      };
    }
  } catch (e) {
    report("load", e);
  }
  return blank;
}

interface MenuItem {
  label: string;
  run: (now: number) => void;
}

/** The demo: a recorded table with its own replay, fed by a script instead of a server. */
interface Demo {
  feed: DemoFeed;
  replay: ReplayScheduler;
  table: TableModel;
  nextSyncMs: number;
}

/** Places the back screen's six lines, and the table code on the front (empty unless a code shows). */
function textItems(text: BackText, frontCode: string): TextItem[] {
  const ys = text.big ? [2, 16, 36, 47, 58, 69] : [2, 15, 26, 37, 48, 69];
  const out: TextItem[] = [];
  for (let i = 0; i < 6; i++) {
    out.push({
      id: "b" + i,
      display: "back",
      x: 3,
      y: ys[i],
      text: text.lines[i],
      font: text.big && i === 1 ? "large" : "small",
      color: i === 0 || i === 5 ? BACK_DIM : i === text.bright ? BACK_BRIGHT : BACK_MID,
    });
  }
  out.push({ id: "code", display: "front", x: 36, y: 3, z: 9, align: "top_mid", text: frontCode, font: "bold", color: FRONT_CODE });
  return out;
}

export class App {
  /** Set when the owner leaves the café: main stops the timers. */
  quit = false;

  private readonly settings: Settings;
  private readonly saved: Saved;
  private readonly ownTz: number;
  private readonly launchMs: number;
  private readonly display = new Display();
  private readonly net: Net | null;
  private readonly replay = new ReplayScheduler({ delayMs: REPLAY_DELAY_MS });
  private readonly regulars: Regulars;
  /** The owner's own events, waiting to be sent. */
  private readonly outbox: TableEvent[] = [];
  private localEventId = -1;

  /** The real table as this bar knows it, and the demo while it plays (the real table waits behind it). */
  private table: TableModel;
  private demo: Demo | null = null;
  private privateTable = false;
  /** The server's tag of the table this bar sits at ("" before the first sync). */
  private tableTag = "";
  /** People who sat here earlier today: still silhouettes while the owner is alone. */
  private echoes: string[] = [];

  /** Away for a refill. Not saved: a refill does not outlast leaving the café. */
  private onBreak = false;
  /** In a repeating rhythm's refill: when it ends and the next session starts (local ms). */
  private cycleBreakUntil: number | null = null;
  /** The saved timer ran out while the app was closed: it still gets its pastry, but starts no refill. */
  private finishedAway: boolean;
  /** A timer still running after a restart, or after the demo, is told to the table again at the next sync. */
  private announceTimer = true;
  private lastFidgetMs = 0;

  private overlay: Overlay = "none";
  private overlayUntil = 0;
  private pickerMinutes: number;
  /** The menu's entries as they were when it opened: what the owner reads is what OK runs. */
  private menu: MenuItem[] = [];
  private menuIndex = 0;
  private helpTop = 0;
  /** A message of the moment on the back screen. */
  private notice = "";
  private noticeUntil = 0;
  /** After a Back press: when to draw everything once more (see REDRAW_AFTER_BACK_MS), 0 for never. */
  private redrawAtMs = 0;

  /** Seats to choose from when nudging, and which is chosen. */
  private nudgeSeats: string[] = [];
  private nudgeIndex = 0;
  private readonly nudgedAt = new Map<string, number>();
  /** The last nudge to the owner that was answered (TableModel.ownNudgedAtMs). */
  private nudgeAnsweredAt = 0;
  /** The invite whose shared timer this bar already started. */
  private startedInvite = 0;
  private lastSoundMs = 0;
  private lastBellMs = -BELL_GAP_MS;

  constructor(settings: Settings, ownTzOffsetMin: number, nowMs: number) {
    this.settings = settings;
    this.ownTz = ownTzOffsetMin;
    this.launchMs = nowMs;
    this.saved = loadSaved();
    this.regulars = new Regulars(this.saved.regulars);
    const rhythm = rhythmOf(settings.rhythm);
    this.pickerMinutes = rhythm !== null ? rhythm[0] : settings.focusMinutes;
    this.display.setColors(colorsAt(settings.brightness, settings.theme));
    this.net = settings.serverUrl === "" ? null : new Net(settings.serverUrl);
    if (settings.tableCode !== "" && settings.tableCode !== this.saved.rejectedCode) {
      this.saved.rejectedCode = "";
    }
    // Back after a restart: a timer that ran out meanwhile was a finished session (tick() ends it once the owner
    // has sat down).
    this.finishedAway = this.saved.timer !== null && this.saved.timer.pausedAtMs === null && isDone(this.saved.timer, nowMs);
    this.table = this.newTable(nowMs);
    if (settings.demo || this.net === null) {
      this.startDemo(nowMs);
    } else if (!this.saved.demoOffered) {
      this.overlay = "first_run";
      this.overlayUntil = nowMs + FIRST_RUN_MS;
    }
    if (!this.saved.demoOffered) {
      this.saved.demoOffered = true;
      this.save();
    }
  }

  // ---------- every tick ----------

  tick(now: number): void {
    this.advance(now);
    const demo = this.demo;
    const scene = demo !== null ? this.demoScene(demo, now) : this.tableScene(now);
    this.playSounds(this.table.sounds, this.saved.timer !== null, now);
    scene.cover = this.overlay === "code";
    scene.count = this.countLabel(now);
    if (now < this.launchMs + OPENING_MS) {
      scene.lightsOn = Math.floor((now - this.launchMs) / OPENING_STEP_MS);
    }
    if (this.redrawAtMs !== 0 && now >= this.redrawAtMs) {
      this.redrawAtMs = 0;
      this.display.reset();
    }
    const ls = layers(scene, now);
    ls.push(this.cup(now));
    const text = this.backText(now);
    this.display.flush(ls, textItems(text, this.overlay === "code" ? spacedCode(this.code()) : ""), now);
  }

  /** Moves the state forward: overlays time out, the owner's timer ends, a sync starts, other people's events play. */
  private advance(now: number): void {
    if (this.overlay !== "none" && this.overlayUntil > 0 && now > this.overlayUntil) {
      this.overlay = "none";
    }
    const t = this.saved.timer;
    // Not during the opening: the owner sits down first, then stretches.
    if (t !== null && t.pausedAtMs === null && isDone(t, now) && now >= this.launchMs + OPENING_MS + ANIM_MS.walk_in) {
      this.endFocus(now, true);
    }
    if (this.demo === null) {
      this.startSharedTimer(now);
      if (this.cycleBreakUntil !== null && now >= this.cycleBreakUntil) {
        this.endRefill(now);
      }
      if (this.net !== null && this.net.due(now)) {
        void this.syncOnce(this.net).catch((e) => report("sync", e));
      }
    }
    // Other people's events, played back with their real timing.
    for (const d of this.replay.due(now)) {
      this.table.apply(d.event, now, !d.late, (s) => this.replay.toLocal(s));
    }
    this.table.tick(now);
    this.table.setOwnPastries(this.ownPastries(now));
  }

  /** The demo's scene: the script goes through its own replay, the way a server would feed it. */
  private demoScene(demo: Demo, now: number): SceneState {
    if (now >= demo.nextSyncMs) {
      demo.replay.ingest(demo.feed.sync(now));
      demo.nextSyncMs = now + DEMO_SYNC_MS;
    }
    for (const d of demo.replay.due(now)) {
      demo.table.apply(d.event, now, !d.late);
    }
    demo.table.tick(now);
    // Silent while the recording's "you" focuses, and while the owner's own timer runs behind the demo.
    this.playSounds(demo.table.sounds, this.saved.timer !== null || demo.table.member(DEMO_YOU)?.timer != null, now);
    return demoScene(demo.table, now, this.ownTz);
  }

  /** The real table's scene, plus what only this bar knows: the lock, scarves, offline echoes, the nudge marker. */
  private tableScene(now: number): SceneState {
    const scene = this.table.scene(now, this.ownTz, this.privateTable, this.echoes);
    scene.label = this.privateTable ? "lock" : null;
    if (this.regulars.observe(this.trustedOthers(now), now, this.day(now))) {
      this.save();
    }
    for (const v of scene.seats) {
      if (v !== null && !isEcho(v) && v.seatId !== this.table.ownSeatId) {
        v.scarf = this.regulars.days(v.seatId) >= SCARF_DAYS;
      }
    }
    if (this.offline(now)) {
      // Breathing means "really here": without the server we cannot know, so nobody else breathes.
      scene.seats = scene.seats.map((v, k) => (k > 0 && v !== null && !isEcho(v) ? { echo: true, seatId: v.seatId } : v));
    }
    if (this.overlay === "nudge") {
      scene.pick = this.table.seatIndex(this.nudgeSeats[this.nudgeIndex] ?? "");
    }
    return scene;
  }

  /** The café's corner label: what the owner sees of their timer and of the back screen's overlays (core/backtext.ts). */
  private countLabel(now: number): string {
    let timer = this.saved.timer;
    let invite = this.table.invite;
    let minuteMs = 60000;
    if (this.demo !== null) {
      const own = this.demo.table.member(DEMO_YOU)?.timer ?? null;
      // The recording's "you" plays DEMO_DELAY_MS late, like everyone in it: count from when its timer shows, so the
      // corner starts at the full length and runs out as the session's end plays.
      timer = own !== null ? { ...own, startMs: own.startMs + DEMO_DELAY_MS } : null;
      invite = this.demo.table.invite;
      minuteMs = DEMO_MINUTE_MS;
    }
    return cornerLabel(
      {
        overlay: this.overlay,
        pickerMinutes: this.pickerMinutes,
        minutesLeft: timer !== null ? Math.ceil(remainingMs(timer, now) / minuteMs) : null,
        paused: timer !== null && timer.pausedAtMs !== null,
        startsInMs: invite !== null ? invite.startsAtMs - now : null,
        minuteMs,
      },
      now,
    );
  }

  /** The back screen's cup: the owner's coffee, draining with their timer, empty on a refill trip. */
  private cup(now: number) {
    const show = this.overlay === "none" || this.overlay === "picker";
    let timer = this.saved.timer;
    let away = this.onBreak;
    if (this.demo !== null) {
      const me = this.demo.table.member(DEMO_YOU);
      timer = me?.timer ?? null;
      away = me?.state === "on_break";
    }
    let fill = CUP_ROWS;
    if (away) {
      fill = 0;
    } else if (timer !== null) {
      fill = cupFill(remainingMs(timer, now) / timer.durationMs);
    }
    return cupLayer(show, fill, Math.floor(now / STEAM_FRAME_MS) % 4, CUP_X, CUP_Y);
  }

  /** Plays what the table asked for, if the owner turned that sound on. While the owner focuses: silence. */
  private playSounds(queue: Sound[], focusing: boolean, now: number): void {
    while (queue.length > 0) {
      const s = queue.shift()!;
      const on = s === "bell" ? this.settings.bell : this.settings.clink;
      if (!on || focusing || now - this.lastSoundMs < SOUND_GAP_MS || (s === "bell" && now - this.lastBellMs < BELL_GAP_MS)) {
        continue;
      }
      this.lastSoundMs = now;
      if (s === "bell") {
        this.lastBellMs = now;
      }
      void api("POST", "/audio/play", { application_name: APP, path: "sounds/" + s + ".snd" }).catch((e) => report("sound", e));
    }
  }

  // ---------- helpers ----------

  /** A new, empty view of the table (at launch, or after moving to another one), with the owner as they are. */
  private newTable(nowMs: number): TableModel {
    const t = new TableModel(this.saved.creds?.seatId ?? "me", this.ownTz, nowMs);
    this.opening(t, nowMs);
    if (this.onBreak) {
      t.apply({ id: this.localEventId--, seatId: t.ownSeatId, type: "break_start", t: nowMs }, nowMs, false);
    }
    t.setOwnTimer(this.saved.timer);
    return t;
  }

  /** While the café opens, the owner is not in their chair yet: they walk in once the lights are on. */
  private opening(t: TableModel, nowMs: number): void {
    if (nowMs < this.launchMs + OPENING_MS) {
      t.walkInAt(t.ownSeatId, this.launchMs + OPENING_MS);
    }
  }

  /** The owner's local day number, for "today's" pastries and the regulars' days. */
  private day(now: number): number {
    return Math.floor((now + this.ownTz * 60000) / 86400000);
  }

  private ownPastries(now: number): number {
    return this.saved.pastryDay === this.day(now) ? this.saved.pastries : 0;
  }

  /** The server has not answered for so long that nobody can say who is still at the table. */
  private offline(now: number): boolean {
    return this.net !== null && now - this.net.lastOkMs > OFFLINE_ECHO_MS;
  }

  /** Other people at the real table now, as far as the bar can trust it (online, not the demo): for regulars. */
  private trustedOthers(now: number): string[] {
    if (this.demo !== null || this.net === null || this.offline(now)) {
      return [];
    }
    return this.table.seatIds().filter((id) => id !== this.table.ownSeatId && this.table.member(id)?.state !== "gone");
  }

  /** Shows a message of the moment on the back screen. */
  private say(text: string, now: number, ms: number = NOTICE_MS): void {
    this.notice = text;
    this.noticeUntil = now + ms;
  }

  private save(): void {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(this.saved));
    } catch (e) {
      report("save", e);
    }
  }

  // ---------- the server ----------

  /** The private table code to ask for: the settings' code, else the one this bar made; "" once it was refused. */
  private code(): string {
    const c = this.settings.tableCode !== "" ? this.settings.tableCode : this.saved.localCode;
    return c === this.saved.rejectedCode ? "" : c;
  }

  private async syncOnce(net: Net): Promise<void> {
    if (this.saved.creds === null) {
      const creds = await net.register();
      if (creds === null) {
        return;
      }
      this.saved.creds = creds;
      this.save();
      // The owner's sprite comes from the seat ID, so it looks the same here as on everyone else's bar.
      this.table = this.newTable(Date.now());
    }
    const code = this.code();
    const r = await net.sync(this.saved.creds, this.outbox, this.ownTz, !this.settings.showSky, code);
    if (r === "unauthorized") {
      // The server forgot this seat (its data was reset): register again.
      this.saved.creds = null;
      this.save();
      return;
    }
    if (r !== null) {
      this.applySync(r, code);
    }
  }

  private applySync(r: SyncResult, code: string): void {
    const now = Date.now();
    if (r.tableTag !== this.tableTag) {
      if (this.tableTag !== "") {
        // Moved to another table: the people of the old one are not here. Start the view afresh.
        this.table = this.newTable(now);
        this.replay.clear();
      }
      this.tableTag = r.tableTag;
    }
    this.replay.updateClock(r.now, r.localMid);
    this.replay.ingest(r.events);
    this.privateTable = r.privateTable;
    const roster: RosterSeat[] = [];
    const echoes: string[] = [];
    for (const w of r.seats) {
      const s = rosterSeat(w, (t) => this.replay.toLocal(t));
      if (s === null || s.seatId === this.table.ownSeatId) {
        continue;
      }
      if (s.state === "gone") {
        echoes.push(s.seatId);
      } else {
        roster.push(s);
      }
    }
    // At most four: one chair always stays free for the café cat.
    this.echoes = echoes.slice(0, 4);
    this.table.setRoster(roster, now, ROSTER_GRACE_MS);
    if (r.codeError !== undefined && code !== "") {
      this.codeRefused(r.codeError, code, now);
    }
    const t = this.saved.timer;
    if (this.announceTimer && t !== null && t.pausedAtMs === null && remainingMs(t, now) >= MIN_ANNOUNCED_MS) {
      // The server forgot the timer when this bar left the table: say it again, with what is left of it.
      this.emit("timer_start", now, { durationSec: Math.round(remainingMs(t, now) / 1000) });
      this.table.setOwnTimer(t);
    }
    this.announceTimer = false;
  }

  private codeRefused(why: "invalid" | "full" | "limited", code: string, now: number): void {
    if (why === "limited") {
      this.say("too many codes tried: wait a bit", now);
      return;
    }
    this.saved.rejectedCode = code;
    if (code === this.saved.localCode) {
      this.saved.localCode = "";
    }
    this.save();
    this.say(why === "full" ? "that table is full (6 seats)" : "table code not found", now);
  }

  private async createTable(now: number): Promise<void> {
    if (this.net === null || this.saved.creds === null) {
      this.say("not connected to the cafe yet", now);
      return;
    }
    const code = await this.net.createTable(this.saved.creds);
    if (code === null) {
      this.say("could not start a table: try later", Date.now());
      return;
    }
    this.saved.localCode = code;
    this.saved.rejectedCode = "";
    this.save();
    this.privateTable = true;
    this.showCode(Date.now());
  }

  // ---------- input ----------

  onInput(event: BusyInputEvent, now: number): void {
    if (event.key === "back" && event.action === "short") {
      // Firmware 1.3.1 clears the app's screen here: draw everything again now, and once more shortly after, in
      // case the clear comes after this event.
      this.display.reset();
      this.redrawAtMs = now + REDRAW_AFTER_BACK_MS;
    }
    if (event.action === "release" || event.action === "press") {
      return;
    }
    switch (this.overlay) {
      case "menu":
        this.menuInput(event, now);
        return;
      case "help":
        this.helpInput(event);
        return;
      case "code":
        if (event.action === "short" || event.key === "encoder") {
          this.overlay = "none";
        }
        return;
      case "first_run":
        this.overlay = "none";
        if (event.key === "ok" && event.action === "short") {
          this.startDemo(now);
        }
        return;
      case "nudge":
        this.nudgeInput(event, now);
        return;
    }
    if (event.key === "back" && event.action === "short") {
      this.openMenu(now);
      return;
    }
    if (this.demo !== null) {
      // In the demo the owner's seat is part of the recording: the controls only open the menu.
      if (event.key === "ok" && event.action === "short") {
        this.openMenu(now);
      }
      return;
    }
    this.fidget(now);
    this.answerNudge(event, now);
    if (event.key === "encoder") {
      if (this.saved.timer === null) {
        if (this.overlay === "picker") {
          this.pickerMinutes = nextDuration(this.pickerMinutes, event.delta);
        }
        this.overlay = "picker";
        this.overlayUntil = now + PICKER_MS;
      }
    } else if (event.key === "ok" && event.action === "short") {
      if (this.saved.timer === null && this.openInvite(now) !== null && this.overlay !== "picker") {
        this.joinInvite(now);
      } else if (this.saved.timer === null) {
        this.startFocus(now, this.pickerMinutes * 60000);
      } else {
        this.saved.timer = togglePause(this.saved.timer, now);
        this.table.setOwnTimer(this.saved.timer);
        this.save();
      }
    } else if (event.key === "ok" && event.action === "long") {
      if (this.saved.timer !== null) {
        this.endFocus(now, false);
      }
    } else if (event.key === "start" && event.action === "short") {
      if (!this.onBreak) {
        this.emit("nod", now);
        this.say("you raised your mug", now, NOTICE_SHORT_MS);
      }
    } else if (event.key === "start" && event.action === "long") {
      if (this.onBreak) {
        this.endRefill(now);
      } else {
        this.onBreak = true;
        this.emit("break_start", now);
      }
    }
  }

  // ---------- the owner's actions ----------

  /**
   * The one path for everything the owner does: the event shows on this bar at once, through the same TableModel
   * that plays other people's events, and waits in the outbox for the next sync. In the demo nothing is sent.
   */
  private emit(type: EventType, now: number, data?: EventData): void {
    const e: TableEvent = { id: this.localEventId--, seatId: this.table.ownSeatId, type, t: this.replay.serverNow(now), data };
    this.table.apply(e, now, true, (s) => this.replay.toLocal(s));
    if (this.demo === null && this.net !== null) {
      this.outbox.push(e);
      if (this.outbox.length > OUTBOX_MAX) {
        this.outbox.shift();
      }
    }
  }

  private fidget(now: number): void {
    if (!this.settings.shareFidgets || now - this.lastFidgetMs < FIDGET_GAP_MS || this.onBreak) {
      return;
    }
    this.lastFidgetMs = now;
    this.emit("fidget", now);
  }

  /** Starts the owner's timer at `startMs` (now, or a shared moment just passed). */
  private startFocus(startMs: number, durationMs: number): void {
    this.saved.timer = startTimer(startMs, durationMs);
    this.announceTimer = false;
    if (this.overlay === "picker") {
      this.overlay = "none";
    }
    this.save();
    this.emit("timer_start", startMs, { durationSec: Math.round(durationMs / 1000) });
    // The saved timer is the one that pauses and survives a restart; the table's copy is only what gets drawn.
    this.table.setOwnTimer(this.saved.timer);
  }

  private endFocus(now: number, completed: boolean): void {
    this.saved.timer = null;
    if (completed) {
      const n = this.ownPastries(now);
      this.saved.pastryDay = this.day(now);
      this.saved.pastries = n + 1;
      this.say(pastryWords(n), now);
    } else {
      this.say("timer ended early", now, NOTICE_SHORT_MS);
    }
    this.save();
    this.emit("timer_end", now, { completed });
    const rhythm = rhythmOf(this.settings.rhythm);
    if (completed && rhythm !== null && this.demo === null && !this.onBreak && !this.finishedAway) {
      // A repeating rhythm: the break is a refill, and the next session starts when it ends.
      this.onBreak = true;
      this.cycleBreakUntil = now + rhythm[1] * 60000;
      // 1 ms later: the server sorts a sync's uploads by time, and the refill must come after the timer's end.
      this.emit("break_start", now + 1);
    }
    this.finishedAway = false;
  }

  /** Back from a refill. In a rhythm, the next session starts at once. */
  private endRefill(now: number): void {
    this.onBreak = false;
    this.emit("break_end", now);
    const rhythm = rhythmOf(this.settings.rhythm);
    const next = this.cycleBreakUntil !== null && rhythm !== null && this.saved.timer === null;
    this.cycleBreakUntil = null;
    if (next && rhythm !== null) {
      this.startFocus(now + 1, rhythm[0] * 60000);
    }
  }

  // ---------- nudge ----------

  /** Others sitting still for a long time, not nudged by this bar in the last 30 minutes. */
  private nudgeable(now: number): string[] {
    return this.table.sleepySeats(now).filter((id) => now - (this.nudgedAt.get(id) ?? -NUDGE_AGAIN_MS) >= NUDGE_AGAIN_MS);
  }

  private openNudge(now: number): void {
    this.nudgeSeats = this.nudgeable(now);
    this.nudgeIndex = 0;
    if (this.nudgeSeats.length === 0) {
      this.say("nobody is sleepy right now", now);
      return;
    }
    this.overlay = "nudge";
    this.overlayUntil = now + MENU_IDLE_MS;
  }

  private nudgeInput(event: BusyInputEvent, now: number): void {
    this.overlayUntil = now + MENU_IDLE_MS;
    if (event.key === "encoder") {
      const n = this.nudgeSeats.length;
      this.nudgeIndex = (this.nudgeIndex + event.delta + n) % n;
    } else if (event.key === "ok" && event.action === "short") {
      const to = this.nudgeSeats[this.nudgeIndex];
      this.overlay = "none";
      if (to !== undefined && this.table.member(to) !== undefined) {
        this.nudgedAt.set(to, now);
        this.emit("nudge", now, { toSeatId: to });
        this.say("you asked: still with us?", now);
      }
    } else if (event.action === "short") {
      this.overlay = "none";
    }
  }

  /** Someone asked the owner "still with us?": the first touch answers by raising the owner's mug. */
  private nudgePending(now: number): boolean {
    const at = this.table.ownNudgedAtMs;
    return at > this.nudgeAnsweredAt && now - at < NUDGE_ANSWER_MS;
  }

  private answerNudge(event: BusyInputEvent, now: number): void {
    if (!this.nudgePending(now)) {
      return;
    }
    this.nudgeAnsweredAt = this.table.ownNudgedAtMs;
    if (!(event.key === "start" && event.action === "short") && !this.onBreak) {
      this.emit("nod", now);
    }
  }

  // ---------- start together ----------

  /** An invite the owner can still join: someone else's, not joined yet, not started. */
  private openInvite(now: number) {
    const inv = this.table.invite;
    if (inv === null || inv.startsAtMs <= now || inv.joined.indexOf(this.table.ownSeatId) >= 0) {
      return null;
    }
    return inv;
  }

  private invite(now: number): void {
    const minutes = this.pickerMinutes;
    this.emit("invite", now, { startsAtMs: this.replay.serverNow(now) + INVITE_LEAD_MS, durationSec: minutes * 60 });
    this.say("asked the table: " + minutes + " min together", now);
  }

  private joinInvite(now: number): void {
    const inv = this.openInvite(now);
    if (inv === null) {
      return;
    }
    this.emit("invite_join", now, { inviteId: inv.id });
    this.say("joined: starts in " + countdownWords(inv.startsAtMs - now), now);
  }

  /** At the shared moment, every bar that joined starts the same timer. */
  private startSharedTimer(now: number): void {
    const inv = this.table.invite;
    if (inv === null || now < inv.startsAtMs || inv.id === this.startedInvite || inv.joined.indexOf(this.table.ownSeatId) < 0) {
      return;
    }
    this.startedInvite = inv.id;
    this.noticeUntil = 0;
    if (this.saved.timer === null && !this.onBreak) {
      this.startFocus(inv.startsAtMs, inv.durationSec * 1000);
    }
  }

  // ---------- the menu, the help and the table code ----------

  /** The menu's entries for the state the app is in now. Built once, when the menu opens. */
  private menuItems(now: number): MenuItem[] {
    const items: MenuItem[] = [];
    if (this.demo !== null) {
      if (this.net !== null && !this.settings.demo) {
        items.push({ label: "back to the table", run: () => this.stopDemo() });
      }
    } else {
      items.push({ label: "watch the demo", run: (at) => this.startDemo(at) });
      if (this.net !== null && this.table.othersPresent() > 0 && this.saved.timer === null && this.table.invite === null) {
        items.push({
          label: "start together: " + this.pickerMinutes + " min",
          run: (at) => {
            // Someone else's invite may have arrived while the menu was open: then theirs stands.
            if (this.table.invite === null) {
              this.invite(at);
            }
          },
        });
      }
      if (this.nudgeable(now).length > 0) {
        items.push({ label: "nudge a sleepy regular", run: (at) => this.openNudge(at) });
      }
      if (this.privateTable && this.code() !== "") {
        items.push({ label: "show the table code", run: (at) => this.showCode(at) });
      }
      if (this.net !== null && !this.privateTable && this.settings.tableCode === "") {
        items.push({ label: "start your usual table", run: (at) => void this.createTable(at).catch((e) => report("create", e)) });
      }
      if (this.saved.localCode !== "" && this.settings.tableCode === "") {
        items.push({
          label: "back to a public table",
          run: (at) => {
            this.saved.localCode = "";
            this.save();
            this.say("moving to a public table", at);
          },
        });
      }
    }
    items.push({
      label: "how to use",
      run: () => {
        this.overlay = "help";
        this.overlayUntil = 0;
        this.helpTop = 0;
      },
    });
    items.push({ label: "leave the cafe", run: (at) => this.leave(at) });
    return items;
  }

  private openMenu(now: number): void {
    this.menu = this.menuItems(now);
    this.menuIndex = 0;
    this.overlay = "menu";
    this.overlayUntil = now + MENU_IDLE_MS;
  }

  private menuInput(event: BusyInputEvent, now: number): void {
    this.overlayUntil = now + MENU_IDLE_MS;
    if (event.key === "encoder") {
      this.menuIndex = (this.menuIndex + event.delta + this.menu.length) % this.menu.length;
    } else if (event.key === "ok" && event.action === "short") {
      this.overlay = "none";
      this.menu[this.menuIndex].run(now);
    } else if (event.key === "back" && event.action === "short") {
      this.leave(now);
    }
  }

  private helpInput(event: BusyInputEvent): void {
    if (event.key === "encoder") {
      this.helpTop = Math.max(0, Math.min(HELP_LAST_TOP, this.helpTop + event.delta));
    } else if (event.action === "short") {
      this.overlay = "none";
    }
  }

  private showCode(now: number): void {
    this.overlay = "code";
    this.overlayUntil = now + CODE_SHOW_MS;
  }

  // ---------- the demo, and leaving ----------

  private startDemo(now: number): void {
    const replay = new ReplayScheduler({ delayMs: DEMO_DELAY_MS });
    replay.updateClock(now, now);
    this.demo = {
      feed: new DemoFeed(now, this.ownTz),
      replay,
      table: new TableModel(DEMO_YOU, this.ownTz, now, DEMO_CLINK_WINDOW_MS, DEMO_MINUTE_MS),
      nextSyncMs: now,
    };
    this.opening(this.demo.table, now);
    this.overlay = "none";
  }

  private stopDemo(): void {
    this.demo = null;
    // Nothing was synced while the demo played, so the server may have forgotten a running timer.
    this.announceTimer = true;
  }

  private leave(now: number): void {
    this.quit = true;
    if (this.demo === null && this.net !== null && this.saved.creds !== null && !this.net.reconnecting) {
      this.emit("leave", now);
      // One last sync says goodbye; the request in flight keeps the app alive until it is done. Not while the
      // server is unreachable: the app would stay on screen until the request gave up.
      void this.net.sync(this.saved.creds, this.outbox, this.ownTz, !this.settings.showSky, this.code()).catch((e) => report("leave", e));
    }
  }

  // ---------- the back screen's words ----------

  /** The six lines for the state the app is in: an open overlay first, then the demo, then the table. */
  private backText(now: number): BackText {
    switch (this.overlay) {
      case "menu":
        return menuText(
          this.menu.map((m) => m.label),
          this.menuIndex,
        );
      case "help":
        return helpText(this.helpTop);
      case "code":
        return codeText(this.code());
      case "nudge":
        return nudgeText(this.nudgeSeats.length);
      case "first_run":
        return firstRunText();
    }
    if (this.demo !== null) {
      const d = this.demo.table;
      const who = DEMO_NAMES[d.lastCaptionSeat] === undefined ? "" : DEMO_NAMES[d.lastCaptionSeat] + " ";
      const inv = d.invite;
      return demoText({
        focusing: d.member(DEMO_YOU)?.timer != null,
        caption: (who + d.lastCaption).trim(),
        invite: inv !== null && inv.startsAtMs > now ? { startsInMs: inv.startsAtMs - now, joining: inv.joined.length } : null,
      });
    }
    if (this.overlay === "picker") {
      return pickerText(this.pickerMinutes);
    }
    const inv = this.table.invite;
    const best = this.regulars.best(this.trustedOthers(now));
    return tableText({
      privateTable: this.privateTable,
      others: this.table.othersPresent(),
      echoes: this.echoes.length,
      sky: skyAt(now, this.ownTz),
      timer: timerWords(this.saved.timer, now),
      paused: this.saved.timer !== null && this.saved.timer.pausedAtMs !== null,
      onBreak: this.onBreak,
      refillMinutes: this.cycleBreakUntil !== null ? Math.max(1, Math.ceil((this.cycleBreakUntil - now) / 60000)) : null,
      notice: now < this.noticeUntil ? this.notice : "",
      reconnecting: this.net !== null && this.net.reconnecting,
      codeRefused: this.settings.tableCode !== "" && this.settings.tableCode === this.saved.rejectedCode,
      regular: best === null ? "" : regularLine(spriteFor(best.seatId).kind, best.days),
      nudged: this.nudgePending(now),
      invite:
        inv !== null && inv.startsAtMs > now
          ? { startsInMs: inv.startsAtMs - now, duration: durationWords(inv.durationSec), joining: inv.joined.length, joined: inv.joined.indexOf(this.table.ownSeatId) >= 0 }
          : null,
    });
  }
}
