"""
Team styles atlas (the TEAM half of the skills-and-styles atlas). Description only.

For ~17 team styles (pace, shot profile, rebounding, turnovers, passing, shot
concentration, and the defensive mirrors) over the 2018-2026 regular seasons, answer the
same six questions:
  1. how many games until it shows (odd/even split-half, first 15 games vs the rest)
  2. year-to-year persistence, with the same coach and with a new one
  3. whether a coach carries his style to a new team; new coach vs roster turnover
  4. relation to winning (correlations and a joint ridge regression)
  5. whether last season's style predicts beating the preseason forecast
  6. whether a style matchup predicts game margin beyond the model's prediction

Priors T1-T6 were committed first: docs/research/2026-12-20-skills-and-styles-priors.md

Run (from full_model/rapm):
    .venv_rapm/bin/python styles_atlas.py

Reads cache/ (games, stints, box_games, seq_players, shotdetail, coaches, team_miss_rows,
game_predictions_all).  Never reads odds_*, darko_*, lebron_* or market_p_home.
Writes:
    cache/styles_team_games.parquet, cache/styles_player_games.parquet (intermediate)
    dashboard/data/research_styles.js   window.BOOKER_RESEARCH_STYLES = {...};
    docs/research/styles_atlas.json     same object as plain JSON

Intervals: 90%, bootstrap resampling franchises as clusters (2,000 reps, fixed seed);
the matchup test resamples home team-seasons.  No p-values.
"""
from __future__ import annotations

import json
import math
import sys
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
CACHE = HERE / "cache"
OUT_JS = HERE / "dashboard" / "data" / "research_styles.js"
OUT_JSON = HERE / "docs" / "research" / "styles_atlas.json"
sys.path.insert(0, str(HERE))
from forecast.shot_quality import SELF_CREATE, _bucket  # noqa: E402

SEASONS = list(range(2018, 2027))
SHORT = [2020, 2021]
SEED = 20261220
REPS = 2000
BOX = ["pts", "fga", "fg3a", "fg3m", "fta", "ftm", "ast", "oreb", "dreb", "stl", "blk", "tov", "pf"]
SHOT = ["shots", "rim", "mid", "selfc"]

STYLES = [
    dict(key="pace", label="Pace", side="tempo", unit="possessions per 48 minutes", fmt="num1",
         plain="How many possessions a team's games have per 48 minutes.",
         higher_means="faster games"),
    dict(key="fg3a_rate", label="3-point rate", side="offense", unit="share of shots", fmt="pct",
         plain="The share of a team's shots that are 3-pointers.",
         higher_means="more of the offense comes from behind the line"),
    dict(key="rim_rate", label="Rim rate", side="offense", unit="share of shots", fmt="pct",
         plain="The share of a team's shots taken right at the basket (the restricted area).",
         higher_means="more shots at the basket"),
    dict(key="mid_rate", label="Mid-range rate", side="offense", unit="share of shots", fmt="pct",
         plain="The share of a team's shots that are 2-pointers from outside the paint.",
         higher_means="more long 2-pointers"),
    dict(key="ft_rate", label="Free-throw rate", side="offense", unit="free throws per shot", fmt="num3",
         plain="Free-throw attempts per field-goal attempt: how often a team gets to the line.",
         higher_means="more trips to the line"),
    dict(key="oreb_rate", label="Offensive rebounding", side="offense", unit="share of own misses", fmt="pct",
         plain="The share of its own missed shots a team rebounds.",
         higher_means="more second chances"),
    dict(key="tov_rate", label="Turnovers", side="offense", unit="per 100 possessions", fmt="num1",
         plain="Turnovers committed per 100 possessions.",
         higher_means="more giveaways"),
    dict(key="ast_rate", label="Assist rate", side="offense", unit="share of made shots", fmt="pct",
         plain="The share of a team's made shots that came off a pass (an assist).",
         higher_means="more passing, less one-on-one scoring"),
    dict(key="self_create", label="Self-created shots", side="offense", unit="share of shots", fmt="pct",
         plain="The share of shots that are pull-ups, step-backs or fadeaways: shots a player makes for himself.",
         higher_means="more off-the-dribble shot making"),
    dict(key="top1_share", label="Top scorer's shot share", side="offense", unit="share of shots", fmt="pct",
         plain="The share of the team's shots taken by its most frequent shooter.",
         higher_means="an offense built around one player"),
    dict(key="top3_share", label="Top three's shot share", side="offense", unit="share of shots", fmt="pct",
         plain="The share of the team's shots taken by its three most frequent shooters.",
         higher_means="shots concentrated in a few players"),
    dict(key="opp_fg3a_rate", label="Opponent 3-point rate", side="defense", unit="share of opponent shots", fmt="pct",
         plain="The share of opponents' shots that are 3-pointers.",
         higher_means="the defense gives up more threes (attempts)"),
    dict(key="opp_rim_rate", label="Opponent rim rate", side="defense", unit="share of opponent shots", fmt="pct",
         plain="The share of opponents' shots taken right at the basket.",
         higher_means="the defense lets more shots get to the basket"),
    dict(key="opp_tov_rate", label="Forcing turnovers", side="defense", unit="per 100 possessions", fmt="num1",
         plain="Opponent turnovers per 100 possessions.",
         higher_means="the defense takes the ball away more"),
    dict(key="dreb_rate", label="Defensive rebounding", side="defense", unit="share of opponent misses", fmt="pct",
         plain="The share of opponents' missed shots a team rebounds.",
         higher_means="fewer second chances allowed"),
    dict(key="opp_ft_rate", label="Opponent free-throw rate", side="defense", unit="free throws per shot", fmt="num3",
         plain="Opponent free-throw attempts per field-goal attempt: how much a team fouls.",
         higher_means="more fouling"),
    dict(key="opp_fg3_pct", label="Opponent 3-point %", side="defense", unit="share made", fmt="pct",
         plain="The share of opponents' 3-pointers that go in. Included as the control: it is expected to be mostly luck.",
         higher_means="opponents made more of their threes"),
]
KEYS = [s["key"] for s in STYLES]
LABEL = {s["key"]: s["label"] for s in STYLES}
TREND_KEYS = ["pace", "fg3a_rate", "rim_rate", "mid_rate", "ft_rate", "oreb_rate", "tov_rate", "self_create"]
MAP_KEYS = [k for k in KEYS if k != "opp_fg3_pct"]  # the noise control stays off the map


