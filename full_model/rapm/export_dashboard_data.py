"""Export model outputs to a single JS data file the static dashboard loads."""
import json
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
CACHE = HERE / "cache"
DASH = HERE / "dashboard" / "data"
DASH.mkdir(parents=True, exist_ok=True)


def _read(path):
    return pd.read_csv(path) if path.exists() else None


def load_preseason():
    df = _read(CACHE / "preseason_all.csv")
    if df is None:
        return []
    return [{
        "season": int(r.season), "team": r.team,
        "predNet": float(r.pred_net), "projWins": float(r.proj_wins),
        "simMean": float(r.sim_mean), "simSd": float(r.sim_sd),
        "p10": int(r.p10), "p50": int(r.p50), "p90": int(r.p90),
        "pPlayoff": float(r.p_playoff),
        "pChamp": (float(r.p_champ) if hasattr(r, "p_champ") and pd.notna(r.p_champ) else None),
        "actualWins": (None if pd.isna(r.actual_wins) else int(r.actual_wins)),
    } for r in df.itertuples()]


def load_timeline():
    df = _read(CACHE / "inseason_timeline_all.csv")
    if df is None:
        return []
    return [{
        "season": int(r.season), "date": r.date, "frac": float(r.frac),
        "team": r.team, "gp": int(r.games_played), "wtd": int(r.wins_to_date),
        "projFinal": float(r.proj_final), "predNet": float(r.pred_net),
        "actualWins": (None if pd.isna(r.actual_wins) else int(r.actual_wins)),
    } for r in df.itertuples()]


def load_game_metrics():
    df = _read(CACHE / "game_metrics.csv")
    if df is None:
        return []
    out = []
    for r in df.itertuples():
        season = str(r.season)
        label = "Pooled" if season == "POOLED" else f"{int(float(season))-1}-{season[2:4]}"
        row = {"season": (None if season == "POOLED" else int(float(season))),
               "label": label, "games": int(r.games),
               "modelLogloss": _f(r, "model_logloss"), "modelBrier": _f(r, "model_brier"),
               "modelAcc": _f(r, "model_acc"), "marketLogloss": _f(r, "market_logloss"),
               "marketBrier": _f(r, "market_brier"), "marketAcc": _f(r, "market_acc"),
               "marketGames": _i(r, "market_games"),
               "modelLoglossMkt": _f(r, "model_logloss_mkt_games"),
               "modelLoglossPregame": _f(r, "model_logloss_pregame"),
               "roi": _f(r, "roi"), "nBets": _i(r, "n_bets")}
        out.append(row)
    return out


def load_calibration():
    df = _read(CACHE / "game_calibration.csv")
    if df is None:
        return []
    return [{"binMid": float(r.bin_mid), "predMean": float(r.pred_mean),
             "empirical": float(r.empirical), "count": int(r.count)}
            for r in df.itertuples()]


def load_recent_games():
    df = _read(CACHE / "game_predictions_all.csv")
    if df is None:
        return []
    latest = int(df.season.max())
    g = df[df.season == latest].copy()
    return [{
        "season": int(r.season), "date": r.date, "home": r.home, "away": r.away,
        "modelPHome": round(float(r.model_p_home), 3),
        "marketPHome": (None if pd.isna(r.market_p_home) else round(float(r.market_p_home), 3)),
        "homeWin": int(r.home_win),
    } for r in g.itertuples()]


def load_games_and_ratings():
    """FotMob-style match data: every 2026 game (result + model/market pregame
    probs) + the full 2027 schedule (pregame probs from shrunk preseason nets),
    plus per-player per-game ratings (forecast/game_ratings.py) mapped to a
    0-10 scale: r = 6.6 + 1.15*asinh(g/6) -- league-average game 6.6, a +7.6
    (p90) game ~7.9, Jokic's best 2026 games ~9.7, clipped [2, 10]."""
    from scipy.stats import norm as _norm
    from forecast import player_impacts as pi
    games, gid_ix = [], {}
    for s in (2025, 2026, 2027):
        gp = _read(CACHE / f"games_{s}.csv")
        if gp is None:
            continue
        preds = {}
        pr = _read(CACHE / f"game_predictions_{s}.csv")
        if pr is not None:
            for r in pr.itertuples():
                preds[(str(r.date), r.home, r.away)] = (
                    round(float(r.model_p_home), 3),
                    None if pd.isna(r.market_p_home) else round(float(r.market_p_home), 3))
        nets = {}
        ps = _read(CACHE / f"preseason_{s}.csv")
        if ps is not None:
            nets = dict(zip(ps.team, ps.pred_net))
        for r in gp.itertuples():
            done = pd.notna(r.HOME_PTS) and r.HOME_PTS == r.HOME_PTS
            mp, mk = preds.get((str(r.DATE), r.HOME, r.AWAY), (None, None))
            if mp is None and r.HOME in nets and r.AWAY in nets and \
                    getattr(r, "SEASON_TYPE", "Regular Season") == "Regular Season":
                mp = round(float(_norm.cdf((nets[r.HOME] - nets[r.AWAY]
                                            + pi.HOME_COURT_ADV) / pi.GAME_MARGIN_SD)), 3)
            row = {"id": int(r.GAME_ID), "season": int(r.SEASON), "date": str(r.DATE),
                   "home": r.HOME, "away": r.AWAY,
                   "type": ("P" if getattr(r, "SEASON_TYPE", "") == "Playoffs" else "R"),
                   "pHome": mp, "mHome": mk}
            if done:
                row["hPts"] = int(r.HOME_PTS); row["aPts"] = int(r.AWAY_PTS)
            gid_ix[int(r.GAME_ID)] = len(games)
            games.append(row)
    pgr = _read(CACHE / "player_game_ratings.csv")
    player_games = {}
    if pgr is not None:
        r10 = (6.6 + 1.15 * np.arcsinh(pgr.g / 6.0)).clip(2.0, 10.0).round(1)
        # recent seasons carry the rating breakdown for the "why this rating" view:
        # [gi, r10, act, exp, base, k, poss] -- his lineups' net/100, the net the ten players
        # predicted, the rating the game orbits, and the possession shrink weight
        brk = {"act", "exp", "base", "k"} <= set(pgr.columns)
        recent = pgr.season >= 2026
        for i, (pid, gid, v) in enumerate(zip(pgr.PLAYER_ID, pgr.GAME_ID, r10)):
            gi = gid_ix.get(int(gid))
            if gi is not None:
                e = [gi, float(v)]
                if brk and recent.iat[i]:
                    e += [float(pgr.act.iat[i]), float(pgr.exp.iat[i]), float(pgr.base.iat[i]),
                          float(pgr.k.iat[i]), int(round(pgr.poss.iat[i]))]
                player_games.setdefault(int(pid), []).append(e)
        for v in player_games.values():
            v.sort(key=lambda x: x[0])
    return games, player_games


def load_playoff_split():
    """Career playoff-vs-regular split per player from the per-game LOO ratings
    (2018-2026, playoff stints backfilled). {pid: [reg10, po10, poGames, diff100]}.
    Research note (2026-07-20): the split is DESCRIPTIVE -- across 893
    player-postseasons no style feature predicts the playoff differential
    (all FDR q>0.96; Jokic -0.5 on a +12.5 base, Gobert +0.7 = the discourse
    is backwards), so no rating adjustment is made from it."""
    p = CACHE / "player_game_ratings.csv"
    if not p.exists():
        return {}
    d = pd.read_csv(p)
    d["po"] = d.GAME_ID.astype(str).str.startswith("4")
    d["wg"] = d.g * d.poss
    out = {}
    r10 = lambda g: round(float(np.clip(6.6 + 1.15 * np.arcsinh(g / 6.0), 2.0, 10.0)), 2)
    for pid, g in d.groupby("PLAYER_ID"):
        po = g[g.po]
        if len(po) < 10:
            continue
        reg = g[~g.po]
        if not len(reg):
            continue
        gr = reg.wg.sum() / reg.poss.sum()
        gp = po.wg.sum() / po.poss.sum()
        out[int(pid)] = [r10(gr), r10(gp), int(len(po)), round(float(gp - gr), 2)]
    return out


def load_pred_bracket():
    """Predicted playoff bracket for the upcoming season: seed each conference
    by projected wins, advance the per-series favorite. Series probs use the
    validated machinery: shrunk preseason nets + top-7 rotation blend +
    SERIES_HCA, integrated over the SERIES_SD matchup shock (Gauss-Hermite)."""
    from scipy.stats import norm as _norm
    from forecast import player_impacts as pi
    from forecast import preseason as ps
    pre = _read(CACHE / "preseason_all.csv")
    if pre is None:
        return None
    season = int(pre.season.max())
    d = pre[pre.season == season]
    if d.actual_wins.notna().any():
        return None                               # season already played
    adj = ps.top7_adjust(season) if hasattr(ps, "top7_adjust") else {}
    base_net = dict(zip(d.team, d.pred_net))
    wins = dict(zip(d.team, d.proj_wins))
    p_champ = dict(zip(d.team, d.p_champ))
    # in season: seed and price series from the DAILY re-simulation (forecast/live_odds.py)
    # -- the same projected wins / team strength / title odds the Table shows
    live_p = CACHE / f"live_odds_{season}.csv"
    if live_p.exists():
        L = pd.read_csv(live_p)
        try:                                      # same rotation gap the live title odds use
            from forecast import live_odds as _lo
            adj = _lo.playoff_gap(season, str(L.date.max()))
        except Exception as exc:
            print(f"  live playoff gap skipped: {exc}")
        wins.update(dict(zip(L.team, L.proj_wins)))
        base_net.update(dict(zip(L.team, L.net_now)))
        p_champ.update(dict(zip(L.team, L.p_champ)))
    nets = {t: base_net[t] + ps.PLAYOFF_TOP7_W * adj.get(t, 0.0) for t in base_net}
    x, w = np.polynomial.hermite_e.hermegauss(21)
    def p_series(hi, lo):
        gap = nets[hi] - nets[lo] + ps.SERIES_HCA
        pg = _norm.cdf((gap + x * ps.SERIES_SD) / pi.GAME_MARGIN_SD)
        q = 1 - pg
        ps7 = pg ** 4 * (1 + 4 * q + 10 * q * q + 20 * q ** 3)
        return float((ps7 * w).sum() / w.sum())
    rounds = []
    finalists = []
    for conf in ("E", "W"):
        teams = [t for t in nets if pi.CONFERENCE.get(t, "E") == conf]
        seeds = sorted(teams, key=lambda t: -wins[t])[:8]
        cur = seeds
        pair_order = [(0, 7), (3, 4), (2, 5), (1, 6)]
        rnd_teams = [(cur[i], cur[j]) for i, j in pair_order]
        for rnd in (1, 2, 3):
            nxt = []
            for a, b in rnd_teams:
                hi, lo = (a, b) if wins[a] >= wins[b] else (b, a)
                p = p_series(hi, lo)
                rounds.append({"r": rnd, "conf": conf, "hi": hi, "lo": lo, "p": round(p, 3)})
                nxt.append(hi if p >= 0.5 else lo)
            rnd_teams = [(nxt[i], nxt[i + 1]) for i in range(0, len(nxt) - 1, 2)] if len(nxt) > 1 else []
            if len(nxt) == 1:
                finalists.append(nxt[0])
    if len(finalists) == 2:
        a, b = finalists
        hi, lo = (a, b) if wins[a] >= wins[b] else (b, a)
        p = p_series(hi, lo)
        rounds.append({"r": 4, "conf": "F", "hi": hi, "lo": lo, "p": round(p, 3)})
        champ = hi if p >= 0.5 else lo
        pch = p_champ.get(champ)
        return {"season": season, "rounds": rounds, "champ": champ,
                "pChamp": (round(float(pch), 3) if pch is not None else None),
                "asOf": (str(L.date.iloc[0]) if live_p.exists() else None)}
    return None


def _f(r, k):
    v = getattr(r, k, None)
    return None if v is None or (isinstance(v, float) and pd.isna(v)) else float(v)


def _i(r, k):
    v = getattr(r, k, None)
    return None if v is None or (isinstance(v, float) and pd.isna(v)) else int(v)

TEAM_NAME = {
    "ATL": "Atlanta Hawks", "BOS": "Boston Celtics", "BRK": "Brooklyn Nets",
    "CHI": "Chicago Bulls", "CHO": "Charlotte Hornets", "CLE": "Cleveland Cavaliers",
    "DAL": "Dallas Mavericks", "DEN": "Denver Nuggets", "DET": "Detroit Pistons",
    "GSW": "Golden State Warriors", "HOU": "Houston Rockets", "IND": "Indiana Pacers",
    "LAC": "LA Clippers", "LAL": "Los Angeles Lakers", "MEM": "Memphis Grizzlies",
    "MIA": "Miami Heat", "MIL": "Milwaukee Bucks", "MIN": "Minnesota Timberwolves",
    "NOP": "New Orleans Pelicans", "NYK": "New York Knicks", "OKC": "Oklahoma City Thunder",
    "ORL": "Orlando Magic", "PHI": "Philadelphia 76ers", "PHO": "Phoenix Suns",
    "POR": "Portland Trail Blazers", "SAC": "Sacramento Kings", "SAS": "San Antonio Spurs",
    "TOR": "Toronto Raptors", "UTA": "Utah Jazz", "WAS": "Washington Wizards",
}


