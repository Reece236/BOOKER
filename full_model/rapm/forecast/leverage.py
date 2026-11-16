"""Leverage index (LI) per stint and the leverage x player-type tests.

LI = d WinProb / d margin at the stint's start, normalized so the possession-weighted
league average is 1.0. Win prob: P(home) = Phi((m + mu*tau) / (sigma*sqrt(tau))), m =
running margin (real per-side points), tau = fraction of regulation remaining (OT uses
its own clock), mu = pre-game expected home margin (sequential filter + HCA), sigma =
full-game margin SD. Garbage time -> LI ~ 0 by construction; a tie game with two
minutes left -> LI ~ 5-8.

Output cache/stint_leverage.parquet: season, GAME_ID, stint index, LI, margin, tau.
Run: python -m forecast.leverage
"""
from __future__ import annotations

import numpy as np
import pandas as pd
from scipy.stats import norm

from . import player_impacts as pi

CACHE = pi.CACHE
# Fitted by MLE on 2019-22 stint-start states vs final results (calibration-checked
# on 2023-26): a constant-variance Brownian margin with the full-game SD is
# overconfident late (fouling, threes, end-game variance) -> sigma x1.69; the pre-game
# net-rating edge is re-weighted to keep tip-off win probabilities calibrated.
SIGMA = pi.GAME_MARGIN_SD * 1.694
PREGAME_W = 1.732
HCA_WP = 3.998
TAU_MIN = 15.0 / 2880.0     # floor: last-15-second possessions don't explode
LI_CAP = 12.0


def season_leverage(s):
    st = pd.read_csv(CACHE / f"stints_{s}.csv")
    st = st[st.GAME_ID.astype(str).str.startswith("2")].copy()        # regular season
    st["row"] = np.arange(len(st))
    if "START_SEC" not in st.columns:
        # v3-built seasons (2026) don't store clocks; stints are contiguous within a
        # period in file order, so the start clock = period length - elapsed duration
        plen = np.where(st.PERIOD <= 4, 720.0, 300.0)
        elapsed = st.groupby(["GAME_ID", "PERIOD"]).DURATION_SECONDS.cumsum() - st.DURATION_SECONDS
        st["START_SEC"] = np.maximum(plen - elapsed, 1.0)
    st = st.sort_values(["GAME_ID", "PERIOD", "START_SEC"], ascending=[True, True, False])
    pm = (st.HOME_PTS - st.AWAY_PTS).astype(float)
    st["margin"] = pm.groupby(st.GAME_ID).cumsum() - pm               # margin BEFORE the stint
    reg = st.PERIOD <= 4
    rem = np.where(reg, (4 - st.PERIOD) * 720.0 + st.START_SEC, st.START_SEC)
    st["tau"] = np.maximum(rem / 2880.0, TAU_MIN)
    mu = pd.Series(HCA_WP, index=st.index)
    sp = CACHE / f"seq_games_{s}.csv"
    if sp.exists():                    # pre-game strength: leak-free sequential margin
        g = pd.read_csv(sp)
        exp = dict(zip(g.GAME_ID, PREGAME_W * (g.net_home_strict - g.net_away_strict) + HCA_WP))
        mu = st.GAME_ID.map(exp).fillna(HCA_WP)
    sd = SIGMA * np.sqrt(st.tau)
    z = (st.margin + mu * st.tau) / sd
    st["wp"] = norm.cdf(z)
    st["li_raw"] = norm.pdf(z) / sd
    return st


def build(seasons=range(2018, 2027)):
    frames = [season_leverage(s).assign(season=s) for s in seasons]
    d = pd.concat(frames, ignore_index=True)
    scale = np.average(d.li_raw, weights=d.POSS)
    d["LI"] = (d.li_raw / scale).clip(upper=LI_CAP)
    out = d[["season", "GAME_ID", "row", "PERIOD", "START_SEC", "margin", "tau", "wp", "LI"]]
    out.to_parquet(CACHE / "stint_leverage.parquet")
    print(f"wrote stint_leverage.parquet ({len(out)} stints); "
          f"LI pct of poss >2: {np.average(d.LI > 2, weights=d.POSS):.3f}, <0.25: {np.average(d.LI < .25, weights=d.POSS):.3f}")
    return out


