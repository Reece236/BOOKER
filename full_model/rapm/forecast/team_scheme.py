"""Team scheme ratings: shot generation and offensive rebounding beyond the players on the floor.

Pre-registration: docs/preregistrations/2026-11-12-team-scheme.md

Event level: every FGA / FT / rebound / turnover is tied to the ten players on the floor by walking
substitutions in event order. Constant-lineup runs ("segments") are aggregated per direction
(offense team vs defense team):
  SG  expected points per possession = (sum xFG_player x value + FTA x league FT%) / poss
      poss = FGA + 0.44 FTA - OREB + TOV
  RB  OREB - expected OREB on missed FGs (prior-season table: 2/3 x distance band)
Model per outcome (weighted ridge, player priors from the previous season):
  y = mu + home + off_team + def_team + sum(off players) + sum(def players)

  python -m forecast.team_scheme build 2026      # segments -> cache/scheme_seg_2026.parquet
  python -m forecast.team_scheme test            # pre-registered tests on 2025-26
"""
from __future__ import annotations

import glob
import re
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from scipy import sparse

HERE = Path(__file__).resolve().parent
RAPM = HERE.parent
CACHE = RAPM / "cache"
TFLOOR = 1610612000
DBANDS = [-1, 3, 9, 15, 23, 99]

# season -> play-by-play source (season = year the season ends)
PBP = {2024: ("v2", CACHE / "_tmp_pbp" / "nbastats_2023.csv"),
       2025: ("v2", CACHE / "_tmp_pbp" / "nbastats_2024.csv"),
       2026: ("v3", CACHE / "pbp_2026")}
XFG = {2025: CACHE / "player_xfg_wf2025.parquet", 2026: CACHE / "player_xfg_test2026.parquet"}


# ------------------------------------------------------------------ events
def _norm(s):
    import unicodedata
    s = unicodedata.normalize("NFKD", str(s)).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z ]", "", s.lower()).strip()


def _sec(t):
    if isinstance(t, str) and ":" in t:
        m, s = t.split(":")
        return int(m) * 60 + float(s)
    return np.nan


def _v2(path):
    d = pd.read_csv(path, low_memory=False)
    d = d[d.GAME_ID.astype(str).str.lstrip("0").str.startswith("2")]          # regular season
    t = d.EVENTMSGTYPE
    kind = np.select([t.isin([1, 2]), t == 3, t == 4, t == 5, t == 8], ["FGA", "FT", "REB", "TOV", "SUB"], "")
    desc = (d.HOMEDESCRIPTION.fillna("") + " " + d.VISITORDESCRIPTION.fillna("")).str.strip()
    p1 = pd.to_numeric(d.PLAYER1_ID, errors="coerce").fillna(0).astype("int64")
    team = pd.to_numeric(d.PLAYER1_TEAM_ID, errors="coerce")
    team = np.where(team.isna() & (p1 >= TFLOOR), p1, team)                    # team rebounds / turnovers
    home = d.dropna(subset=["HOMEDESCRIPTION"]).groupby("GAME_ID").PLAYER1_TEAM_ID.agg(
        lambda s: pd.to_numeric(s, errors="coerce").dropna().mode().iloc[0] if pd.to_numeric(s, errors="coerce").notna().any() else np.nan)
    out = pd.DataFrame({
        "GAME_ID": d.GAME_ID.astype("int64").values, "PERIOD": d.PERIOD.astype(int).values,
        "EV": d.EVENTNUM.astype(int).values, "kind": kind, "team": team,
        "sec": d.PCTIMESTRING.map(_sec).values,
        "p1": p1.values, "p2": pd.to_numeric(d.PLAYER2_ID, errors="coerce").fillna(0).astype("int64").values,
        "t2": pd.to_numeric(d.PLAYER2_TEAM_ID, errors="coerce").values, "t3": pd.to_numeric(d.PLAYER3_TEAM_ID, errors="coerce").values,
        "p3": pd.to_numeric(d.PLAYER3_ID, errors="coerce").fillna(0).astype("int64").values,
        "made": ((t == 1) | ((t == 3) & ~desc.str.contains("MISS"))).values,
        "tech": ((t == 3) & desc.str.contains("Technical")).values,
        # events a bench player can appear in (technicals, ejections): not evidence of being on the floor
        "bench": (t.isin([11]) | ((t == 6) & desc.str.contains(r"T\.FOUL|T\.Foul|Technical|Def\. 3 Sec|Delay", regex=True))).values,
    })
    out["home"] = out.GAME_ID.map(home)
    return out