def load_enhanced_players():
    bay = HERE / "booker_bayesian_ratings.csv"
    if bay.exists():
        df = pd.read_csv(bay)
        out = {}
        for r in df.itertuples():
            key = (int(r.PLAYER_ID), int(r.season))
            out[key] = {
                "waaOff": round(float(r.waa_off), 2),
                "waaDef": round(float(r.waa_def), 2),
                "waaOff100": round(float(r.impact_off), 2),
                "waaDef100": round(float(r.impact_def), 2),
                "rankOff": int(r.rank) if hasattr(r, "rank") else None,
                "rankDef": int(r.rank),
                "sdOff": round(float(r.sd_off), 2),
                "sdDef": round(float(r.sd_def), 2),
            }
        return out
    path = HERE / "booker_waa_enhanced_ratings.csv"
    if not path.exists():
        return {}
    df = pd.read_csv(path)
    out = {}
    for r in df.itertuples():
        key = (int(r.pid), int(r.season))
        out[key] = {
            "waaOff": round(float(r.waa_off), 2),
            "waaDef": round(float(r.waa_def), 2),
            "waaOff100": round(float(r.impact_off), 2),
            "waaDef100": round(float(r.impact_def), 2),
            "rankOff": int(r.rank_off),
            "rankDef": int(r.rank_def),
        }
    return out


def _trade_live(season, players, abbr):
    """Live in-season inputs for the trade finder (assets/tradefinder.js): each player's current
    BOOKER rating and expected minutes share from the game-by-game filter (forecast/sequential.py),
    and each team's record, games left and title odds (forecast/live_odds.py). The filter's
    midseason rating ranks rest-of-season value better than the preseason prior (compare_darko.py:
    .435 vs .386 vs rest-of-season pure RAPM), so trades made in-season are valued on it."""
    try:
        sp = CACHE / f"seq_players_{season}.parquet"
        lo = _read(CACHE / f"live_odds_{season}.csv")
        if not sp.exists() or lo is None or not len(lo):
            return None
        S = pd.read_parquet(sp)
        asof = str(lo.date.max())
        nxt = S[S.date > asof]
        cur = (nxt.sort_values("date").groupby("PLAYER_ID").head(1) if len(nxt)
               else S.sort_values("date").groupby("PLAYER_ID").tail(1))
        lo = lo[lo.date == lo.date.max()]
        try:
            from forecast import minutes_share as ms
            repl = float(ms.load(season).repl.iloc[0])
        except Exception:
            repl = -0.75
        rated = {int(r.PLAYER_ID): (float(r.o), float(r.d), float(r.share), str(r.team)) for r in cur.itertuples()}
        pl = {}
        for p in players:
            v = rated.get(int(p["pid"]))
            if v:
                pl[str(p["pid"])] = [round(v[0], 2), round(v[1], 2), round(v[2], 3)]
        teams = {}
        sens = _read(CACHE / f"live_title_sensitivity_{season}.csv")
        sens = sens.set_index("team") if sens is not None and len(sens) else None
        for r in lo.itertuples():
            teams[r.team] = {"w": int(r.w), "l": int(r.l), "gp": int(r.gp), "left": int(82 - r.gp),
                             "projWins": float(r.proj_wins), "pChamp": float(r.p_champ),
                             "pPlayoff": float(r.p_playoff), "netNow": float(r.net_now)}
            if sens is not None and r.team in sens.index:     # live_odds.title_sensitivity: same-seed +/-bump sims
                x = sens.loc[r.team]
                teams[r.team].update({"pChampBase": float(x.p_champ), "pUp": float(x.p_up),
                                      "pDown": float(x.p_down), "bump": float(x.bump)})
        return {"asOf": asof, "repl": round(repl, 3), "players": pl, "teams": teams,
                "source": "sequential filter (pre-game rating and expected share) + live_odds"}
    except Exception as exc:
        print(f"trade live block skipped: {exc}")
        return None


def load_trade():
    try:
        from forecast import player_impacts as pi
        from forecast import minutes_model as mm
        from forecast.trade_sim import export_trade_payload
        data = pi.BookerData(seasons=range(2015, 2028))
        season = 2027 if 2027 in data.GAMES else max(data.seasons)
        payload = export_trade_payload(data, season=season)
        train = pi.prior_train_seasons(data, season)
        k, c = pi.fit_net_to_wins(data, train)
        from forecast import contract_value as cv
        from forecast import enhanced_impacts as ei
        enh = ei.build_enhanced(data, train, season)
        # Roll the roster up over *projected healthy* rotation minutes (fixed
        # 240-min/game team budget, replacement-level tail) rather than cloned
        # injury-shortened minutes -- this is what feeds the dashboard win totals
        # and the Lineup Lab base rotation.
        proj_min = mm.project_minutes(data, season)
        budget = pi.TEAM_BUDGET
        # rating charged to the DEFAULT roster's unallocated minutes (share model:
        # in-season additions, ~-0.5); minutes a user frees in the Lineup Lab are
        # charged at the replacement-level pi.REPLACEMENT_IMPACT instead
        base_repl = mm.replacement_for(data, season)
        _, _, net_tid = ei.aggregate_off_def(
            data, enh, season, target_season=season, minutes=proj_min, budget=budget,
            replacement=base_repl)
        waa_map = cv.build_waa_name_map(data, season)
        cv.fit_model(waa_map)
        ages = {}
        age_map, latest = cv._player_ages()
        for (nm, ss), ag in age_map.items():
            if ss == season:
                ages[nm] = ag
        for nm in latest.index:
            ages.setdefault(nm, float(latest.loc[nm, "age"]))
        yos = {}
        sal = cv.load_salary_history()
        for nm, n in sal.groupby("nm").season.nunique().items():
            yos[nm] = int(n)
        fa = cv.load_fa_signings()
        pos_by_nm = fa.sort_values("sign_year").groupby("nm").POS.last().to_dict()
        bk = pd.read_csv(pi.PLAYER_DATA)
        bk["nm"] = bk.playerName.map(cv.norm_name)
        pos_bk = bk[bk.season == season].groupby("nm").position.last().to_dict()
        for nm, p in pos_bk.items():
            pos_by_nm.setdefault(nm, p)
        abbr = dict(zip(data.TEAMS[season].TEAM_ID, data.TEAMS[season].ABBR))
        team_net = {abbr[t]: round(float(v), 2) for t, v in net_tid.items() if t in abbr}
        team_wins = {t: round(k * v + c, 1) for t, v in team_net.items()}
        # latest usage-optimum upside per player (BOOKER usage-regression term)
        role_up = {}
        rvp = CACHE / "role_value.csv"
        if rvp.exists():
            for rr in pd.read_csv(rvp).sort_values("season").itertuples():
                role_up[int(rr.PLAYER_ID)] = float(rr.role_upside)
        pl = data.PLAYERS[season]
        # observed team minutes -- kept only for the BOOKER per-minute rate, which
        # pairs observed WAA with observed presence
        obs_team_min = {}
        for pid, tid, mn in zip(pl.PLAYER_ID, pl.TEAM_ID, pl.MINUTES):
            ab = abbr.get(tid)
            if ab:
                obs_team_min[ab] = obs_team_min.get(ab, 0.0) + float(mn)
        # projected rotation minutes per team (~19,680; feeds teamMinutes + Lineup Lab)
        team_min = {}
        for pid, tid in zip(pl.PLAYER_ID, pl.TEAM_ID):
            ab = abbr.get(tid)
            if ab:
                team_min[ab] = team_min.get(ab, 0.0) + proj_min.get(int(pid), 0.0)
        # latest sticky grade per player (for trade skill/timeline breakdown)
        glat = {}
        gpath = CACHE / "player_grades.csv"
        if gpath.exists():
            gdf = pd.read_csv(gpath).sort_values("season")
            for r in gdf.itertuples():
                glat[int(r.PLAYER_ID)] = (r.grade, r.gradeOff, r.gradeDef)
        players = []
        for r in payload["components"]:
            ab = r["team"]
            tm = obs_team_min.get(ab, 1.0)
            pres = r["minutes"] / (tm / 5.0) if tm > 0 else 0
            pmin = proj_min.get(int(r["pid"]), 0.0)
            proj_pres = pmin / (budget / 5.0)
            nm = cv.norm_name(r["player"])
            pos = pos_by_nm.get(nm, "SF")
            age = ages.get(nm, 27.0)
            yp = yos.get(nm, 4)
            # BOOKER (predictive +/- per 100, usage regressed toward optimum) -- must
            # match build_bookerformer_ratings so contract fits stay on one scale.
            booker = r["impact_total"] + 0.25 * role_up.get(int(r["pid"]), 0.0)
            contract = cv.player_contract_row(
                r["player"], pos, age, booker, yp, waa_map)
            g = glat.get(int(r["pid"]))
            players.append({
                "pid": r["pid"], "player": r["player"], "team": ab,
                "minutes": int(round(pmin)),
                "projMin": int(round(pmin)),
                "impactTotal": r["impact_total"],
                "impactOff": r["impact_off"], "impactDef": r["impact_def"],
                "netContrib": round(r["impact_total"] * proj_pres, 2),
                "waaOff": r["waa_off"], "waaDef": r["waa_def"], "waaTotal": r["waa_total"],
                "pos": pos, "age": round(age, 1), "yearsPro": yp,
                "grade": (None if g is None else int(g[0])),
                "gradeOff": (None if g is None else int(g[1])),
                "gradeDef": (None if g is None else int(g[2])),
                **contract,
            })
        pre = _read(CACHE / "preseason_all.csv")
        sim_wins = {}
        if pre is not None:
            ps = pre[pre.season == season]
            sim_wins = {r.team: float(r.sim_mean) for r in ps.itertuples()}
        return {
            "season": season,
            "k": round(k, 3), "c": round(c, 1),
            "teamBudget": int(budget),
            "replacementImpact": pi.REPLACEMENT_IMPACT,
            "baselineReplacement": round(float(base_repl), 3),
            "teamNet": team_net, "teamWins": team_wins, "teamSimWins": sim_wins,
            "teamMinutes": {k: int(v) for k, v in team_min.items()},
            "players": players,
            "maxAssets": 6,
            "capRules": cv.cap_rules_payload(),
            "inflation": cv.inflation_table(),
            "live": _trade_live(season, players, abbr),
        }
    except Exception as exc:
        print(f"trade payload skipped: {exc}")
        return None


def _contract_lookups():
    from forecast import contract_value as cv
    from forecast import player_impacts as pi

    fa = cv.load_fa_signings()
    pos_by_nm = fa.sort_values("sign_year").groupby("nm").POS.last().to_dict()
    bk = pd.read_csv(pi.PLAYER_DATA)
    bk["nm"] = bk.playerName.map(cv.norm_name)
    pos_bk = bk.groupby("nm").position.last().to_dict()
    for nm, p in pos_bk.items():
        pos_by_nm.setdefault(nm, p)
    age_map, latest = cv._player_ages()
    latest_age = {nm: float(latest.loc[nm, "age"]) for nm in latest.index}
    yos = {nm: int(n) for nm, n in cv.load_salary_history().groupby("nm").season.nunique().items()}
    return pos_by_nm, age_map, latest_age, yos


MASTER = HERE.parent / "nba_master_dataset_with_archetypes.csv"

# TRUE-SKILL leaderboard: every skill is a difficulty/opportunity-adjusted, EB-shrunk
# TALENT estimate -- not a raw tally. Tuple: (key, label, source, col, raw_col, fmt).
#   source: "model" BookerFormer impact (already adjusted) | "shotq" shot_quality.csv
#   (multi-year, difficulty-adjusted shooting true-skill) | "pbp" pbp_skills.csv
#   (EB-shrunk per-36 rates) | "shotd" shot_defense.csv | "box" master dataset.
#   raw_col -> observed stat shown on hover (None if no comparator).
#   fmt: "pct" (value is a 0-1 rate, displayed x100) | "num" (1-decimal number).
SKILL_DEFS = [
    ("offense", "Offense", "model", "bfOff100", None, "num"),
    ("defense", "Defense", "model", "bfDef100", None, "num"),
    # lineup-adjusted defense split (forecast/def_zones.py): pts/100 suppressed; the two
    # plus a small pace remainder sum to the model's defensive rating
    ("def_interior", "Interior D", "dz", "def_interior", None, "num"),
    ("def_perimeter", "Perimeter D", "dz", "def_perimeter", None, "num"),
    ("three_pct", "True 3P%", "shotq", "true_3p", "raw_3p", "pct"),
    ("adj_three", "Adj 3P% (shot diet)", "shotdiff", "d3p_adj", "raw_3p", "pct"),
    ("rim_finish", "True Rim FG%", "shotq", "true_rim", "raw_rim", "pct"),
    ("efficiency", "True eFG%", "shotq", "true_efg", "raw_efg", "pct"),
    ("shot_making", "Shot-Making", "shotq", "shot_making", "pts_oe100", "num"),
    ("self_creation", "Self-Creation", "shotq", "self_create", None, "pct"),
    ("off_gravity", "Off-Ball Gravity", "grav", "off_gravity", None, "num"),
    ("on_gravity", "On-Ball Gravity", "grav", "on_gravity", None, "num"),
    ("playmaking", "Playmaking", "pbp", "true_ast36", "ast36", "num"),
    ("creation", "Shot Creation", "pbp", "true_create36", "create36", "num"),
    ("foul_draw", "Foul Drawing", "pbp", "true_fta36", "fta36", "num"),
    ("free_throw", "Free-Throw %", "pbp", "true_ft_pct", "ft_pct", "pct"),
    ("ball_security", "Ball Security", "pbp", "true_tov_pct", "tov_pct", "pct", -1),
    ("rebounding", "Rebounding", "pbp", "true_reb36", "reb36", "num"),
    ("steals", "Steals", "pbp", "true_stl36", "stl36", "num"),
    ("rim_protect", "Rim Protection", "pbp", "true_blk36", "blk36", "num"),
    ("discipline", "Discipline (low fouls)", "pbp", "true_pf36", "pf36", "num", -1),
    ("rim_contest", "Rim Contest", "shotd", "rim_contest", None, "num"),
    ("perimeter_contest", "Perimeter Contest", "shotd", "perim_contest", None, "num"),
    ("rim_deterrence", "Rim Deterrence", "shotd", "rim_deter", None, "num"),
    ("make_limiting", "Make Limiting", "shotd", "suppression", None, "num"),
    ("shot_difficulty", "Shot Difficulty", "shotq", "xfg_inv", None, "num"),
    ("usage", "Usage", "box", "usagePercent", None, "num"),
]
SKILL_MIN_MINUTES = 500


