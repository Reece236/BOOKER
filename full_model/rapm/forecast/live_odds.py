"""In-season playoff / title odds, re-simulated daily from the real standings.

The preseason sim (forecast.preseason) fixes playoff and title odds before opening night.
During the season this module re-runs the same machinery from today:

  * banked: every team's real wins/losses so far (cache/games_{s}.csv),
  * remaining schedule: the real unplayed games,
  * team strength now = preseason net (calibrated, tail-shrunk) + DELTA_W x the in-season
    filter's move since opening night (cache/seq_team_daily_{s}.csv, strict pre-game nets).
    The filter runs on its own, wider scale; anchoring its CHANGE on the preseason number
    keeps one calibrated scale (same convention as the site's "so far" table),
  * per-team correlated net shock = the preseason net sd x sqrt(share of season left)^SD_POW
    (less left to play -> less room for the true strength to differ),
  * playoffs: preseason.playoff_odds (top 8 in conference) and preseason.title_odds
    (bracket + best-of-7 series with the validated SERIES_SD and top-7 rotation blend).

DELTA_W / SD_POW are chosen by `--backtest` (2019-2026 at 25/50/75% of the season:
Brier of P(top 8) and RMSE of final wins vs the real outcomes).

Output cache/live_odds_{s}.csv: season, date, team, w, l, proj_wins, p10, p90, p_playoff,
p_top6, p_champ, pre_p_playoff, pre_p_champ, net_now
Run:  python -m forecast.live_odds [season]      |   python -m forecast.live_odds --backtest
"""
from __future__ import annotations

import sys

import numpy as np
import pandas as pd
from scipy.stats import norm

from . import player_impacts as pi
from . import preseason as ps

CACHE = pi.CACHE
# Backtest 2019-26 at 25/50/75% of the season (`--backtest`, pooled):
#   ignore the in-season move (dw 0): Brier P(top 8) .0997, final-wins RMSE 5.25
#   dw .78 (= the preseason tail shrink): Brier .0882-.0889 (best), RMSE 4.54-4.55
#   dw 1.0: Brier .0894-.0897, RMSE 4.49
#   80%-band coverage: sp 0 -> .83, sp 1 -> .77 (dw .78); sp .5 sits between, ~.80 target
DELTA_W = 0.78
SD_POW = 0.5
N_SIMS = 4000
# Playoff rotation (top-7) gap for the LIVE odds: from the in-season filter's current ratings and
# expected shares, one player's share capped at TOP7_CAP (2026-12-17; plan
# docs/preregistrations/2026-12-17-playoff-rotation-inputs.md). The preseason engine's version
# (prior ratings x preseason projected shares, uncapped) stays the fallback before the filter has
# rows. On 135 series 2018-2026 the variants are not distinguishable (log loss .5948 prior vs .5963
# live+cap, diff +.0015 [-.018, +.022]); live inputs ship on principle: a December forecast should
# not price a player at last season's rating and October's minutes.
TOP7_LIVE = True
TOP7_CAP = 0.80


def playoff_gap(season, cutoff):
    """{team: top-7 net minus full net} used for playoff strength as of `cutoff`."""
    if TOP7_LIVE:
        g = ps.top7_adjust_live(season, cutoff, cap=TOP7_CAP)
        if len(g) >= 30:
            return g
    return ps.top7_adjust(season)
BINOM_VAR = 82 * 0.235        # mean per-season win variance from game coin flips alone


OVERRIDES = pi.CACHE.parent / "forecast" / "injury_overrides.csv"


def season_outs(season, g, cutoff):
    """Names out for the rest of the season: CBS (out_season, or return after the last regular-season
    date) plus active hand-set overrides. An override expires when CBS's 'updated' stamp for him no
    longer matches the one recorded, or he has played (box minutes) on/after its as_of date."""
    names = []
    ip = CACHE / "injuries_cbs.csv"
    inj = pd.read_csv(ip) if ip.exists() else pd.DataFrame(columns=["name", "updated", "out_season", "return_date"])
    last_reg = str(g.DATE.max())
    names += inj[(inj.out_season == 1) | (inj.return_date.fillna("").astype(str) > last_reg)].name.tolist()
    if OVERRIDES.exists():
        bx = CACHE / f"espn_box_{season}.csv"
        box = pd.read_csv(bx, usecols=["GAME_ID", "NAME", "min"]) if bx.exists() else None
        gd = dict(zip(g.GAME_ID, g.DATE))
        for r in pd.read_csv(OVERRIDES).itertuples():
            cb = inj[inj.name.map(pi.norm_name) == pi.norm_name(r.name)]
            if len(cb) and str(cb.updated.iloc[0]) != str(r.cbs_updated):
                print(f"  override expired: {r.name} (CBS updated: {cb.updated.iloc[0]}, {cb.status.iloc[0] if 'status' in cb else ''})"); continue
            if box is not None:
                pl = box[(box.NAME.map(pi.norm_name) == pi.norm_name(r.name)) & (box["min"] > 0)]
                if (pl.GAME_ID.map(gd).fillna("") >= str(r.as_of)).any():
                    print(f"  override expired: {r.name} played on/after {r.as_of}"); continue
            print(f"  override: {r.name} out for the season ({r.reason[:60]})")
            names.append(r.name)
    return list(dict.fromkeys(names))