def _v3(folder):
    sys.path.insert(0, str(RAPM / "data_ingest"))
    import pbpv3
    fr = []
    for f in sorted(glob.glob(str(Path(folder) / "*.parquet"))):
        d3 = pd.read_parquet(f)
        if not str(d3.gameId.iloc[0]).lstrip("0").startswith("2"):
            continue
        c = pbpv3.convert(d3)
        a = d3.actionType.values
        kind = np.select([np.isin(a, ["Made Shot", "Missed Shot"]), a == "Free Throw", a == "Rebound", a == "Turnover", a == "Substitution"],
                         ["FGA", "FT", "REB", "TOV", "SUB"], "")
        p1 = c.PLAYER1_ID.values
        team = pd.to_numeric(d3.teamId, errors="coerce").values.astype(float)
        team = np.where(((team == 0) | np.isnan(team)) & (p1 >= TFLOOR), p1, team)
        # incoming sub: every teammate whose last name matches (two Williamses on one team are
        # resolved during the lineup walk by who is actually off the floor)
        names = {}
        ok = (pd.to_numeric(d3.personId, errors="coerce") > 0) & (pd.to_numeric(d3.teamId, errors="coerce") >= TFLOOR)
        for t_, nm, pid in zip(d3.teamId[ok], d3.playerName[ok], d3.personId[ok]):
            s_ = names.setdefault((int(t_), _norm(nm)), [])
            if int(pid) not in s_:
                s_.append(int(pid))
        cand = np.empty(len(d3), dtype=object)
        p2 = c.PLAYER2_ID.values.copy()
        for i in np.where(a == "Substitution")[0]:
            m_ = re.search(r"SUB:\s*(.+?)\s+FOR\s+(.+)", str(d3.description.iloc[i]))
            if not m_ or not team[i] >= TFLOOR:
                continue
            nm = _norm(m_.group(1))
            cs = names.get((int(team[i]), nm)) or [pid for (t_, n_), ids in names.items() if t_ == int(team[i]) and (n_ in nm or nm in n_) for pid in ids]
            cs = [x for x in dict.fromkeys(cs) if x != p1[i]]
            cand[i] = tuple(cs)
            p2[i] = cs[0] if len(cs) == 1 else 0
        loc = d3.location.astype(str).values
        hm = pd.Series(team[(loc == "h") & (team >= TFLOOR)])
        desc = d3.description.astype(str)
        fr.append(pd.DataFrame({
            "GAME_ID": c.GAME_ID.values, "PERIOD": c.PERIOD.values, "EV": c.EVENTNUM.values, "kind": kind, "team": team,
            "sec": c.PCTIMESTRING.map(_sec).values,
            "p1": p1, "p2": p2, "cand": cand, "t2": team, "t3": np.nan, "p3": 0,
            "made": ((a == "Made Shot") | ((a == "Free Throw") & ~desc.str.contains("MISS"))).values,
            "tech": ((a == "Free Throw") & desc.str.contains("Technical")).values,
            "bench": ((a == "Ejection") | ((a == "Foul") & d3.subType.astype(str).str.contains("Technical|Defensive 3|Delay", regex=True))).values,
            "home": hm.mode().iloc[0] if len(hm) else np.nan}))
    return pd.concat(fr, ignore_index=True)


def events(season):
    kind, src = PBP[season]
    e = _v2(src) if kind == "v2" else _v3(src)
    # chronological: clock first (EVENTNUM is not always in time order), event number breaks ties
    e["nsec"] = -e.sec.fillna(e.groupby(["GAME_ID", "PERIOD"]).sec.ffill()).fillna(0)
    e = e.sort_values(["GAME_ID", "PERIOD", "nsec", "EV"], kind="stable").reset_index(drop=True)
    return e


