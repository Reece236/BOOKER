"""
BOOKER preseason win-forecast model.

Before a season starts we know each team's roster (and projected minutes) but none
of its results. NO REALIZED MINUTES (2026-10): every team aggregate -- both rating arms,
the uncertainty bands and the playoff top-7 blend -- weights players by PROJECTED
minutes shares on PROJECTED rosters (forecast.minutes_share: opening rotations for past
seasons, ESPN rosters for the live one), never the minutes they went on to play or the
team they finished the season on. Ratings are prior-only: BookerFormer row s-1
(rating through s-1) aged one year, and the enhanced ridge fit on seasons < s. We estimate every player's impact from prior seasons only
(box-prior-blended RAPM, recency-weighted, aged to the target season), roll the
roster up to a predicted team net rating, and:

  * map net -> expected wins with the learned linear map, and
  * Monte-Carlo simulate the full schedule (per-game win prob from the net-rating
    margin + home court) to get a win-total distribution and playoff odds.

Outputs cache/preseason_{season}.csv and a combined cache/preseason_all.csv:
    season, team, pred_net, proj_wins, sim_mean, sim_sd, p10, p50, p90,
    p_playoff, actual_wins
"""
from pathlib import Path

import os

import numpy as np
import pandas as pd
from scipy.stats import norm

from . import minutes_share as ms
from . import player_impacts as pi
from . import uncertainty as unc

# NOTE (2026-10 audit): this used to be a single try-block importing enhanced_impacts
# together with bayesian_matchup (PyMC). bayesian_matchup fails to import in the project
# env, so `ei` was ALWAYS None and the "enhanced" arm silently ran the plain ridge path.
# Every validated preseason number was produced by plain ridge -> keep that arm.

CACHE = pi.CACHE
N_SIMS = 4000
SEASONS = range(2018, 2028)


_BK_CACHE = {}


def _booker_aged_nets(data, season):
    """{abbr: net} from the BookerFormer (bible-prior) ratings CSV with ONE year of
    the quadratic age curve applied -- the ratings carry no aging, so a 21-year-old's
    growth and a 35-year-old's decline were ignored (the biggest historical preseason
    misses are exactly these). Returns None if the season isn't in the ratings file."""
    if "df" not in _BK_CACHE:
        if not RATINGS.exists():
            _BK_CACHE["df"] = None
        else:
            r = pd.read_csv(RATINGS)
            a = unc.attach_attrs(r.drop_duplicates("PLAYER_ID", keep="last"))
            _BK_CACHE["df"] = r
            _BK_CACHE["age_ref"] = {int(p): (int(s), float(ag)) for p, s, ag in
                                    zip(a.PLAYER_ID, a.season, a.age) if pd.notna(ag)}
    r = _BK_CACHE["df"]
    # prior-only: the rating THROUGH season-1 (row season-1), aged one year
    if r is None or (season - 1) not in set(r.season):
        return None
    g = pi.ratings_through(season - 1, r)
    imp = {}
    cfs = (g.carried_from if "carried_from" in g.columns else pd.Series(np.nan, index=g.index))
    for pid, v, cf in zip(g.PLAYER_ID, g.impact_total, cfs):
        ar = _BK_CACHE["age_ref"].get(int(pid))
        if ar is not None:
            a1 = ar[1] + (season - ar[0])
            # short-season fallback rows were fit through carried_from (s-2/s-3): age the
            # full gap, not one year (2026-10-22b)
            yrs = (season - int(cf)) if cf == cf else 1
            v = v + pi.AGE_QUAD * ((a1 - pi.AGE_PEAK) ** 2 - (a1 - yrs - pi.AGE_PEAK) ** 2)
        imp[int(pid)] = float(v)
    return ms.team_nets(_bump(imp, data, season), season)


# Second-year top-10 picks develop more than the age curve gives them (plan
# docs/preregistrations/2026-12-19-sophomore-top10-preseason.md): rating points added to each such
# player in both arms. Same constant as the in-season filter's SOPH_TOP10_BUMP.
SOPH_TOP10_BUMP = float(os.environ.get("PRESEASON_SOPH_BUMP", 0.0))
_SOPH = {}


def soph_top10(data, season):
    """Player ids in their second NBA season in `season` who were drafted in the top 10
    (draft year = season - 2); name join as sequential._draft_picks."""
    if season in _SOPH:
        return _SOPH[season]
    p = CACHE / "draft_history.csv"
    out = set()
    if p.exists():
        dh = pd.read_csv(p)
        dh = dh[(dh.draft_year == season - 2) & (dh.pick <= 10)]
        want = {pi.norm_name(n) for n in dh.player}
        for ss in sorted(data.PLAYERS):
            if ss > season:
                continue
            for pid, nm in zip(data.PLAYERS[ss].PLAYER_ID, data.PLAYERS[ss].NAME):
                if pi.norm_name(nm) in want:
                    out.add(int(pid))
    _SOPH[season] = out
    return out