# ----------------------------------------------------------------------------- build
def build_tables():
    """Team-game and player-game tables from the raw cache files."""
    box_all = pd.read_parquet(CACHE / "box_games.parquet")
    tgs, pgs, notes = [], [], {}
    n_games = n_both = n_team = n_team_ok = 0
    for s in SEASONS:
        g = pd.read_csv(CACHE / f"games_{s}.csv")
        g = g[g.SEASON_TYPE == "Regular Season"].copy()
        st = pd.read_csv(CACHE / f"stints_{s}.csv",
                         usecols=["GAME_ID", "PERIOD", "HOME_LINEUP", "AWAY_LINEUP", "DURATION_SECONDS"])
        st = st[st.GAME_ID.isin(g.GAME_ID)]
        # game length: 48 minutes plus 5 per overtime period seen in the stints
        g["minutes"] = 48 + 5 * (g.GAME_ID.map(st.groupby("GAME_ID").PERIOD.max()).fillna(4).clip(lower=4) - 4)

        # ---- which team each player was on in each game: shot chart, then seq_players, then stints
        sh = pd.read_csv(CACHE / f"shotdetail_{s}.csv",
                         usecols=["GAME_ID", "TEAM_ID", "PLAYER_ID", "SHOT_ZONE_BASIC", "ACTION_TYPE"])
        sh = sh[sh.GAME_ID.isin(g.GAME_ID)]
        tm = pd.read_csv(CACHE / f"teams_{s}.csv")
        sh["team"] = sh.TEAM_ID.map(dict(zip(tm.TEAM_ID.astype("int64"), tm.ABBR)))
        a = sh[["GAME_ID", "PLAYER_ID", "team"]].drop_duplicates(["GAME_ID", "PLAYER_ID"]).rename(columns={"team": "t_shot"})
        sp = pd.read_parquet(CACHE / f"seq_players_{s}.parquet", columns=["GAME_ID", "PLAYER_ID", "team"])
        sp = sp.drop_duplicates(["GAME_ID", "PLAYER_ID"]).rename(columns={"team": "t_seq"})
        parts = []
        for side in ["HOME", "AWAY"]:
            x = st[["GAME_ID", side + "_LINEUP", "DURATION_SECONDS"]].groupby(["GAME_ID", side + "_LINEUP"], as_index=False).sum()
            x = x.assign(PLAYER_ID=x[side + "_LINEUP"].str.split(", ")).explode("PLAYER_ID")
            x["PLAYER_ID"] = x.PLAYER_ID.astype("int64")
            x = x.groupby(["GAME_ID", "PLAYER_ID"], as_index=False).DURATION_SECONDS.sum()
            x["side"] = side
            parts.append(x)
        sd = pd.concat(parts).sort_values("DURATION_SECONDS", ascending=False).drop_duplicates(["GAME_ID", "PLAYER_ID"])
        b = box_all[box_all.season == s]
        b = b[b.GAME_ID.isin(g.GAME_ID)].merge(g[["GAME_ID", "DATE", "HOME", "AWAY"]], on="GAME_ID")
        b = b.merge(a, on=["GAME_ID", "PLAYER_ID"], how="left").merge(sp, on=["GAME_ID", "PLAYER_ID"], how="left")
        b = b.merge(sd[["GAME_ID", "PLAYER_ID", "side"]], on=["GAME_ID", "PLAYER_ID"], how="left")
        b["t_st"] = np.where(b.side == "HOME", b.HOME, np.where(b.side == "AWAY", b.AWAY, None))
        b["team"] = None
        for c in ["t_shot", "t_seq", "t_st"]:
            ok = b.team.isna() & b[c].notna() & ((b[c] == b.HOME) | (b[c] == b.AWAY))
            b.loc[ok, "team"] = b.loc[ok, c]
        notes[s] = int(b.team.isna().sum())
        b = b[b.team.notna()]
        pgs.append(b[["season", "GAME_ID", "PLAYER_ID", "team", "fga"]])

        # ---- team-game sums
        tb = b.groupby(["GAME_ID", "team"], as_index=False)[BOX].sum()
        sh["rim"] = (sh.SHOT_ZONE_BASIC == "Restricted Area").astype(int)
        sh["mid"] = (sh.SHOT_ZONE_BASIC == "Mid-Range").astype(int)
        bmap = {a_: int(_bucket(a_) in SELF_CREATE) for a_ in sh.ACTION_TYPE.unique()}
        sh["selfc"] = sh.ACTION_TYPE.map(bmap)
        sh["shots"] = 1
        ts = sh.groupby(["GAME_ID", "team"], as_index=False)[SHOT].sum()
        rows = []
        for me, op in [("HOME", "AWAY"), ("AWAY", "HOME")]:
            r = g[["GAME_ID", "DATE", "minutes"]].copy()
            r["season"] = s
            r["team"], r["opp"] = g[me].values, g[op].values
            r["home"] = int(me == "HOME")
            r["pts_act"], r["opp_pts_act"] = g[me + "_PTS"].values, g[op + "_PTS"].values
            rows.append(r)
        t = pd.concat(rows).merge(tb, on=["GAME_ID", "team"], how="left").merge(ts, on=["GAME_ID", "team"], how="left")
        o = t[["GAME_ID", "team"] + BOX + SHOT].rename(columns={c: "o_" + c for c in BOX + SHOT}).rename(columns={"team": "opp"})
        t = t.merge(o, on=["GAME_ID", "opp"], how="left")
        n_games += len(g)
        hm = t[t.home == 1]
        n_both += int(((hm.pts == hm.pts_act) & (hm.o_pts == hm.opp_pts_act)).sum())
        n_team += len(t)
        n_team_ok += int((t.pts == t.pts_act).sum())
        tgs.append(t)
    tg = pd.concat(tgs, ignore_index=True)
    pg = pd.concat(pgs, ignore_index=True)
    tg["fgm"] = (tg.pts - tg.ftm - tg.fg3m) / 2
    tg["o_fgm"] = (tg.o_pts - tg.o_ftm - tg.o_fg3m) / 2
    # possessions: the Basketball-Reference box-score estimate, averaged over the two teams in the game
    p_me = tg.fga + 0.4 * tg.fta - 1.07 * (tg.oreb / (tg.oreb + tg.o_dreb)) * (tg.fga - tg.fgm) + tg.tov
    p_op = tg.o_fga + 0.4 * tg.o_fta - 1.07 * (tg.o_oreb / (tg.o_oreb + tg.dreb)) * (tg.o_fga - tg.o_fgm) + tg.o_tov
    tg["poss"] = (p_me + p_op) / 2
    missing = int(tg.poss.isna().sum())
    tg = tg[tg.poss.notna()].sort_values(["season", "team", "DATE", "GAME_ID"]).reset_index(drop=True)
    tg["gnum"] = tg.groupby(["season", "team"]).cumcount() + 1
    by_season = {str(int(k)): round(float(v), 4) for k, v in
                 tg.assign(ok=tg.pts == tg.pts_act).groupby("season").ok.mean().items()}
    info = dict(match_by_season=by_season, games=n_games, team_games=n_team, team_game_match=n_team_ok / n_team, game_both_match=n_both / n_games,
                box_rows_without_team=notes, team_games_dropped=missing)
    tg.to_parquet(CACHE / "styles_team_games.parquet", index=False)
    pg.to_parquet(CACHE / "styles_player_games.parquet", index=False)
    return tg, pg, info