# ------------------------------------------------------------------ lineup walk
def lineups(e):
    """Per event: home and away five on the floor (tuples), walking substitutions in event order.
    Period starters = players active in the period whose first substitution event is IN-free."""
    pt = {}                                                     # (game, player) -> team
    for col, tc in (("p1", "team"), ("p2", "t2"), ("p3", "t3")):
        m = (e[col] > 0) & (e[col] < TFLOOR) & (e[tc] >= TFLOOR)
        for g, p, t in zip(e.GAME_ID[m], e[col][m], e[tc][m]):
            pt.setdefault((g, p), t)
    H = np.empty(len(e), dtype=object); A = np.empty(len(e), dtype=object)
    G, P, K, P1, HM, BN = (e[c].values for c in ("GAME_ID", "PERIOD", "kind", "p1", "home", "bench"))
    P2 = e.p2.values.copy()
    CD = e.cand.values if "cand" in e else np.full(len(e), None)
    starts = np.r_[0, np.where((G[1:] != G[:-1]) | (P[1:] != P[:-1]))[0] + 1, len(e)]
    for a, b in zip(starts[:-1], starts[1:]):
        g, hm = G[a], HM[a]
        seen, came_in = [], set()
        for i in range(a, b):
            if K[i] == "SUB":
                if not P2[i] and CD[i]:
                    # ambiguous incoming name: a candidate not yet seen this period; else whoever shows up next
                    un = [x for x in CD[i] if x not in seen] or list(CD[i])
                    if len(un) > 1:
                        nxt = {}
                        for j in range(i + 1, b):
                            for p in (P1[j], P2[j]):
                                if p in un and p not in nxt:
                                    nxt[p] = j
                        un.sort(key=lambda x: nxt.get(x, b))
                    P2[i] = un[0]
                if P2[i] and P2[i] not in seen:
                    came_in.add(P2[i]); seen.append(P2[i])
                if P1[i] and P1[i] not in seen:
                    seen.append(P1[i])
            elif not BN[i]:
                for p in (P1[i], P2[i]):
                    if 0 < p < TFLOOR and p not in seen:
                        seen.append(p)
        on = {"h": set(), "a": set()}
        for p in seen:
            if p in came_in:
                continue
            t = pt.get((g, p))
            if t is None:
                continue
            on["h" if t == hm else "a"].add(p)
        for i in range(a, b):
            H[i], A[i] = tuple(sorted(on["h"])), tuple(sorted(on["a"]))
            if K[i] == "SUB" and P1[i] and P2[i]:
                s = "h" if pt.get((g, P1[i])) == hm else "a"
                on[s].discard(P1[i]); on[s].add(P2[i])
    e = e.copy()
    e["H5"], e["A5"], e["p2"] = H, A, P2
    return e


# ------------------------------------------------------------------ shot info
def shots(season):
    sd = pd.read_csv(CACHE / f"shotdetail_{season}.csv", usecols=["GAME_ID", "GAME_EVENT_ID", "SHOT_TYPE", "SHOT_DISTANCE", "PLAYER_ID"])
    sd["is3"] = (sd.SHOT_TYPE == "3PT Field Goal").astype(int)
    if season in XFG and XFG[season].exists():
        x = pd.read_parquet(XFG[season])
        assert len(x) == len(sd) and (x.pid.values == sd.PLAYER_ID.values).all(), "xFG rows must align with shotdetail"
        sd["xfg"] = x.p_pl.values
        sd["xfg_lg"] = x.p_lg.values
    return sd.rename(columns={"GAME_EVENT_ID": "EV"}).drop(columns=["SHOT_TYPE", "PLAYER_ID"])


def reb_table(season):
    """P(OREB) by shot type x distance band from that season's missed FGs."""
    e = annotate(season, need_xfg=False)
    m = e[e.miss_reb].copy()
    m["band"] = pd.cut(m.SHOT_DISTANCE.fillna(25), DBANDS, labels=False)
    return m.groupby(["is3", "band"]).oreb.mean().to_dict(), float(m.oreb.mean())


def annotate(season, need_xfg=True):
    e = lineups(events(season))
    sd = shots(season)
    e = e.merge(sd, on=["GAME_ID", "EV"], how="left")
    # for each missed FGA: was the next rebound (before the next shot/FT/turnover) by the shooting team?
    K, T, MD = e.kind.values, e.team.values, e.made.values
    G = e.GAME_ID.values
    oreb = np.full(len(e), np.nan)
    for i in np.where((K == "FGA") & ~MD)[0]:
        for j in range(i + 1, min(i + 6, len(e))):
            if G[j] != G[i]:
                break
            if K[j] == "REB":
                oreb[i] = float(T[j] == T[i]); break
            if K[j] in ("FGA", "FT", "TOV"):
                break
    e["oreb"] = oreb
    e["miss_reb"] = ~np.isnan(oreb)
    # rebounds that are offensive (count for possessions): the REB row after a miss by the same team
    e["is_oreb_ev"] = False
    idx = np.where(e.miss_reb.values & (oreb == 1))[0]
    return e


