"""Per-player PER-GAME ratings keyed by GAME_ID -> cache/player_game_ratings.csv.

For each stint, the leave-one-out residual credits player p with what his lineups
did beyond what the other nine players + home court predict:
    home p:  g = impact_p + (Y - E[Y]);  away p: g = impact_p - (Y - E[Y])
    E[Y] = HCA + sum(home impacts) - sum(away impacts)      (additive convention)
Per game: possession-weighted mean over the player's stints; then each
player-season is anchored (additive shift) so his poss-weighted season mean
equals his season impact_total -- game ratings orbit the season rating.

Output columns: season, GAME_ID, PLAYER_ID, poss, g  (g = per-100 impact that game), plus the
breakdown shown on the site: act / exp = his lineups' net per 100 vs the net the ten players +
home court predicted, k = possession shrink weight, base = the rating the game orbits
(pre-game filter rating live; season rating + anchor shift otherwise).
    g = base + k * (act - exp)          (before the +-45 clip)
"""
from __future__ import annotations
from pathlib import Path


import numpy as np
import pandas as pd

from . import player_impacts as pi

HERE = Path(__file__).resolve().parent
RAPM = HERE.parent
CACHE = RAPM / "cache"
OUT = CACHE / "player_game_ratings.csv"
MIN_POSS_GAME = 10
EXCLUDE_GARBAGE = True        # Reece's call 2026-11-16, kept despite the G1 result below


