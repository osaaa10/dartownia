import { canFinish, dartValue, isValidFinishDart } from "./darts";
import { replay } from "./game";
import type { Game, GameView, TurnResult } from "./types";

/** Przedziały wyników kolejki (do rozkładu „ile razy ile rzucił”). */
export const SCORE_BANDS = [
  { label: "0", from: 0, to: 0 },
  { label: "1–19", from: 1, to: 19 },
  { label: "20+", from: 20, to: 39 },
  { label: "40+", from: 40, to: 59 },
  { label: "60+", from: 60, to: 79 },
  { label: "80+", from: 80, to: 99 },
  { label: "100+", from: 100, to: 119 },
  { label: "120+", from: 120, to: 139 },
  { label: "140+", from: 140, to: 159 },
  { label: "160+", from: 160, to: 179 },
  { label: "180", from: 180, to: 180 },
] as const;

export const bandOf = (scored: number) => SCORE_BANDS.findIndex((b) => scored >= b.from && scored <= b.to);

export interface PlayerStats {
  dartsThrown: number;
  visits: number;
  totalScored: number;
  /** Średnia z 3 lotek. Busty liczą się jako 3 lotki za 0 pkt. */
  avg: number;
  first9Scored: number;
  first9Darts: number;
  first9Avg: number;
  first12Scored: number;
  first12Darts: number;
  first12Avg: number;
  first15Scored: number;
  first15Darts: number;
  first15Avg: number;
  /** Średnia, dopóki zostało więcej niż 170 (zanim gracz wszedł na zakończenie). */
  to170Scored: number;
  to170Darts: number;
  to170Avg: number;
  /** Średnia, dopóki zostało więcej niż 100. */
  to100Scored: number;
  to100Darts: number;
  to100Avg: number;
  highestTurn: number;
  highestCheckout: number;
  c60: number; // 60–99
  c100: number; // 100–139
  c140: number; // 140–179
  c180: number;
  busts: number;
  /** Kolejki, w których wynik był do zamknięcia. */
  checkoutAttempts: number;
  checkoutHits: number;
  checkoutPct: number | null;
  /** Suma i średnia wartość zamknięć (np. 36 = średnio zamykał 36). */
  checkoutSum: number;
  checkoutAvg: number | null;
  /** Ile kolejek w każdym przedziale SCORE_BANDS (bust = 0). */
  bands: number[];
  /** Czas gry w ms (od startu meczu/lega do ostatniej kolejki). */
  durationMs: number;
  legsWon: number;
  legsPlayed: number;
  legWinPct: number | null;
  /** Najmniej lotek w wygranym legu (0 = brak). */
  bestLeg: number;
  /** Lotki rzucone w wygranych legach — do średniej lotek na leg. */
  dartsInWonLegs: number;
  dartsPerLeg: number;
  /** Lotki rzucone, gdy jedna lotka mogła zamknąć (np. 32 → D16). */
  dartsAtDouble: number;
  doubleHits: number;
  doublePct: number | null;
  /** Ile kolejek średnio trwa zamykanie (kolejki z wynikiem do zamknięcia / zamknięcia). */
  visitsPerCheckout: number | null;
  checkouts100: number;
  /** Którym polem zamykano legi, np. { D16: 4, BULL: 1 }. */
  finishes: Record<string, number>;
  /** Legi przerwane bez zwycięzcy (mecz zakończony przed czasem). */
  legsUnfinished: number;
  /** …w tym takie, w których gracz miał już wynik do zamknięcia. */
  stuckOnFinish: number;
  /** Z jakim wynikiem gracz utknął, np. { 2: 3, 32: 1 }. */
  stuckScores: Record<string, number>;
  segmentHits: Record<string, number>;
}