def _percentiles(values):
    """Map each value to a 0-100 percentile rank (ties share the average rank)."""
    import numpy as np
    arr = np.array(values, dtype=float)
    order = arr.argsort()
    ranks = np.empty(len(arr))
    ranks[order] = np.arange(len(arr))
    # average-rank for ties
    out = {}
    for v in np.unique(arr):
        mask = arr == v
        out[v] = ranks[mask].mean()
    pct = np.array([out[v] for v in arr])
    return (100.0 * pct / max(len(arr) - 1, 1))


def build_skill_profiles(players):
    """Attach a per-player-season `skills` dict of {label, pct, val} for the player
    page breakdown. Box skills come from the master dataset (per-32 / efficiency),
    impact skills from the BookerFormer rating already on the row. Percentiles are
    computed within each season among players with >= SKILL_MIN_MINUTES minutes."""
    # master dataset uses Basketball-Reference string ids, so join on (name, season)
    from forecast import player_impacts as pi
    box, archetype = {}, {}
    if MASTER.exists():
        m = pd.read_csv(MASTER)
        # derived 3PT% (require ~1 attempt/game so the rate isn't noise)
        att = pd.to_numeric(m.get("total_threeAttempts"), errors="coerce")
        made = pd.to_numeric(m.get("total_threeFg"), errors="coerce")
        m["three_pct"] = np.where(att >= 82, made / att.replace(0, np.nan), np.nan)
        needed = [c for (_, _, src, c, *_) in SKILL_DEFS if src == "box"]
        m["_key"] = list(zip(m.playerName.map(pi.norm_name),
                             pd.to_numeric(m.season, errors="coerce").astype("Int64")))
        # one row per (name, season): keep the largest-minutes stint (traded players
        # appear once per team), then index uniquely
        m = m.sort_values("minutesPlayed").drop_duplicates("_key", keep="last")
        box = m.set_index("_key")[needed].to_dict("index")   # {(name,season): {col: val}}
        if "archetype" in m.columns:
            archetype = m.set_index("_key")["archetype"].to_dict()

    # shot-quality TRUE-SKILL metrics (multi-year, difficulty-adjusted), keyed (pid, season)
    shotq = {}
    sqpath = CACHE / "shot_quality.csv"
    if sqpath.exists():
        sq = pd.read_csv(sqpath)
        sq["xfg_inv"] = (1.0 - pd.to_numeric(sq.xfg, errors="coerce")).round(4)
        sqcols = ["true_3p", "raw_3p", "true_rim", "raw_rim", "true_efg", "raw_efg",
                  "shot_making", "pts_oe100", "self_create", "xfg_inv"]
        for r in sq.itertuples():
            shotq[(int(r.PLAYER_ID), int(r.season))] = {c: getattr(r, c, None) for c in sqcols}
    # PBP per-36 TRUE-SKILL rate metrics (assists/steals/blocks/rebounds/creation)
    pbp = {}
    pppath = CACHE / "pbp_skills.csv"
    if pppath.exists():
        pp = pd.read_csv(pppath)
        ppcols = ["true_ast36", "ast36", "true_create36", "create36", "true_reb36", "reb36",
                  "true_stl36", "stl36", "true_blk36", "blk36", "true_fta36", "fta36",
                  "true_ft_pct", "ft_pct", "true_tov_pct", "tov_pct", "true_pf36", "pf36"]
        for r in pp.itertuples():
            pbp[(int(r.PLAYER_ID), int(r.season))] = {c: getattr(r, c, None) for c in ppcols}
    # off/on-ball gravity proxies, keyed on (PLAYER_ID, season)
    grav = {}
    gvpath = CACHE / "gravity.csv"
    if gvpath.exists():
        for r in pd.read_csv(gvpath).itertuples():
            grav[(int(r.PLAYER_ID), int(r.season))] = {
                "off_gravity": getattr(r, "off_gravity", None),
                "on_gravity": getattr(r, "on_gravity", None)}
    # defender/diet-adjusted shooting (shot_difficulty.csv): actual vs expected FOR THE
    # SHOT DIET TAKEN (pull-ups/deep/contested), re-anchored to league 3P%. Raw 3P% for
    # the hover comes from shot_quality at the same key.
    shotdiff = {}
    sdfpath = CACHE / "shot_difficulty.csv"
    if sdfpath.exists():
        for r in pd.read_csv(sdfpath).itertuples():
            k = (int(r.PLAYER_ID), int(r.season))
            v = getattr(r, "d3p_adj", None)
            if v is not None and v == v:
                shotdiff[k] = {"d3p_adj": float(v),
                               "raw_3p": (shotq.get(k) or {}).get("raw_3p")}
    # shot-defense metrics (incl. zone-split contest), keyed on (PLAYER_ID, season)
    shotd = {}
    sdpath = CACHE / "shot_defense.csv"
    if sdpath.exists():
        sdf = pd.read_csv(sdpath)
        sdcols = ["rim_deter", "suppression", "rim_contest", "perim_contest"]
        for r in sdf.itertuples():
            shotd[(int(r.PLAYER_ID), int(r.season))] = {c: getattr(r, c, None) for c in sdcols}

    dzone = {}
    dzpath = CACHE / "def_zones.csv"
    if dzpath.exists():
        for r in pd.read_csv(dzpath).itertuples():
            dzone[(int(r.PLAYER_ID), int(r.season))] = {"def_interior": r.def_interior,
                                                        "def_perimeter": r.def_perimeter}

    def _bkey(p):
        return (pi.norm_name(p["player"]), p["season"])

    by_season = {}
    for p in players:
        by_season.setdefault(p["season"], []).append(p)

    for season, rows in by_season.items():
        pool = [p for p in rows if p.get("min", 0) >= SKILL_MIN_MINUTES]
        if len(pool) < 5:
            pool = rows
        for key, label, source, col, raw_col, fmt, *rest in SKILL_DEFS:
            sign = rest[0] if rest else 1   # -1 => lower is better (turnovers, fouls)
            vals, raws, idx = [], [], []
            for i, p in enumerate(pool):
                rv = None
                if source == "model":
                    v = p.get(col)
                elif source in ("shotq", "pbp", "grav", "shotdiff"):
                    src = {"shotq": shotq, "pbp": pbp, "grav": grav, "shotdiff": shotdiff}[source]
                    d = src.get((p["pid"], p["season"]), {})
                    v = d.get(col); rv = d.get(raw_col) if raw_col else None
                elif source == "shotd":
                    v = shotd.get((p["pid"], p["season"]), {}).get(col)
                elif source == "dz":
                    v = dzone.get((p["pid"], p["season"]), {}).get(col)
                else:
                    b = box.get(_bkey(p))
                    v = b.get(col) if b is not None else None
                if v is None or (isinstance(v, float) and np.isnan(v)):
                    continue
                vals.append(float(v)); idx.append(i)
                raws.append(None if rv is None or (isinstance(rv, float) and np.isnan(rv)) else float(rv))
            if not vals:
                continue
            # percentile ranks goodness (lower-is-better skills ranked on negated value)
            pcts = _percentiles([sign * v for v in vals])
            for j, i in enumerate(idx):
                entry = {"label": label, "pct": round(float(pcts[j])),
                         "val": round(vals[j], 3), "fmt": fmt}
                if raws[j] is not None:
                    entry["raw"] = round(raws[j], 3)
                pool[i].setdefault("skills", {})[key] = entry
    return players


def project_skill_profiles(players, age_of):
    """Give the forward (predictive) rows a projected `skills` profile so the True-Skill
    Leaders board and comparisons work for 2027-29.

    Per skill, fit on every historical consecutive pair (s, s+1):
        v_{s+1} = a + b * v_s + c * (age-27) + d * (age-27)^2
    (b < 1 = regression to the mean; c, d = that skill's own aging) and iterate it from
    the player's latest observed season to the target season. Model skills (offense /
    defense) take the forward row's own projected bfOff100/bfDef100. Percentiles are
    re-ranked within each forward season, same orientation as the observed seasons."""
    hist = {}
    for p in players:
        if not p.get("predictive") and p.get("skills"):
            hist.setdefault(p["pid"], {})[p["season"]] = p
    coefs = {}
    for key, label, source, col, raw_col, fmt, *rest in SKILL_DEFS:
        if source == "model":
            continue
        X, y = [], []
        for pid, ss in hist.items():
            for s, p in ss.items():
                q = ss.get(s + 1)
                if q is None or key not in p["skills"] or key not in q["skills"]:
                    continue
                a = age_of(p)
                if a is None:
                    continue
                d = a - 27.0
                X.append([1.0, p["skills"][key]["val"], d, d * d]); y.append(q["skills"][key]["val"])
        if len(y) >= 200:
            coefs[key] = np.linalg.lstsq(np.array(X), np.array(y), rcond=None)[0]
    fwd = [p for p in players if p.get("predictive")]
    for p in fwd:
        ss = hist.get(p["pid"])
        if not ss:
            continue
        src = ss[max(ss)]
        a0 = age_of(src)
        h = p["season"] - src["season"]
        sk = {}
        for key, label, source, col, raw_col, fmt, *rest in SKILL_DEFS:
            if source == "model":
                v = p.get(col)
            else:
                if key not in src["skills"] or key not in coefs or a0 is None:
                    continue
                v, a = src["skills"][key]["val"], a0
                for _ in range(h):
                    d = a - 27.0
                    v = float(coefs[key] @ np.array([1.0, v, d, d * d])); a += 1
            if v is None:
                continue
            sk[key] = {"label": label, "val": round(float(v), 3), "fmt": fmt, "proj": True}
        if sk:
            p["skills"] = sk
    by_season = {}
    for p in fwd:
        if p.get("skills"):
            by_season.setdefault(p["season"], []).append(p)
    for season, rows in by_season.items():
        pool = [p for p in rows if p.get("min", 0) >= SKILL_MIN_MINUTES] or rows
        for key, label, source, col, raw_col, fmt, *rest in SKILL_DEFS:
            sign = rest[0] if rest else 1
            have = [p for p in pool if key in p["skills"]]
            if not have:
                continue
            pcts = _percentiles([sign * p["skills"][key]["val"] for p in have])
            for p, pc in zip(have, pcts):
                p["skills"][key]["pct"] = round(float(pc))
        for p in rows:                       # below the minutes floor: drop un-ranked skills
            p["skills"] = {k: v for k, v in p["skills"].items() if "pct" in v}
    print(f"projected skill profiles: {sum(1 for p in fwd if p.get('skills'))} forward player-seasons, "
          f"{len(coefs)} skills with fitted carry/aging models")
    return players


DRAFT_WINDOWS = (4, 7)    # seasons after the draft: 4 = rookie scale, 7 = team control (RFA years)
DRAFT_DEFAULT = 7         # control window shown by default: a team keeps a player it wants ~7 years
DRAFT_WINDOW = DRAFT_DEFAULT
DRAFT_REPL = 3.9          # replacement level, pts/100 below average. MEASURED (forecast/
                          # replacement_level.py): fringe players (<500 min) produce -3.9 (se .14)
                          # per 100 in competitive possessions, pooled 2018-26 -- their own shrunk
                          # ratings say ~-1.8, which is why the old -2.5 was too high. Garbage-time-
                          # only players measure -7.4 (se 1.1): below replacement, not freely
                          # available talent.
DRAFT_DATES = {2012: "2012-06-28", 2013: "2013-06-27", 2014: "2014-06-26", 2015: "2015-06-25",
               2016: "2016-06-23", 2017: "2017-06-22", 2018: "2018-06-21", 2019: "2019-06-20",
               2020: "2020-11-18", 2021: "2021-07-29", 2022: "2022-06-23", 2023: "2023-06-22",
               2024: "2024-06-26", 2025: "2025-06-25"}   # GM attribution date (2020/21 moved)
DRAFT_FLOOR = 0.5         # any minutes played count as >= this many pts/100 above replacement:
                          # the team chose him over a free replacement, and ratings that low are
                          # uncertain -- so a season can never be NEGATIVE draft value (a pick is
                          # worth at least what not playing him is worth: zero)