# A team-changer's offense travels worse than a stayer's (plan
# docs/preregistrations/2026-12-19-mover-offense-preseason.md): movers get (lambda - 1) x offense.
MOVER_OFF = os.environ.get("PRESEASON_MOVER_OFF", "0") == "1"
_MOV = {}


def mover_lambda(data, season):
    """Walk-forward ratio of the movers' to the stayers' slope of next-season O-RAPM on offensive
    rating, from pairs whose outcome season is before `season` (>= 1000 min both seasons). 1.0 until
    three outcome seasons exist; clipped to [0.4, 1.0]."""
    key = ("lam", season)
    if key in _MOV:
        return _MOV[key]
    lam = 1.0
    odp = CACHE / "od_rapm.csv"
    if RATINGS.exists() and odp.exists():
        r = pd.read_csv(RATINGS); od = pd.read_csv(odp)
        rows = []
        for t in sorted(set(r.season)):
            if t + 1 >= season or t not in data.PLAYERS or t + 1 not in data.PLAYERS:
                continue
            m0 = dict(zip(data.PLAYERS[t].PLAYER_ID, data.PLAYERS[t].MINUTES)); m1 = dict(zip(data.PLAYERS[t + 1].PLAYER_ID, data.PLAYERS[t + 1].MINUTES))
            t0 = dict(zip(data.PLAYERS[t].PLAYER_ID, data.PLAYERS[t].TEAM_ID)); t1 = dict(zip(data.PLAYERS[t + 1].PLAYER_ID, data.PLAYERS[t + 1].TEAM_ID))
            o1 = od[od.season == t + 1].set_index("PLAYER_ID").o_rapm.to_dict()
            g = r[r.season == t]
            for p, o in zip(g.PLAYER_ID, g.impact_off):
                if m0.get(p, 0) >= 1000 and m1.get(p, 0) >= 1000 and p in o1:
                    rows.append((t, o, o1[p], int(t0.get(p) != t1.get(p))))
        d = pd.DataFrame(rows, columns=["t", "off", "y", "moved"])
        if d.t.nunique() >= 3 and (d.moved == 1).sum() >= 60:
            sm = np.polyfit(d.off[d.moved == 1], d.y[d.moved == 1], 1)[0]
            ss = np.polyfit(d.off[d.moved == 0], d.y[d.moved == 0], 1)[0]
            lam = float(np.clip(sm / ss, 0.4, 1.0)) if ss > 0 else 1.0
    _MOV[key] = lam
    return lam


def mover_shift(data, season):
    """{pid: (lambda - 1) x impact_off} for players whose projected team differs from last season's."""
    key = ("shift", season)
    if key in _MOV:
        return _MOV[key]
    out = {}
    lam = mover_lambda(data, season)
    if lam < 1.0 and (season - 1) in data.PLAYERS and RATINGS.exists():
        g = pi.ratings_through(season - 1, pd.read_csv(RATINGS))
        off = dict(zip(g.PLAYER_ID.astype(int), g.impact_off))
        ab = dict(zip(data.TEAMS[season - 1].TEAM_ID, data.TEAMS[season - 1].ABBR))
        pp = data.PLAYERS[season - 1].sort_values("MINUTES")
        prev = {int(p): ab.get(t) for p, t in zip(pp.PLAYER_ID, pp.TEAM_ID)}
        proj = ms.load(season)
        for p, t in zip(proj.PLAYER_ID.astype(int), proj.team):
            if p in off and p in prev and prev[p] != t:
                out[p] = (lam - 1.0) * off[p]
    _MOV[key] = out
    return out


# Empirical age correction on top of the quadratic curve (plan
# docs/preregistrations/2026-12-19-age-curve-preseason.md).
AGE_FIX = os.environ.get("PRESEASON_AGE_FIX", "0") == "1"
AGE_EDGES = [21, 23, 26, 29, 32]          # buckets: <=21, 22-23, 24-26, 27-29, 30-32, 33+


def _age_panel():
    """One row per (player, season s): prior rating aged with the quadratic curve, age in s."""
    if "panel" in _MOV:
        return _MOV["panel"]
    r = pd.read_csv(RATINGS)
    rows = []
    for s in range(int(r.season.min()) + 1, int(r.season.max()) + 2):
        g = pi.ratings_through(s - 1, r)
        a = unc.attach_attrs(g[["player", "season"]].assign(minutes=g.minutes))
        age = a.age.values + (s - g.season.values)
        aged = g.impact_total.values + pi.AGE_QUAD * ((age - pi.AGE_PEAK) ** 2 - (age - 1 - pi.AGE_PEAK) ** 2)
        rows.append(pd.DataFrame({"PLAYER_ID": g.PLAYER_ID.values, "season": s, "age": age, "aged": aged}))
    P = pd.concat(rows).dropna(subset=["age"])
    P["bucket"] = np.searchsorted(AGE_EDGES, P.age.round().astype(int), side="left")
    _MOV["panel"] = P
    return P