export function emptyStats(): PlayerStats {
  return {
    dartsThrown: 0, visits: 0, totalScored: 0, avg: 0,
    first9Scored: 0, first9Darts: 0, first9Avg: 0,
    first12Scored: 0, first12Darts: 0, first12Avg: 0,
    first15Scored: 0, first15Darts: 0, first15Avg: 0,
    to170Scored: 0, to170Darts: 0, to170Avg: 0,
    to100Scored: 0, to100Darts: 0, to100Avg: 0,
    highestTurn: 0, highestCheckout: 0, c60: 0, c100: 0, c140: 0, c180: 0, busts: 0,
    checkoutAttempts: 0, checkoutHits: 0, checkoutPct: null,
    checkoutSum: 0, checkoutAvg: null, bands: SCORE_BANDS.map(() => 0), durationMs: 0,
    legsWon: 0, legsPlayed: 0, legWinPct: null, bestLeg: 0, dartsInWonLegs: 0, dartsPerLeg: 0,
    dartsAtDouble: 0, doubleHits: 0, doublePct: null, visitsPerCheckout: null, checkouts100: 0, finishes: {},
    legsUnfinished: 0, stuckOnFinish: 0, stuckScores: {}, segmentHits: {},
  };
}

const avg3 = (scored: number, darts: number) => (darts ? (scored / darts) * 3 : 0);

function finalize(s: PlayerStats): PlayerStats {
  s.avg = avg3(s.totalScored, s.dartsThrown);
  s.first9Avg = avg3(s.first9Scored, s.first9Darts);
  s.first12Avg = avg3(s.first12Scored, s.first12Darts);
  s.first15Avg = avg3(s.first15Scored, s.first15Darts);
  s.to170Avg = avg3(s.to170Scored, s.to170Darts);
  s.to100Avg = avg3(s.to100Scored, s.to100Darts);
  s.checkoutAvg = s.checkoutHits ? s.checkoutSum / s.checkoutHits : null;
  s.legWinPct = s.legsPlayed ? (s.legsWon / s.legsPlayed) * 100 : null;
  s.checkoutPct = s.checkoutAttempts ? (s.checkoutHits / s.checkoutAttempts) * 100 : null;
  s.doublePct = s.dartsAtDouble ? (s.doubleHits / s.dartsAtDouble) * 100 : null;
  s.visitsPerCheckout = s.checkoutHits ? s.checkoutAttempts / s.checkoutHits : null;
  s.dartsPerLeg = s.legsWon ? s.dartsInWonLegs / s.legsWon : 0;
  return s;
}

function addTurn(s: PlayerStats, t: TurnResult, game: Game) {
  s.visits += 1;
  s.dartsThrown += t.dartsUsed;
  s.totalScored += t.scored;
  if (t.isBust) s.busts += 1;
  if (t.scored >= 180) s.c180 += 1;
  else if (t.scored >= 140) s.c140 += 1;
  else if (t.scored >= 100) s.c100 += 1;
  else if (t.scored >= 60) s.c60 += 1;
  if (t.scored > s.highestTurn) s.highestTurn = t.scored;
  if (t.visitInLeg < 3) {
    s.first9Scored += t.scored;
    s.first9Darts += t.dartsUsed;
  }
  if (t.visitInLeg < 4) {
    s.first12Scored += t.scored;
    s.first12Darts += t.dartsUsed;
  }
  if (t.visitInLeg < 5) {
    s.first15Scored += t.scored;
    s.first15Darts += t.dartsUsed;
  }
  if (t.scoreBefore > 170) {
    s.to170Scored += t.scored;
    s.to170Darts += t.dartsUsed;
  }
  if (t.scoreBefore > 100) {
    s.to100Scored += t.scored;
    s.to100Darts += t.dartsUsed;
  }
  const band = bandOf(t.scored);
  if (band >= 0) s.bands[band] += 1;
  if (canFinish(t.scoreBefore, game.settings.outMode, 3)) s.checkoutAttempts += 1;
  if (t.isCheckout) {
    s.checkoutHits += 1;
    if (t.scored > s.highestCheckout) s.highestCheckout = t.scored;
    if (t.scored >= 100) s.checkouts100 += 1;
    s.checkoutSum += t.scored;
    const last = t.darts?.[t.darts.length - 1];
    if (last) s.finishes[last] = (s.finishes[last] ?? 0) + 1;
  }
  countDoubles(s, t, game.settings.outMode);
  for (const d of t.darts ?? []) s.segmentHits[d] = (s.segmentHits[d] ?? 0) + 1;
}