def styles_from(tg, pg, by):
    """Aggregate team-games (and player-games, for shot concentration) to styles per group."""
    cols = BOX + SHOT + ["o_" + c for c in BOX + SHOT] + ["fgm", "o_fgm", "poss", "minutes", "pts_act", "opp_pts_act"]
    a = tg.groupby(by)[cols].sum()
    a["games"] = tg.groupby(by).size()
    d = pd.DataFrame(index=a.index)
    d["games"] = a.games
    d["pace"] = 48 * a.poss / a.minutes
    d["fg3a_rate"] = a.fg3a / a.fga
    d["rim_rate"] = a.rim / a.shots
    d["mid_rate"] = a.mid / a.shots
    d["ft_rate"] = a.fta / a.fga
    d["oreb_rate"] = a.oreb / (a.oreb + a.o_dreb)
    d["tov_rate"] = 100 * a.tov / a.poss
    d["ast_rate"] = a.ast / a.fgm
    d["self_create"] = a.selfc / a.shots
    d["opp_fg3a_rate"] = a.o_fg3a / a.o_fga
    d["opp_rim_rate"] = a.o_rim / a.o_shots
    d["opp_tov_rate"] = 100 * a.o_tov / a.poss
    d["dreb_rate"] = a.dreb / (a.dreb + a.o_oreb)
    d["opp_ft_rate"] = a.o_fta / a.o_fga
    d["opp_fg3_pct"] = a.o_fg3m / a.o_fg3a
    d["off"] = 100 * a.pts_act / a.poss
    d["def"] = 100 * a.opp_pts_act / a.poss
    d["net"] = d.off - d["def"]
    d["efg"] = (a.fgm + 0.5 * a.fg3m) / a.fga
    d["opp_efg"] = (a.o_fgm + 0.5 * a.o_fg3m) / a.o_fga
    # shot concentration: top player's and top three players' share of team shots in these games
    extra = [c for c in by if c not in ("season", "team")]
    p = pg.merge(tg[["GAME_ID", "team"] + extra], on=["GAME_ID", "team"]) if extra else pg
    pf = p.groupby(by + ["PLAYER_ID"]).fga.sum().reset_index()
    pf["rk"] = pf.groupby(by).fga.rank(method="first", ascending=False)
    tot = pf.groupby(by).fga.sum()
    d["top1_share"] = pf[pf.rk <= 1].groupby(by).fga.sum() / tot
    d["top3_share"] = pf[pf.rk <= 3].groupby(by).fga.sum() / tot
    return d.reset_index()


def zscore(df, cols, center_only=False):
    """Centre (and scale) within season so league trends do not count as signal."""
    out = df.copy()
    for c in cols:
        g = out.groupby("season")[c]
        out[c] = (out[c] - g.transform("mean")) / (1.0 if center_only else g.transform("std"))
    return out


# ----------------------------------------------------------------------------- stats
def corr(x, y):
    x, y = x - x.mean(), y - y.mean()
    den = math.sqrt((x * x).sum() * (y * y).sum())
    return float((x * y).sum() / den) if den > 0 else float("nan")


def ols(y, X):
    """Coefficients of y on [1, X]."""
    A = np.column_stack([np.ones(len(y)), X])
    return np.linalg.lstsq(A, y, rcond=None)[0]


def resid(y, X):
    A = np.column_stack([np.ones(len(y)), X])
    return y - A @ np.linalg.lstsq(A, y, rcond=None)[0]


def std(x):
    s = x.std()
    return (x - x.mean()) / s if s > 0 else x * 0.0


def boot(clusters, fn, reps=REPS, seed=SEED):
    """Cluster bootstrap. fn(idx) -> 1-D array of statistics. Returns (point, lo, hi) arrays."""
    clusters = np.asarray(clusters)
    codes, inv = np.unique(clusters, return_inverse=True)
    rows = [np.where(inv == i)[0] for i in range(len(codes))]
    point = np.asarray(fn(np.arange(len(clusters))), dtype=float)
    rng = np.random.default_rng(seed)
    out = np.full((reps, len(point)), np.nan)
    for r in range(reps):
        idx = np.concatenate([rows[i] for i in rng.integers(0, len(codes), len(codes))])
        try:
            out[r] = fn(idx)
        except Exception:
            pass
    with np.errstate(all="ignore"):
        lo, hi = np.nanpercentile(out, 5, axis=0), np.nanpercentile(out, 95, axis=0)
    return point, lo, hi, out


def R(x, nd=3):
    if x is None:
        return None
    x = float(x)
    if not math.isfinite(x):
        return None
    return round(x, nd)


def tri(p, lo, hi, i, name="r"):
    return {name: R(p[i]), "lo": R(lo[i]), "hi": R(hi[i])}