def age_deltas(season):
    """Walk-forward {bucket: rating-point correction} from outcome seasons before `season`."""
    key = ("age", season)
    if key in _MOV:
        return _MOV[key]
    out = {}
    prp = CACHE / "pure_rapm.csv"
    if RATINGS.exists() and prp.exists():
        pr = pd.read_csv(prp)
        d = _age_panel().merge(pr[pr.minutes >= 500][["PLAYER_ID", "season", "pure_rapm"]], on=["PLAYER_ID", "season"])
        d = d[d.season < season]
        if d.season.nunique() >= 3:
            b, a0 = np.polyfit(d.aged, d.pure_rapm, 1)
            res = d.pure_rapm - (a0 + b * d.aged)
            for k, g in res.groupby(d.bucket):
                out[int(k)] = float(g.mean() / b * len(g) / (len(g) + 100.0))
    _MOV[key] = out
    return out


def age_shift(season):
    key = ("ageshift", season)
    if key not in _MOV:
        dl = age_deltas(season)
        P = _age_panel(); P = P[P.season == season]
        _MOV[key] = {int(p): dl.get(int(k), 0.0) for p, k in zip(P.PLAYER_ID, P.bucket)} if dl else {}
    return _MOV[key]


# Flat first-season penalty for team-changers (plan
# docs/preregistrations/2026-12-19-mover-penalty-preseason.md).
MOVER_PEN = os.environ.get("PRESEASON_MOVER_PEN", "0") == "1"


def movers(data, season):
    """Player ids whose projected team for `season` differs from their team in season - 1."""
    key = ("movers", season)
    if key not in _MOV:
        out = set()
        if (season - 1) in data.PLAYERS:
            ab = dict(zip(data.TEAMS[season - 1].TEAM_ID, data.TEAMS[season - 1].ABBR))
            pp = data.PLAYERS[season - 1].sort_values("MINUTES")
            prev = {int(p): ab.get(t) for p, t in zip(pp.PLAYER_ID, pp.TEAM_ID)}
            proj = ms.load(season)
            out = {int(p) for p, t in zip(proj.PLAYER_ID.astype(int), proj.team) if prev.get(int(p)) is not None and prev[int(p)] != t}
        _MOV[key] = out
    return _MOV[key]


def mover_penalty(data, season):
    """Walk-forward rating-point shift for movers, from outcome seasons before `season`."""
    key = ("pen", season)
    if key in _MOV:
        return _MOV[key]
    pen = 0.0
    prp = CACHE / "pure_rapm.csv"
    if RATINGS.exists() and prp.exists():
        pr = pd.read_csv(prp)
        d = _age_panel().merge(pr[pr.minutes >= 500][["PLAYER_ID", "season", "pure_rapm"]], on=["PLAYER_ID", "season"])
        d = d[d.season < season]
        if d.season.nunique() >= 3:
            mv = np.array([int(p) in movers(data, int(s_)) for p, s_ in zip(d.PLAYER_ID, d.season)])
            b, a0 = np.polyfit(d.aged, d.pure_rapm, 1)
            res = (d.pure_rapm - (a0 + b * d.aged)).to_numpy()
            n = int(mv.sum())
            if n >= 30:
                pen = float((res[mv].mean() - res[~mv].mean()) / b * n / (n + 100.0))
    _MOV[key] = pen
    return pen


def _bump(imp, data, season):
    if SOPH_TOP10_BUMP:
        for pid in soph_top10(data, season):
            if pid in imp:
                imp[pid] = imp[pid] + SOPH_TOP10_BUMP
    if MOVER_PEN:
        pen = mover_penalty(data, season)
        if pen:
            for pid in movers(data, season):
                if pid in imp:
                    imp[pid] = imp[pid] + pen
    if AGE_FIX:
        for pid, dv in age_shift(season).items():
            if pid in imp:
                imp[pid] = imp[pid] + dv
    if MOVER_OFF:
        for pid, dv in mover_shift(data, season).items():
            if pid in imp:
                imp[pid] = imp[pid] + dv
    return imp


def team_nets(data, season):
    """Predicted net rating per team abbreviation for `season` (prior-only).

    ENSEMBLE of two independent engines, averaged 50/50 in net space (OOS 2018-2026:
    schedule-sim wins RMSE 7.52 -> 7.37, better in 7 of 9 seasons): the enhanced-ridge
    path below + age-adjusted BookerFormer ratings (_booker_aged_nets)."""
    train = pi.prior_train_seasons(data, season)
    proj = ms.load(season)
    if not train or proj.empty:
        return None, None, None
    # ridge arm (box-prior ridge RAPM on seasons < s -- the arm that was actually
    # validated, see import note), aged to the target season, aggregated over the
    # PROJECTED roster with PROJECTED minutes shares.
    alpha = pi.pick_alpha(data, train)
    impact, _, last_age = pi.build_impacts(data, train, season, alpha)
    pids = set(proj.PLAYER_ID.astype(int))
    imp = _bump({p: pi.aged_value(impact, p, last_age, season) for p in pids if p in impact}, data, season)
    nets = ms.team_nets(imp, season, proj=proj)
    bk = _booker_aged_nets(data, season)
    if bk:
        nets = {t: (0.5 * v + 0.5 * bk[t]) if t in bk else v for t, v in nets.items()}
    k, c = pi.fit_net_to_wins(data, train)
    return nets, k, c