def build(seasons=tuple(range(2018, 2028))):
    bk = pd.read_csv(RAPM / "booker_bookerformer_ratings.csv")
    frames = []
    for s in seasons:
        sp = CACHE / f"stints_{s}.csv"
        if not sp.exists():
            continue
        st = pd.read_csv(sp)
        # playoff stints live in a separate file for 2018-2025 (the historical
        # feed was regular-season only; build_playoff_stints.py backfills them)
        pop = CACHE / f"stints_po_{s}.csv"
        if pop.exists():
            po = pd.read_csv(pop)
            po = po[~po.GAME_ID.isin(set(st.GAME_ID))]
            st = pd.concat([st, po], ignore_index=True)
        imp = dict(zip(bk[bk.season == s].PLAYER_ID, bk[bk.season == s].impact_total))
        # LIVE season (no season rating yet): anchor each player-game to the in-season filter's
        # PRE-GAME rating (o+d, forecast.sequential) instead of a season rating; no season-mean
        # anchoring. Unrated players (not in the filter state that game) fall back to the
        # projected-roster REPLACEMENT level (minutes_share repl, ~-0.8), not 0.0 -- 0 is
        # league-average, which credited an unknown call-up as a starter-level player.
        live = not imp and (CACHE / f"seq_players_{s}.parquet").exists()
        gimp = {}
        repl_live = 0.0
        if live:
            sp_ = pd.read_parquet(CACHE / f"seq_players_{s}.parquet")
            gimp = {(int(g), int(p)): float(o + d_) for g, p, o, d_ in zip(sp_.GAME_ID, sp_.PLAYER_ID, sp_.o, sp_.d)}
            try:
                from . import minutes_share as ms
                repl_live = float(ms.load(s).repl.iloc[0])
            except Exception:
                repl_live = pi.PRIOR_BASE
        rows = {}
        # Garbage time (LI < 0.15 at the stint's start) is excluded from game ratings as a display choice.
        # Tested 2026-11-13 (docs/preregistrations/2026-11-13-garbage-time.md, G1): it made game devs predict
        # the next game worse (+76.7 [+36.2, +131.0]); kept by Reece's decision, recorded there.
        from . import leverage as lev
        st = st.reset_index(drop=True)
        garb = (lev.stints_li(st) < lev.GARBAGE_LI) if (EXCLUDE_GARBAGE and "HOME_PTS" in st.columns) else np.zeros(len(st), bool)
        for r, gb in zip(st.itertuples(), garb):
            if gb:
                continue
            try:
                hl = [int(x) for x in str(r.HOME_LINEUP).split(",")]
                al = [int(x) for x in str(r.AWAY_LINEUP).split(",")]
            except ValueError:
                continue
            if len(hl) != 5 or len(al) != 5 or not (r.POSS == r.POSS) or r.POSS <= 0:
                continue
            gid_ = int(r.GAME_ID)
            ri = (lambda q: gimp.get((gid_, q), repl_live)) if live else (lambda q: imp.get(q, 0.0))
            ey = pi.HOME_COURT_ADV + sum(ri(p) for p in hl) - sum(ri(p) for p in al)
            resid = float(r.Y) - ey
            for p in hl:
                k = (gid_, p)
                w, g, a, e = rows.get(k, (0.0, 0.0, 0.0, 0.0))
                rows[k] = (w + r.POSS, g + r.POSS * (ri(p) + resid), a + r.POSS * float(r.Y), e + r.POSS * ey)
            for p in al:
                k = (gid_, p)
                w, g, a, e = rows.get(k, (0.0, 0.0, 0.0, 0.0))
                rows[k] = (w + r.POSS, g + r.POSS * (ri(p) - resid), a - r.POSS * float(r.Y), e - r.POSS * ey)
        d = pd.DataFrame([{"season": s, "GAME_ID": gid, "PLAYER_ID": p,
                           "poss": w, "g": v / w, "act": a / w, "exp": e / w}
                          for (gid, p), (w, v, a, e) in rows.items() if w >= MIN_POSS_GAME])
        if d.empty:
            print(f"  {s}: no usable stints, skipped")
            continue
        # single-game LOO residuals are wildly noisy (raw p10/p90 ~ +-38): shrink
        # each game toward the player's season rating by possessions, same logic
        # as the trajectory form dots. k = poss/(poss+P0), P0=150 -> a 70-poss
        # starter game keeps ~32% of its raw deviation.
        P0 = 150.0
        base = (pd.Series([gimp.get((int(g), int(p)), repl_live) for g, p in zip(d.GAME_ID, d.PLAYER_ID)], index=d.index)
                if live else d.PLAYER_ID.map(imp).fillna(0.0))
        k = d.poss / (d.poss + P0)
        d["g"] = base + k * (d.g - base)
        d["base"], d["k"] = base, k
        # anchor: player-season poss-weighted mean of REGULAR-SEASON games ==
        # season impact_total. Playoff games take the same shift but are NOT
        # part of the anchor -- their deviation from the season rating is the
        # playoff-rise/fall signal we want to measure, not calibrate away.
        rnd = lambda d: d.assign(act=d.act.round(1), exp=d.exp.round(1), base=d.base.round(2), k=d.k.round(3))
        if live:                                   # no season rating to anchor to yet
            d["g"] = d.g.clip(-45, 45).round(1)
            d = rnd(d)
            frames.append(d)
            print(f"  {s}: {len(d)} player-games, {d.GAME_ID.nunique()} games (live: pre-game filter anchor)")
            continue
        d["_reg"] = ~d.GAME_ID.astype(str).str.startswith("4")
        d["_wg"] = d.g * d.poss
        reg = d[d._reg]
        agg = reg.groupby("PLAYER_ID").agg(wg=("_wg", "sum"), w=("poss", "sum"))
        shift = {pid: imp[pid] - r.wg / r.w for pid, r in agg.iterrows()
                 if pid in imp and r.w > 0}
        d["g"] = d.g + d.PLAYER_ID.map(shift).fillna(0.0)
        d["base"] = d.base + d.PLAYER_ID.map(shift).fillna(0.0)
        d = d.drop(columns=["_wg", "_reg"])
        d["g"] = d.g.clip(-45, 45).round(1)
        d = rnd(d)
        frames.append(d)
        print(f"  {s}: {len(d)} player-games, {d.GAME_ID.nunique()} games")
    out = pd.concat(frames, ignore_index=True)
    out.to_csv(OUT, index=False)
    print(f"wrote {OUT} ({len(out)} rows)")
    return out


if __name__ == "__main__":
    build()