# ----------------------------------------------------------------------------- main
def main():
    print("building team-game tables ...", flush=True)
    tg, pg, info = build_tables()
    print("  team-game points reproduce the final score in %.1f%% of team-games (%.1f%% of games both sides)"
          % (100 * info["team_game_match"], 100 * info["game_both_match"]))
    ts = styles_from(tg, pg, ["season", "team"])
    assert len(ts) == 270, len(ts)
    z = zscore(ts, KEYS + ["off", "def", "net", "efg", "opp_efg"])
    zc = z.set_index(["season", "team"])
    out = {}

    coaches = pd.read_csv(CACHE / "coaches_by_season.csv").drop(columns=["source_url"])
    miss = pd.read_csv(CACHE / "team_miss_rows.csv")

    # ---------------- 1. how many games until it shows
    tg["half"] = tg.gnum % 2
    tg["early"] = (tg.gnum <= 15).astype(int)
    hs = styles_from(tg, pg, ["season", "team", "half"])
    # z-score within season separately for each half, so each half is on the same footing
    h0 = zscore(hs[hs.half == 0], KEYS).set_index(["season", "team"])
    h1 = zscore(hs[hs.half == 1], KEYS).set_index(["season", "team"]).reindex(h0.index)
    es = styles_from(tg, pg, ["season", "team", "early"])
    e1 = zscore(es[es.early == 1], KEYS).set_index(["season", "team"]).reindex(h0.index)
    e0 = zscore(es[es.early == 0], KEYS).set_index(["season", "team"]).reindex(h0.index)
    nhalf = float((h0.games.mean() + h1.games.mean()) / 2)
    teams = h0.index.get_level_values("team").values
    A0, A1, E0, E1 = h0[KEYS].values, h1[KEYS].values, e0[KEYS].values, e1[KEYS].values

    def f_stab(idx):
        r = [corr(A0[idx, j], A1[idx, j]) for j in range(len(KEYS))]
        f = [corr(E0[idx, j], E1[idx, j]) for j in range(len(KEYS))]
        k = [nhalf * (1 - x) / x if x > 0 else np.inf for x in r]
        return np.array(r + f + k)

    p, lo, hi, _ = boot(teams, f_stab)
    n = len(KEYS)
    stab = {}
    for j, k in enumerate(KEYS):
        kk = p[2 * n + j]
        stab[k] = dict(
            split_half_r=tri(p, lo, hi, j),
            first15_r=tri(p, lo, hi, n + j),
            half_signal_games={"k": R(kk, 1), "lo": R(lo[2 * n + j], 1), "hi": R(hi[2 * n + j], 1)},
            # share of a 15-game and a full-season reading that is signal, implied by k
            signal_share_15=R(15 / (15 + kk)) if math.isfinite(kk) else 0.0,
            signal_share_82=R(82 / (82 + kk)) if math.isfinite(kk) else 0.0,
        )
    out["stabilization"] = stab
    stab_meta = dict(games_per_half=R(nhalf, 1), n_team_seasons=int(len(h0)))

    # ---------------- 2. year-to-year persistence
    nxt = z[["season", "team"] + KEYS].copy()
    nxt["season"] -= 1
    pr = z[["season", "team"] + KEYS].merge(nxt, on=["season", "team"], suffixes=("", "_n"))
    c2 = coaches[["season", "team", "new_coach", "opening_coach"]].copy()
    c2["season"] -= 1
    pr = pr.merge(c2, on=["season", "team"]).merge(
        miss[["season", "team", "continuity"]].assign(season=lambda d: d.season - 1), on=["season", "team"], how="left")
    X0, X1 = pr[KEYS].values, pr[[k + "_n" for k in KEYS]].values
    newc = pr.new_coach.values == 1

    def f_pers(idx):
        nc = newc[idx]
        a = [corr(X0[idx, j], X1[idx, j]) for j in range(n)]
        s_ = [corr(X0[idx][~nc, j], X1[idx][~nc, j]) for j in range(n)]
        w = [corr(X0[idx][nc, j], X1[idx][nc, j]) for j in range(n)]
        return np.array(a + s_ + w + [x - y for x, y in zip(s_, w)])

    p, lo, hi, _ = boot(pr.team.values, f_pers)
    pers = {}
    for j, k in enumerate(KEYS):
        pers[k] = dict(
            all=dict(tri(p, lo, hi, j), n=int(len(pr))),
            same_coach=dict(tri(p, lo, hi, n + j), n=int((~newc).sum())),
            new_coach=dict(tri(p, lo, hi, 2 * n + j), n=int(newc.sum())),
            diff=tri(p, lo, hi, 3 * n + j, "d"),
        )
    out["persistence"] = pers

    # ---------------- 3. does a coach carry his style
    moves = []
    for _, r in coaches[(coaches.new_coach == 1) & coaches.season.between(2019, 2026)].iterrows():
        prev = coaches[(coaches.opening_coach == r.opening_coach) & (coaches.season < r.season) & (coaches.team != r.team)
                       & coaches.season.between(2018, 2026)]
        if len(prev) == 0:
            continue
        pv = prev.sort_values("season").iloc[-1]
        moves.append(dict(coach=r.opening_coach, season=int(r.season), team=r.team, prev_team=pv.team,
                          prev_season=int(pv.season), prev_games=int(pv.games_opening_coach)))
    mv = pd.DataFrame(moves)
    Y = np.array([zc.loc[(m.season, m.team), KEYS].values for m in mv.itertuples()], dtype=float)
    OWN = np.array([zc.loc[(m.season - 1, m.team), KEYS].values for m in mv.itertuples()], dtype=float)
    CO = np.array([zc.loc[(m.prev_season, m.prev_team), KEYS].values for m in mv.itertuples()], dtype=float)

    def f_carry(idx):
        b_, pr_, own_ = [], [], []
        for j in range(n):
            c = ols(Y[idx, j], np.column_stack([OWN[idx, j], CO[idx, j]]))
            b_.append(c[2])
            own_.append(c[1])
            pr_.append(corr(resid(Y[idx, j], OWN[idx, j]), resid(CO[idx, j], OWN[idx, j])))
        # pooled over styles (each standardized already): one slope for all
        yy, oo, cc = Y[idx].ravel(), OWN[idx].ravel(), CO[idx].ravel()
        c = ols(yy, np.column_stack([oo, cc]))
        return np.array(b_ + pr_ + own_ + [c[2], c[1]])

    p, lo, hi, _ = boot(mv.team.values, f_carry)
    # change in style vs new coach and roster turnover
    D = np.abs(X1 - X0)
    ok = pr.continuity.notna().values
    nc_s = std(pr.new_coach.values[ok].astype(float))
    to_s = std(1 - pr.continuity.values[ok])
    Dk = D[ok]
    XX = np.column_stack([nc_s, to_s])

    def f_change(idx):
        o1, o2 = [], []
        for j in range(n):
            c = ols(std(Dk[idx, j]), XX[idx])
            o1.append(c[1])
            o2.append(c[2])
        c = ols(std(Dk[idx].mean(axis=1)), XX[idx])
        m_new = Dk[idx][pr.new_coach.values[ok][idx] == 1].mean()
        m_same = Dk[idx][pr.new_coach.values[ok][idx] == 0].mean()
        return np.array(o1 + o2 + [c[1], c[2], m_new, m_same, m_new - m_same])

    q, qlo, qhi, _ = boot(pr.team.values[ok], f_change)
    coach = {}
    for j, k in enumerate(KEYS):
        coach[k] = dict(
            carry=tri(p, lo, hi, j, "b"), partial_r=tri(p, lo, hi, n + j), own_prev=tri(p, lo, hi, 2 * n + j, "b"),
            n_moves=int(len(mv)),
            change_new_coach=tri(q, qlo, qhi, j, "beta"), change_turnover=tri(q, qlo, qhi, n + j, "beta"),
        )
    out["coach"] = coach
    coach_summary = dict(
        n_moves=int(len(mv)),
        n_coaches=int(mv.coach.nunique()),
        moves=mv.to_dict("records"),
        pooled_carry=tri(p, lo, hi, 3 * n, "b"), pooled_own_prev=tri(p, lo, hi, 3 * n + 1, "b"),
        pooled_change_new_coach=tri(q, qlo, qhi, 2 * n, "beta"), pooled_change_turnover=tri(q, qlo, qhi, 2 * n + 1, "beta"),
        mean_abs_change_new_coach=tri(q, qlo, qhi, 2 * n + 2, "sd"), mean_abs_change_same_coach=tri(q, qlo, qhi, 2 * n + 3, "sd"),
        mean_abs_change_diff=tri(q, qlo, qhi, 2 * n + 4, "sd"),
        n_pairs=int(ok.sum()),
        note="carry = slope on the coach's last style with his previous team, with the new team's own previous-season "
             "style in the regression; all in within-season SDs. Change regressions: |change in z| on a new-coach flag "
             "and roster turnover (1 - continuity), all standardized.",
    )

    # ---------------- 4. relation to winning
    Z = z[KEYS].values
    cen = zscore(ts, ["net", "off", "def", "efg"], center_only=True)
    NET, OFF, DEF, EFG = cen.net.values, cen.off.values, cen["def"].values, std(cen.efg.values)
    sd_net = float(NET.std())
    tms = z.team.values

    def ridge(Xs, y, alpha):
        return np.linalg.solve(Xs.T @ Xs + alpha * np.eye(Xs.shape[1]), Xs.T @ y)

    # alpha by leave-one-franchise-out prediction error
    grid = [0.1, 0.3, 1, 3, 10, 30, 100, 300]
    cv = {}
    for al in grid:
        err = 0.0
        for t in np.unique(tms):
            te = tms == t
            mu, sg = Z[~te].mean(0), Z[~te].std(0)
            b = ridge((Z[~te] - mu) / sg, NET[~te] - NET[~te].mean(), al)
            err += (((Z[te] - mu) / sg) @ b + NET[~te].mean() - NET[te]).__pow__(2).sum()
        cv[al] = err / len(NET)
    alpha = min(cv, key=cv.get)

    def f_win(idx):
        zz = Z[idx]
        o = []
        for tgt in (NET, OFF, DEF):
            o += [corr(zz[:, j], tgt[idx]) for j in range(n)]
        Xs = (zz - zz.mean(0)) / zz.std(0)
        o += list(ridge(Xs, NET[idx] - NET[idx].mean(), alpha))
        # shot profile vs offense with shooting efficiency (effective FG%) held fixed
        for k in ("fg3a_rate", "rim_rate", "mid_rate"):
            j = KEYS.index(k)
            o.append(corr(resid(zz[:, j], EFG[idx]), resid(OFF[idx], EFG[idx])))
        # four factors on offense, standardized
        ff = np.column_stack([EFG[idx]] + [std(zz[:, KEYS.index(k)]) for k in ("tov_rate", "oreb_rate", "ft_rate")])
        o += list(ols(std(OFF[idx]), ff)[1:])
        o.append(corr(EFG[idx], OFF[idx]))
        return np.array(o)

    p, lo, hi, _ = boot(tms, f_win)
    win = {}
    for j, k in enumerate(KEYS):
        win[k] = dict(r_net=tri(p, lo, hi, j), r_off=tri(p, lo, hi, n + j), r_def_allowed=tri(p, lo, hi, 2 * n + j),
                      joint_net_pts_per_sd=tri(p, lo, hi, 3 * n + j, "b"))
    for i, k in enumerate(("fg3a_rate", "rim_rate", "mid_rate")):
        win[k]["r_off_given_efg"] = tri(p, lo, hi, 4 * n + i)
    out["winning"] = win
    b0 = 4 * n + 3
    win_meta = dict(
        ridge_alpha=alpha, ridge_cv_rmse={str(a): R(math.sqrt(v)) for a, v in cv.items()},
        sd_net=R(sd_net),
        note="Correlations use within-season z-scores of the style and season-centred ratings. r_def_allowed is with "
             "points ALLOWED per 100 (negative = better defense). joint_net_pts_per_sd is a ridge regression of net "
             "rating (points per 100) on all styles together (each standardized); alpha chosen by leave-one-franchise-out "
             "prediction error.",
        four_factors_on_offense={k: tri(p, lo, hi, b0 + i, "beta") for i, k in
                                 enumerate(["efg", "tov_rate", "oreb_rate", "ft_rate"])},
        r_efg_off=tri(p, lo, hi, b0 + 4),
    )

    # ---------------- 5. does last season's style predict beating the preseason forecast
    lag = z[["season", "team"] + KEYS].copy()
    lag["season"] += 1
    fm = miss[["season", "team", "perf", "net_miss"]].merge(lag, on=["season", "team"])
    FZ, PERF, NM = fm[KEYS].values, fm.perf.values, fm.net_miss.values

    def f_miss(idx):
        o = []
        for tgt in (PERF, NM):
            o += [ols(tgt[idx], std(FZ[idx, j]))[1] for j in range(n)]
        return np.array(o)

    p, lo, hi, bs = boot(fm.team.values, f_miss)
    # a stricter interval that allows for looking at all styles at once (Bonferroni: 90% over n looks)
    tail = 100 * 0.05 / n
    with np.errstate(all="ignore"):
        slo, shi = np.nanpercentile(bs, tail, axis=0), np.nanpercentile(bs, 100 - tail, axis=0)
    fmiss = {}
    for j, k in enumerate(KEYS):
        fmiss[k] = dict(perf=dict(tri(p, lo, hi, j, "b"), excl0=bool(lo[j] > 0 or hi[j] < 0),
                                  excl0_strict=bool(slo[j] > 0 or shi[j] < 0)),
                        net_miss=dict(tri(p, lo, hi, n + j, "b"), excl0=bool(lo[n + j] > 0 or hi[n + j] < 0),
                                      excl0_strict=bool(slo[n + j] > 0 or shi[n + j] < 0)),
                        n=int(len(fm)))
    out["forecast_miss"] = fmiss
    miss_meta = dict(
        n=int(len(fm)), looks=n, expected_by_chance=R(0.1 * n, 1),
        n_excl0_perf=int(sum(v["perf"]["excl0"] for v in fmiss.values())),
        n_excl0_net_miss=int(sum(v["net_miss"]["excl0"] for v in fmiss.values())),
        n_excl0_strict_perf=int(sum(v["perf"]["excl0_strict"] for v in fmiss.values())),
        n_excl0_strict_net_miss=int(sum(v["net_miss"]["excl0_strict"] for v in fmiss.values())),
        note="b = points of net rating per 100 possessions per 1 SD of the style measured the season BEFORE. "
             "perf = the part of the forecast miss not explained by injuries/availability; net_miss = the whole miss. "
             "The strict interval widens the 90%% interval to allow for %d looks." % n,
    )

    # ---------------- 6. style matchups
    gp = pd.read_csv(CACHE / "game_predictions_all.csv", usecols=["season", "date", "home", "away", "margin_strict"])
    gp = gp[gp.season.between(2019, 2026)]
    gm = tg[tg.home == 1][["season", "DATE", "team", "opp", "pts_act", "opp_pts_act"]].rename(
        columns={"DATE": "date", "team": "home", "opp": "away"})
    gm = gm.merge(gp, on=["season", "date", "home", "away"], how="inner")
    n_pred_games = int(len(gp))
    gm["resid"] = (gm.pts_act - gm.opp_pts_act) - gm.margin_strict
    for sidec, pre in (("home", "h_"), ("away", "a_")):
        l2 = lag.rename(columns={"team": sidec, **{k: pre + k for k in KEYS}})
        gm = gm.merge(l2, on=["season", sidec])
    gm["cl"] = gm.home + gm.season.astype(str)
    TERMS = [
        ("oreb_vs_dreb", "Offensive rebounding vs opponent defensive rebounding", "oreb_rate", "dreb_rate"),
        ("three_vs_three_allowed", "3-point rate vs opponent 3-point rate allowed", "fg3a_rate", "opp_fg3a_rate"),
        ("rim_vs_rim_allowed", "Rim rate vs opponent rim rate allowed", "rim_rate", "opp_rim_rate"),
        ("tov_vs_forced", "Turnover rate vs opponent forced turnovers", "tov_rate", "opp_tov_rate"),
        ("ft_vs_fouling", "Free-throw rate vs opponent fouling", "ft_rate", "opp_ft_rate"),
    ]
    res = gm.resid.values
    feats = []
    for key, lab, xo, yd in TERMS:
        hx, ax, hy, ay = (gm[c + k].values for c, k in (("h_", xo), ("a_", xo), ("h_", yd), ("a_", yd)))
        # home offense meets away defense, minus away offense meets home defense
        feats.append((hx * ay - ax * hy, np.column_stack([hx - ax, hy - ay])))
    dp = np.abs(gm.h_pace.values - gm.a_pace.values)
    fav = np.sign(gm.margin_strict.values)
    feats.append((dp, np.column_stack([gm.h_pace.values, gm.a_pace.values])))
    feats.append((dp * fav, np.column_stack([gm.h_pace.values - gm.a_pace.values, fav])))

    def f_match(idx):
        return np.array([ols(res[idx], np.column_stack([t[idx], c[idx]]))[1] for t, c in feats])

    p, lo, hi, bs = boot(gm.cl.values, f_match)
    n_pre = len(TERMS) + 1  # the pre-stated terms; the favorite-signed pace check was added afterwards
    with np.errstate(all="ignore"):
        slo, shi = np.nanpercentile(bs, 100 * 0.05 / n_pre, axis=0), np.nanpercentile(bs, 100 - 100 * 0.05 / n_pre, axis=0)
    names = TERMS + [("pace_gap_home", "Pace difference (absolute), effect on the home team", None, None),
                     ("pace_gap_favorite", "Pace difference (absolute), effect on the favorite (added check)", None, None)]
    matchups = []
    for i, t in enumerate(names):
        matchups.append(dict(key=t[0], label=t[1], offense_style=t[2], defense_style=t[3],
                             **tri(p, lo, hi, i, "b"), excl0=bool(lo[i] > 0 or hi[i] < 0),
                             excl0_strict=bool(slo[i] > 0 or shi[i] < 0), prestated=bool(i < n_pre),
                             sd_term=R(float(feats[i][0].std())), n=int(len(gm))))
    out["matchups"] = matchups
    match_meta = dict(
        n_games=int(len(gm)), n_games_with_prediction=n_pred_games, seasons=[2019, 2026],
        resid_sd=R(float(res.std())), resid_mean=R(float(res.mean())), prestated_terms=n_pre,
        expected_by_chance=R(0.1 * n_pre, 1),
        note="Outcome: actual home margin minus the model's pregame predicted margin (margin_strict). Styles are each "
             "team's PREVIOUS-season within-season z-scores, so nothing from the game's own season is used. A term is "
             "(home offense style x away defense style) - (away offense style x home defense style), with the two "
             "style differences in the regression. b = points of margin per 1 SD x 1 SD. Intervals resample home "
             "team-seasons. The pace term has no offense/defense direction: it asks whether the home team (or, in the "
             "added check, the favorite) does better when the two teams' paces differ. The model's margin leaves out "
             "home-court advantage (the residual averages about +2 for the home team); the regression's constant absorbs it. "
             "excl0_strict widens the interval to allow for the %d pre-stated looks." % n_pre,
    )

    # ---------------- trends, team table, style map
    trends = {k: {str(int(s)): R(v, 4) for s, v in ts.groupby("season")[k].mean().items()} for k in KEYS}
    trends["off"] = {str(int(s)): R(v, 2) for s, v in ts.groupby("season").off.mean().items()}

    M = z[MAP_KEYS].values
    M = (M - M.mean(0)) / M.std(0)
    U, S, Vt = np.linalg.svd(M, full_matrices=False)
    ev = S ** 2 / (S ** 2).sum()
    comps = []
    for c in range(2):
        # orient on a fixed anchor style so the map does not flip between runs
        if Vt[c][MAP_KEYS.index(("self_create", "fg3a_rate")[c])] < 0:
            Vt[c] *= -1
            U[:, c] *= -1
        order = np.argsort(Vt[c])
        hi_k = [MAP_KEYS[i] for i in order[::-1][:3]]
        lo_k = [MAP_KEYS[i] for i in order[:3]]
        comps.append(dict(
            axis="xy"[c], explained=R(ev[c]),
            high=[LABEL[k] for k in hi_k], low=[LABEL[k] for k in lo_k],
            loadings={k: R(Vt[c][i]) for i, k in enumerate(MAP_KEYS)},
        ))
    coords = U[:, :2] * S[:2]
    names_xy = name_components(comps)
    for c, nm in zip(comps, names_xy):
        c.update(nm)
    cmap = dict(method="Principal components of the within-season z-scores of %d styles (opponent 3-point %% left out)."
                       % len(MAP_KEYS),
                components=comps, explained_first_two=R(ev[:2].sum()),
                explained_all=[R(v) for v in ev[:6]],
                r_with_net=[R(corr(coords[:, c], NET)) for c in range(2)])

    co = coaches.set_index(["season", "team"])
    rows = []
    for i, r in ts.iterrows():
        c = co.loc[(r.season, r.team)]
        row = dict(team=r.team, season=int(r.season), coach=c.opening_coach,
                   new_coach=int(c.new_coach) if pd.notna(c.new_coach) else None,
                   coach_games=int(c.games_opening_coach), n_coaches=int(c.n_coaches_in_season), games=int(r.games),
                   net=R(r.net, 2), off=R(r.off, 2), **{"def": R(r["def"], 2)},
                   x=R(coords[i, 0]), y=R(coords[i, 1]),
                   raw={k: R(r[k], 4 if STYLES[KEYS.index(k)]["fmt"] != "num1" else 2) for k in KEYS},
                   z={k: R(z.loc[i, k], 2) for k in KEYS})
        rows.append(row)

    # ---------------- priors
    priors = score_priors(stab, pers, coach, win, win_meta, fmiss, miss_meta, matchups, nhalf)

    act = miss[["season", "team", "act_net"]].merge(ts[["season", "team", "net"]], on=["season", "team"])
    meta = dict(
        generated=datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
        seasons=SEASONS, short_seasons=SHORT, season_naming="by ending year: 2024 = 2023-24",
        n_team_seasons=int(len(ts)), n_team_games=int(len(tg)), n_franchises=int(ts.team.nunique()),
        team_game_match_rate=R(info["team_game_match"], 4), game_both_sides_match_rate=R(info["game_both_match"], 4),
        team_game_match_note="Share of team-games where the player box rows assigned to the team add up to the final "
                             "score. Ratings always use the final score; only the style counts come from the box rows.",
        team_game_match_rate_by_season=info["match_by_season"], team_games_dropped=info["team_games_dropped"],
        box_rows_without_team={str(k): v for k, v in info["box_rows_without_team"].items()},
        net_vs_model_actual_net_r=R(corr(act.net.values, act.act_net.values)),
        intervals="90%% intervals from a bootstrap that resamples the 30 franchises as clusters, %d reps, seed %d "
                  "(matchups resample home team-seasons). No p-values. Description only." % (REPS, SEED),
        centering="Every cross-season statistic uses within-season z-scores, so league trends do not count.",
        data_notes=[
            "Regular season only. 2027 (in progress) is excluded. 2020 and 2021 were short seasons.",
            "Possessions are the standard box-score estimate (Basketball-Reference's formula), "
            "averaged over the two teams. The stint files' possession column is clock-based (always 100 per 48 minutes) "
            "and cannot measure pace.",
            "Game length is 48 minutes plus 5 per overtime period seen in the stint file.",
            "A player's team in a game comes from the shot chart, then the sequence file, then the stint lineups.",
            "Rim, mid-range and self-created shares come from the shot chart; mid-range is 2-pointers outside the paint; "
            "self-created is pull-ups, step-backs and fadeaways (from the shot description, not tracking).",
            "Coach is the coach who opened the season; a mid-season change counts as the same coach for that season.",
            "No betting lines, DARKO or LEBRON data are used anywhere.",
        ],
        stabilization=stab_meta, coach=coach_summary, winning=win_meta, forecast_miss=miss_meta, matchups=match_meta,
        trend_styles=TREND_KEYS,
    )
    obj = dict(meta=meta, styles=STYLES, stabilization=out["stabilization"], persistence=out["persistence"],
               coach=out["coach"], winning=out["winning"], forecast_miss=out["forecast_miss"],
               matchups=out["matchups"], trends=trends, teams=rows, map=cmap, priors=priors)
    txt = json.dumps(obj, separators=(",", ":"), allow_nan=False)
    OUT_JS.write_text("window.BOOKER_RESEARCH_STYLES = " + txt + ";\n")
    OUT_JSON.write_text(json.dumps(obj, indent=1, allow_nan=False) + "\n")
    print("wrote %s (%.0f KB) and %s" % (OUT_JS, len(txt) / 1024, OUT_JSON))
    report(obj)
    return obj