def simulate(nets, schedule, net_sd=None, n_sims=N_SIMS, seed=7):
    """Simulate a season's win totals. Two variance sources:
      * within-season binomial -- independent per-game coin flips, and
      * a CORRELATED per-season net-rating shock per team (`net_sd`) that moves ALL
        of a team's ~82 games together (rating uncertainty + roster fragility +
        systematic error).
    The old sim had only the first term, so a team's TRUE net was treated as known and
    the bands covered ~50% of outcomes. The correlated shock is what fattens the
    win-total distribution to the observed ~8.8-win spread (target 80% coverage)."""
    teams = sorted(nets)
    idx = {t: i for i, t in enumerate(teams)}
    sched = schedule[schedule.HOME.isin(idx) & schedule.AWAY.isin(idx)]
    h = sched.HOME.map(idx).to_numpy()
    a = sched.AWAY.map(idx).to_numpy()
    net = np.array([nets[t] for t in teams])

    rng = np.random.default_rng(seed)
    if net_sd:
        seen = [v for v in net_sd.values() if v == v]
        fill = float(np.mean(seen)) if seen else 0.0
        nsd = np.array([net_sd.get(t, fill) for t in teams])
    else:
        nsd = np.zeros(len(teams))
    # per-sim team net (one correlated shock per team-season), then per-sim per-game
    # home win prob from that sim's margins.
    z = rng.standard_normal((n_sims, len(teams)))
    net_s = net[None, :] + z * nsd[None, :]                       # [S, T]
    margin = net_s[:, h] - net_s[:, a] + pi.HOME_COURT_ADV        # [S, G]
    p_home = norm.cdf(margin / pi.GAME_MARGIN_SD)
    home_win = rng.random((n_sims, len(h))) < p_home
    wins = np.zeros((n_sims, len(teams)), dtype=np.int32)
    for g in range(len(h)):
        wins[home_win[:, g], h[g]] += 1
        wins[~home_win[:, g], a[g]] += 1
    return teams, wins, net_s


def _series_p(pg):
    """P(win a best-of-7 series | per-game win prob pg). Closed form: win 4 before opp."""
    q = 1.0 - pg
    return pg ** 4 * (1 + 4 * q + 10 * q * q + 20 * q * q * q)


# playoff-series home edge: higher seed hosts 4 of 7 -> a small net bump (pts/100).
SERIES_HCA = 0.18
# per-series matchup/health uncertainty (net pts): a team doesn't play to its exact
# regular-season net every series (matchups, rotations tighten, injuries). Calibrated
# against 179 completed playoff series 2015-2026: better-net team won 57/70/74/89% at
# net gaps 0-2/2-4/4-7/7+, and 4.2 is the log-loss optimum (0.572; sd=0 gives 0.579,
# sd=7 is worse again) -- so favorites' series odds are honest, not amplified.
SERIES_SD = 4.2


# rotations shorten in the playoffs: a team is its top ~7 guys, not its full bench.
# Blend 40% of a top-7-by-minutes roster net into the playoff gap. Validated on 134
# series 2018-2026: closed-form series log-loss 0.601 -> 0.553 (honest per-fold
# weight 0.561), better in 6 of 9 seasons; every K in 6..10 beats the full roster.
PLAYOFF_TOP7_W = 0.4


TOP7_CAP = None       # max playoff share of one player in the top-7 rescale (None = uncapped)


def _fill_five(shares, cap=None):
    """Scale shares to sum to 5; with `cap`, no share exceeds it (the excess is re-spread over the
    uncapped players)."""
    w = np.asarray(shares, float)
    if w.sum() <= 0:
        return w
    out = w * (5.0 / w.sum())
    if cap is None:
        return out
    fixed = np.zeros(len(w), bool)
    for _ in range(len(w)):
        over = (out > cap + 1e-12) & ~fixed
        if not over.any():
            break
        fixed |= over
        free = ~fixed
        rem = 5.0 - cap * fixed.sum()
        out = np.where(fixed, cap, w * (rem / w[free].sum()) if free.any() and w[free].sum() > 0 else cap)
    return out