def _current_share(season, pids, cutoff):
    """In-season filter's presence share for these players entering `cutoff` (sum)."""
    p = CACHE / f"seq_players_{season}.parquet"
    if not p.exists():
        return 0.0
    s = pd.read_parquet(p, columns=["date", "PLAYER_ID", "share"])
    s = s[s.PLAYER_ID.isin(pids)].sort_values("date")
    nxt = s[s.date >= cutoff].groupby("PLAYER_ID").share.first()
    prv = s[s.date < cutoff].groupby("PLAYER_ID").share.last()
    return float(nxt.combine_first(prv).sum())


def _inputs(season):
    g = pd.read_csv(CACHE / f"games_{season}.csv")
    g = g[g.SEASON_TYPE.fillna("Regular Season") == "Regular Season"] if "SEASON_TYPE" in g else g
    pre = pd.read_csv(CACHE / f"preseason_{season}.csv").set_index("team")
    daily = pd.read_csv(CACHE / f"seq_team_daily_{season}.csv")
    return g, pre, daily


def _pre_net_sd(pre):
    """Per-team preseason net sd backed out of the preseason sim's win sd:
    sim_sd^2 = binomial var + (k * net_sd)^2, k = wins per net point (from proj_wins ~ pred_net)."""
    k = float(np.polyfit(pre.pred_net, pre.proj_wins, 1)[0]) if len(pre) > 5 else 2.7
    v = (pre.sim_sd ** 2 - BINOM_VAR).clip(lower=1.0)
    return (np.sqrt(v) / k).to_dict()