def build_draft(players, kpm, last_obs=2026):
    """Draft classes with value over expected-by-slot, for the Draft pages.

    value    = wins above replacement in seasons draft+1 .. draft+4, each season
               max(waa + DRAFT_REPL*kpm*min, DRAFT_FLOOR*kpm*min): never negative, and any real
               playing time is worth something; seasons with real minutes but no rated row
               (<~250 min) earn the floor; a season with no NBA minutes counts as 0. Seasons
               after `last_obs` use BOOKER's forward projections (flagged in `projShare`),
               scaled for measured league attrition beyond the next season (RET).
    expected = strictly decreasing slot curve (power law + linear-to-zero at #61) fit on classes whose window
               is fully observed (2014 .. last_obs-4). surplus = value - expected.
    gm       = top executive in office for the drafting team on draft night (June 25).
    team     = the team he debuted with when that differs from the drafting team (draft-night
               trades; `draftedBy` keeps the original), so credit follows the decision."""
    from scipy.optimize import curve_fit
    from forecast import player_impacts as pi
    dp, ep = CACHE / "draft_history.csv", CACHE / "team_execs.csv"
    if not dp.exists():
        return None
    dh = pd.read_csv(dp)
    ex = pd.read_csv(ep) if ep.exists() else pd.DataFrame(columns=["team", "exec", "start", "end"])
    ex["end"] = ex.end.replace("present", "2099-12-31")
    rows_by = {}
    name2pid = {}
    for r in players:
        rows_by.setdefault(r["pid"], {})[r["season"]] = r
        name2pid.setdefault(pi.norm_name(r["player"]), r["pid"])
    SUFFIX = {"jr", "sr", "ii", "iii", "iv"}
    def _toks(n):
        return [w for w in pi.norm_name(n).replace(".", "").split() if w not in SUFFIX]
    debut = {pid_: min(ss) for pid_, ss in rows_by.items()}
    by_last = {}
    for nm_, pid_ in name2pid.items():
        tk = [w for w in nm_.replace(".", "").split() if w not in SUFFIX]
        if len(tk) >= 2:
            by_last.setdefault(tk[-1], []).append((tk[0], pid_))

    def _match(name, year):
        pid_ = name2pid.get(pi.norm_name(name))
        if pid_ is not None:
            return pid_
        tk = _toks(name)            # fallback: suffixes stripped, Ron ~ Ronald, debut after draft
        if len(tk) < 2:
            return None
        c = [q for f, q in by_last.get(tk[-1], []) if (f.startswith(tk[0]) or tk[0].startswith(f))
             and debut.get(q, 0) > year]
        return c[0] if len(c) == 1 else None

    # ONE metric for every season (audit round 2 #4): kpm * min * (BookerFormer impact + REPL),
    # floored. BF ratings exist 2017+ (forward rows carry projected BF impacts); 2013-16 seasons
    # only have the legacy WAA, rescaled to the BF-based scale on the 2017 overlap.
    bfr = pd.read_csv(HERE / "booker_bookerformer_ratings.csv")
    bf_imp = {(int(a), int(b)): float(c) for a, b, c in zip(bfr.PLAYER_ID, bfr.season, bfr.impact_total)}

    def _imp(r):
        if r.get("bfOff100") is not None and r.get("bfDef100") is not None:
            return float(r["bfOff100"]) + float(r["bfDef100"])
        return bf_imp.get((int(r["pid"]), int(r["season"])))
    ov = [(float(r["waa"]) + DRAFT_REPL * kpm * float(r.get("min") or 0),
           kpm * float(r.get("min") or 0) * (_imp(r) + DRAFT_REPL))
          for r in players if r["season"] == 2017 and r.get("waa") is not None and _imp(r) is not None]
    leg_scale = float(np.polyfit([a for a, _ in ov], [b for _, b in ov], 1)[0]) if len(ov) > 50 else 1.0

    def _season_value(r):
        mn = float(r.get("min") or 0)
        im = _imp(r)
        raw = kpm * mn * (im + DRAFT_REPL) if im is not None else (
            leg_scale * (float(r["waa"]) + DRAFT_REPL * kpm * mn) if r.get("waa") is not None else None)
        return None if raw is None else max(raw, DRAFT_FLOOR * kpm * mn), im is None

    # SURVIVORSHIP GAP FIX (2026-10-25): rated rows need ~250 min, so a window season with a
    # few hundred real NBA minutes (and picks who only ever played such seasons) used to count
    # as 0. Every logged minute now earns the floor, from the stint-built minute files that
    # cover every player who played; those files also match picks that never got a rated row.
    raw_min, raw_name = {}, {}
    for s_ in range(2015, last_obs + 1):
        fp = CACHE / f"players_{s_}.csv"
        if fp.exists():
            for q, nm_, mn_ in pd.read_csv(fp, usecols=["PLAYER_ID", "NAME", "MINUTES"]).itertuples(index=False):
                raw_min[(int(q), s_)] = raw_min.get((int(q), s_), 0.0) + float(mn_)
                raw_name.setdefault(pi.norm_name(nm_), set()).add(int(q))
    first_raw = {}
    for (q, s_) in raw_min:
        first_raw[q] = min(first_raw.get(q, 9999), s_)
    # ATTRITION for projected seasons: forward rows carry flat projected minutes for every
    # rostered player, i.e. assume nobody leaves the league. Measured on fully observed
    # classes (2015 .. last_obs-4): year-over-year minutes retention of players who played in
    # the earlier season (exits count as 0), by pick tier. The year-1 projection (next season)
    # comes from the minutes model; each season after it is scaled by retention^(h-1).
    def _tier(pk):
        return 0 if pk <= 14 else (1 if pk <= 30 else 2)
    num, den = [0.0, 0.0, 0.0], [0.0, 0.0, 0.0]
    for d in dh.itertuples():
        if not (2014 <= d.draft_year <= last_obs - 2):
            continue
        q = _match(d.player, d.draft_year)
        if q is None:
            continue
        for t_ in range(d.draft_year + 2, min(d.draft_year + max(DRAFT_WINDOWS), last_obs)):
            m0, m1 = raw_min.get((q, t_), 0.0), raw_min.get((q, t_ + 1), 0.0)
            if m0 > 0:
                num[_tier(d.pick)] += m1; den[_tier(d.pick)] += m0
    RET = [min(1.0, num[i] / den[i]) if den[i] > 0 else 1.0 for i in range(3)]
    n_floor = n_rawmatch = 0
    max_proj = max(r["season"] for r in players)          # last season with forward rows
    WIN = max(DRAFT_WINDOWS)
    out = []
    for d in dh.itertuples():
        pid = _match(d.player, d.draft_year)
        if pid is None:
            c = [q for q in raw_name.get(pi.norm_name(d.player), ()) if first_raw.get(q, 0) > d.draft_year]
            if len(c) == 1:
                pid = c[0]; n_rawmatch += 1
        # per-season value over the longest window; kind: 0 none, 1 observed, 2 projected
        vals, kind, legs = [], [], []
        last_w = None
        for s in range(d.draft_year + 1, d.draft_year + 1 + WIN):
            r = rows_by.get(pid, {}).get(s) if pid is not None else None
            w, kd, leg = 0.0, 0, False
            if r is None:
                mn_ = raw_min.get((pid, s), 0.0) if pid is not None else 0.0
                if mn_ > 0 and s <= last_obs:          # real minutes, no rated row -> floor
                    w, kd = DRAFT_FLOOR * kpm * mn_, 1; n_floor += 1
                elif s > max_proj and last_w is not None:
                    # past the forward rows: carry his last projected season, decayed by attrition
                    w, kd = last_w * RET[_tier(d.pick)] ** (s - max_proj), 2
            else:
                w0, leg = _season_value(r)
                if w0 is not None:
                    w, kd = w0, (2 if s > last_obs else 1)
                    if s > last_obs + 1:                 # beyond the minutes model's horizon
                        w *= RET[_tier(d.pick)] ** (s - last_obs - 1)
                    if s == max_proj and kd == 2:
                        last_w = w
            vals.append(w); kind.append(kd); legs.append(leg)
        cur = None
        if pid is not None and rows_by.get(pid):
            obs = [s for s in rows_by[pid] if s <= last_obs]
            if obs:
                cur = rows_by[pid][max(obs)].get("bookerScore")
        # draft-night trades: credit the team he debuted with (first season's team) when it
        # differs from the drafting team (Doncic: drafted by ATL, debuted for DAL)
        team, via = d.team, None
        first = rows_by.get(pid, {}).get(d.draft_year + 1) if pid is not None else None
        if first is not None and first.get("team") not in (None, "?", d.team):
            team, via = first["team"], d.team
        date = DRAFT_DATES.get(int(d.draft_year), f"{d.draft_year}-06-25")
        g = ex[(ex.team == team) & (ex.start <= date) & (ex.end >= date)]
        rec = {"year": int(d.draft_year), "pick": int(d.pick), "team": team, "draftedBy": via, "player": d.player,
               "pid": pid, "gm": g.exec.iloc[-1] if len(g) else None, "currentBooker": cur,
               "college": d.college if isinstance(d.college, str) else None, "byW": {}}
        for W in DRAFT_WINDOWS:
            v = sum(vals[:W]); pv = sum(x for x, k_ in zip(vals[:W], kind[:W]) if k_ == 2)
            rec["byW"][W] = {"value": round(v, 2), "seasons": int(sum(1 for k_ in kind[:W] if k_ == 1)),
                             "projShare": round(pv / v, 2) if v > 0 else (1.0 if d.draft_year + W > last_obs else 0.0),
                             # complete: every window season observed and inside the minute files (2015+)
                             "complete": bool(d.draft_year + 1 >= 2015 and d.draft_year + W <= last_obs),
                             "legacy": bool(any(legs[:W]) or d.draft_year + 1 < 2017)}
        out.append(rec)
    # expected value by slot, fitted separately for each window: power law (the steep first
    # round) + a linear term that runs to 0 at pick 61. All coefficients >= 0 => STRICTLY
    # DECREASING in pick. Fit to the per-slot means of fully observed classes (each slot
    # weighted equally). The 4-yr curve uses BookerFormer-only classes (2016+); the 7-yr curve
    # needs classes 2014-2019 to be fully observed, so it includes the 2015-16 seasons on the
    # legacy WAA scale (rescaled on the 2017 overlap).
    curve = lambda x, a, k, b, c: a * (x + k) ** (-b) + c * (61.0 - x) / 60.0 - a * (61.0 + k) ** (-b)
    curves, info = {}, []
    for W in DRAFT_WINDOWS:
        F = pd.DataFrame([{"pick": o["pick"], "value": o["byW"][W]["value"]} for o in out
                          if o["byW"][W]["complete"] and (W > 4 or not o["byW"][W]["legacy"])])
        sm = F.groupby("pick").value.mean()
        (a, k, b, c), _ = curve_fit(curve, sm.index.values.astype(float), sm.values, p0=[30.0, 1.0, 1.0, 1.0],
                                    bounds=([0, 0, 0.05, 0], [1e9, 60, 8, 20]), maxfev=200000)
        curves[W] = {"a": round(float(a), 3), "k": round(float(k), 3), "b": round(float(b), 4), "c": round(float(c), 3),
                     "nFit": int(len(F))}
        for o in out:
            e = float(curve(o["pick"], a, k, b, c)); o["byW"][W]["expected"] = round(e, 2)
            o["byW"][W]["surplus"] = round(o["byW"][W]["value"] - e, 2)
        info.append(f"{W}-yr curve on {len(F)} picks: " + ", ".join(f"#{q} {curve(q, a, k, b, c):.2f}" for q in (1, 5, 10, 19, 30, 45, 60)))
    # flat fields = the default window (the page can switch windows client-side)
    for o in out:
        o.update(o["byW"][DRAFT_DEFAULT])
        o["byW"] = {str(W): {kk: o["byW"][W][kk] for kk in ("value", "seasons", "projShare", "complete", "expected", "surplus")}
                    for W in DRAFT_WINDOWS}
    D = pd.DataFrame(out)
    print(f"draft: {len(D)} picks {D.year.min()}-{D.year.max()}; " + " | ".join(info)
          + f"; mapped {D.pid.notna().mean():.0%} to player ids; legacy-scale {leg_scale:.2f}; "
          f"low-minute seasons credited at the floor: {n_floor}; picks matched via minute files: {n_rawmatch}; "
          "retention by tier (1-14/15-30/31-60) " + "/".join(f"{x:.3f}" for x in RET))
    D = D.replace({np.nan: None})
    return {"picks": D.to_dict("records"), "window": DRAFT_DEFAULT, "windows": list(DRAFT_WINDOWS),
            "lastObserved": last_obs, "curves": {str(W): v for W, v in curves.items()},
            "form": "a*(pick+k)^-b + c*(61-pick)/60 - a*(61+k)^-b", "floor": DRAFT_FLOOR}


def build_movers():
    """Progression / regression candidates + walk-forward validation (forecast/movers.py)."""
    p, v = CACHE / "movers.csv", CACHE / "movers_validation.json"
    if not p.exists():
        return None
    m = pd.read_csv(p)
    f = lambda x, d=2: (None if pd.isna(x) else round(float(x), d))
    rows = [{"pid": int(r.PLAYER_ID), "n": r.player, "t": r.team, "age": f(r.age, 0), "min": int(r.minutes),
             "cur": f(r.impact_total), "off": f(r.impact_off), "def": f(r.impact_def), "proj": f(r.proj_impact),
             "raw": f(r.pred_delta), "exp": f(r.exp_delta), "p": f(r.p_improve, 3), "form": f(r.form),
             "onoff": f(r.onoff_gap), "luck3": f(r.luck3, 3), "n3": (None if pd.isna(r.n3) else int(r.n3)),
             "season": int(r.season)} for r in m.itertuples()]
    return {"rows": rows, "validation": json.load(open(v)) if v.exists() else None}


def build_props():
    """Game-level player prop projections for the next week (forecast/props.py)."""
    p, v = CACHE / "props_live.csv", CACHE / "props_validation.json"
    if not p.exists() or not v.exists():
        return None
    d = pd.read_csv(p)
    val = json.load(open(v))
    r1 = lambda x: round(float(x), 2)
    rows = [[int(r.GAME_ID), r.date, int(r.PLAYER_ID), r["name"], r.team, r.opp, r1(r["min"]), r1(r.pts), r1(r.reb),
             r1(r.ast), r1(r.tpm), r1(r.stl), r1(r.blk), r1(r.tov), r1(r.pra),
             (r.status if isinstance(r.status, str) else "")] for _, r in d.iterrows()]
    return {"cols": ["gid", "date", "pid", "name", "team", "opp", "min", "pts", "reb", "ast", "tpm", "stl", "blk",
                     "tov", "pra", "status"],
            "rows": rows, "dist": {s: r["dist"] for s, r in val["stats"].items()},
            "validation": {"season": val["season"], "n_test": val["n_test"], "params": val.get("params"),
                           "stats": {s: {k: r[k] for k in ("mae_model", "mae_last_season", "mae_season_to_date",
                                                           "bias", "cov80", "p_over_mean", "over_rate", "calibration")}
                                     for s, r in val["stats"].items()}, "early": val.get("early")}}