def segments(season):
    e = annotate(season)
    tab, base = reb_table(season - 1)
    ftp = _ft_pct(season - 1)
    e = e[(e.H5.map(len) == 5) & (e.A5.map(len) == 5)].copy()
    e["band"] = pd.cut(e.SHOT_DISTANCE.fillna(25), DBANDS, labels=False)
    e["xoreb"] = [tab.get((a, b), base) if m else np.nan for a, b, m in zip(e.is3.fillna(0).astype(int), e.band.fillna(4).astype(int), e.miss_reb)]
    isfga = e.kind == "FGA"
    val = np.where(e.is3.fillna(0) == 1, 3, 2)
    xf = e.xfg.where(e.xfg.notna(), e.xfg_lg) if "xfg" in e else pd.Series(np.nan, index=e.index)
    e["xpts"] = np.where(isfga, xf.fillna(pd.Series(np.where(val == 3, 0.36, 0.53), index=e.index)) * val, 0.0)
    e["pts"] = np.where(isfga & e.made, val, 0) + np.where((e.kind == "FT") & e.made, 1, 0)
    e["fga"] = isfga.astype(int)
    e["fta"] = ((e.kind == "FT") & ~e.tech).astype(int)
    e["tov"] = (e.kind == "TOV").astype(int)
    e["orb"] = e.oreb.fillna(0)
    e["nmiss"] = e.miss_reb.astype(int)
    e["xorb"] = e.xoreb.fillna(0)
    e["home_off"] = e.team == e.home
    e = e[e.team >= TFLOOR]
    # opponent team per game
    tm = e.groupby("GAME_ID").team.unique()
    e["opp"] = [next((t for t in tm[g] if t != x), np.nan) for g, x in zip(e.GAME_ID, e.team)]
    e["O5"] = np.where(e.home_off, e.H5, e.A5)
    e["D5"] = np.where(e.home_off, e.A5, e.H5)
    g = e.groupby(["GAME_ID", "team", "opp", "home_off", "O5", "D5"], sort=False).agg(
        xpts=("xpts", "sum"), pts=("pts", "sum"), fga=("fga", "sum"), fta=("fta", "sum"), tov=("tov", "sum"),
        orb=("orb", "sum"), nmiss=("nmiss", "sum"), xorb=("xorb", "sum")).reset_index()
    g["poss"] = g.fga + 0.44 * g.fta - g.orb + g.tov
    g["xpts"] += g.fta * ftp
    g["season"] = season
    return g


def _ft_pct(season):
    e = events(season)
    f = e[(e.kind == "FT") & ~e.tech]
    return float(f.made.mean())


def build(season):
    s = segments(season)
    s["O5"] = s.O5.map(lambda t: ",".join(map(str, t))); s["D5"] = s.D5.map(lambda t: ",".join(map(str, t)))
    out = CACHE / f"scheme_seg_{season}.parquet"
    s.to_parquet(out)
    print(f"{season}: {len(s):,} segments, {s.GAME_ID.nunique()} games, poss {s.poss.sum():,.0f}, "
          f"xPTS/poss {s.xpts.sum() / s.poss.sum():.3f}, PTS/poss {s.pts.sum() / s.poss.sum():.3f}, "
          f"OREB {s.orb.sum() / s.nmiss.sum():.3f} vs x {s.xorb.sum() / s.nmiss.sum():.3f}")
    return s


# ------------------------------------------------------------------ model
LP_GRID = [100, 300, 1000, 3000, 10000, 30000]
LT_GRID = [300, 1000, 3000, 10000, 30000, 100000, 300000]


def load_seg(season):
    s = pd.read_parquet(CACHE / f"scheme_seg_{season}.parquet")
    s["O5"] = s.O5.str.split(",").map(lambda x: [int(v) for v in x])
    s["D5"] = s.D5.str.split(",").map(lambda x: [int(v) for v in x])
    d = pd.read_csv(CACHE / f"shotdetail_{season}.csv", usecols=["GAME_ID", "GAME_DATE"]).drop_duplicates("GAME_ID")
    s["date"] = s.GAME_ID.map(dict(zip(d.GAME_ID, d.GAME_DATE.astype(str))))
    return s


def outcome(s, kind):
    """(frame, y, w) for SG (xPTS per possession) or RB (OREB over expected per miss)."""
    if kind == "SG":
        m = s.poss > 0
        return s[m], (s.xpts / s.poss)[m].values, s.poss[m].values
    m = s.nmiss > 0
    return s[m], ((s.orb - s.xorb) / s.nmiss)[m].values, s.nmiss[m].values