if __name__ == "__main__":
    build()


# ---------------------------------------------------------------------------
# Leverage-scaled stint weights (2026-10-22b gate; see HANDOFF 0.9)
# ---------------------------------------------------------------------------
# li_raw -> LI normalizer of the shipped parquet (poss-weighted LI = 1 over 2018-26;
# recomputed scale 0.01893-0.01895 on 2019/2025/2026). Seasons missing from the parquet
# (2015-17, the live season) are computed on the fly with the same builder and scale.
LI_SCALE = 0.01894
_LI = {}


def stint_li(s, gids=None):
    """LI per REGULAR-SEASON stint of season s, aligned to BookerData.STINTS[s] (file
    order). Uses cache/stint_leverage.parquet when its rows match (`gids` checked if
    given); otherwise recomputes the season with season_leverage()."""
    if s in _LI:
        return _LI[s]
    li = None
    p = CACHE / "stint_leverage.parquet"
    if p.exists():
        L = pd.read_parquet(p)
        l = L[L.season == s].sort_values("row")
        if len(l) and (gids is None or (len(l) == len(gids)
                                        and (l.GAME_ID.to_numpy() == np.asarray(gids)).all())):
            li = l.LI.to_numpy(float)
    if li is None and (CACHE / f"stints_{s}.csv").exists():
        st = season_leverage(s).sort_values("row")
        if gids is not None and (len(st) != len(gids) or (st.GAME_ID.to_numpy() != np.asarray(gids)).any()):
            raise ValueError(f"stint leverage misaligned for {s}")
        li = np.minimum(st.li_raw.to_numpy(float) / LI_SCALE, LI_CAP)
    _LI[s] = li
    return li


def stint_weight(s, kappa, poss, gids=None):
    """Per-stint likelihood multiplier c = clip(1 + kappa*(LI - 1), .5, 1.3), renormalised
    to a possession-weighted mean of 1 within the season (total precision unchanged)."""
    poss = np.asarray(poss, float)
    if not kappa:
        return np.ones(len(poss))
    li = stint_li(s, gids)
    if li is None or len(li) != len(poss):
        raise ValueError(f"stint leverage unavailable/misaligned for {s}")
    c = np.clip(1.0 + kappa * (li - 1.0), 0.5, 1.3)
    return c / np.average(c, weights=np.clip(poss, 1e-6, None))


# ---------------------------------------------------------------------------
# Garbage time for per-game DISPLAY numbers (game ratings, shot-quality game scores).
# Same cut as forecast.replacement_level: LI < 0.15. Descriptive choice; see
# docs/preregistrations/2026-11-13-garbage-time.md for the follow-up test.
# ---------------------------------------------------------------------------
GARBAGE_LI = 0.15


def li_state(margin, rem_sec, mu=HCA_WP):
    """LI from the home margin and seconds of regulation left (OT: seconds left in OT)."""
    tau = np.maximum(np.asarray(rem_sec, float) / 2880.0, TAU_MIN)
    sd = SIGMA * np.sqrt(tau)
    z = (np.asarray(margin, float) + mu * tau) / sd
    return np.minimum(norm.pdf(z) / sd / LI_SCALE, LI_CAP)


def stints_li(st):
    """LI at the start of each stint for any stints frame in game order (regular season or
    playoffs): START_SEC if present, else rebuilt from durations. Returns an array aligned to st."""
    st = st.reset_index(drop=True)
    if "START_SEC" in st.columns and st.START_SEC.notna().all():
        start = st.START_SEC.astype(float)
    else:
        plen = np.where(st.PERIOD <= 4, 720.0, 300.0)
        el = st.groupby(["GAME_ID", "PERIOD"]).DURATION_SECONDS.cumsum() - st.DURATION_SECONDS
        start = pd.Series(np.maximum(plen - el, 1.0))
    pm = (st.HOME_PTS - st.AWAY_PTS).astype(float).fillna(0.0)
    margin = pm.groupby(st.GAME_ID).cumsum() - pm
    rem = np.where(st.PERIOD <= 4, (4 - st.PERIOD) * 720.0 + start, start)
    return li_state(margin.values, rem)