def _volume_cols(a, gp):
    """Per-game attempts + attempt-based rates from season totals (index preserved)."""
    out = pd.DataFrame(index=a.index)
    for k in ("fga", "fg3a", "fta", "oreb", "dreb", "pf"):
        out[k] = a[k] / gp
    out["ft_pct"] = (a.ftm / a.fta).where(a.fta > 0)
    out["fg3a_rate"] = (a.fg3a / a.fga).where(a.fga > 0)
    out["ft_rate"] = (a.fta / a.fga).where(a.fga > 0)
    return out


def build_game_shots(season):
    """{GAME_ID: {q, ff, xpts, pts, dwin}} for the live season's ESPN games (forecast.game_shots).
    Compact: rates to 3 decimals, points to 1."""
    try:
        from forecast import game_shots as gs
        G = gs.season_games(season)
    except Exception as exc:                      # never let this block the export
        print(f"game shots: skipped ({exc})")
        return {}
    r3 = lambda v: None if v is None else round(float(v), 3)
    out = {}
    for gid, s in G.items():
        out[str(gid)] = {"q": s["q"], "pts": s["pts"], "dwin": r3(s["dwin"]), "pxpts": s.get("pxpts", {}),
                         "xpts": {k: round(v, 1) for k, v in s["xpts"].items()},
                         "ff": {side: {k: (r3(v) if k != "oreb_n" else v) for k, v in f.items()} for side, f in s["ff"].items()}}
    print(f"game shots: {len(out)} games (xFG / P(OREB) tables from forecast/shot_tables_{season}.json)")
    # descriptive opponent-adjusted team shot ratings (docs/preregistrations/2026-11-12-team-shot-ratings.md)
    teams = {}
    try:
        from forecast import team_scheme as tsch
        teams, per = tsch.live(G, pd.read_csv(CACHE / f"games_{season}.csv"))
        for gid, v in per.items():
            if str(gid) in out:
                out[str(gid)]["sq"] = v
        print(f"team shot ratings: {len(teams)} teams")
    except Exception as exc:
        print(f"team shot ratings: skipped ({exc})")
    out["_teams"] = teams
    return out


def build_expected():
    """Actual vs expected (walk-forward preseason projection) per player-season, 2019-2027
    (forecast/expected.py). Columnar: rows follow `cols`; e_* = expected; src: P = BOOKER-PROJ,
    C = lost-season carry, A = aged hybrid nowcast."""
    p, v = CACHE / "expected_vs_actual.csv", CACHE / "expected_validation.json"
    if not p.exists():
        return None
    d = pd.read_csv(p)
    val = json.load(open(v)) if v.exists() else {}
    # shot-volume / attempt columns (Explore filters such as "3PA per game >= 5"), from the
    # game-level box archive for completed seasons; the live season adds them below
    VOL = ["fga", "fg3a", "fta", "oreb", "dreb", "pf", "ft_pct", "fg3a_rate", "ft_rate"]
    bp = CACHE / "box_games.parquet"
    if bp.exists():
        b = pd.read_parquet(bp, columns=["season", "GAME_ID", "PLAYER_ID", "fga", "fg3a", "fta", "ftm", "oreb", "dreb", "pf"])
        a = b.groupby(["season", "PLAYER_ID"]).agg(gp=("GAME_ID", "nunique"), fga=("fga", "sum"), fg3a=("fg3a", "sum"),
                                                    fta=("fta", "sum"), ftm=("ftm", "sum"), oreb=("oreb", "sum"),
                                                    dreb=("dreb", "sum"), pf=("pf", "sum"))
        a = _volume_cols(a, a.gp).reset_index()
        d = d.drop(columns=[c for c in VOL if c in d.columns]).merge(a[["season", "PLAYER_ID"] + VOL], on=["season", "PLAYER_ID"], how="left")
    # live season: refresh ACTUALS from today's ESPN box (the daily CI run updates it; the
    # expected columns are preseason and never change)
    lp = CACHE / "espn_box_2027.csv"
    if lp.exists():
        e = pd.read_csv(lp)
        e = e[e["min"] > 0]
        if len(e):
            g = e.groupby("PLAYER_ID").agg(player=("NAME", "last"), team=("TEAM", "last"), g=("GAME_ID", "nunique"),
                                           min=("min", "sum"), pts=("pts", "sum"), reb=("reb", "sum"), ast=("ast", "sum"),
                                           stl=("stl", "sum"), blk=("blk", "sum"), tpm=("tpm", "sum"), tpa=("tpa", "sum"),
                                           tov=("tov", "sum"), fga=("fga", "sum"), fta=("fta", "sum"), ftm=("ftm", "sum"),
                                           oreb=("oreb", "sum"), dreb=("dreb", "sum"), pf=("pf", "sum"))
            act = pd.DataFrame({"g": g.g, "min": g["min"], "mpg": g["min"] / g.g}, index=g.index)
            for k in ("pts", "reb", "ast", "stl", "blk", "tpm", "tov"):
                act[k] = g[k] / g.g
            act["ts_pct"] = (g.pts / (2 * (g.fga + 0.44 * g.fta))).where(g.fga + g.fta > 0)
            act["fg3_pct"] = (g.tpm / g.tpa).where(g.tpa > 0)
            vol = _volume_cols(g.rename(columns={"tpa": "fg3a"}), g.g)
            for c in VOL:
                act[c] = vol[c]
            cur = d.season == 2027
            d.loc[cur, list(act.columns)] = np.nan
            known = set(d.loc[cur, "PLAYER_ID"].astype(int))
            for c in act.columns:
                d.loc[cur, c] = d.loc[cur, "PLAYER_ID"].astype(int).map(act[c]).values
            new = g[~g.index.isin(known)]
            if len(new):
                add = act.loc[new.index].assign(PLAYER_ID=new.index, season=2027, player=new.player, team=new.team)
                d = pd.concat([d, add.reset_index(drop=True)], ignore_index=True)
    for c in VOL:
        if c not in d.columns:
            d[c] = np.nan
    dec = {"g": 0, "min": 0, "e_g": 0, "e_min": 0, "mpg": 1, "e_mpg": 1, "ts_pct": 3, "fg3_pct": 3,
           "ft_pct": 3, "fg3a_rate": 3, "ft_rate": 3,
           "e_ts_pct": 3, "booker": 2, "waa": 2, "e_booker": 2, "e_waa": 2}
    num = ["g", "mpg", "min", "pts", "reb", "ast", "stl", "blk", "tpm", "tov", "ts_pct", "fg3_pct", "booker", "waa",
           "e_g", "e_mpg", "e_min", "e_pts", "e_reb", "e_ast", "e_stl", "e_blk", "e_tpm", "e_tov", "e_ts_pct",
           "e_booker", "e_waa"] + VOL

    def f(x, n):
        if pd.isna(x):
            return None
        x = round(float(x), n)
        return int(x) if n == 0 else x
    srcs = {"proj": "P", "carry": "C", "aged": "A"}
    rows = [[int(r.PLAYER_ID), int(r.season), r.player, (r.team if isinstance(r.team, str) else None)]
            + [f(getattr(r, c), dec.get(c, 2 if c in ("stl", "blk", "e_stl", "e_blk") else 1)) for c in num]
            + [srcs.get(r.e_booker_src)] for r in d.itertuples()]
    keep = ("mae", "rmse", "corr", "bias", "n")
    vv = {"pooled": val.get("pooled"),
          "bySeason": {k: {s: {"model": {q: x["model"][q] for q in keep},
                               "naive": {q: x["naive"][q] for q in keep if q in x["naive"]},
                               "coverage": x["coverage"]} for s, x in sv.items()}
                       for k, sv in (val.get("by_season") or {}).items()},
          "leakCheck": val.get("leak_check"), "minMinutes": val.get("min_actual_minutes"),
          "schedFactor": val.get("sched_factor"), "kpm": val.get("kpm"), "notes": val.get("notes"),
          "match": {k: val["match"][k] for k in ("seasons", "rows", "matched", "min_share_matched")}
          if val.get("match") else None}
    return {"cols": ["pid", "season", "player", "team"] + num + ["src"], "rows": rows, "validation": vv}


def attach_live(players, season):
    """Live season (real ESPN data, data_ingest/fetch_espn_season.py):
      * returns {GAME_ID: [[pid, name, team, starter, min, pts, reb, ast, stl, blk, tpm,
                 fgm, fga, ftm, fta, tov]]} box scores for the match pages
      * adds p["live"] to each `season` player row: real per-game averages, in-season
        rating now (filter state entering his next game) vs the opening prior, and his
        average game rating (0-10)."""
    from forecast import player_impacts as pi
    bp = CACHE / f"espn_box_{season}.csv"
    if not bp.exists():
        return {}
    bx = pd.read_csv(bp)
    box = {}
    for r in bx.itertuples():
        box.setdefault(str(int(r.GAME_ID)), []).append(
            [int(r.PLAYER_ID), r.NAME, r.TEAM, int(r.starter), int(r.min), int(r.pts), int(r.reb), int(r.ast),
             int(r.stl), int(r.blk), int(r.tpm), int(r.fgm), int(r.fga), int(r.ftm), int(r.fta), int(r.tov)])
    played = bx[bx["min"] > 0]
    agg = played.groupby("PLAYER_ID").agg(gp=("GAME_ID", "nunique"), mins=("min", "sum"), pts=("pts", "sum"),
                                           reb=("reb", "sum"), ast=("ast", "sum"), stl=("stl", "sum"), blk=("blk", "sum"),
                                           tpm=("tpm", "sum"), fgm=("fgm", "sum"), fga=("fga", "sum"),
                                           ftm=("ftm", "sum"), fta=("fta", "sum"))
    now, opening, now_od, open_od, traj, sd0 = {}, {}, {}, {}, {}, {}
    sp = CACHE / f"seq_players_{season}.parquet"
    if sp.exists():
        S = pd.read_parquet(sp).sort_values("date")
        S["v"] = S.o + S.d
        played_dates = set(pd.read_csv(CACHE / f"games_{season}.csv").query("HOME_WIN == HOME_WIN").DATE)
        last = max(played_dates) if played_dates else None
        nxt = S[S.date > last] if last else S
        now = nxt.groupby("PLAYER_ID").v.first().to_dict()
        opening = S.groupby("PLAYER_ID").v.first().to_dict()
        # offense / defense halves of the filter state (exact in-season off/def split)
        now_od = nxt.groupby("PLAYER_ID")[["o", "d"]].first().to_dict("index")
        open_od = S.groupby("PLAYER_ID")[["o", "d"]].first().to_dict("index")
        # game-by-game path: after each game he played, the filter state entering his team's
        # next game = his rating updated with that game. [GAME_ID, o, d, sd]
        S["sd"] = np.hypot(S.sd_o, S.sd_d)
        for q, g_ in S.groupby("PLAYER_ID", sort=False):
            g_ = g_.sort_values(["date", "GAME_ID"])
            post = g_[["o", "d", "sd"]].shift(-1)
            pl = g_.played.values.astype(bool) & post.o.notna().values
            if pl.any():
                traj[int(q)] = [[int(gid), round(float(o_), 2), round(float(d_), 2), round(float(sd_), 2)]
                                for gid, o_, d_, sd_ in zip(g_.GAME_ID.values[pl], post.o.values[pl],
                                                           post.d.values[pl], post.sd.values[pl])]
            sd0[int(q)] = round(float(g_.sd.iloc[0]), 2)
    # real +/- so far: on-court point margin (total) and net per 100 possessions, from the
    # season's stints (PLUS_MINUS is the home margin over the stint)
    pm_tot, pm_poss = {}, {}
    stp = CACHE / f"stints_{season}.csv"
    if stp.exists():
        st = pd.read_csv(stp, usecols=["GAME_ID", "HOME_LINEUP", "AWAY_LINEUP", "POSS", "PLUS_MINUS"])
        st = st[st.GAME_ID.astype(str).str.startswith("2")]
        for hl, al, poss, pm in zip(st.HOME_LINEUP, st.AWAY_LINEUP, st.POSS, st.PLUS_MINUS):
            for lu, sg in ((hl, 1.0), (al, -1.0)):
                for q in pi.parse_lineup(lu):
                    pm_tot[q] = pm_tot.get(q, 0.0) + sg * pm
                    pm_poss[q] = pm_poss.get(q, 0.0) + poss
    gr = {}
    pg = CACHE / "player_game_ratings.csv"
    if pg.exists():
        g = pd.read_csv(pg)
        g = g[g.season == season]
        for pid, x in g.groupby("PLAYER_ID"):
            m = float((x.g * x.poss).sum() / x.poss.sum())
            gr[int(pid)] = round(float(np.clip(6.6 + 1.15 * np.arcsinh(m / 6.0), 2.0, 10.0)), 1)
    # players with real minutes but no projection row (rookies, call-ups, late signings)
    # get a minimal live-only row so the live board and their player page show them
    have = {p["pid"] for p in players if p["season"] == season}
    last = played.sort_values("GAME_ID").groupby("PLAYER_ID").last()
    added = 0
    for pid, r in last.iterrows():
        pid = int(pid)
        if pid in have:
            continue
        players.append({"pid": pid, "season": season, "player": r.NAME, "team": r.TEAM,
                        "min": int(agg.loc[pid].mins), "waa": 0.0, "modelType": "live",
                        "predictive": True, "projSource": "live-only (no pre-season projection)"})
        added += 1
    n = 0
    for p in players:
        if p["season"] != season or p["pid"] not in agg.index:
            continue
        a = agg.loc[p["pid"]]; gp = float(a.gp)
        p["live"] = {"gp": int(gp), "mpg": round(a.mins / gp, 1), "pts": round(a.pts / gp, 1),
                     "reb": round(a.reb / gp, 1), "ast": round(a.ast / gp, 1), "stl": round(a.stl / gp, 1),
                     "blk": round(a.blk / gp, 1), "tpm": round(a.tpm / gp, 1),
                     "fg": (round(a.fgm / a.fga, 3) if a.fga else None), "ft": (round(a.ftm / a.fta, 3) if a.fta else None),
                     "ratingNow": (round(now[p["pid"]], 2) if p["pid"] in now else None),
                     "ratingOpen": (round(opening[p["pid"]], 2) if p["pid"] in opening else None),
                     "gameRating": gr.get(p["pid"]),
                     "pm": (round(pm_tot[p["pid"]]) if p["pid"] in pm_tot else None),
                     "pm100": (round(100 * pm_tot[p["pid"]] / pm_poss[p["pid"]], 1)
                               if pm_poss.get(p["pid"], 0) > 0 else None),
                     "min": int(a.mins)}
        q = p["pid"]
        if q in traj:
            p["live"]["traj"] = traj[q]; p["live"]["sdOpen"] = sd0.get(q)
        if q in now_od and q in open_od:
            p["live"].update({"nowO": round(float(now_od[q]["o"]), 2), "nowD": round(float(now_od[q]["d"]), 2),
                              "openO": round(float(open_od[q]["o"]), 2), "openD": round(float(open_od[q]["d"]), 2)})
        n += 1
    print(f"live {season}: box scores for {len(box)} games; season-so-far blocks on {n} player rows "
          f"({added} live-only rows added)")
    return box