def rotation_gap(shares, ratings, cap=None, k=7):
    """top-k net minus full-roster net (both scaled to five slots). Inputs ordered or not."""
    w = np.asarray(shares, float); v = np.asarray(ratings, float)
    o = np.argsort(-w)
    full = float((v * _fill_five(w)).sum()) if w.sum() > 0 else 0.0
    top = o[:k]
    return float((v[top] * _fill_five(w[top], cap)).sum()) - full


def top7_adjust(season, cap="default"):
    """{abbr: top7_net - full_net}: rotation shortening, from the PROJECTED minutes
    shares (top 7 by projected share) and prior-only ratings (row season-1). The old
    version ranked by the minutes players actually played that season."""
    if not RATINGS.exists():
        return {}
    cap = TOP7_CAP if cap == "default" else cap
    r = pd.read_csv(RATINGS)
    r1 = pi.ratings_through(season - 1, r)
    imp = dict(zip(r1.PLAYER_ID, r1.impact_total))
    proj = ms.load(season)
    ud = ms.unrated_default(season)
    adj = {}
    for ab, g in proj.groupby("team"):
        v = g.PLAYER_ID.map(lambda p: imp.get(int(p), ud)).to_numpy(float)
        adj[ab] = rotation_gap(g.proj_pres.to_numpy(float), v, cap)
    return adj


def top7_adjust_live(season, cutoff, cap=None):
    """Same gap from the in-season filter (forecast/sequential.py): each team's players at its latest
    game on or before `cutoff` (pre-game rating o + d and expected share). {} when the filter has no
    rows yet (preseason) -> callers fall back to top7_adjust."""
    p = CACHE / f"seq_players_{season}.parquet"
    if not p.exists():
        return {}
    S = pd.read_parquet(p, columns=["date", "PLAYER_ID", "team", "o", "d", "share"])
    S = S[S.date <= cutoff]
    if not len(S):
        return {}
    adj = {}
    for ab, g in S.groupby("team"):
        g = g[g.date == g.date.max()]
        adj[ab] = rotation_gap(g.share.to_numpy(float), (g.o + g.d).to_numpy(float), cap)
    return adj


def proj_ratings_frame(ratings, season):
    """Pseudo ratings frame for unc.team_net_sd: projected roster + projected minutes,
    rating sd from the prior-only row (season-1); unrated players get the median sd."""
    proj = ms.load(season)
    r = pi.ratings_through(season - 1, ratings).set_index("PLAYER_ID")
    so = proj.PLAYER_ID.map(r.sd_off).fillna(r.sd_off.median() if len(r) else 2.0)
    sd = proj.PLAYER_ID.map(r.sd_def).fillna(r.sd_def.median() if len(r) else 2.0)
    return pd.DataFrame({"season": season, "team": proj.team, "minutes": proj.proj_minutes,
                         "sd_off": so.values, "sd_def": sd.values})


def title_odds(teams, wins, net_s, seed=11, top7=None):
    """P(win the title) per team: seed each sim's teams by conference wins, then run
    the 8-team bracket per conference + Finals as best-of-7 series whose per-game prob
    comes from that sim's (shock-included) net ratings + a higher-seed home edge + a
    per-series matchup shock. Uses the SAME per-sim net draw as the win totals.
    `top7` = {abbr: top7_net - full_net} rotation-shortening adjustment (see above)."""
    conf = np.array([pi.CONFERENCE.get(t, "E") for t in teams])
    ei = np.where(conf == "E")[0]
    wi = np.where(conf == "W")[0]
    n_sims = wins.shape[0]
    rng = np.random.default_rng(seed)
    champ = np.zeros(len(teams))
    sd = pi.GAME_MARGIN_SD
    BRACKET = [(0, 7), (3, 4), (2, 5), (1, 6)]     # 1-8 seeding (keeps 1 & 2 apart)
    adj = np.array([PLAYOFF_TOP7_W * (top7 or {}).get(t, 0.0) for t in teams])

    def play(a, b):                                 # higher seed = a; returns winner idx
        shock = rng.normal(0.0, SERIES_SD)          # per-series matchup/health variance
        gap = (net_s[s, a] + adj[a]) - (net_s[s, b] + adj[b])
        pg = norm.cdf((gap + SERIES_HCA + shock) / sd)
        return a if rng.random() < _series_p(pg) else b

    def hi(x, y):   # HCA = better record, tie -> net (actual NBA rule, incl. Finals)
        return ((x, y) if (wins[s, x], net_s[s, x]) >= (wins[s, y], net_s[s, y])
                else (y, x))

    for s in range(n_sims):
        finalists = []
        for cols in (ei, wi):
            if len(cols) < 8:
                continue
            seeds = cols[np.argsort(-wins[s, cols])][:8]     # top 8 by wins this sim
            r8 = [play(seeds[i], seeds[j]) for i, j in BRACKET]
            r4 = [play(*hi(r8[0], r8[1])), play(*hi(r8[2], r8[3]))]
            finalists.append(play(*hi(r4[0], r4[1])))
        if len(finalists) == 2:
            champ[play(*hi(finalists[0], finalists[1]))] += 1
    return champ / n_sims