def name_components(comps):
    """Plain-word axis names, written from the loadings (largest three at each end)."""
    hand = [
        # used only while the loadings still look the way they did when the names were written
        (lambda c: "Self-created shots" in c["high"] and ("Turnovers" in c["low"] or "Rim rate" in c["low"]),
         dict(name="Star shot-making vs. run-and-attack",
              high_means="Star-led shot-making: pull-ups and mid-range shots, shots concentrated in a few players, "
                         "few turnovers, slower",
              low_means="Run-and-attack: faster, more shots at the rim, more passing and more turnovers, "
                        "shots spread around")),
        (lambda c: "3-point rate" in c["high"] and "Opponent rim rate" in c["low"],
         dict(name="Threes-and-contain vs. paint-and-pressure",
              high_means="Threes-and-contain: many threes and assists on offense; on defense keeps opponents away "
                         "from the rim, rebounds, does not foul",
              low_means="Paint-and-pressure: 2-point-heavy offense; on defense gambles for turnovers, fouls more "
                        "and gives up shots at the rim")),
    ]
    out = []
    for c, (test, nm) in zip(comps, hand):
        auto = dict(name="%s  <->  %s" % (" + ".join(c["low"][:2]), " + ".join(c["high"][:2])),
                    high_means="more: " + ", ".join(c["high"]), low_means="more: " + ", ".join(c["low"]))
        out.append(nm if test(c) else auto)
    return out