def build_fantasy():
    """Fantasy H2H 8-cat projections (forecast/fantasy_proj.py) for the Fantasy page:
    per-game lines at projected minutes, projected games, rookie flag."""
    p = CACHE / "fantasy_proj_2027.csv"
    if not p.exists():
        return None
    f = pd.read_csv(p)
    f = f[f.games >= 1]
    r3 = lambda v: round(float(v), 3)
    rows = [{"pid": int(r.PLAYER_ID), "n": r.player, "t": r.team, "pos": (r.pos if isinstance(r.pos, str) else "-"),
             "age": (None if pd.isna(r.age) else int(r.age)), "g": round(float(r.games), 1), "mpg": round(float(r.mpg), 1),
             "pts": r3(r.pts_g), "reb": r3(r.reb_g), "ast": r3(r.ast_g), "stl": r3(r.stl_g), "blk": r3(r.blk_g),
             "tpm": r3(r.tpm_g), "fgm": r3(r.fgm_g), "fga": r3(r.fga_g), "ftm": r3(r.ftm_g), "fta": r3(r.fta_g),
             "rk": int(r.rookie)} for r in f.itertuples()]
    # REAL season-to-date lines (data_ingest/fetch_espn_season.py): per player
    # [date, min, fgm, fga, ftm, fta, tpm, reb, ast, stl, blk, pts]
    actual, last_date = {}, None
    bp = CACHE / "espn_box_2027.csv"
    gp_ = CACHE / "games_2027.csv"
    if bp.exists() and gp_.exists():
        bx = pd.read_csv(bp)
        dates = dict(zip(pd.read_csv(gp_).GAME_ID, pd.read_csv(gp_).DATE))
        bx = bx[bx["min"] > 0]
        for r in bx.itertuples():
            d = dates.get(r.GAME_ID)
            actual.setdefault(str(int(r.PLAYER_ID)), []).append(
                [d, int(r.min), int(r.fgm), int(r.fga), int(r.ftm), int(r.fta), int(r.tpm), int(r.reb),
                 int(r.ast), int(r.stl), int(r.blk), int(r.pts)])
        last_date = max((v[0] for l in actual.values() for v in l), default=None)
    # latest injury designation per player (collector on the data-injuries branch)
    injuries = {}
    try:
        from forecast import injury_availability as ia
        from forecast import player_impacts as pi
        L = ia.load_log().sort_values("snapshot_utc")
        L = L.drop_duplicates("athlete_id", keep="last")
        L = L[L.event.astype(str) != "CLEARED"]
        by_nm = {pi.norm_name(r["n"]): r["pid"] for r in rows}
        for r in L.itertuples():
            pid = by_nm.get(pi.norm_name(r.name))
            if pid is not None:
                injuries[str(pid)] = [str(r.designation or r.status), str(r.short_comment or "")[:160],
                                      str(r.snapshot_utc)[:10]]
    except Exception as exc:          # log unreachable -> no statuses, page still works
        print(f"fantasy: injury log unavailable ({exc})")
    # ESPN fantasy POSITION ELIGIBILITY (data_ingest/fetch_espn_positions.py): "PG,SG" etc.
    # and CBS injury RETURN DATES (data_ingest/fetch_cbs_injuries.py), matched by name
    from forecast import player_impacts as pi
    by_nm = {pi.norm_name(r["n"]): r for r in rows}
    n_el = 0
    ep = CACHE / "espn_positions.csv"
    if ep.exists():
        for e in pd.read_csv(ep).itertuples():
            r = by_nm.get(pi.norm_name(e.name))
            if r is not None and isinstance(e.positions, str) and e.positions:
                r["elig"] = e.positions; n_el += 1
    inj_cbs, cbs_date = {}, None
    cp = CACHE / "injuries_cbs.csv"
    if cp.exists():
        cbs_date = pd.Timestamp(cp.stat().st_mtime, unit="s").strftime("%Y-%m-%d")
        for c in pd.read_csv(cp).itertuples():
            r = by_nm.get(pi.norm_name(c.name))
            if r is not None:
                inj_cbs[str(r["pid"])] = [str(c.status), str(c.injury) if isinstance(c.injury, str) else "",
                                          c.return_date if isinstance(c.return_date, str) else None,
                                          int(c.out_season), str(c.updated)]
    print(f"fantasy: {len(rows)} player projections for 2027; {len(actual)} players with real games "
          f"(through {last_date}); {len(injuries)} injury statuses; {n_el} with ESPN eligibility; "
          f"{len(inj_cbs)} CBS injury lines")
    return {"season": 2027, "players": rows, "actual": actual, "lastActual": last_date,
            "injuries": injuries, "injCbs": inj_cbs, "injCbsAsOf": cbs_date,
            "cats": ["fg", "ft", "tpm", "reb", "ast", "stl", "blk", "pts"]}


def build_diagnostics(players):
    """Bayesian-model diagnostics block: uncertainty-vs-minutes, True Value fit +
    FA scatter, and the out-of-sample backtest summary."""
    from forecast import contract_value as cv

    # latest season that actually has posterior SD (projection seasons have none)
    sd_seasons = [p["season"] for p in players if p.get("sdOff") is not None]
    latest = max(sd_seasons) if sd_seasons else max(p["season"] for p in players)
    rated = [p for p in players if p.get("sdOff") is not None and p["season"] == latest]

    # uncertainty narrows with minutes: bin players by minutes, mean sd
    bins = [(250, 600), (600, 1000), (1000, 1500), (1500, 2000), (2000, 3000)]
    sd_by_min = []
    for lo, hi in bins:
        grp = [p for p in rated if lo <= p["min"] < hi]
        if grp:
            sd_by_min.append({
                "bin": f"{lo}-{hi}", "n": len(grp),
                "sdOff": round(float(np.mean([p["sdOff"] for p in grp])), 3),
                "sdDef": round(float(np.mean([p["sdDef"] for p in grp])), 3),
            })

    # True Value model + FA scatter (BOOKER prior season vs signed AAV)
    tvblob = cv._load_truevalue_model()
    booker = cv.build_booker_by_season()
    fa = cv.load_fa_signings()
    fa_scatter = []
    for r in fa.itertuples():
        b = booker.get((r.nm, int(r.sign_year)))
        if b is None or r.aav_2026 is None or np.isnan(r.aav_2026) or r.aav_2026 < 500_000:
            continue
        fa_scatter.append({"player": r.player, "booker": round(float(b), 2),
                           "aav": int(round(float(r.aav_2026)))})
    # fitted monotonic surface: True Value curve (young ref age) + an older-age curve
    # to visualize the age penalty
    bgrid = [round(0.5 * i, 1) for i in range(0, 25)]
    curve_young = [{"booker": b, "aav": int(round(cv.truevalue_predict(b, tvblob["ref_age"], tvblob)))}
                   for b in bgrid]
    curve_old = [{"booker": b, "aav": int(round(cv.truevalue_predict(b, 33.0, tvblob)))}
                 for b in bgrid]

    # credible intervals for the top players (latest season)
    top = sorted(rated, key=lambda p: p.get("bookerScore", -99), reverse=True)[:20]
    intervals = [{
        "player": p["player"], "team": p["team"], "booker": p.get("bookerScore"),
        "off": p.get("bfOff100"), "offSd": p.get("sdOff"),
        "def": p.get("bfDef100"), "defSd": p.get("sdDef"),
    } for p in top]

    return {
        "model": "BookerFormer (variational Bayesian RAPM)",
        "sdByMinutes": sd_by_min,
        "trueValue": {"kind": tvblob.get("kind", "gbm"), "n": tvblob["n"],
                      "refAge": tvblob["ref_age"], "curveYoung": curve_young,
                      "curveOld": curve_old},
        "faScatter": fa_scatter,
        "intervals": intervals,
        # out-of-sample backtest (bookerformer_backtest.py, targets 2024-25)
        "backtest": {
            "rows": [
                {"model": "Ridge RAPM (prior)", "netRmse": 4.04, "winsR2": 0.553, "cov90": None},
                {"model": "BookerFormer (additive)", "netRmse": 4.00, "winsR2": 0.608, "cov90": 0.893},
                {"model": "BookerFormer + attention", "netRmse": 4.58, "winsR2": 0.400, "cov90": 0.893},
            ],
            "note": "Trained on prior 3 seasons, evaluated out-of-sample. Additive "
                    "Bayesian model beats ridge on team net/wins with ~90% interval "
                    "coverage; the transformer layer is opt-in (did not improve OOS).",
        },
    }