class Design:
    def __init__(self, frames):
        allp = sorted({p for f in frames for c in ("O5", "D5") for l in f[c] for p in l})
        allt = sorted({int(t) for f in frames for c in ("team", "opp") for t in f[c]})
        self.pi = {p: i for i, p in enumerate(allp)}
        self.ti = {t: i for i, t in enumerate(allt)}
        self.np, self.nt = len(allp), len(allt)
        self.k = 2 + 2 * self.np + 2 * self.nt

    def X(self, f, team=True):
        n = len(f); r, c, v = [], [], []
        r += list(range(n)); c += [0] * n; v += [1.0] * n
        r += list(range(n)); c += [1] * n; v += list(np.where(f.home_off.values, 1.0, -1.0))
        for j, (o5, d5) in enumerate(zip(f.O5.values, f.D5.values)):
            for p in o5:
                r.append(j); c.append(2 + self.pi[p]); v.append(1.0)
            for p in d5:
                r.append(j); c.append(2 + self.np + self.pi[p]); v.append(1.0)
        if team:
            b = 2 + 2 * self.np
            r += list(range(n)); c += [b + self.ti[int(t)] for t in f.team]; v += [1.0] * n
            r += list(range(n)); c += [b + self.nt + self.ti[int(t)] for t in f.opp]; v += [1.0] * n
        return sparse.csr_matrix((v, (r, c)), shape=(n, self.k))

    def pen(self, lp, lt):
        d = np.zeros(self.k); d[2:2 + 2 * self.np] = lp; d[2 + 2 * self.np:] = lt
        return d


def solve(X, y, w, pen):
    Xw = X.multiply(w[:, None]).tocsr()
    A = (X.T @ Xw).toarray() + np.diag(pen + 1e-9)
    return np.linalg.solve(A, Xw.T @ y)


def prior_offset(D, f, prior):
    po, pd_ = prior
    return np.array([sum(po.get(p, 0.0) for p in o) + sum(pd_.get(p, 0.0) for p in d) for o, d in zip(f.O5.values, f.D5.values)])


def fit(D, f, y, w, lp, lt, prior=None, team=True):
    X = D.X(f, team)
    off = prior_offset(D, f, prior) if prior else 0.0
    return solve(X, y - off, w, D.pen(lp, lt if team else 1e12)), X


def predict(D, f, b, prior=None, team=True):
    off = prior_offset(D, f, prior) if prior else 0.0
    return D.X(f, team) @ b + off


def cv(D, f, y, w, prior, team, grid_p, grid_t, folds=5, seed=0):
    g = f.GAME_ID.values; ug = np.unique(g)
    rng = np.random.default_rng(seed); fold = dict(zip(ug, rng.integers(0, folds, len(ug))))
    fi = np.array([fold[x] for x in g])
    X = D.X(f, team); off = prior_offset(D, f, prior) if prior else np.zeros(len(f))
    best = None
    for lp in grid_p:
        for lt in (grid_t if team else [1e12]):
            se = 0.0
            for k in range(folds):
                tr, te = fi != k, fi == k
                b = solve(X[tr], y[tr] - off[tr], w[tr], D.pen(lp, lt))
                e = y[te] - off[te] - X[te] @ b
                se += float(np.sum(w[te] * e * e))
            if best is None or se < best[0]:
                best = (se, lp, lt)
    return best[1], best[2]


def player_prior(season, kind):
    s = load_seg(season)
    f, y, w = outcome(s, kind)
    D = Design([f])
    lp, _ = cv(D, f, y, w, None, False, LP_GRID, None)
    b, _ = fit(D, f, y, w, lp, None, team=False)
    inv = {i: p for p, i in D.pi.items()}
    po = {inv[i]: float(b[2 + i]) for i in range(D.np)}
    pdf = {inv[i]: float(b[2 + D.np + i]) for i in range(D.np)}
    print(f"  prior {season} {kind}: lambda_p {lp}, {D.np} players")
    return po, pdf


def team_terms(D, b):
    base = 2 + 2 * D.np
    inv = {i: t for t, i in D.ti.items()}
    return pd.DataFrame({"team": [inv[i] for i in range(D.nt)], "off": b[base:base + D.nt], "def": b[base + D.nt:base + 2 * D.nt]})


