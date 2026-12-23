import { useState } from "react";
import { replay } from "../engine/game";
import { gameStats, SCORE_BANDS, type PlayerStats } from "../engine/stats";
import type { Game, GameView, Player } from "../engine/types";
import { cn, fmtNum } from "../lib/util";
import { SectionLabel } from "./ui";

/** Czas gry: „25:06” albo „1:02:15”. */
export function fmtDuration(ms: number): string {
  if (!ms) return "—";
  const s = Math.round(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const two = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${two(m)}:${two(sec)}` : `${m}:${two(sec)}`;
}

type Better = "high" | "low" | null;

interface RowDef {
  label: string;
  /** Wartość do porównania (null = brak danych). */
  value: (s: PlayerStats) => number | null;
  /** Jak wyświetlić (domyślnie liczba z 1 miejscem po przecinku). */
  show?: (s: PlayerStats) => string;
  better: Better;
}

const avgRow = (label: string, pick: (s: PlayerStats) => [number, number]): RowDef => ({
  label,
  value: (s) => (pick(s)[1] ? pick(s)[0] : null),
  show: (s) => (pick(s)[1] ? fmtNum(pick(s)[0], 2) : "—"),
  better: "high",
});

const SECTIONS: { title: string; rows: RowDef[] }[] = [
  {
    title: "Legi",
    rows: [
      { label: "Wygrane legi", value: (s) => s.legsWon, show: (s) => `${s.legsWon}/${s.legsPlayed}`, better: "high" },
      { label: "% wygranych", value: (s) => s.legWinPct, show: (s) => (s.legWinPct === null ? "—" : `${fmtNum(s.legWinPct, 1)}%`), better: "high" },
      { label: "Lotki", value: (s) => s.dartsThrown, show: (s) => String(s.dartsThrown), better: null },
      { label: "Lotek na wygrany leg", value: (s) => s.dartsPerLeg || null, show: (s) => (s.dartsPerLeg ? fmtNum(s.dartsPerLeg, 2) : "—"), better: "low" },
      { label: "Najlepszy leg", value: (s) => s.bestLeg || null, show: (s) => (s.bestLeg ? `${s.bestLeg} lotek` : "—"), better: "low" },
    ],
  },
  {
    title: "Średnia z 3 lotek",
    rows: [
      avgRow("Cała", (s) => [s.avg, s.dartsThrown]),
      avgRow("Pierwsze 9 lotek", (s) => [s.first9Avg, s.first9Darts]),
      avgRow("Pierwsze 12 lotek", (s) => [s.first12Avg, s.first12Darts]),
      avgRow("Pierwsze 15 lotek", (s) => [s.first15Avg, s.first15Darts]),
    ],
  },
  {
    title: "Średnia do pozostałego wyniku",
    rows: [
      avgRow("Do 170", (s) => [s.to170Avg, s.to170Darts]),
      avgRow("Do 100", (s) => [s.to100Avg, s.to100Darts]),
    ],
  },
  {
    title: "Zakończenie",
    rows: [
      { label: "Średni checkout", value: (s) => s.checkoutAvg, show: (s) => (s.checkoutAvg === null ? "—" : fmtNum(s.checkoutAvg, 2)), better: "high" },
      { label: "Najwyższy checkout", value: (s) => s.highestCheckout || null, show: (s) => (s.highestCheckout ? String(s.highestCheckout) : "—"), better: "high" },
      { label: "Double (trafione/lotki)", value: (s) => s.doubleHits, show: (s) => (s.dartsAtDouble ? `${s.doubleHits}/${s.dartsAtDouble}` : "—"), better: null },
      { label: "Double %", value: (s) => s.doublePct, show: (s) => (s.doublePct === null ? "—" : `${fmtNum(s.doublePct, 2)}%`), better: "high" },
      { label: "Checkout % (kolejki)", value: (s) => s.checkoutPct, show: (s) => (s.checkoutPct === null ? "—" : `${fmtNum(s.checkoutPct, 1)}%`), better: "high" },
      { label: "Kolejek na zamknięcie", value: (s) => s.visitsPerCheckout, show: (s) => (s.visitsPerCheckout === null ? "—" : fmtNum(s.visitsPerCheckout, 1)), better: "low" },
      { label: "Busty", value: (s) => s.busts, show: (s) => String(s.busts), better: "low" },
    ],
  },
  {
    title: "Najlepsze kolejki",
    rows: [
      { label: "Najwyższa kolejka", value: (s) => s.highestTurn || null, show: (s) => (s.highestTurn ? String(s.highestTurn) : "—"), better: "high" },
      { label: "100+", value: (s) => s.c100 + s.c140 + s.c180, show: (s) => String(s.c100 + s.c140 + s.c180), better: "high" },
      { label: "140+", value: (s) => s.c140 + s.c180, show: (s) => String(s.c140 + s.c180), better: "high" },
      { label: "180", value: (s) => s.c180, show: (s) => String(s.c180), better: "high" },
    ],
  },
];

/** Który gracz ma najlepszą wartość (zielone wyróżnienie). Brak, gdy remis wszystkich lub jeden gracz. */
function bestIds(players: Player[], stats: Record<string, PlayerStats>, value: (s: PlayerStats) => number | null, better: Better) {
  if (!better || players.length < 2) return new Set<string>();
  const vals = players.map((p) => [p.id, value(stats[p.id])] as const).filter(([, v]) => v !== null) as [string, number][];
  if (vals.length < 2) return new Set<string>();
  const best = better === "high" ? Math.max(...vals.map(([, v]) => v)) : Math.min(...vals.map(([, v]) => v));
  const winners = vals.filter(([, v]) => v === best).map(([id]) => id);
  return winners.length === vals.length ? new Set<string>() : new Set(winners);
}

/** Tabela: wiersze = statystyki, kolumny = gracze. Najlepsza wartość na zielono. */
export function CompareTable({ players, stats }: { players: Player[]; stats: Record<string, PlayerStats> }) {
  const [bandMode, setBandMode] = useState<"pct" | "count">("pct");
  const cols = players.length;
  const grid = { gridTemplateColumns: `minmax(7.5rem, 1.3fr) repeat(${cols}, minmax(0, 1fr))` };

  const Header = () => (
    <div className="grid items-end gap-x-2 border-b border-line pb-1.5" style={grid}>
      <span />
      {players.map((p) => (
        <span key={p.id} className="truncate text-center text-sm font-bold" style={{ color: `hsl(${p.color})` }}>
          {p.name}
        </span>
      ))}
    </div>
  );

  const Line = ({ label, cells }: { label: string; cells: { id: string; text: string; best: boolean }[] }) => (
    <div className="grid items-center gap-x-2 py-1" style={grid}>
      <span className="text-xs text-muted">{label}</span>
      {cells.map((c) => (
        <span key={c.id} className={cn("text-center font-mono text-sm", c.best ? "font-bold text-ok" : "text-fg")}>
          {c.text}
        </span>
      ))}
    </div>
  );

  return (
    <div className="space-y-3">
      <Header />
      {SECTIONS.map((sec) => (
        <div key={sec.title}>
          <div className="mb-0.5 rounded-md bg-surface px-2 py-1 text-center text-[11px] font-semibold uppercase tracking-wider text-muted">
            {sec.title}
          </div>
          <div className="divide-y divide-line/40">
            {sec.rows.map((r) => {
              const best = bestIds(players, stats, r.value, r.better);
              return (
                <Line
                  key={r.label}
                  label={r.label}
                  cells={players.map((p) => ({
                    id: p.id,
                    text: r.show ? r.show(stats[p.id]) : fmtNum(r.value(stats[p.id]) ?? 0),
                    best: best.has(p.id),
                  }))}
                />
              );
            })}
          </div>
        </div>
      ))}

      <div>
        <div className="mb-1 flex items-center justify-between gap-2 rounded-md bg-surface px-2 py-1">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">Wyniki kolejek</span>
          <div className="flex rounded-full border border-line bg-surface2 p-0.5 text-[11px] font-semibold">
            {(
              [
                ["pct", "%"],
                ["count", "Ile razy"],
              ] as const
            ).map(([v, l]) => (
              <button
                key={v}
                type="button"
                onClick={() => setBandMode(v)}
                aria-pressed={bandMode === v}
                className={cn("rounded-full px-2.5 py-0.5", bandMode === v ? "bg-primary text-white" : "text-muted")}
              >
                {l}
              </button>
            ))}
          </div>
        </div>
        <div className="divide-y divide-line/40">
          {SCORE_BANDS.map((b, i) => {
            const val = (s: PlayerStats) => (bandMode === "pct" ? (s.visits ? (s.bands[i] / s.visits) * 100 : null) : s.bands[i]);
            // „0” i niskie przedziały — lepiej mniej; od 60 w górę — lepiej więcej.
            const better: Better = b.from >= 60 ? "high" : b.to <= 39 ? "low" : null;
            const best = bestIds(players, stats, val, better);
            return (
              <Line
                key={b.label}
                label={b.label === "0" ? "Bez punktów (0)" : b.label}
                cells={players.map((p) => {
                  const v = val(stats[p.id]);
                  return { id: p.id, text: v === null ? "—" : bandMode === "pct" ? fmtNum(v, 1) : String(v), best: best.has(p.id) };
                })}
              />
            );
          })}
        </div>
        <p className="mt-1 text-[10px] text-muted">
          „20+” to 20–39, „40+” to 40–59 itd. Bust liczy się jako kolejka bez punktów.
        </p>
      </div>
    </div>
  );
}

/** Statystyki meczu z zakładkami: cały mecz i każdy leg osobno. */
export function MatchStats({ game, view = replay(game) }: { game: Game; view?: GameView }) {
  const legs = view.legs.map((l, i) => ({ i, l })).filter(({ l }) => l.turns.length > 0);
  const [tab, setTab] = useState<number | "all">("all");
  const legIndex = tab === "all" ? undefined : tab;
  const stats = gameStats(game, view, legIndex);
  const duration = Math.max(...game.players.map((p) => stats[p.id].durationMs), 0);
  const winnerOfLeg = legIndex !== undefined ? view.legs[legIndex]?.winnerId : view.winnerId;
  const winner = game.players.find((p) => p.id === winnerOfLeg);

  return (
    <div className="space-y-3">
      {legs.length > 1 && (
        <div className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
          {[{ key: "all" as const, label: "Mecz" }, ...legs.map(({ i }) => ({ key: i, label: `Leg ${i + 1}` }))].map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={cn(
                "shrink-0 rounded-full border px-3 py-1 text-xs font-semibold",
                tab === t.key ? "border-primary bg-primary text-white" : "border-line bg-surface2 text-muted",
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}
      <div className="flex items-center justify-between text-xs text-muted">
        <span>
          {winner ? (
            <>
              {legIndex !== undefined ? "Leg wygrał" : "Mecz wygrał"}: <b style={{ color: `hsl(${winner.color})` }}>{winner.name}</b>
            </>
          ) : (
            "Bez zwycięzcy"
          )}
        </span>
        <span>
          Czas gry: <b className="font-mono text-fg">{fmtDuration(duration)}</b>
        </span>
      </div>
      <CompareTable players={game.players} stats={stats} />
    </div>
  );
}

/** Rozkład wyników kolejek jako słupki (kariera jednego gracza). */
export function BandBars({ s }: { s: PlayerStats }) {
  const max = Math.max(1, ...s.bands);
  return (
    <div>
      <SectionLabel>Wyniki kolejek</SectionLabel>
      <div className="space-y-1">
        {SCORE_BANDS.map((b, i) => (
          <div key={b.label} className="flex items-center gap-2 text-xs">
            <span className="w-12 shrink-0 text-right font-mono text-muted">{b.label}</span>
            <div className="h-3 flex-1 overflow-hidden rounded bg-surface">
              <div className={cn("h-full rounded", b.from >= 100 ? "bg-accent" : "bg-primary/70")} style={{ width: `${(s.bands[i] / max) * 100}%` }} />
            </div>
            <span className="w-16 shrink-0 font-mono text-muted">
              {s.bands[i]} · {s.visits ? fmtNum((s.bands[i] / s.visits) * 100, 0) : 0}%
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