def main():
    from forecast import contract_value as cv
    from forecast import leaderboard_data as lb
    from forecast import minutes_model as mm
    from forecast import player_impacts as pi

    ratings = pd.read_csv(HERE / "booker_waa_ratings_by_year.csv")
    ratings = ratings.rename(columns={"PLAYER_ID": "pid"})
    data = pi.BookerData(seasons=range(2015, 2028))
    model_map = lb.load_model_waa_map(data)
    # BookerFormer per-100 for every rated player-season: the hybrid-gap anchor fallback
    # for players with no enhanced-ridge row (model_map then has no waaBayesian100).
    _bfa = pd.read_csv(HERE / "booker_bookerformer_ratings.csv", usecols=["PLAYER_ID", "season", "impact_total"])
    bf_anchor = {(int(r.PLAYER_ID), int(r.season)): float(r.impact_total)
                 for r in _bfa.itertuples() if pd.notna(r.impact_total)}
    proj_2027 = lb.build_2027_projections(data)
    # sticky, age-curved, team-independent grades + 3-yr projections (cache/player_grades.csv)
    grades_map = {}
    gpath = CACHE / "player_grades.csv"
    if gpath.exists():
        gcols = ["grade", "gradeLetter", "gradeOff", "gradeDef", "age",
                 "proj1", "proj1Letter", "proj1Age", "proj2", "proj2Letter", "proj2Age",
                 "proj3", "proj3Letter", "proj3Age", "proj4", "proj4Letter", "proj4Age",
                 "hybOff", "hybDef", "hybBooker", "hybBkOff", "hybBkDef",
                 "hybWaa", "hybWaaOff", "hybWaaDef"]
        for r in pd.read_csv(gpath).itertuples():
            grades_map[(int(r.PLAYER_ID), int(r.season))] = {
                c: (None if (isinstance(getattr(r, c, None), float) and pd.isna(getattr(r, c)))
                    else getattr(r, c, None)) for c in gcols}
    heights = {}
    hpath = CACHE / "player_heights.csv"
    if hpath.exists():
        for r in pd.read_csv(hpath).itertuples():
            heights[int(r.PLAYER_ID)] = int(r.height_in)
    # lineup-context stats (descriptive: opp/teammate quality + real on-court +/-)
    lctx = {}
    lcpath = CACHE / "lineup_context.csv"
    if lcpath.exists():
        lcc = ["opp_quality", "tm_quality", "real_pm"]
        for r in pd.read_csv(lcpath).itertuples():
            lctx[(int(r.PLAYER_ID), int(r.season))] = {c: getattr(r, c, None) for c in lcc}
    # role/usage value: what a player is worth if used at his optimal usage (skill curve)
    role_map = {}
    rvpath = CACHE / "role_value.csv"
    if rvpath.exists():
        for r in pd.read_csv(rvpath).itertuples():
            role_map[(int(r.PLAYER_ID), int(r.season))] = {
                "usage": float(r.usage), "optUsage": float(r.opt_usage),
                "misuse": float(r.misuse), "tsNow": float(r.ts_now),
                "tsOpt": float(r.ts_opt), "upside": float(r.role_upside)}
    # crunch-time record (career-pooled 2018-2025 from pbp): clutch = last 5 min of a
    # <=5-pt game. Volume (true-shot attempts) + TS in/out of clutch. Descriptive --
    # clutch TS deltas mostly measure the BURDEN a primary option absorbs, so they are
    # surfaced, not priced into BOOKER (lineup-level test: creation preserves clutch
    # offense ~+1.5 ORtg/SD, t=2.0, but macro playoff test = null).
    clutch_map = {}
    clpath = CACHE / "clutch_players.csv"
    if clpath.exists():
        for r in pd.read_csv(clpath, index_col=0).itertuples():
            if r.tsa_c >= 100:
                clutch_map[int(r.Index)] = {
                    "tsaC": int(r.tsa_c), "tsN": round(float(r.ts_n), 3),
                    "tsC": round(float(r.ts_c), 3)}
    # BOOKER-PROJ: next-season player forecast (walk-forward; DARKO-parity overall,
    # best-in-class on team-changers). PLAYER-level only -- the team engine gate
    # rejected it (shrinkage flattens team spread), so trade/lineup sums keep impacts.
    proj_map = {}
    pjpath = CACHE / "booker_proj.csv"
    if pjpath.exists():
        for r in pd.read_csv(pjpath).itertuples():
            # attach to the season the forecast was MADE FROM (proj_for_season - 1)
            proj_map[(int(r.PLAYER_ID), int(r.proj_for_season) - 1)] = float(r.proj_impact)
    # projected next-season minutes (gated ridge + injury blend + overrides; built
    # by data_ingest/rebuild_rosters_2027.py). Lineup Lab seeds player workloads
    # from this instead of a flat 1500.
    projmin_map = {}
    pmp = CACHE / "players_2027.csv"
    if pmp.exists():
        for r in pd.read_csv(pmp).itertuples():
            projmin_map[int(r.PLAYER_ID)] = float(r.MINUTES)
    # ---- play-finisher (lob-center) calibration -------------------------------
    # OOS-validated bias: rim-running play finishers (top-quartile rim rate, no 3s,
    # no self-creation -- Gafford/Capela/Duren types) are systematically OVERRATED
    # by the lineup model: forward residual vs next-season pure RAPM -0.31
    # (t=-2.2, p=.03), offense-specific, and DARKO shows no such bias. Correction
    # fit by walk-forward joint regression arb_{t+1} ~ impact_t + lobScore_t:
    # gamma = -0.23 pts/100 per lobScore unit zeroes the archetype residual OOS
    # (-0.11, p=.35) without hurting overall forward Spearman (.3067 -> .3057).
    # Applied to every offense-bearing impact display (model per-100, hybrid
    # scores, WAA); booker_proj.csv carries its own walk-forward version.
    # (Related null: substitute/backup quality does NOT bias impacts -- resid vs
    # sub-quality corr -0.03, p=.21 -- so no on/off-style correction is needed.)
    LOB_GAMMA = -0.23
    lob_corr = {}
    kpm = 0.00012      # wins-per-(pt/100)-per-minute fallback, refined below
    sqp = CACHE / "shot_quality.csv"
    bfp = HERE / "booker_bookerformer_ratings.csv"
    min_map = {}
    if sqp.exists() and bfp.exists():
        bf = pd.read_csv(bfp)
        min_map = {(int(p), int(s)): float(m)
                   for p, s, m in zip(bf.PLAYER_ID, bf.season, bf.minutes)}
        stable = bf[(bf.impact_total.abs() > 1.0) & (bf.minutes > 500)]
        kpm = float((stable.waa_total / (stable.impact_total * stable.minutes)).median())
        sq = pd.read_csv(sqp)
        sq["minutes"] = [min_map.get((int(p), int(s)), 0.0)
                         for p, s in zip(sq.PLAYER_ID, sq.season)]
        for s, g in sq.groupby("season"):
            pool = g[g.minutes >= 750]
            if len(pool) < 100:
                continue
            def _z(c):
                mu, sd = pool[c].mean(), pool[c].std()
                return (((g[c] - mu) / sd) if sd else g[c] * 0.0).clip(-2.5, 2.5)
            score = (_z("rim_rate") - _z("three_rate") - _z("self_create")).clip(lower=0)
            for pid, v in zip(g.PLAYER_ID, score):
                if pd.notna(v) and v > 0.05:
                    lob_corr[(int(pid), int(s))] = LOB_GAMMA * float(v)

    PER100_FIELDS = ("bookerScore", "bookerOff", "waaOff100", "waaModel100",
                     "waaBayesianOff100", "waaBayesian100",
                     "hybBooker", "hybBkOff", "hybOff", "hybWaaOff100")
    WINS_FIELDS = ("waaOff", "waaModel", "hybWaa", "hybWaaOff")

    def _apply_lob(key, obj):
        d = lob_corr.get(key)
        if not d or not obj:
            return
        dw = d * kpm * min_map.get(key, 1200.0)   # wins-unit equivalent
        for f in PER100_FIELDS:
            if obj.get(f) is not None:
                obj[f] = round(obj[f] + d, 2)
        for f in WINS_FIELDS:
            if obj.get(f) is not None:
                obj[f] = round(obj[f] + dw, 2)

    for key in set(model_map) | set(grades_map):
        _apply_lob(key, model_map.get(key))
        _apply_lob(key, grades_map.get(key))
    if lob_corr:
        n_hit = sum(1 for k in lob_corr if k in model_map or k in grades_map)
        print(f"play-finisher calibration: {n_hit} player-seasons adjusted "
              f"(gamma {LOB_GAMMA}/lob unit, wins conv {kpm:.6f}/min)")
    # per-game on-court net rating (raw observable behind the ratings; Trajectory
    # scatter). Compact int arrays in game order, clipped +-60 at build time.
    gamenet_map = {}
    gnpath = CACHE / "player_game_net.csv"
    if gnpath.exists():
        for r in pd.read_csv(gnpath).itertuples():
            gamenet_map[(int(r.PLAYER_ID), int(r.season))] = \
                [int(x) for x in str(r.game_nets).split("|")]
    # player DNA: continuous style fingerprint (PCA-space) + profile rarity + comparables.
    # dna_seasons[pid] is a sorted list of (season, payload) so we can carry the most
    # recent DNA forward to a season the caches don't cover yet (e.g. 2026).
    dna_seasons = {}
    dpath = CACHE / "player_dna.csv"
    if dpath.exists():
        for r in pd.read_csv(dpath).itertuples():
            comps = []
            for tok in str(r.comparables).split("|"):
                parts = tok.split(":")
                if len(parts) >= 4:
                    comps.append({"pid": int(parts[0]), "player": ":".join(parts[1:-2]),
                                  "season": int(parts[-2]), "sim": float(parts[-1])})
            axes = []
            for tok in str(r.style_fp).split("|"):
                if ":" in tok:
                    a, p = tok.rsplit(":", 1)
                    axes.append({"axis": a, "pct": int(p)})
            dna_seasons.setdefault(int(r.PLAYER_ID), []).append((int(r.season), {
                "styleAxes": axes, "scarcityPct": int(r.scarcity_pct), "comparables": comps}))
        for pid in dna_seasons:
            dna_seasons[pid].sort()

    def _dna_for(pid, season):
        lst = dna_seasons.get(pid)
        if not lst:
            return None
        best = None
        for s, d in lst:
            if s <= season:
                best = d
        return best if best is not None else lst[0][1]
    pos_by_nm, age_map, latest_age, yos = _contract_lookups()
    # The box table lags play-by-play by a season; merge BookerData's backfilled
    # ages so the newest class (and everyone's latest season) shows a real age
    # instead of the 27.0 default.
    for (nm, s), a in data.AGE.items():
        age_map.setdefault((nm, int(s)), float(a))
    latest_seen = {}
    for (nm, s), a in age_map.items():
        if nm not in latest_seen or s > latest_seen[nm][0]:
            latest_seen[nm] = (s, a)
    for nm, (_, a) in latest_seen.items():
        latest_age.setdefault(nm, a)
    proj_min = mm.project_minutes(data, 2027)
    waa_ss = cv.build_waa_by_season()
    if not cv.MODEL_CACHE.exists():
        cv.fit_model(cv.build_waa_name_map(data, 2026))
    tv = cv.fit_truevalue_model()   # monotonic GBM: AAV ~ f(BOOKER+, age-)
    print(f"True Value model: monotonic {tv.get('kind', 'gbm')} (BOOKER+, age-), "
          f"n={tv['n']} FA signings, value read at age {tv['ref_age']}")

    players = []
    for r in ratings.itertuples():
        key = (int(r.pid), int(r.season))
        row = {
            "pid": int(r.pid), "season": int(r.season), "rank": int(r.rank),
            "player": r.player, "team": r.team,
            "min": round(float(r.minutes)), "prior": round(float(r.prior), 2),
            "waa100": round(float(r.impact_per100), 2),
            "waa": round(float(r.waa_wins), 2),
            "waaLegacy": round(float(r.waa_wins), 2),
        }
        # card minutes from the corrected stint feed (BookerFormer ratings file); the
        # legacy base table carries pre-audit stint minutes (~10% low, 2026 partial)
        if key in min_map:
            row["min"] = round(min_map[key])
        extra = model_map.get(key)
        if extra:
            row.update({
                "waaOff": extra["waaOff"],
                "waaDef": extra["waaDef"],
                "waaModel": extra["waaModel"],
                "waaOff100": extra["waaOff100"],
                "waaDef100": extra["waaDef100"],
                "waaModel100": extra["waaModel100"],
                "modelType": extra["modelType"],
                "waa": extra["waaModel"],
                "waa100": extra["waaModel100"],
            })
            # enhanced (teammate-fit ridge) numbers, kept as a leaderboard comparison
            if extra.get("waaEnhanced") is not None:
                row["waaEnhanced"] = extra["waaEnhanced"]
                row["waaEnhanced100"] = extra.get("waaEnhanced100")
            if extra.get("waa32") is not None:
                row["waa32"] = extra["waa32"]
                row["waa32Off"] = extra.get("waa32Off")
                row["waa32Def"] = extra.get("waa32Def")
                row["rankWaa32"] = extra.get("rankWaa32")
            if extra.get("sdOff") is not None:
                row["sdOff"] = extra["sdOff"]
                row["sdDef"] = extra["sdDef"]
            # BookerFormer Bayesian overlay: O/D rating per-100 + label, paired with
            # sdOff/sdDef above so the UI can show a calibrated credible interval.
            if extra.get("uncModel") is not None:
                row["uncModel"] = extra["uncModel"]
                row["bfOff100"] = extra.get("waaBayesianOff100")
                row["bfDef100"] = extra.get("waaBayesianDef100")
                row["bfTot100"] = extra.get("waaBayesian100")
            # BOOKER score: predictive WAA / 3000 poss (skill, no aging)
            if extra.get("bookerScore") is not None:
                row["bookerScore"] = extra["bookerScore"]
                row["bookerOff"] = extra.get("bookerOff")
                row["bookerDef"] = extra.get("bookerDef")
        proj = proj_2027.get(int(r.pid))
        if proj:
            row.update(proj)
        if int(r.pid) in heights:
            row["heightIn"] = heights[int(r.pid)]
        lc = lctx.get(key)
        if lc:
            row.update({k: lc[k] for k in ("opp_quality", "tm_quality", "real_pm")})
        rv = role_map.get(key)
        if rv:
            row["role"] = rv
        cl = clutch_map.get(int(r.pid))
        if cl:
            row["clutch"] = cl
        gn = gamenet_map.get(key)
        if gn:
            row["gameNets"] = gn
        pjv = proj_map.get(key)
        if pjv is not None:
            row["projNext"] = round(pjv, 2)
        if int(r.pid) in projmin_map:
            row["projMin"] = round(projmin_map[int(r.pid)])
        dn = _dna_for(int(r.pid), int(r.season))
        if dn:
            row["styleAxes"] = dn["styleAxes"]
            row["scarcityPct"] = dn["scarcityPct"]
            if dn["comparables"]:
                row["comparables"] = dn["comparables"]
        gr = grades_map.get(key)
        if gr:
            row["grade"] = gr["grade"]; row["gradeLetter"] = gr["gradeLetter"]
            row["gradeOff"] = gr["gradeOff"]; row["gradeDef"] = gr["gradeDef"]
            if gr.get("proj1") is not None:
                row["gradeProj"] = [{"age": gr[f"proj{t}Age"], "grade": gr[f"proj{t}"],
                                     "letter": gr[f"proj{t}Letter"]} for t in (1, 2, 3)]
            # BOOKER / offense / defense / WAA stay the BookerFormer MODEL values. The 50/50
            # skill blend (grades.py hyb*) was retired 2026-11: ranking next season's pure
            # RAPM and real +/- it lost to the model on every cut (all and team-changers,
            # CIs < 0), and a walk-forward skill weight picked 0 in every season 2020-25.
            # The 0-100 grade (gradeLetter) still blends skills -- a separate, sticky view.
        nm = cv.norm_name(r.player)
        # True Value = skill-based fair AAV (BOOKER score, age penalty removed).
        # Pre-2018 rows have no BOOKER score -> derive one from waaModel & minutes
        # (BOOKER = WAA scaled to a 3000-poss / ~1440-min workload).
        bscore = row.get("bookerScore")
        if bscore is None and row["min"] > 0:
            bscore = round(row.get("waaModel", row["waa"]) * 1440.0 / row["min"], 2)
        age = age_map.get((nm, int(r.season)), latest_age.get(nm, 27.0))
        lb.attach_contract_fields(row, pos_by_nm, {nm: age}, yos, bscore)
        players.append(row)

    # ---- predictive future-season rows: 2027 / 2028 / 2029 (3 years out).
    # Each player's 3-year GRADE projection (aged along the curve) plus their 2026 MODEL
    # BOOKER/WAA (BookerFormer; the skill blend is retired) aged forward in value units. Static roster (the 2027 cloned roster).
    # BOOKER-unit aging per (age-27)^2, FITTED (2026-10) on one-year changes of the hybrid
    # score (>=1000 min, >=200 next): rise -0.047, decline -0.040 (was a flat -0.06,
    # which over-aged veterans' 2028-29 rows)
    AGE_RISE, AGE_DECL = -0.047, -0.040

    def _curve(a):
        d = a - 27.0
        return (AGE_RISE if d <= 0 else AGE_DECL) * d * d

    def _age_val(v, a0, a1):
        if v is None or a0 is None:
            return v
        return round(v + _curve(a1) - _curve(a0), 2)

    # latest graded season per player (for players who lost 2025-26) + lost-season carries
    latest_grade = {}
    for (pid_, s_), gv in grades_map.items():
        if s_ <= 2026 and (pid_ not in latest_grade or s_ > latest_grade[pid_][0]):
            latest_grade[pid_] = (s_, gv)
    carry_2026 = {}
    cpath = HERE / "cache" / "rating_carry.csv"
    if cpath.exists():
        cc = pd.read_csv(cpath)
        carry_2026 = dict(zip(cc[cc.season == 2026].PLAYER_ID.astype(int), cc[cc.season == 2026].impact_total))
    fwd = data.PLAYERS.get(2027)
    # COVERAGE GAP FIX (2026-11-17): (a) a player whose grade season has no rated row (he played
    # too little, e.g. Edey 2025-26) projects from his latest rated season instead of being
    # dropped; (b) a player projected under 250 minutes preseason who is playing now uses his
    # live minutes pace (box minutes / team games x 82). Only fills rows that were missing.
    latest_model = {}
    for (q_, s_), v_ in model_map.items():
        if s_ <= 2026 and v_ and v_.get("bookerScore") is not None and (q_ not in latest_model or s_ > latest_model[q_][0]):
            latest_model[q_] = (s_, v_)
    live_pace = {}
    try:
        bx = pd.read_csv(CACHE / "espn_box_2027.csv", usecols=["GAME_ID", "PLAYER_ID", "TEAM", "min"])
        gm = pd.read_csv(CACHE / "games_2027.csv")
        gm = gm[gm.HOME_WIN.notna()]
        tgp = pd.concat([gm.HOME, gm.AWAY]).value_counts().to_dict()
        for q_, x_ in bx.groupby("PLAYER_ID"):
            n_ = tgp.get(x_.TEAM.iloc[-1], 0)
            if n_ >= 10:
                live_pace[int(q_)] = float(x_["min"].sum()) / n_ * 82.0
    except Exception as exc:
        print(f"live minutes pace: skipped ({exc})")
    n_fill_rating = n_fill_min = 0
    if fwd is not None:
        abbr = dict(zip(data.TEAMS[2027].TEAM_ID, data.TEAMS[2027].ABBR)) if 2027 in data.TEAMS else {}
        yr1 = {}        # pid -> (2027 BOOKER, off, def, age) to chain years 2-3 off the forecast
        for PROJ in (2027, 2028, 2029):
            t = PROJ - 2026
            for prow in fwd.itertuples():
                pid = int(prow.PLAYER_ID)
                mins = float(prow.MINUTES)
                g26, gs = grades_map.get((pid, 2026)), 2026
                if g26 is None and pid in latest_grade:          # lost 2025-26 season
                    gs, g26 = latest_grade[pid]
                ti = t + (2026 - gs)                              # projection horizon from his last graded season
                m26 = model_map.get((pid, gs)) or {}
                gap = []
                if m26.get("bookerScore") is None and pid in latest_model:
                    m26 = latest_model[pid][1]; gap.append(f"rating from {latest_model[pid][0]}")
                    if PROJ == 2027: n_fill_rating += 1
                if mins < 250 and live_pace.get(pid, 0) >= 250:
                    mins = round(live_pace[pid]); gap.append("minutes at live pace")
                    if PROJ == 2027: n_fill_min += 1
                if mins < 250 or not g26 or m26.get("bookerScore") is None or ti > 4 \
                        or g26.get(f"proj{ti}") is None:
                    continue
                a0 = g26.get("age")
                a1 = (a0 + ti) if a0 is not None else None
                if gs != 2026:
                    t_proj = ti
                else:
                    t_proj = t
                row = {
                    "pid": pid, "season": PROJ, "player": prow.NAME,
                    "team": abbr.get(prow.TEAM_ID, "?"), "min": round(mins),
                    "projMin": round(mins),
                    "grade": g26[f"proj{t_proj}"], "gradeLetter": g26[f"proj{t_proj}Letter"],
                    "age": g26[f"proj{t_proj}Age"],
                    "bookerScore": _age_val(m26.get("bookerScore"), a0, a1),
                    "bookerOff": _age_val(m26.get("bookerOff"), a0, a1),
                    "bookerDef": _age_val(m26.get("bookerDef"), a0, a1),
                    "bfOff100": _age_val(m26.get("waaBayesianOff100"), a0, a1),
                    "bfDef100": _age_val(m26.get("waaBayesianDef100"), a0, a1),
                    "modelType": "projection", "predictive": True,
                }
                # WAA = wins per (BOOKER x minute) x projected minutes x BOOKER, split by O/D
                row["waa"] = row["waaModel"] = round(kpm * mins * row["bookerScore"], 2)
                if row["bookerOff"] is not None and row["bookerDef"] is not None:
                    row["waaOff"] = round(kpm * mins * row["bookerOff"], 2)
                    row["waaDef"] = round(kpm * mins * row["bookerDef"], 2)
                # Year-1 rows are BOOKER-PROJ driven (the validated forward model:
                # DARKO-parity overall, best-in-class on team-changers) rather than
                # the aging-curve nowcast. PROJ is on the model per-100 scale; the
                # player's own score-vs-impact gap (~0 since the blend's retirement)
                # keeps the two aligned; WAA re-derived from projected minutes.
                pjv = proj_map.get((pid, 2026)) if PROJ == 2027 else None
                if pjv is None and PROJ == 2027 and pid in carry_2026:
                    # no 2026 season -> no PROJ features; use the carried rating through
                    # 2026 (built from his earlier seasons), aged one year
                    pjv = carry_2026[pid] + _curve(a1) - _curve(a1 - 1) if a1 is not None else carry_2026[pid]
                if pjv is not None:
                    anchor = m26.get("waaBayesian100")
                    if anchor is None:
                        anchor = bf_anchor.get((pid, gs))
                    delta = ((m26["bookerScore"] - anchor)
                             if anchor is not None else 0.0)
                    pb = round(pjv + delta, 2)
                    dv = pb - row["bookerScore"]
                    row["bookerScore"] = pb
                    for f in ("bookerOff", "bookerDef"):
                        if row.get(f) is not None:
                            row[f] = round(row[f] + dv / 2.0, 2)
                    row["waa"] = row["waaModel"] = round(kpm * mins * pb, 2)
                    row["projSource"] = "booker-proj" if gs == 2026 else "carry (lost season)"
                if PROJ == 2027:
                    yr1[pid] = (row["bookerScore"], row.get("bookerOff"), row.get("bookerDef"), a1)
                elif pid in yr1 and yr1[pid][3] is not None and a1 is not None:
                    # years 2-3 continue FROM the year-1 forecast (plus aging) instead of
                    # restarting from the 2026 score -- otherwise the path zig-zags
                    # (Siakam 2.7 -> 0.6 -> 1.9) whenever PROJ regresses year 1
                    b1, o1, d1, ay = yr1[pid]
                    dv = _curve(a1) - _curve(ay)
                    row["bookerScore"] = round(b1 + dv, 2)
                    if o1 is not None: row["bookerOff"] = round(o1 + dv / 2.0, 2)
                    if d1 is not None: row["bookerDef"] = round(d1 + dv / 2.0, 2)
                    row["waa"] = row["waaModel"] = round(kpm * mins * row["bookerScore"], 2)
                    row["projSource"] = "chained from year-1 forecast"
                if gap:
                    row["projSource"] = (row.get("projSource", "aged rating") + "; gap fill: " + ", ".join(gap))
                nm = cv.norm_name(prow.NAME)
                lb.attach_contract_fields(row, pos_by_nm, {nm: (a1 or 27.0)}, yos, row["bookerScore"])
                players.append(row)

    print(f"forward rows gap fill: {n_fill_rating} from an earlier rated season, {n_fill_min} at live minutes pace")
    by_season = {}
    for row in players:
        by_season.setdefault(row["season"], []).append(row)
    for season, rows in by_season.items():
        # rank by BOOKER (predictive skill rate); fall back to WAA where BOOKER missing
        rows.sort(key=lambda x: (x.get("bookerScore") if x.get("bookerScore") is not None
                                 else x.get("waaModel", x.get("waa", -99)) - 999), reverse=True)
        for i, row in enumerate(rows, 1):
            row["rankModel"] = i

    build_skill_profiles(players)            # savant-style percentile bars
    project_skill_profiles(                  # forward rows: projected skills (leaders board)
        players, lambda p: (p.get("age") if p.get("age") is not None
                            else age_map.get((cv.norm_name(p["player"]), p["season"]))))
    diagnostics = build_diagnostics(players)  # Bayesian calibration + True Value fit
    draft = build_draft(players, kpm)        # draft classes + value over slot (Draft pages)
    fantasy = build_fantasy()                # fantasy H2H projections (Fantasy page)

    bt = pd.read_csv(HERE / "waa_backtest_team_predictions.csv")
    team_pred = [{
        "season": int(r.season), "team": r.team,
        "actualNet": float(r.actual_net), "predNet": float(r.pred_net),
        "actualWins": int(r.actual_wins), "predWins": float(r.pred_wins),
        "oldWins": (None if pd.isna(r.old_model_wins) else float(r.old_model_wins)),
        "winErr": round(float(r.pred_wins) - float(r.actual_wins), 1),
    } for r in bt.itertuples()]

    fm = pd.read_csv(HERE / "waa_backtest_metrics.csv")
    metrics = [{
        "season": (None if str(r.season) == "POOLED" else int(r.season)),
        "label": ("Pooled" if str(r.season) == "POOLED" else f"{int(r.season)-1}-{str(int(r.season))[2:]}"),
        "netRmse": float(r.net_rmse), "netR2": float(r.net_r2),
        "winsRmse": float(r.wins_rmse), "winsMae": float(r.wins_mae),
        "winsR2": float(r.wins_r2), "winsSlope": float(r.wins_slope),
    } for r in fm.itertuples()]

    preseason = load_preseason()
    # in-season playoff / title odds, re-simulated daily from the real standings (forecast/live_odds.py)
    live_odds = None
    lo = CACHE / "live_odds_2027.csv"
    if lo.exists():
        L = pd.read_csv(lo)
        live_odds = {"date": str(L.date.iloc[0]), "rows": [
            {"team": r.team, "w": int(r.w), "l": int(r.l), "projWins": float(r.proj_wins), "p10": int(r.p10),
             "p90": int(r.p90), "pPlayoff": float(r.p_playoff), "pTop6": float(r.p_top6), "pChamp": float(r.p_champ),
             "net": float(r.net_now),
             # play-in aware round odds (forecast.preseason.round_odds); older csvs lack them
             **({"pPlayin": float(r.p_playin), "pR2": float(r.p_r2), "pCF": float(r.p_cf), "pFinals": float(r.p_finals),
                 "netPo": float(r.net_po)} if hasattr(r, "p_playin") else {})} for r in L.itertuples()]}
        # constants for the site's interactive bracket (same as the simulation)
        from forecast import preseason as _ps, player_impacts as _pi
        live_odds["po"] = {"seriesSd": _ps.SERIES_SD, "seriesHca": _ps.SERIES_HCA, "hca": _pi.HOME_COURT_ADV,
                           "gameSd": _pi.GAME_MARGIN_SD}
    # daily history (forecast/live_odds.py carries it forward from the published data.js)
    live_hist = None
    hp = CACHE / "live_odds_history_2027.csv"
    if hp.exists():
        Hh = pd.read_csv(hp)
        dates = sorted(Hh.date.unique())
        di = {d: i for i, d in enumerate(dates)}
        teams = {}
        for tm, gg in Hh.groupby("team"):
            arr = [None] * len(dates)
            for r in gg.itertuples():
                arr[di[r.date]] = [round(float(r.proj_wins), 1), int(r.p10), int(r.p90),
                                   round(float(r.p_playoff), 3), round(float(r.p_champ), 4)]
            teams[tm] = arr
        live_hist = {"season": 2027, "dates": dates, "cols": ["projWins", "p10", "p90", "pPlayoff", "pChamp"], "teams": teams}
    timeline = load_timeline()
    game_metrics = load_game_metrics()
    calibration = load_calibration()
    recent_games = load_recent_games()
    games, player_games = load_games_and_ratings()
    box = attach_live(players, 2027)          # real 2026-27 box scores + season-so-far blocks
    game_shots = build_game_shots(2027)       # line scores, four factors, xPTS, deserved win % per game
    movers = build_movers()                   # progression / regression candidates (Explore)
    props = build_props()                     # game-level player prop projections (Explore)
    xva = build_expected()                    # actual vs expected (walk-forward preseason) per player-season
    playoff_split = load_playoff_split()
    pred_bracket = load_pred_bracket()
    forecast_seasons = sorted({p["season"] for p in preseason})
    seasons = sorted({p["season"] for p in players} | set(forecast_seasons))
    trade = load_trade()
    payload = {
        "players": players,
        "teamPred": team_pred,
        "metrics": metrics,
        "seasons": seasons,
        "teamNames": TEAM_NAME,
        "baselines": {"predict41": 11.99, "oldBox": 9.01},
        "preseason": preseason,
        "liveOdds": live_odds,
        "liveOddsHistory": live_hist,
        "timeline": timeline,
        "gameMetrics": game_metrics,
        "calibration": calibration,
        "recentGames": recent_games,
        "games": games,
        "playerGames": player_games,
        "box": box,
        "teamShots": game_shots.pop("_teams", {}),
        "gameShots": game_shots,
        "movers": movers,
        "props": props,
        "xva": xva,
        "playoffSplit": playoff_split,
        "predBracket": pred_bracket,
        "forecastSeasons": forecast_seasons,
        "trade": trade,
        "draft": draft,
        "fantasy": fantasy,
        "diagnostics": diagnostics,
        "generated": pd.Timestamp.utcnow().strftime("%Y-%m-%d"),
        "generatedAt": pd.Timestamp.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ"),
    }
    out = DASH / "data.js"
    out.write_text("window.BOOKER = " + json.dumps(payload, separators=(",", ":")) + ";\n")
    print(f"wrote {out}  ({out.stat().st_size/1024:.0f} KB)  "
          f"players={len(players)} teamPred={len(team_pred)} seasons={seasons[0]}-{seasons[-1]} "
          f"preseason={len(preseason)} timeline={len(timeline)} "
          f"gameMetrics={len(game_metrics)} recentGames={len(recent_games)}")


if __name__ == "__main__":
    main()