def boot_ci(per_game_num, per_game_den, reps=2000, seed=1):
    ug = np.arange(len(per_game_num)); rng = np.random.default_rng(seed)
    bs = [per_game_num[ix].sum() / per_game_den[ix].sum() for ix in (rng.integers(0, len(ug), len(ug)) for _ in range(reps))]
    return per_game_num.sum() / per_game_den.sum(), np.percentile(bs, 2.5), np.percentile(bs, 97.5)


def test(season=2026, reps=500):
    import json
    s = load_seg(season)
    med = np.median(pd.Series(s.drop_duplicates("GAME_ID").date).values.astype(int))
    res = {}
    for kind in ("SG", "RB"):
        prior = player_prior(season - 1, kind)
        f, y, w = outcome(s, kind)
        D = Design([f])
        h1 = f.date.astype(int).values < med
        f1, y1, w1 = f[h1], y[h1], w[h1]
        lp, lt = cv(D, f1, y1, w1, prior, True, LP_GRID, LT_GRID)
        lp0, _ = cv(D, f1, y1, w1, prior, False, LP_GRID, None)
        print(f"{kind}: lambda_p {lp}, lambda_t {lt} (players-only lambda_p {lp0})")
        r = {"lambda_p": lp, "lambda_t": lt, "lambda_p_players_only": lp0}
        # ---- T1 stability: odd vs even games
        odd = (f.GAME_ID.values % 2) == 1
        def terms(m, ix=None):
            ff, yy, ww = f[m], y[m], w[m]
            if ix is not None:
                ff, yy, ww = ix(ff, yy, ww)
            b, _ = fit(D, ff, yy, ww, lp, lt, prior)
            return team_terms(D, b).set_index("team")
        def resample(seed):
            rng = np.random.default_rng(seed)
            def ix(ff, yy, ww):
                ug = np.unique(ff.GAME_ID.values); pick = rng.choice(ug, len(ug))
                cnt = pd.Series(pick).value_counts()
                rep = ff.GAME_ID.map(cnt).fillna(0).values
                return ff, yy, ww * rep
            return ix
        A, B = terms(odd), terms(~odd)
        for side in ("off", "def"):
            r[f"T1_{side}_r"] = float(np.corrcoef(A[side], B[side].reindex(A.index))[0, 1])
        bs = {"off": [], "def": []}
        for k in range(reps):
            A_, B_ = terms(odd, resample(2 * k + 10)), terms(~odd, resample(2 * k + 11))
            for side in ("off", "def"):
                bs[side].append(np.corrcoef(A_[side], B_[side].reindex(A_.index))[0, 1])
        for side in ("off", "def"):
            r[f"T1_{side}_ci"] = [float(np.percentile(bs[side], 2.5)), float(np.percentile(bs[side], 97.5))]
            print(f"  T1 {kind}-{side}: r = {r[f'T1_{side}_r']:+.3f}  CI [{r[f'T1_{side}_ci'][0]:+.3f}, {r[f'T1_{side}_ci'][1]:+.3f}]")
        # ---- T2 usefulness: first half -> second half, with vs without team terms
        bt, _ = fit(D, f1, y1, w1, lp, lt, prior)
        bp, _ = fit(D, f1, y1, w1, lp0, None, prior, team=False)
        f2, y2, w2 = f[~h1], y[~h1], w[~h1]
        pt, pp = predict(D, f2, bt, prior), predict(D, f2, bp, prior, team=False)
        g2 = f2.GAME_ID.values; ug = np.unique(g2); gi = np.searchsorted(ug, g2)
        num = np.bincount(gi, w2 * ((y2 - pt) ** 2 - (y2 - pp) ** 2)); den = np.bincount(gi, w2)
        m_, lo, hi = boot_ci(num, den)
        r["T2"] = [float(m_), float(lo), float(hi)]
        r["T2_mse_players"] = float(np.sum(w2 * (y2 - pp) ** 2) / w2.sum())
        print(f"  T2 {kind}: weighted MSE players {r['T2_mse_players']:.5f}; team - players {m_:+.6f} CI [{lo:+.6f}, {hi:+.6f}]")
        # ---- T3 (reported): against ACTUAL results
        if kind == "SG":
            ya = (f2.pts / f2.poss).values
            num3 = np.bincount(gi, w2 * ((ya - pt) ** 2 - (ya - pp) ** 2))
            m3, lo3, hi3 = boot_ci(num3, den)
            r["T3"] = [float(m3), float(lo3), float(hi3)]
            print(f"  T3 SG vs actual pts/poss: team - players {m3:+.6f} CI [{lo3:+.6f}, {hi3:+.6f}]")
        else:
            r["T3"] = r["T2"]
            print("  T3 RB: identical to T2 (outcome is actual OREB minus a fixed expectation)")
        # full-season team terms (for the record)
        b, _ = fit(D, f, y, w, lp, lt, prior)
        tt = team_terms(D, b)
        r["teams"] = tt.round(5).to_dict("records")
        res[kind] = r
    out = CACHE / f"scheme_test_{season}.json"
    out.write_text(json.dumps(res, indent=1))
    print("wrote", out)
    return res