def score_priors(stab, pers, coach, win, win_meta, fmiss, miss_meta, matchups, nhalf):
    P = []
    # T1
    fast = ["pace", "fg3a_rate", "rim_rate"]
    ok_fast = all(stab[k]["split_half_r"]["r"] >= 0.7 and (stab[k]["half_signal_games"]["k"] or 1e9) <= 15 for k in fast)
    ks = {k: (stab[k]["half_signal_games"]["k"] if stab[k]["half_signal_games"]["k"] is not None else 1e9) for k in stab}
    slow = sorted(ks, key=ks.get, reverse=True)
    ok_slow = set(slow[:2]) == {"opp_tov_rate", "opp_fg3_pct"}
    ok_noise = stab["opp_fg3_pct"]["signal_share_82"] < 0.5
    n_parts = int(ok_fast) + int(ok_slow) + int(ok_noise)
    v = "holds" if n_parts == 3 else ("partly holds" if n_parts == 2 else "does not hold")
    ev = ("Split-half r: " + ", ".join("%s %.2f (half signal at %.0f games)" % (LABEL[k], stab[k]["split_half_r"]["r"], ks[k]) for k in fast)
          + ". Slowest: " + ", ".join("%s (%s games)" % (LABEL[k], "%.0f" % ks[k] if ks[k] < 1e8 else "never") for k in slow[:3])
          + ". Opponent 3-point %%: a full season is %.0f%% signal." % (100 * stab["opp_fg3_pct"]["signal_share_82"])
          + " %d of 3 parts hold." % n_parts + " Parts: fast three %s; slowest two are forcing turnovers and opponent 3-point %% %s; opponent 3-point %% under half %s."
          % tuple("yes" if b else "no" for b in (ok_fast, ok_slow, ok_noise)))
    P.append(dict(id="T1", prob=0.85, verdict=v, evidence=ev,
                  statement="Pace, 3-point rate and rim rate are visible within 15 games (split-half r .7+); forcing "
                            "turnovers and opponent 3-point % take longest; opponent 3-point % never reaches half signal in a season."))
    # T2
    d = {k: pers[k]["diff"] for k in ("pace", "fg3a_rate", "oreb_rate", "dreb_rate")}
    two = [d["pace"], d["fg3a_rate"]]
    if all(x["d"] >= 0.15 and x["lo"] > 0 for x in two):
        v = "holds"
    elif all(x["hi"] < 0.15 for x in two):
        v = "does not hold"
    else:
        v = "not shown"
    ev = "Same-coach minus new-coach year-to-year correlation: " + "; ".join(
        "%s %+.2f (90%% interval %+.2f to %+.2f)" % (LABEL[k], x["d"], x["lo"], x["hi"]) for k, x in d.items())
    P.append(dict(id="T2", prob=0.75, verdict=v, evidence=ev,
                  statement="Styles persist more under the same coach than a new one by .15 or more in year-to-year "
                            "correlation, for pace and 3-point rate; less clearly for rebounding."))
    # T3
    two = [coach[k]["partial_r"] for k in ("pace", "fg3a_rate")]
    if all(x["r"] >= 0.2 and x["lo"] > 0 for x in two):
        v = "holds"
    elif all(x["hi"] < 0.2 for x in two):
        v = "does not hold"
    else:
        v = "not shown"
    ev = "%d coach moves. Partial r of the coach's last style, given the new team's own: " % coach["pace"]["n_moves"] + "; ".join(
        "%s %+.2f (%+.2f to %+.2f)" % (LABEL[k], coach[k]["partial_r"]["r"], coach[k]["partial_r"]["lo"], coach[k]["partial_r"]["hi"])
        for k in ("pace", "fg3a_rate"))
    P.append(dict(id="T3", prob=0.50, verdict=v, evidence=ev,
                  statement="A coach's previous team's style predicts his new team's style in year one (partial r .2+ "
                            "given the new team's own previous style) for pace and 3-point rate."))
    # T4
    two = [win[k]["r_off_given_efg"] for k in ("fg3a_rate", "rim_rate")]
    ff = win_meta["four_factors_on_offense"]
    efg_top = abs(ff["efg"]["beta"]) > max(abs(ff[k]["beta"]) for k in ("tov_rate", "oreb_rate", "ft_rate"))
    if all(max(abs(x["lo"]), abs(x["hi"])) < 0.3 for x in two) and efg_top:
        v = "holds"
    elif any(abs(x["r"]) >= 0.3 for x in two) or not efg_top:
        v = "does not hold"
    else:
        v = "not shown"
    ev = ("Correlation with offense, shooting efficiency held fixed: " + "; ".join(
        "%s %+.2f (%+.2f to %+.2f)" % (LABEL[k], win[k]["r_off_given_efg"]["r"], win[k]["r_off_given_efg"]["lo"], win[k]["r_off_given_efg"]["hi"])
        for k in ("fg3a_rate", "rim_rate"))
          + ". Raw: 3-point rate %+.2f, rim rate %+.2f." % (win["fg3a_rate"]["r_off"]["r"], win["rim_rate"]["r_off"]["r"])
          + " Four factors on offense (standardized): shooting %+.2f, turnovers %+.2f, offensive rebounds %+.2f, free-throw rate %+.2f."
          % (ff["efg"]["beta"], ff["tov_rate"]["beta"], ff["oreb_rate"]["beta"], ff["ft_rate"]["beta"]))
    P.append(dict(id="T4", prob=0.80, verdict=v, evidence=ev,
                  statement="Shot-profile styles (3-point rate, rim rate) correlate with offense at under .3 once shooting "
                            "efficiency is held fixed; the four factors' efficiency terms carry the winning."))
    # T5
    ns, nl = miss_meta["n_excl0_strict_perf"] + miss_meta["n_excl0_strict_net_miss"], miss_meta["n_excl0_perf"]
    v = "holds" if ns > 0 else "not shown"
    hits = [LABEL[k] for k in fmiss if fmiss[k]["perf"]["excl0"]]
    ev = ("%d of %d styles have a 90%% interval excluding zero for the performance miss (%s); about %.1f expected by chance. "
          "%d survive the interval widened for %d looks."
          % (nl, miss_meta["looks"], ", ".join(hits) if hits else "none", miss_meta["expected_by_chance"], ns, miss_meta["looks"]))
    P.append(dict(id="T5", prob=0.10, verdict=v, evidence=ev,
                  statement="Any style predicts beating the preseason forecast (90% interval excluding 0 after looking at "
                            "about 15 styles; one or two would cross by chance)."))
    # T6
    pre = [m for m in matchups if m["prestated"]]
    hits = [m for m in pre if m["excl0"]]
    strict = [m for m in pre if m["excl0_strict"]]
    big = max(pre, key=lambda m: abs(m["b"]))
    v = "holds" if strict else "not shown"
    ev = ("%d of %d pre-stated matchup terms have a 90%% interval excluding zero (%s; about %.1f expected by chance); "
          "%d survive the interval widened for %d looks. Largest: %s, %+.2f points per SD x SD (%+.2f to %+.2f)."
          % (len(hits), len(pre), ", ".join(m["label"] for m in hits) if hits else "none", 0.1 * len(pre),
             len(strict), len(pre), big["label"], big["b"], big["lo"], big["hi"]))
    P.append(dict(id="T6", prob=0.20, verdict=v, evidence=ev,
                  statement="Any style matchup term predicts game margin beyond ratings."))
    return P