/**
 * Lotki „na double”: rzucone, gdy jedna lotka mogła zamknąć leg.
 * Z tarczy/klawiatury liczone dokładnie, lotka po lotce. Przy wpisywaniu sum (numpad)
 * — tylko pewne przypadki: kolejka zaczęta z wynikiem do zamknięcia jedną lotką.
 */
function countDoubles(s: PlayerStats, t: TurnResult, out: Game["settings"]["outMode"]) {
  if (out === "single") return;
  if (t.darts) {
    let left = t.scoreBefore;
    for (const d of t.darts) {
      if (canFinish(left, out, 1)) {
        s.dartsAtDouble += 1;
        if (dartValue(d) === left && isValidFinishDart(d, out)) s.doubleHits += 1;
      }
      left -= dartValue(d);
      if (left <= 1) break;
    }
    return;
  }
  if (canFinish(t.scoreBefore, out, 1) && (t.isCheckout || t.scored === 0)) {
    s.dartsAtDouble += t.isCheckout ? t.dartsUsed : 3;
    if (t.isCheckout) s.doubleHits += 1;
  }
}

/**
 * Ile kolejek z rzędu gracz nie zamknął, stojąc już na double (wynik do zamknięcia jedną lotką,
 * np. 40, 8, 2), licząc tę kolejkę. Np. 40 → pudło, 8 → pudło, 8 → pudło = 3.
 */
export function failedFinishStreak(view: GameView, turn: TurnResult, out: Game["settings"]["outMode"]): number {
  const mine = view.legs[turn.legIndex].turns.filter((x) => x.playerId === turn.playerId);
  let i = mine.indexOf(turn);
  if (i < 0) i = mine.length - 1;
  let n = 0;
  for (; i >= 0; i--) {
    const t = mine[i];
    if (t.isCheckout || !canFinish(t.scoreBefore, out, 1)) break;
    n++;
  }
  return n;
}

/** Czas gry: od startu meczu (albo końca poprzedniego lega) do ostatniej kolejki. */
function legDuration(game: Game, view: GameView, legIndex: number): number {
  const turns = view.legs[legIndex]?.turns ?? [];
  if (turns.length === 0) return 0;
  const prev = legIndex > 0 ? view.legs[legIndex - 1].turns : [];
  const start = prev.length ? prev[prev.length - 1].at : game.createdAt;
  return Math.max(0, turns[turns.length - 1].at - start);
}

/** Statystyki wszystkich graczy w jednym meczu (albo w jednym legu, gdy podano legIndex). */
export function gameStats(game: Game, view: GameView = replay(game), legIndex?: number): Record<string, PlayerStats> {
  const out: Record<string, PlayerStats> = {};
  for (const p of game.players) out[p.id] = emptyStats();
  for (const [li, leg] of view.legs.entries()) {
    if (legIndex !== undefined && li !== legIndex) continue;
    if (leg.turns.length === 0) continue;
    const dur = legDuration(game, view, li);
    for (const p of game.players) out[p.id].durationMs += dur;
    const dartsInLeg: Record<string, number> = {};
    for (const t of leg.turns) {
      addTurn(out[t.playerId], t, game);
      dartsInLeg[t.playerId] = (dartsInLeg[t.playerId] ?? 0) + t.dartsUsed;
    }
    for (const p of game.players) {
      if (leg.winnerId) out[p.id].legsPlayed += 1;
    }
    if (leg.winnerId) {
      const s = out[leg.winnerId];
      s.legsWon += 1;
      const d = dartsInLeg[leg.winnerId] ?? 0;
      s.dartsInWonLegs += d;
      if (d > 0 && (s.bestLeg === 0 || d < s.bestLeg)) s.bestLeg = d;
    } else if (game.endedEarly) {
      // Leg przerwany — zapisujemy, kto na czym utknął.
      for (const p of game.players) {
        if (!dartsInLeg[p.id]) continue;
        const s = out[p.id];
        s.legsUnfinished += 1;
        const left = leg.scores[p.id];
        if (canFinish(left, game.settings.outMode, 3)) {
          s.stuckOnFinish += 1;
          s.stuckScores[left] = (s.stuckScores[left] ?? 0) + 1;
        }
      }
    }
  }
  for (const id of Object.keys(out)) finalize(out[id]);
  return out;
}