# ------------------------------------------------------------------ team ratings (no personnel split)
TL_GRID = [1, 3, 10, 30, 100, 300, 1000, 3000, 10000]


def team_games(s):
    g = s.groupby(["GAME_ID", "team", "opp", "home_off"], as_index=False)[["xpts", "pts", "poss", "orb", "xorb", "nmiss"]].sum()
    if "date" in s:
        g["date"] = g.GAME_ID.map(s.drop_duplicates("GAME_ID").set_index("GAME_ID").date)
    return g


def team_fit(g, y, w, lam):
    teams = sorted(set(g.team) | set(g.opp)); ti = {t: i for i, t in enumerate(teams)}; nt = len(teams)
    n = len(g)
    X = np.zeros((n, 2 + 2 * nt)); X[:, 0] = 1; X[:, 1] = np.where(g.home_off.values, 1.0, -1.0)
    X[np.arange(n), 2 + g.team.map(ti).values] = 1; X[np.arange(n), 2 + nt + g.opp.map(ti).values] = 1
    pen = np.r_[1e-9, 1e-9, np.full(2 * nt, lam)]
    b = np.linalg.solve((X * w[:, None]).T @ X + np.diag(pen), (X * w[:, None]).T @ y)
    return {"mu": b[0], "home": b[1], "off": dict(zip(teams, b[2:2 + nt])), "def": dict(zip(teams, b[2 + nt:]))}


def team_pred(m, g):
    return m["mu"] + m["home"] * np.where(g.home_off.values, 1.0, -1.0) + g.team.map(m["off"]).fillna(0).values + g.opp.map(m["def"]).fillna(0).values


def team_cv(g, y, w, folds=5, seed=0):
    ug = np.unique(g.GAME_ID); fold = dict(zip(ug, np.random.default_rng(seed).integers(0, folds, len(ug))))
    fi = g.GAME_ID.map(fold).values
    best = None
    for lam in TL_GRID:
        se = 0.0
        for k in range(folds):
            tr, te = fi != k, fi == k
            m = team_fit(g[tr], y[tr], w[tr], lam)
            se += float(np.sum(w[te] * (y[te] - team_pred(m, g[te])) ** 2))
        if best is None or se < best[0]:
            best = (se, lam)
    return best[1]


def ratings(g, kind):
    y = {"SR": g.xpts / g.poss, "NR": g.pts / g.poss, "RB": (g.orb - g.xorb) / g.nmiss.clip(lower=1)}[kind].values
    w = (g.nmiss if kind == "RB" else g.poss).values.astype(float)
    lam = team_cv(g, y, w)
    return team_fit(g, y, w, lam), lam