def simulate_from(season, cutoff, delta_w=DELTA_W, sd_pow=SD_POW, n_sims=N_SIMS, seed=7, bump=None):
    """Odds as of the morning of `cutoff` (games ON the cutoff date are still to play).
    `bump` {team: pts/100} shifts a team's net for the rest of the season and the playoffs
    (trade-finder sensitivity; see title_sensitivity)."""
    g, pre, daily = _inputs(season)
    played = g[(g.DATE < cutoff) & g.HOME_WIN.notna()]
    left = g[~g.index.isin(played.index)]
    teams = sorted(pre.index)
    idx = {t: i for i, t in enumerate(teams)}
    wins0 = np.zeros(len(teams), dtype=np.int32); loss0 = np.zeros(len(teams), dtype=np.int32)
    for h, a, hw in zip(played.HOME, played.AWAY, played.HOME_WIN):
        if h in idx and a in idx:
            wins0[idx[h] if hw else idx[a]] += 1; loss0[idx[a] if hw else idx[h]] += 1
    d = daily[daily.date <= cutoff]
    first = daily[daily.date == daily.date.min()].set_index("team").net
    now = d[d.date == d.date.max()].set_index("team").net if len(d) else first
    net = np.array([pre.pred_net[t] + delta_w * (now.get(t, first.get(t, 0.0)) - first.get(t, 0.0)) for t in teams])
    # players who will miss the rest of the season: CBS "out for the season" or back after the regular
    # season, plus the hand-set list forecast/injury_overrides.csv (live season only, never in the
    # backtest). Playoffs: they do not count toward playoff strength. Regular season: the part of their
    # minutes the in-season filter still expects (its current share / the projected share) goes to
    # the bench, so games already missed are not double-counted.
    po_delta, out_po = {}, []
    if g.HOME_WIN.isna().any():
        out_po = season_outs(season, g, cutoff)
        for t, (dfull, dpo, pres, pids) in ps.playoff_absences(season, out_po).items():
            if t not in idx:
                continue
            scale = min(1.0, _current_share(season, pids, cutoff) / pres) if pres > 0 else 0.0
            net[idx[t]] += dfull * scale                   # rest of the regular season (and carried into net_s)
            po_delta[t] = dpo - dfull * scale              # playoffs: the full absence
            if TOP7_LIVE:
                # the live rotation gap already drops the part of his minutes the filter no longer
                # expects, so only the remaining part of the rotation-gap change is added here
                po_delta[t] = dfull * (1.0 - scale) + (dpo - dfull) * scale
    for t, v in (bump or {}).items():
        if t in idx:
            net[idx[t]] += v
    frac_left = len(left) / max(1, len(g))
    sdmap = _pre_net_sd(pre)
    nsd = np.array([sdmap.get(t, 2.8) for t in teams]) * frac_left ** (0.5 * sd_pow)
    rng = np.random.default_rng(seed)
    net_s = net[None, :] + rng.standard_normal((n_sims, len(teams))) * nsd[None, :]
    sched = left[left.HOME.isin(idx) & left.AWAY.isin(idx)]
    h = sched.HOME.map(idx).to_numpy(); a = sched.AWAY.map(idx).to_numpy()
    wins = np.tile(wins0, (n_sims, 1))
    if len(h):
        p_home = norm.cdf((net_s[:, h] - net_s[:, a] + pi.HOME_COURT_ADV) / pi.GAME_MARGIN_SD)
        hw = rng.random((n_sims, len(h))) < p_home
        for j in range(len(h)):
            wins[hw[:, j], h[j]] += 1
            wins[~hw[:, j], a[j]] += 1
    p_top8 = ps.playoff_odds(teams, wins)          # kept for the backtest (scored on top 8)
    top7 = playoff_gap(season, cutoff)

    pr_ = ps.ms.load(season)
    team_of = dict(zip(pr_.name.map(pi.norm_name), pr_.team))
    ro = ps.round_odds(teams, wins, net_s, top7=top7, po_delta=po_delta)
    conf = np.array([pi.CONFERENCE.get(t, "E") for t in teams])
    p6 = np.zeros(len(teams))
    for c in ("E", "W"):
        cols = np.where(conf == c)[0]
        order = np.argsort(-wins[:, cols], axis=1)
        top = np.zeros((n_sims, len(cols)), dtype=bool)
        top[np.arange(n_sims)[:, None], order[:, :6]] = True
        p6[cols] = top.mean(axis=0)
    p_po, p_ch = ro["playoff"], ro["champ"]       # play-in aware (2026-11-16)
    gp = wins0 + loss0
    # total wins = banked + simulated remaining (losses implied by games played)
    return pd.DataFrame({"season": season, "date": cutoff, "team": teams, "w": wins0, "l": loss0,
                         "proj_wins": wins.mean(axis=0).round(1),
                         "p10": np.percentile(wins, 10, axis=0).astype(int),
                         "p90": np.percentile(wins, 90, axis=0).astype(int),
                         "p_playoff": p_po.round(3), "p_top6": p6.round(3), "p_champ": p_ch.round(4),
                         "pre_p_playoff": [float(pre.p_playoff[t]) for t in teams],
                         "pre_p_champ": [float(pre.p_champ[t]) for t in teams],
                         "net_now": net.round(2), "gp": gp, "p_top8": p_top8.round(3),
                         "p_playin": ro["playin"].round(3), "p_r2": ro["r2"].round(3), "p_cf": ro["cf"].round(3),
                         "p_finals": ro["finals"].round(4),
                         # playoff strength for the site's interactive bracket: net now + rotation blend
                         "net_po": (net + np.array([ps.PLAYOFF_TOP7_W * top7.get(t, 0.0) + po_delta.get(t, 0.0)
                                                    for t in teams])).round(2),
                         "po_out": [", ".join(n for n in out_po if team_of.get(pi.norm_name(n)) == t) for t in teams]})


BUMP = 1.5


def title_sensitivity(season, cutoff, base):
    """Per-team title odds with that team's net moved +/-BUMP (same seed: common random numbers),
    so the trade finder can move a team's odds along its OWN curve instead of a cross-team fit."""
    rows = []
    b0 = base.set_index("team").p_champ
    for t in base.team:
        up = simulate_from(season, cutoff, bump={t: BUMP}).set_index("team").p_champ[t]
        dn = simulate_from(season, cutoff, bump={t: -BUMP}).set_index("team").p_champ[t]
        rows.append({"team": t, "bump": BUMP, "p_champ": float(b0[t]), "p_up": float(up), "p_down": float(dn)})
    return pd.DataFrame(rows)


def _actual_top8(g):
    w = {}
    for h, a, hw in zip(g.HOME, g.AWAY, g.HOME_WIN):
        if hw == hw:
            w[h if hw else a] = w.get(h if hw else a, 0) + 1
            w.setdefault(a if hw else h, w.get(a if hw else h, 0))
    made = {}
    for c in ("E", "W"):
        ts = sorted([t for t in w if pi.CONFERENCE.get(t, "E") == c], key=lambda t: -w[t])
        for i, t in enumerate(ts):
            made[t] = int(i < 8)
    return w, made