/** Średnia gracza tylko w bieżącym legu (na żywo). */
export function legAverage(view: GameView, playerId: string): number {
  const leg = view.legs[view.currentLegIndex];
  let darts = 0;
  let scored = 0;
  for (const t of leg.turns) {
    if (t.playerId !== playerId) continue;
    darts += t.dartsUsed;
    scored += t.scored;
  }
  return darts ? (scored / darts) * 3 : 0;
}

/** Dodaje statystyki jednego meczu do sumy (kariera). Średnie liczy potem finalize(). */
export function mergeStats(c: PlayerStats, s: PlayerStats) {
  const sum = [
    "dartsThrown", "visits", "totalScored", "first9Scored", "first9Darts", "first12Scored", "first12Darts",
    "first15Scored", "first15Darts", "to170Scored", "to170Darts", "to100Scored", "to100Darts",
    "c60", "c100", "c140", "c180", "busts", "checkoutAttempts", "checkoutHits", "checkoutSum", "durationMs",
    "legsWon", "legsPlayed", "dartsInWonLegs", "dartsAtDouble", "doubleHits", "checkouts100",
    "legsUnfinished", "stuckOnFinish",
  ] as const;
  for (const k of sum) c[k] += s[k];
  c.highestTurn = Math.max(c.highestTurn, s.highestTurn);
  c.highestCheckout = Math.max(c.highestCheckout, s.highestCheckout);
  if (s.bestLeg > 0 && (c.bestLeg === 0 || s.bestLeg < c.bestLeg)) c.bestLeg = s.bestLeg;
  s.bands.forEach((v, i) => (c.bands[i] += v));
  for (const [k, v] of Object.entries(s.segmentHits)) c.segmentHits[k] = (c.segmentHits[k] ?? 0) + v;
  for (const [k, v] of Object.entries(s.finishes)) c.finishes[k] = (c.finishes[k] ?? 0) + v;
  for (const [k, v] of Object.entries(s.stuckScores)) c.stuckScores[k] = (c.stuckScores[k] ?? 0) + v;
}

// ---------- Kariera (z historii, po nazwie gracza) ----------

export const normName = (n: string) => n.trim().toLowerCase().replace(/\s+/g, " ");

export interface CareerStats extends PlayerStats {
  key: string;
  name: string;
  color: string;
  matches: number;
  wins: number;
  winPct: number;
  /** Mecze zakończone przed czasem (bez zwycięzcy). */
  unfinished: number;
  /** Średnia w kolejnych meczach (od najstarszego) — wykres formy. */
  form: { at: number; avg: number; won: boolean }[];
}

export interface StatsFilter {
  startingScore: number | "all";
  outMode: "single" | "double" | "master" | "all";
}

export function matchesFilter(g: Game, f: StatsFilter): boolean {
  if (f.startingScore !== "all" && g.settings.startingScore !== f.startingScore) return false;
  if (f.outMode !== "all" && g.settings.outMode !== f.outMode) return false;
  return true;
}

export function careerStats(history: Game[], f: StatsFilter): CareerStats[] {
  const map = new Map<string, CareerStats>();
  const games = history
    .filter((g) => g.finishedAt && matchesFilter(g, f))
    .sort((a, b) => (a.finishedAt ?? 0) - (b.finishedAt ?? 0));

  for (const g of games) {
    const view = replay(g);
    const per = gameStats(g, view);
    for (const p of g.players) {
      const key = normName(p.name);
      let c = map.get(key);
      if (!c) {
        c = { ...emptyStats(), key, name: p.name, color: p.color, matches: 0, wins: 0, winPct: 0, unfinished: 0, form: [] };
        map.set(key, c);
      }
      c.name = p.name;
      c.color = p.color;
      const s = per[p.id];
      const won = view.winnerId === p.id;
      c.matches += 1;
      if (won) c.wins += 1;
      if (g.endedEarly) c.unfinished += 1;
      mergeStats(c, s);
      c.form.push({ at: g.finishedAt ?? g.createdAt, avg: s.avg, won });
    }
  }
  return [...map.values()].map((c) => {
    finalize(c);
    const decided = c.matches - c.unfinished;
    c.winPct = decided ? (c.wins / decided) * 100 : 0;
    return c;
  });
}
