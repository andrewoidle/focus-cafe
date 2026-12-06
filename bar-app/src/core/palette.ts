// The café's colors. Low: LEDs are bright, so nothing here is pure white or a saturated primary. The room (wall,
// wood, frames, chairs) changes with the Theme setting; COLORS holds the default theme, Blue hour.
// Index 0 is transparent. Each XPM element lists only the colors it uses, so this table may exceed 32 entries.
// A color's index is its place in COLORS: rows marked "free" keep their place so no other index moves.

export const NONE = 0;
export const ESPRESSO = 1;
export const WALL = 2;
export const WOOD = 3;
export const WOOD_LIGHT = 4;
export const WOOD_DARK = 5;
export const MUG = 6;
export const COFFEE = 7;
export const MUG_EMPTY = 8;
export const STEAM = 9;
export const STEAM_FAINT = 10;
/** The string lights' bulbs: amber, rose, mint, cream, each with a dim twin for the flicker. */
export const BULB_AMBER = 11;
export const BULB_AMBER_DIM = 12;
export const WIRE = 13;
export const SKY_MORNING = 14;
export const SKY_DAY = 15;
export const SKY_EVENING = 16;
export const SKY_NIGHT = 17;
export const STAR = 18;
export const FRAME = 19;
export const EYE = 20;
export const SPARKLE = 21;
export const MARKER = 22;
export const WOOD_PRIVATE = 23;
export const ECHO = 25;
/** Grays for the back screen (a 16-gray OLED). */
export const GRAY_FAINT = 26;
export const GRAY_DIM = 27;
export const GRAY_MID = 28;
export const GRAY_BRIGHT = 29;
export const WALL_DOT = 30;
export const CLOUD = 33;
export const SUN = 34;
export const BLUSH = 35;
export const NOSE = 36;
export const EAR_PINK = 37;
export const CREAM = 38;
export const BEAK = 39;
export const FROG_MOUTH = 40;
export const BULB_ROSE = 41;
export const BULB_ROSE_DIM = 42;
export const BULB_MINT = 43;
export const BULB_MINT_DIM = 44;
export const BULB_CREAM = 45;
export const BULB_CREAM_DIM = 46;
export const BULBS = [BULB_AMBER, BULB_ROSE, BULB_MINT, BULB_CREAM];
export const BULBS_DIM = [BULB_AMBER_DIM, BULB_ROSE_DIM, BULB_MINT_DIM, BULB_CREAM_DIM];
/** A regular's scarf: berry red, striped with the cream bulb. It comes after the coats (6 animals, 3 coats each). */
export const SCARF = 100;
export const SCARF_STRIPE = BULB_CREAM;
export const MUZZLE = 47;
export const DARK_NOSE = 48;
/** The café's own cat (atmosphere, not a person): cream, with dark ears and tail, blue eyes. */
export const CAFE_CAT = 49;
export const CAFE_CAT_SHADE = 50;
export const CAT_EYE = 51;
/** Pastries, one for each finished session: donut, cookie, croissant (drawn in that order). */
export const CROISSANT = 52;
export const CROISSANT_DARK = 53;
export const COOKIE = 54;
export const CHIP = 55;
export const ICING = 56;
export const DOUGH = 57;
/** Wall things: a hanging plant in a terracotta pot, a guitar. */
export const LEAF = 58;
export const LEAF_DARK = 59;
export const POT = 60;
export const GUITAR = 63;
/** First critter coat; coats come in pairs: fur, and a darker shade (closed eyes). */
export const SPRITE_BASE = 64;

export const COLORS: string[] = [
  "none",
  "#0E1528", // espresso (label and cover background)
  "#16213A", // wall
  "#8E623A", // wood (table front, window sills)
  "#C8955A", // wood light (table top)
  "#2E4068", // wood dark (chairs, clock rim)
  "#E2D2B4", // mug
  "#6A3A20", // coffee
  "#202E4E", // inside of an empty mug
  "#A8B4C8", // steam
  "#3A4664", // steam, faint
  "#F2B04A", // bulb: amber
  "#7A5020", // bulb: amber, dim
  "#2E3A58", // wire
  "#C88A48", // sky, morning gold
  "#8CB4D2", // sky, day blue
  "#B85E44", // sky, evening amber
  "#18203E", // sky, night blue
  "#F0E0A0", // star
  "#4A6890", // window frame
  "#0E1424", // eyes
  "#F5E0A8", // sparkle
  "#F2B04A", // own-seat marker, labels
  "#B0706A", // private table top (rosy wood)
  "#8A7A66", // free
  "#2A3858", // echo silhouette
  "#303030", // back: faint
  "#606060", // back: dim
  "#A0A0A0", // back: mid
  "#D0D0D0", // back: bright
  "#202E4E", // wall dots
  "#B85A4A", // free
  "#8A3F34", // free
  "#E4EEF4", // cloud
  "#F0C878", // low sun
  "#F08A8A", // blush
  "#E87080", // pink nose
  "#F0A8B0", // inside of an ear
  "#F0E6D8", // cream (muzzles, frog eyes)
  "#F09040", // beak
  "#4A7A40", // frog's smile
  "#E88A7A", // bulb: rose
  "#703C34", // bulb: rose, dim
  "#9CCB9A", // bulb: mint
  "#405A40", // bulb: mint, dim
  "#F5DFA0", // bulb: cream
  "#6E6040", // bulb: cream, dim
  "#E0C0A0", // bear muzzle
  "#3A2418", // dark nose
  "#E6D6BE", // café cat
  "#6A4A38", // café cat's ears and tail
  "#7AA8D8", // café cat's eyes
  "#F5C870", // croissant
  "#7A4420", // croissant, shade
  "#D8A870", // cookie
  "#3A2010", // chocolate chip
  "#F0A0B8", // donut icing
  "#D8A868", // donut dough
  "#6AA858", // leaf
  "#3E7040", // leaf, shade
  "#B8603C", // terracotta pot
  "#2C3A2E", // free
  "#B8BCA8", // free
  "#C8823C", // guitar
  // Critter coats (fur, shade), three per animal: cat, bunny, bear, frog, chick, fox.
  "#C8C0B8", "#9A928A", "#E8A060", "#B87838", "#6A6070", "#4A4250",
  "#F0E4D6", "#C8BCAE", "#B08868", "#8A6648", "#A8A0A8", "#847C84",
  "#B07A50", "#8A5A38", "#D8A860", "#B08440", "#7A5038", "#5A3826",
  "#88C070", "#649A50", "#70B0A0", "#508A7C", "#B0C860", "#88A040",
  "#F5D060", "#D0A838", "#F5E6B0", "#D0C088", "#F5B888", "#D09060",
  "#E88A48", "#B86630", "#D06040", "#A0442C", "#B8B0B8", "#908890",
  "#B83A4E", // a regular's scarf (berry)
];