def playoff_absences(season, out_names):
    """{abbr: playoff-strength change} for players who will miss the postseason (CBS: out for the
    season, or a return date after the regular season). His projected presence goes to the bench
    (players outside the healthy top 7, in proportion to their minutes), which moves the full-roster
    net; the top-7 rotation blend is recomputed without him. Same prior-only ratings and projected
    shares as top7_adjust. Returns {abbr: (delta_full, delta_full + PLAYOFF_TOP7_W * (gap_without -
    gap_with), projected presence removed, player ids)}."""
    if not out_names or not RATINGS.exists():
        return {}
    r1 = pi.ratings_through(season - 1, pd.read_csv(RATINGS))
    imp = dict(zip(r1.PLAYER_ID, r1.impact_total))
    proj = ms.load(season)
    ud = ms.unrated_default(season)
    out = {pi.norm_name(n) for n in out_names}
    res = {}
    for ab, g in proj.groupby("team"):
        g = g.sort_values("proj_pres", ascending=False)
        gone = g.name.map(pi.norm_name).isin(out)
        if not gone.any():
            continue
        v = g.PLAYER_ID.map(lambda p: imp.get(int(p), ud))

        def net(gg, vv):
            tm = gg.proj_pres.sum()
            return float((vv * gg.proj_pres * (5.0 / tm)).sum()) if tm > 0 else 0.0
        full0, gap0 = net(g, v), net(g.head(7), v.head(7)) - net(g, v)
        g2, v2 = g[~gone].copy(), v[~gone]
        bench = g2.index[7:]
        miss = float(g[gone].proj_pres.sum())
        if len(bench) and g2.loc[bench, "proj_pres"].sum() > 0:
            g2.loc[bench, "proj_pres"] *= 1 + miss / g2.loc[bench, "proj_pres"].sum()
        full1 = net(g2, v2)
        gap1 = net(g2.head(7), v2.head(7)) - full1
        res[ab] = (full1 - full0, (full1 - full0) + PLAYOFF_TOP7_W * (gap1 - gap0),
                   miss, g[gone].PLAYER_ID.astype(int).tolist())
    return res


def round_odds(teams, wins, net_s, seed=11, top7=None, po_delta=None):
    """Per-team probabilities of every postseason step, with the NBA play-in:
    seeds 7-10 by conference wins (tie -> net); 7 hosts 8 (winner = 7 seed), 9 hosts 10, the
    7/8 loser hosts the 9/10 winner (winner = 8 seed). Play-in games are single games
    (HOME_COURT_ADV, game margin SD); series as title_odds (SERIES_SD shock, SERIES_HCA,
    PLAYOFF_TOP7_W rotation blend). Same per-sim net draw as the win totals.
    Returns {top6, playin, playoff, r2, cf, finals, champ}: arrays over teams."""
    conf = np.array([pi.CONFERENCE.get(t, "E") for t in teams])
    n_sims, n = wins.shape
    rng = np.random.default_rng(seed)
    sd = pi.GAME_MARGIN_SD
    BRACKET = [(0, 7), (3, 4), (2, 5), (1, 6)]
    adj = np.array([PLAYOFF_TOP7_W * (top7 or {}).get(t, 0.0) + (po_delta or {}).get(t, 0.0) for t in teams])
    out = {k: np.zeros(n) for k in ("top6", "playin", "playoff", "r2", "cf", "finals", "champ")}

    def strength(a):
        return net_s[s, a] + adj[a]

    def game(home, away):                           # single play-in game
        return home if rng.random() < norm.cdf((strength(home) - strength(away) + pi.HOME_COURT_ADV) / sd) else away

    def play(a, b):                                 # best of 7, a = higher seed
        shock = rng.normal(0.0, SERIES_SD)
        pg = norm.cdf((strength(a) - strength(b) + SERIES_HCA + shock) / sd)
        return a if rng.random() < _series_p(pg) else b

    def hi(x, y):
        return (x, y) if (wins[s, x], net_s[s, x]) >= (wins[s, y], net_s[s, y]) else (y, x)

    for s in range(n_sims):
        finalists = []
        for c in ("E", "W"):
            cols = np.where(conf == c)[0]
            if len(cols) < 10:
                continue
            order = cols[np.lexsort((-net_s[s, cols], -wins[s, cols]))][:10]
            out["top6"][order[:6]] += 1
            out["playin"][order[6:10]] += 1
            w78 = game(order[6], order[7]); l78 = order[7] if w78 == order[6] else order[6]
            w910 = game(order[8], order[9])
            eighth = game(l78, w910)
            seeds = list(order[:6]) + [w78, eighth]
            out["playoff"][seeds] += 1
            r8 = [play(seeds[i], seeds[j]) for i, j in BRACKET]
            out["r2"][r8] += 1
            r4 = [play(*hi(r8[0], r8[1])), play(*hi(r8[2], r8[3]))]
            out["cf"][r4] += 1
            f = play(*hi(r4[0], r4[1]))
            out["finals"][f] += 1
            finalists.append(f)
        if len(finalists) == 2:
            out["champ"][play(*hi(finalists[0], finalists[1]))] += 1
    return {k: v / n_sims for k, v in out.items()}