def report(o):
    pd.set_option("display.width", 250)
    K = [s["key"] for s in o["styles"]]
    print("\nmeta:", {k: o["meta"][k] for k in ("n_team_seasons", "n_team_games", "team_game_match_rate",
                                                 "game_both_sides_match_rate", "net_vs_model_actual_net_r")})
    t = pd.DataFrame({
        "split_r": [o["stabilization"][k]["split_half_r"]["r"] for k in K],
        "k_games": [o["stabilization"][k]["half_signal_games"]["k"] for k in K],
        "k_lo": [o["stabilization"][k]["half_signal_games"]["lo"] for k in K],
        "k_hi": [o["stabilization"][k]["half_signal_games"]["hi"] for k in K],
        "f15_r": [o["stabilization"][k]["first15_r"]["r"] for k in K],
        "yy_all": [o["persistence"][k]["all"]["r"] for k in K],
        "yy_same": [o["persistence"][k]["same_coach"]["r"] for k in K],
        "yy_new": [o["persistence"][k]["new_coach"]["r"] for k in K],
        "diff": [o["persistence"][k]["diff"]["d"] for k in K],
        "d_lo": [o["persistence"][k]["diff"]["lo"] for k in K],
        "d_hi": [o["persistence"][k]["diff"]["hi"] for k in K],
    }, index=K)
    print(t.to_string())
    t = pd.DataFrame({
        "carry": [o["coach"][k]["carry"]["b"] for k in K],
        "c_lo": [o["coach"][k]["carry"]["lo"] for k in K],
        "c_hi": [o["coach"][k]["carry"]["hi"] for k in K],
        "part_r": [o["coach"][k]["partial_r"]["r"] for k in K],
        "chg_coach": [o["coach"][k]["change_new_coach"]["beta"] for k in K],
        "chg_to": [o["coach"][k]["change_turnover"]["beta"] for k in K],
        "r_net": [o["winning"][k]["r_net"]["r"] for k in K],
        "r_off": [o["winning"][k]["r_off"]["r"] for k in K],
        "r_def": [o["winning"][k]["r_def_allowed"]["r"] for k in K],
        "joint": [o["winning"][k]["joint_net_pts_per_sd"]["b"] for k in K],
        "j_lo": [o["winning"][k]["joint_net_pts_per_sd"]["lo"] for k in K],
        "j_hi": [o["winning"][k]["joint_net_pts_per_sd"]["hi"] for k in K],
        "perf": [o["forecast_miss"][k]["perf"]["b"] for k in K],
        "p_lo": [o["forecast_miss"][k]["perf"]["lo"] for k in K],
        "p_hi": [o["forecast_miss"][k]["perf"]["hi"] for k in K],
        "nmiss": [o["forecast_miss"][k]["net_miss"]["b"] for k in K],
        "n_lo": [o["forecast_miss"][k]["net_miss"]["lo"] for k in K],
        "n_hi": [o["forecast_miss"][k]["net_miss"]["hi"] for k in K],
    }, index=K)
    print(t.to_string())
    c = o["meta"]["coach"]
    print("coach:", {k: c[k] for k in c if k not in ("moves", "note")})
    print("winning meta:", {k: v for k, v in o["meta"]["winning"].items() if k != "note"})
    print("miss meta:", {k: v for k, v in o["meta"]["forecast_miss"].items() if k != "note"})
    print("matchups:", {k: v for k, v in o["meta"]["matchups"].items() if k != "note"})
    for m in o["matchups"]:
        print("  %-70s %+.3f (%+.3f, %+.3f) %s" % (m["label"], m["b"], m["lo"], m["hi"], "*" if m["excl0"] else ""))
    for c in o["map"]["components"]:
        print("map", c["axis"], c["explained"], c["name"], {k: v for k, v in sorted(c["loadings"].items(), key=lambda kv: kv[1])})
    print("map r with net:", o["map"]["r_with_net"])
    for p in o["priors"]:
        print(p["id"], p["verdict"], "|", p["evidence"])


if __name__ == "__main__":
    main()