/** Coats per animal. */
export const COATS = 3;

export type Brightness = "low" | "medium" | "high";

const FACTOR: Record<Brightness, number> = { low: 0.6, medium: 1, high: 1.35 };

/** The room's look (the "Cafe colors" setting). Coats, pastries, full mugs and the string lights are the same in all. */
export type Theme = "bluehour" | "solarized" | "teal" | "nord" | "espresso";

export const THEME_NAMES: Theme[] = ["bluehour", "solarized", "teal", "nord", "espresso"];

type Room = [wall: string, dots: string, frame: string, wood: string, woodLight: string, chairs: string, wire: string,
  espresso: string, echo: string, privateTop: string, eye: string, mugEmpty: string, steam: string, steamFaint: string,
  skyDay: string, cloud: string];

const ROOM_INDEX = [WALL, WALL_DOT, FRAME, WOOD, WOOD_LIGHT, WOOD_DARK, WIRE, ESPRESSO, ECHO, WOOD_PRIVATE, EYE,
  MUG_EMPTY, STEAM, STEAM_FAINT, SKY_DAY, CLOUD];

/**
 * Each theme's room. A cool room for focus, warm wood and lights for coziness. Solarized and Nord borrow those
 * palettes' published colors (ethanschoonover.com/solarized, nordtheme.com); Espresso is this app's own warm café.
 */
const ROOMS: Record<Exclude<Theme, "bluehour">, Room> = {
  solarized: ["#002B36", "#073642", "#586E75", "#8A6A10", "#B58900", "#0E4A58", "#0E4A58", "#001E26", "#0A4050",
    "#CB4B16", "#002028", "#073642", "#93A1A1", "#3A5560", "#8CB4D2", "#E4EEF4"],
  teal: ["#152A30", "#1E3A42", "#4F8480", "#A07C52", "#D9B98A", "#2C4E56", "#2C4A50", "#0C1C20", "#284850",
    "#C0846A", "#0C1A1E", "#1E3A42", "#A8C0C0", "#36565C", "#8CB4D2", "#E4EEF4"],
  nord: ["#2E3440", "#3B4252", "#5E81AC", "#A8664F", "#D08770", "#4C566A", "#4C566A", "#242933", "#434C5E",
    "#B48EAD", "#1E222A", "#3B4252", "#D8DEE9", "#4C566A", "#8CB4D2", "#E4EEF4"],
  espresso: ["#2A1810", "#33201A", "#6B4128", "#8A5634", "#B0743F", "#4A2C18", "#4A3020", "#120A06", "#3A2A22",
    "#A85A48", "#20120C", "#3A2418", "#8A8070", "#4A4038", "#6E8898", "#A8B8C0"],
};

/** The colors of a theme, before brightness. */
export function themeColors(theme: Theme): string[] {
  if (theme === "bluehour") {
    return COLORS;
  }
  const out = COLORS.slice();
  ROOMS[theme].forEach((c, i) => {
    out[ROOM_INDEX[i]] = c;
  });
  return out;
}

/**
 * The front display's colors for a theme at a brightness level (the "Cafe brightness" setting). The back screen's grays
 * stay as they are. Scaling keeps the hue.
 */
export function colorsAt(level: Brightness, theme: Theme = "bluehour"): string[] {
  const base = themeColors(theme);
  const f = FACTOR[level];
  if (f === 1) {
    return base;
  }
  return base.map((c, i) => {
    if (c.length !== 7 || (i >= GRAY_FAINT && i <= GRAY_BRIGHT)) {
      return c;
    }
    let out = "#";
    for (let k = 1; k < 7; k += 2) {
      const v = Math.min(255, Math.round(parseInt(c.slice(k, k + 2), 16) * f));
      out += (v < 16 ? "0" : "") + v.toString(16).toUpperCase();
    }
    return out;
  });
}