def playoff_odds(teams, wins):
    """P(finish top-8 in conference) per team across simulations."""
    conf = np.array([pi.CONFERENCE.get(t, "E") for t in teams])
    p = np.zeros(len(teams))
    for c in ("E", "W"):
        cols = np.where(conf == c)[0]
        if len(cols) == 0:
            continue
        sub = wins[:, cols]
        # rank within conference each sim; top 8 make it
        order = np.argsort(-sub, axis=1)
        made = np.zeros_like(sub, dtype=bool)
        rows = np.arange(sub.shape[0])[:, None]
        made[rows, order[:, :8]] = True
        p[cols] = made.mean(axis=0)
    return p


RATINGS = CACHE.parent / "booker_bookerformer_ratings.csv"
TARGET_COVERAGE = 0.80


def run_season(data, season, ratings=None, net_scale=1.0, precomp=None):
    nets, k, c = precomp if precomp is not None else team_nets(data, season)
    if nets is None or season not in data.GAMES:
        return None
    sched = data.GAMES[season]
    sched = sched[sched.get("SEASON_TYPE", "Regular Season") == "Regular Season"]
    net_sd = (unc.team_net_sd(proj_ratings_frame(ratings, season), season, net_scale=net_scale)
              if ratings is not None else None)
    teams, wins, net_s = simulate(nets, sched, net_sd=net_sd)
    p_playoff = playoff_odds(teams, wins)
    p_champ = title_odds(teams, wins, net_s, top7=top7_adjust(season))
    actual = {ab: (None if season in data.PARTIAL else data.ACTUAL_WINS.get((ab, season))) for ab in teams}
    rows = []
    for i, t in enumerate(teams):
        w = wins[:, i]
        rows.append({
            "season": season, "team": t,
            "pred_net": round(nets[t], 2),
            "proj_wins": round(k * nets[t] + c, 1),
            "sim_mean": round(w.mean(), 1),
            "sim_sd": round(w.std(), 1),
            "p10": int(np.percentile(w, 10)),
            "p50": int(np.percentile(w, 50)),
            "p90": int(np.percentile(w, 90)),
            "p_playoff": round(float(p_playoff[i]), 3),
            "p_champ": round(float(p_champ[i]), 4),
            "actual_wins": (None if actual[t] is None else int(actual[t])),
        })
    return pd.DataFrame(rows)


def _coverage(cache, ratings, scale):
    """Pooled fraction of historical team-seasons whose actual wins land in [p10,p90]."""
    hit = tot = 0
    for s, (nets, k, c, sched, actual) in cache.items():
        net_sd = unc.team_net_sd(proj_ratings_frame(ratings, s), s, net_scale=scale)
        teams, wins, _ = simulate(nets, sched, net_sd=net_sd)
        for i, t in enumerate(teams):
            aw = actual.get(t)
            if aw is None:
                continue
            p10, p90 = np.percentile(wins[:, i], [10, 90])
            hit += int(p10 <= aw <= p90); tot += 1
    return hit / tot if tot else float("nan")


def calibrate_net_scale(cache, ratings, lo=0.0, hi=6.0, iters=14):
    """Bisection on the global net-shock scale to hit TARGET_COVERAGE. Coverage is
    monotone increasing in scale (deterministic sims, fixed seed), so this converges
    on the smallest scale whose 80% band covers 80% of outcomes."""
    for _ in range(iters):
        mid = (lo + hi) / 2
        if _coverage(cache, ratings, mid) < TARGET_COVERAGE:
            lo = mid          # bands too narrow -> widen
        else:
            hi = mid
    return (lo + hi) / 2