def test_ratings(season=2026, reps=2000):
    import json
    g = team_games(load_seg(season))
    d = g.date.astype(int).values
    med = np.median(g.drop_duplicates("GAME_ID").date.astype(int).values)
    g1, g2 = g[d < med], g[d >= med]
    M, L = {}, {}
    for k in ("SR", "NR"):
        M[k], L[k] = ratings(g1, k)
    h = g2[g2.home_off].set_index("GAME_ID"); a = g2[~g2.home_off].set_index("GAME_ID").reindex(h.index)
    ok = a.team.notna(); h, a = h[ok], a[ok]
    poss = (h.poss + a.poss) / 2
    actual = 100 * (h.pts - a.pts) / poss
    def pm(m):
        r = lambda t: m["off"].get(t, 0) - m["def"].get(t, 0)
        return 100 * (2 * m["home"] + h.team.map(r) - a.team.map(r))
    P = {k: pm(M[k]) for k in ("SR", "NR")}
    P["avg"] = (P["SR"] + P["NR"]) / 2
    e = {k: ((actual - v) ** 2).values for k, v in P.items()}
    rng = np.random.default_rng(1); n = len(actual)
    out = {"lambda": L, "games_test": int(n)}
    for k in ("SR", "avg"):
        d_ = e[k] - e["NR"]
        bs = [d_[ix].mean() for ix in (rng.integers(0, n, n) for _ in range(reps))]
        out[f"{k}-NR"] = [float(d_.mean()), float(np.percentile(bs, 2.5)), float(np.percentile(bs, 97.5))]
    for k in P:
        out[f"mse_{k}"] = float(e[k].mean())
        out[f"acc_{k}"] = float(np.mean(np.sign(P[k].values) == np.sign(actual.values)))
    # full-season descriptive ratings (per 100)
    full = {}
    for k in ("SR", "NR", "RB"):
        m, lam = ratings(g, k)
        full[k] = {"lambda": lam, "off": {str(int(t)): 100 * v for t, v in m["off"].items()}, "def": {str(int(t)): 100 * v for t, v in m["def"].items()}}
    out["full"] = full
    (CACHE / f"team_ratings_test_{season}.json").write_text(json.dumps(out, indent=1))
    print(json.dumps({k: v for k, v in out.items() if k != "full"}, indent=1))
    return out


# ------------------------------------------------------------------ live season (site)
FT_PCT_2026 = 0.782          # 2025-26 league FT% (non-technical), from _ft_pct(2026)
LIVE_LAMBDA = 1000           # possessions; the CV choice on 2025-26 (team_ratings_test_2026.json)


def live(G, games):
    """Descriptive, opponent-adjusted team shot ratings for the live season (ESPN games).
    G: forecast.game_shots.season_games output; games: games_{season}.csv frame.
    Returns ({team: {so, sd, ro, rd, n}}, {gid: {home: [off, def], away: [off, def]}}), per 100."""
    meta = games.set_index("GAME_ID")
    rows = []
    for gid, sm in G.items():
        if gid not in meta.index or "raw" not in sm:
            continue
        h, a = meta.at[gid, "HOME"], meta.at[gid, "AWAY"]
        for side, t, o in (("home", h, a), ("away", a, h)):
            r = sm["raw"][side]
            if r["tov"] is None:
                continue
            poss = r["fga"] + 0.44 * r["fta"] - r["orb"] + r["tov"]
            rows.append({"GAME_ID": gid, "team": t, "opp": o, "home_off": side == "home", "poss": poss,
                         "xpts": r["xfgpts"] + FT_PCT_2026 * r["fta"], "orb": r["orb"], "xorb": r["xorb"], "nmiss": r["nreb"]})
    g = pd.DataFrame(rows)
    if len(g) < 60:
        return {}, {}
    ysr = (g.xpts / g.poss).values; w = g.poss.values.astype(float)
    m = team_fit(g, ysr, w, LIVE_LAMBDA)
    yrb = ((g.orb - g.xorb) / g.nmiss.clip(lower=1)).values
    mr = team_fit(g, yrb, g.nmiss.values.astype(float), LIVE_LAMBDA / 2)
    teams = {t: {"so": round(100 * m["off"][t], 2), "sd": round(100 * m["def"][t], 2),
                 "ro": round(100 * mr["off"][t], 2), "rd": round(100 * mr["def"][t], 2),
                 "n": int((g.team == t).sum())} for t in m["off"]}
    # per game: shots generated vs what this opponent usually allows (and allowed vs what it usually gets)
    exp_ = m["mu"] + m["home"] * np.where(g.home_off, 1.0, -1.0)
    g["off_g"] = 100 * (ysr - (exp_ + g.opp.map(m["def"]).values))
    g["def_g"] = 100 * (ysr - (exp_ + g.team.map(m["off"]).values))           # from the opponent's view
    per = {}
    for r in g.itertuples():
        side = "home" if r.home_off else "away"
        per.setdefault(r.GAME_ID, {}).setdefault(side, [None, None])[0] = round(r.off_g, 1)
        other = "away" if r.home_off else "home"
        per[r.GAME_ID].setdefault(other, [None, None])[1] = round(r.def_g, 1)
    return teams, per


if __name__ == "__main__":
    if sys.argv[1] == "ratings":
        test_ratings(); sys.exit()
    if sys.argv[1] == "build":
        build(int(sys.argv[2]))
    elif sys.argv[1] == "test":
        test(reps=int(sys.argv[2]) if len(sys.argv) > 2 else 500)