def backtest(seasons=range(2019, 2027), fracs=(0.25, 0.5, 0.75)):
    grid = [(dw, sp) for dw in (0.0, 0.5, 0.78, 1.0) for sp in (0.0, 1.0, 2.0)]
    res = []
    for s in seasons:
        try:
            g, pre, daily = _inputs(s)
        except FileNotFoundError:
            continue
        w_final, made = _actual_top8(g)
        dates = sorted(g.DATE.unique())
        for f in fracs:
            cut = dates[int(f * len(dates))]
            for dw, sp in grid:
                o = simulate_from(s, cut, delta_w=dw, sd_pow=sp, n_sims=1500)
                o = o[o.team.isin(made)]
                y = o.team.map(made).values
                res.append({"season": s, "frac": f, "dw": dw, "sp": sp,
                            "brier": float(np.mean((o.p_top8.values - y) ** 2)),
                            "logloss": float(-np.mean(y * np.log(o.p_top8.clip(.005, .995)) +
                                                      (1 - y) * np.log(1 - o.p_top8.clip(.005, .995)))),
                            "rmse": float(np.sqrt(np.mean((o.proj_wins.values - o.team.map(w_final).values) ** 2))),
                            "cov80": float(np.mean((o.p10.values <= o.team.map(w_final).values) &
                                                   (o.team.map(w_final).values <= o.p90.values)))})
        print(f"  {s} done", flush=True)
    R = pd.DataFrame(res)
    T = R.groupby(["dw", "sp"])[["brier", "logloss", "rmse", "cov80"]].mean().round(4)
    print(T.to_string())
    print(R.groupby(["frac", "dw", "sp"])[["brier", "rmse", "cov80"]].mean().round(4)
          .loc[(slice(None), [0.0, 1.0], [0.0, 1.0]), :].to_string())
    R.to_csv(CACHE / "live_odds_backtest.csv", index=False)
    return R


HIST_COLS = ["date", "team", "proj_wins", "p10", "p90", "p_playoff", "p_champ"]


def _prior_history(season):
    """Yesterday's history from the PUBLISHED site data (dashboard/data/data.js): CI runs
    keep no files between days, but each run checks out the data.js the last run wrote."""
    import json
    dj = CACHE.parent / "dashboard" / "data" / "data.js"
    try:
        t = dj.read_text()
        H = json.loads(t[t.index("{"): t.rindex("}") + 1]).get("liveOddsHistory") or {}
    except Exception:
        return pd.DataFrame(columns=HIST_COLS)
    if H.get("season") != season:
        return pd.DataFrame(columns=HIST_COLS)
    rows = [{"date": d, "team": tm, "proj_wins": v[0], "p10": v[1], "p90": v[2], "p_playoff": v[3], "p_champ": v[4]}
            for tm, vals in H.get("teams", {}).items() for d, v in zip(H.get("dates", []), vals) if v]
    return pd.DataFrame(rows, columns=HIST_COLS)


def history(season, today, today_df):
    """Daily odds history -> cache/live_odds_history_{s}.csv. Carries the published history
    forward and adds today; the first time, backfills every game day so far (fewer sims)."""
    prev = _prior_history(season)
    g, _, _ = _inputs(season)
    if prev.empty:
        days = sorted(d for d in g[g.HOME_WIN.notna()].DATE.unique() if d < today)
        frames = []
        for d in days:
            frames.append(simulate_from(season, d, n_sims=1500)[HIST_COLS])
        prev = pd.concat(frames, ignore_index=True) if frames else pd.DataFrame(columns=HIST_COLS)
        print(f"  live odds history: backfilled {len(days)} days")
    H = pd.concat([prev[prev.date != today], today_df[HIST_COLS]], ignore_index=True).sort_values(["date", "team"])
    H.to_csv(CACHE / f"live_odds_history_{season}.csv", index=False)
    return H


def main():
    if "--backtest" in sys.argv:
        backtest(); return
    season = int(next((a for a in sys.argv[1:] if a.isdigit()), 2027))
    g, _, _ = _inputs(season)
    today = g[g.HOME_WIN.isna()].DATE.min() if g.HOME_WIN.isna().any() else g.DATE.max()
    o = simulate_from(season, today)
    out = CACHE / f"live_odds_{season}.csv"
    o.to_csv(out, index=False)
    if "--no-sensitivity" not in sys.argv:
        sens = title_sensitivity(season, today, o)
        sens.to_csv(CACHE / f"live_title_sensitivity_{season}.csv", index=False)
        print(f"  title sensitivity (+/-{BUMP} net): {len(sens)} teams")
    H = history(season, today, o)
    print(f"  live odds history: {H.date.nunique()} days")
    top = o.sort_values("p_champ", ascending=False).head(5)
    print(f"live odds {season} as of {today} ({int(o.gp.sum() / 2)} games played): title "
          + ", ".join(f"{t} {p:.1%}" for t, p in zip(top.team, top.p_champ)) + f" -> {out}")


if __name__ == "__main__":
    main()