def _shrink_predictions(cache):
    """Walk-forward regression-dilution fix, applied to each season's nets in place.

    The net->wins map (k, c) is learned on REALIZED team nets; applying it to
    PREDICTED nets overshoots at the tails because predictions carry error and
    actual outcomes regress: 2018-2025, teams projected for a .67+ win pct
    under-delivered by ~7 wins even in 82-game seasons (slope of actual on
    projected win pct = 0.79). Fit actual_pct ~ proj_pct on completed PRIOR
    seasons only and shrink each season's nets by the equivalent linear map:
        net' = beta*net + (82*alpha - (1-beta)*c) / k
    This is the fix for 60%+ title favorites: the sim's playoff math is honest
    (SERIES_SD validated on real series), the inflated inputs were not.
    """
    hist = []                                    # (season, proj_pct, actual_pct)
    for s in sorted(cache):
        nets, k, c, sched, actual = cache[s]
        gp = pd.concat([sched.HOME, sched.AWAY]).value_counts()
        tot = sum(v for v in actual.values() if v is not None)
        if tot < 0.95 * len(sched):              # partial season: never fit on it
            continue
        for t, n in nets.items():
            if actual.get(t) is not None and gp.get(t):
                hist.append((s, (k * n + c) / 82.0, actual[t] / gp[t]))
    for s in sorted(cache):
        prior = [(p, a) for (ss, p, a) in hist if ss < s]
        if len(prior) < 60:
            continue                             # not enough history: leave raw
        beta, alpha = np.polyfit([p for p, _ in prior], [a for _, a in prior], 1)
        nets, k, c, sched, actual = cache[s]
        shr = {t: beta * v + (82.0 * alpha - (1.0 - beta) * c) / k
               for t, v in nets.items()}
        cache[s] = (shr, k, c, sched, actual)
        print(f"  pred-shrink {s}: beta {beta:.3f} alpha {alpha:.3f} "
              f"(fit on {len(prior)} prior team-seasons)")


def main():
    data = pi.BookerData()
    ratings = pd.read_csv(RATINGS) if RATINGS.exists() else None
    if ratings is None:
        print("WARNING: ratings CSV missing; team bands will use binomial-only variance")
    # precompute nets/schedule/actuals per season once (the expensive part), so the
    # calibration scale-search only re-runs the cheap numpy sim.
    cache = {}
    for s in SEASONS:
        nets, k, c = team_nets(data, s)
        if nets is None or s not in data.GAMES:
            print(f"season {s}: skipped (insufficient priors or no schedule)")
            continue
        sched = data.GAMES[s]
        sched = sched[sched.get("SEASON_TYPE", "Regular Season") == "Regular Season"]
        actual = {ab: data.ACTUAL_WINS.get((ab, s)) for ab in nets}
        cache[s] = (nets, k, c, sched, actual)

    _shrink_predictions(cache)

    # WALK-FORWARD band calibration (audit finding: one global scale bisected on all seasons
    # made "80% coverage" true by construction). Season s uses the scale fit on COMPLETED
    # seasons < s; the first MIN_CAL completed seasons share the scale fit on themselves
    # and are flagged band_in_sample=1 (excluded from the honest coverage figure).
    MIN_CAL = 3
    def _complete(s):
        nets_, k_, c_, sched_, actual_ = cache[s]
        return sum(v for v in actual_.values() if v is not None) >= 0.95 * len(sched_)
    done = [s for s in sorted(cache) if _complete(s)]
    scales, in_samp = {}, {}
    if ratings is not None and len(done) >= MIN_CAL:
        boot = calibrate_net_scale({s: cache[s] for s in done[:MIN_CAL]}, ratings)
        for s in sorted(cache):
            prior = [x for x in done if x < s]
            if len(prior) < MIN_CAL:
                scales[s], in_samp[s] = boot, 1
            else:
                scales[s], in_samp[s] = calibrate_net_scale({x: cache[x] for x in prior}, ratings), 0
            print(f"  band scale {s}: {scales[s]:.3f}" + (" (in-sample bootstrap)" if in_samp[s] else
                  f" (fit on {len(prior)} prior seasons)"))

    frames = []
    for s, (nets, k, c, sched, actual) in cache.items():
        df = run_season(data, s, ratings=ratings, net_scale=scales.get(s, 1.0), precomp=(nets, k, c))
        df["band_in_sample"] = in_samp.get(s, 1)
        df.to_csv(CACHE / f"preseason_{s}.csv", index=False)
        have = df.actual_wins.notna()
        if have.any():
            rmse = float(np.sqrt(((df.proj_wins[have] - df.actual_wins[have]) ** 2).mean()))
            print(f"season {s}: {len(df)} teams, proj-wins RMSE {rmse:.1f}, "
                  f"mean sim_sd {df.sim_sd.mean():.1f}")
        else:
            print(f"season {s}: {len(df)} teams (no actuals yet)")
        frames.append(df)
    allp = pd.concat(frames, ignore_index=True)
    allp.to_csv(CACHE / "preseason_all.csv", index=False)
    have = allp[allp.actual_wins.notna()]
    cov = float(((have.p10 <= have.actual_wins) & (have.actual_wins <= have.p90)).mean())
    oos = have[have.band_in_sample == 0]
    cov_oos = float(((oos.p10 <= oos.actual_wins) & (oos.actual_wins <= oos.p90)).mean()) if len(oos) else float("nan")
    print(f"wrote preseason_all.csv ({len(allp)} team-seasons); band coverage: pooled "
          f"{100*cov:.0f}% over {len(have)}, WALK-FORWARD {100*cov_oos:.0f}% over {len(oos)} (target 80%)")


if __name__ == "__main__":
    main()
