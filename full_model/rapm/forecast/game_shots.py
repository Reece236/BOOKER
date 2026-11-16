"""Post-game shot-quality layer for the site's box scores (live season, ESPN game summaries).

Per completed game:
  line score (points by quarter / OT)
  four factors (eFG%, TOV%, ORB%, FT rate) from the ESPN team box
  expected points  = sum over FGA of xFG x shot value + actual made free throws
  expected eFG%    = sum xFG x (1 + .5*is3) / FGA
  expected ORB%    = mean P(offensive rebound | miss) over the team's rebounded FG misses
                     (actual ORB% on the same misses shown alongside)
  deserved win %   = Monte Carlo: every FGA re-made at its xFG, free throws as they happened

xFG and P(OREB) are lookup tables fit on EARLIER seasons only (league shot charts + play-by-
play), shot zone x distance band x shot type, each cell shrunk toward its coarser parent:
  xFG   : shotdetail_{target-1}                    (last season's NBA shot chart)
  P(OREB): latest season < target with both nbastats play-by-play and shotdetail
They are committed as forecast/shot_tables_{target}.json because the CI cache is slim (no
shot charts / play-by-play). ESPN coordinates: feet, x across the court (hoop x = 25),
y from the hoop along the court (hoop y = 0.25) -- fitted to ESPN's stated shot distances
(mean |floor(dist) - stated| 0.31 ft).

  python -m forecast.game_shots build 2027      # fit + write the tables
  python -m forecast.game_shots validate 2027   # calibration on the season's ESPN games
"""
from __future__ import annotations

import glob
import json
import re
import sys
from pathlib import Path

import numpy as np
import pandas as pd

from .shot_quality import _bucket

HERE = Path(__file__).resolve().parent
CACHE = HERE.parent / "cache"
HOOP_X, HOOP_Y = 25.0, 0.25
DIST_BINS = [0, 1, 2, 3, 4, 6, 9, 13, 17, 21, 23, 25, 27, 30, 40, 99]
K_XFG, K_OREB = 50.0, 100.0
ABBR_FIX = {"GS": "GSW", "SA": "SAS", "NY": "NYK", "NO": "NOP", "UTAH": "UTA", "WSH": "WAS",
            "BKN": "BRK", "CHA": "CHO", "PHX": "PHO"}


# ------------------------------------------------------------------ geometry / features
def zone(lx, ly, dist, is3):
    """lx: feet left/right of the hoop, ly: feet from the hoop along the court."""
    if dist < 4:
        return "RA"
    if not is3:
        return "PAINT" if (abs(lx) <= 8 and ly <= 13.75) else "MID"
    if dist >= 40:
        return "HEAVE"
    return "CORNER3" if ly <= 8.75 else "ABOVE3"


def dbin(dist):
    return int(np.searchsorted(DIST_BINS, dist, side="right") - 1)


def keys(lx, ly, is3, action):
    dist = float(np.hypot(lx, ly))
    z = zone(lx, ly, dist, is3)
    b = dbin(dist)
    return (str(int(is3)), f"{z}|{b}", f"{z}|{b}|{_bucket(action)}")


# ------------------------------------------------------------------ fitting
def _table(rows, k):
    """rows: list of (key0, key1, key2, y). Hierarchical shrinkage, returns {level: {key: p}}."""
    df = pd.DataFrame(rows, columns=["k0", "k1", "k2", "y"])
    p0 = df.groupby("k0").y.mean().to_dict()
    g1 = df.groupby(["k0", "k1"]).y.agg(["sum", "count"]).reset_index()
    p1 = {r.k1: (r["sum"] + k * p0[r.k0]) / (r["count"] + k) for _, r in g1.iterrows()}
    g2 = df.groupby(["k1", "k2"]).y.agg(["sum", "count"]).reset_index()
    p2 = {r.k2: (r["sum"] + k * p1[r.k1]) / (r["count"] + k) for _, r in g2.iterrows()}
    return {"p0": {a: round(b, 5) for a, b in p0.items()}, "p1": {a: round(b, 5) for a, b in p1.items()},
            "p2": {a: round(b, 5) for a, b in p2.items()}, "n": int(len(df))}


def _shotdetail(season):
    sd = pd.read_csv(CACHE / f"shotdetail_{season}.csv",
                     usecols=["GAME_ID", "GAME_EVENT_ID", "ACTION_TYPE", "SHOT_TYPE", "LOC_X", "LOC_Y", "SHOT_MADE_FLAG"])
    sd["lx"], sd["ly"] = sd.LOC_X / 10.0, sd.LOC_Y / 10.0
    sd["is3"] = (sd.SHOT_TYPE == "3PT Field Goal").astype(int)
    return sd


def _heave(sd):
    return np.hypot(sd.lx, sd.ly) >= 40


def build(target):
    sd = _shotdetail(target - 1)
    # the 2025-26 shot chart is missing almost all heaves (50 vs ~500 a season, 44% "made"):
    # heaves come from the two seasons before it instead
    sd = sd[~_heave(sd)]
    hv = [h[_heave(h)] for h in (_shotdetail(s) for s in (target - 2, target - 3)
                                if (CACHE / f"shotdetail_{s}.csv").exists())]
    sd = pd.concat([sd] + hv, ignore_index=True)
    xfg = _table([keys(a, b, c, d) + (int(m),) for a, b, c, d, m in
                  zip(sd.lx, sd.ly, sd.is3, sd.ACTION_TYPE, sd.SHOT_MADE_FLAG)], K_XFG)
    xfg["season"] = target - 1
    # P(offensive rebound | missed FG): misses joined to the next play-by-play event
    ps = [s for s in range(target - 1, 2014, -1)
          if (CACHE / f"nbastats_{s}.csv").exists() and (CACHE / f"shotdetail_{s}.csv").exists()][0]
    pbp = pd.read_csv(CACHE / f"nbastats_{ps}.csv", usecols=["GAME_ID", "EVENTNUM", "EVENTMSGTYPE", "PERSON1TYPE"])
    pbp = pbp.sort_values(["GAME_ID", "EVENTNUM"])
    side = pbp.PERSON1TYPE.map({2: "H", 4: "H", 3: "A", 5: "A"})
    nxt_type = pbp.groupby("GAME_ID").EVENTMSGTYPE.shift(-1)
    nxt_side = side.groupby(pbp.GAME_ID).shift(-1)
    miss = pbp[(pbp.EVENTMSGTYPE == 2) & (nxt_type == 4) & side.notna() & nxt_side.notna()].copy()
    miss["oreb"] = (side[miss.index] == nxt_side[miss.index]).astype(int)
    s2 = _shotdetail(ps)
    m = miss.merge(s2, left_on=["GAME_ID", "EVENTNUM"], right_on=["GAME_ID", "GAME_EVENT_ID"])
    oreb = _table([keys(a, b, c, d) + (int(o),) for a, b, c, d, o in zip(m.lx, m.ly, m.is3, m.ACTION_TYPE, m.oreb)], K_OREB)
    oreb["season"] = ps
    out = HERE / f"shot_tables_{target}.json"
    out.write_text(json.dumps({"xfg": xfg, "oreb": oreb, "hoop": [HOOP_X, HOOP_Y], "dist_bins": DIST_BINS}))
    print(f"wrote {out.name}: xFG from {xfg['n']:,} shots ({target - 1}), P(OREB) from {oreb['n']:,} misses ({ps})")


def load(target):
    p = HERE / f"shot_tables_{target}.json"
    return json.loads(p.read_text()) if p.exists() else None


def prob(tab, k):
    return tab["p2"].get(k[2], tab["p1"].get(k[1], tab["p0"].get(k[0], 0.45)))


# ------------------------------------------------------------------ ESPN games
def _team_stats(j):
    """{team_id: {stat: value}} from the ESPN team box."""
    out = {}
    for t in j.get("boxscore", {}).get("teams", []):
        st = {}
        for s in t.get("statistics", []):
            nm, dv = s.get("name", ""), str(s.get("displayValue", ""))
            if "-" in dv and nm.endswith("Attempted"):
                a, b = dv.split("-")[:2]
                base = nm.replace("MadeFieldGoalsAttempted", "").replace("Made-", "")
                st[nm] = (float(a), float(b))
            else:
                try:
                    st[nm] = float(dv)
                except ValueError:
                    pass
        out[str(t["team"]["id"])] = st
    return out


def parse(j):
    """Shots, free throws, rebounds-after-misses and line scores from one ESPN summary."""
    comp = j["header"]["competitions"][0]
    teams = {}
    for c in comp["competitors"]:
        ab = c["team"]["abbreviation"]
        teams[str(c["team"]["id"])] = {"side": "home" if c["homeAway"] == "home" else "away",
                                       "abbr": ABBR_FIX.get(ab, ab),
                                       "q": [int(float(l.get("displayValue", l.get("value", 0)))) for l in c.get("linescores", [])],
                                       "pts": int(float(c.get("score", 0) or 0))}
    shots, fts = [], {"home": [0, 0], "away": [0, 0]}
    names = {}
    for t in j.get("boxscore", {}).get("players", []):
        for st in t.get("statistics", []):
            for a in st.get("athletes", []):
                names[str(a["athlete"]["id"])] = a["athlete"]["displayName"]
    ftm_by = {}
    plays = j.get("plays", [])
    # garbage time per play: leverage (forecast.leverage) from the score BEFORE the play and the clock
    from .leverage import li_state, GARBAGE_LI
    comp_ = {"home": {"ftm": 0, "fta": 0, "tov": 0}, "away": {"ftm": 0, "fta": 0, "tov": 0}}
    hs = as_ = 0
    gts = []
    for p in plays:
        per = int((p.get("period") or {}).get("number", 1) or 1)
        cl = str((p.get("clock") or {}).get("displayValue", "0:00"))
        try:
            mm, ss = (cl.split(":") + ["0"])[:2] if ":" in cl else ("0", cl)
            sec = int(mm) * 60 + float(ss)
        except ValueError:
            sec = 0.0
        rem = (4 - per) * 720.0 + sec if per <= 4 else sec
        gts.append(bool(li_state(hs - as_, rem) < GARBAGE_LI))
        try:
            hs, as_ = int(p.get("homeScore", hs)), int(p.get("awayScore", as_))
        except (TypeError, ValueError):
            pass
    for i, p in enumerate(plays):
        tid = str((p.get("team") or {}).get("id", ""))
        if tid in teams and not p.get("shootingPlay") and "turnover" in (p.get("type", {}).get("text", "").lower()) and not gts[i]:
            comp_[teams[tid]["side"]]["tov"] += 1
        if tid not in teams or not p.get("shootingPlay"):
            continue
        side = teams[tid]["side"]
        pa = p.get("pointsAttempted", 0)
        part = p.get("participants") or []
        aid = str(part[0]["athlete"]["id"]) if part else ""
        if pa == 1:
            fts[side][1] += 1
            fts[side][0] += 1 if p.get("scoringPlay") else 0
            if p.get("scoringPlay") and aid:
                ftm_by[aid] = ftm_by.get(aid, 0) + 1
            if not gts[i]:
                comp_[side]["fta"] += 1
                comp_[side]["ftm"] += 1 if p.get("scoringPlay") else 0
            continue
        if pa not in (2, 3):
            continue
        c = p.get("coordinate") or {}
        x, y = c.get("x"), c.get("y")
        if x is None or y is None or abs(x) > 1000 or abs(y) > 1000:
            m = re.search(r"(\d+)-foot", p.get("text", ""))
            lx, ly = 0.0, float(m.group(1)) if m else (24.0 if pa == 3 else 3.0)
        else:
            lx, ly = float(x) - HOOP_X, float(y) - HOOP_Y
        made = bool(p.get("scoringPlay"))
        reb = None
        if not made:                                   # next rebound play decides OREB / DREB
            for q in plays[i + 1:i + 4]:
                if "rebound" in (q.get("type", {}).get("text", "").lower()):
                    rt = str((q.get("team") or {}).get("id", ""))
                    reb = (rt == tid) if rt in teams else None
                    break
                if q.get("shootingPlay") or "turnover" in q.get("type", {}).get("text", "").lower():
                    break
        shots.append({"side": side, "is3": pa == 3, "made": made, "lx": lx, "ly": ly,
                      "action": p.get("type", {}).get("text", ""), "oreb": reb, "aid": aid, "name": names.get(aid, aid),
                      "gt": gts[i]})
    teams["_ftm_by"] = ftm_by
    teams["_comp"] = comp_
    teams["_names"] = names
    return teams, shots, fts


K_RECAL_SHOT, K_RECAL_REB = 1500.0, 2000.0


def recal_factors(season, T):
    """Walk-forward level correction from the season's own earlier games: per shot zone,
    (made + K*pred_mean... ) i.e. multiplier = (sum made + K) / (sum xFG + K) over games on
    EARLIER dates (K shots of prior weight at multiplier 1); one multiplier for P(OREB).
    Returns {date: ({zone: mult}, oreb_mult)}."""
    g = pd.read_csv(CACHE / f"games_{season}.csv")
    g = g[g.ESPN_ID.notna()]
    date_of = dict(zip(g.ESPN_ID.astype("int64").astype(str), g.DATE))
    per = {}
    for f in glob.glob(str(CACHE / f"espn_games_{season}" / "*.json")):
        d = date_of.get(Path(f).stem)
        if d is None:
            continue
        _, shots, _ = parse(json.loads(Path(f).read_text()))
        acc = per.setdefault(d, {"z": {}, "o": [0.0, 0.0]})
        for sh in shots:
            k = keys(sh["lx"], sh["ly"], sh["is3"], sh["action"])
            z = k[1].split("|")[0]
            a = acc["z"].setdefault(z, [0.0, 0.0])
            a[0] += sh["made"]; a[1] += prob(T["xfg"], k)
            if sh["oreb"] is not None:
                acc["o"][0] += sh["oreb"]; acc["o"][1] += prob(T["oreb"], k)
    out, cz, co = {}, {}, [0.0, 0.0]
    for d in sorted(per):
        out[d] = ({z: (m + K_RECAL_SHOT) / (p + K_RECAL_SHOT) for z, (m, p) in cz.items()},
                  (co[0] + K_RECAL_REB) / (co[1] + K_RECAL_REB))
        for z, (m, p) in per[d]["z"].items():
            c = cz.setdefault(z, [0.0, 0.0]); c[0] += m; c[1] += p
        co[0] += per[d]["o"][0]; co[1] += per[d]["o"][1]
    return out


def summarize(j, T, sims=20000, seed=0, rf=None, pshot=None, pid_of=None):
    """pshot: optional per-shot xFG (player-specific, in parse() order); else league tables x rf."""
    rz, ro = rf if rf else ({}, 1.0)
    teams, shots, fts = parse(j)
    ftm_by = teams.pop("_ftm_by", {})
    comp_ = teams.pop("_comp", None)
    fnames = teams.pop("_names", {})
    if pshot is not None:
        for sh, p in zip(shots, pshot):
            sh["p"] = float(p)
    by = {t["side"]: t for t in teams.values()}
    if len(by) != 2 or not shots:
        return None
    ts = _team_stats(j)
    sid = {t["side"]: tid for tid, t in teams.items()}
    out = {"q": {s: by[s]["q"] for s in ("home", "away")}, "ff": {}, "xpts": {}, "raw": {}}
    xs = {}
    for s in ("home", "away"):
        S = [sh for sh in shots if sh["side"] == s]
        k = [keys(sh["lx"], sh["ly"], sh["is3"], sh["action"]) for sh in S]
        p = np.clip(np.array([sh["p"] if "p" in sh else prob(T["xfg"], kk) * rz.get(kk[1].split("|")[0], 1.0)
                              for sh, kk in zip(S, k)]), 0.005, 0.995)
        v = np.array([3 if sh["is3"] else 2 for sh in S])
        xs[s] = (p, v)
        fga = len(S)
        fgm = sum(sh["made"] for sh in S); tpm = sum(sh["made"] and sh["is3"] for sh in S)
        ftm, fta = fts[s]
        st = ts.get(sid[s], {})
        o_s = "away" if s == "home" else "home"
        st_o = ts.get(sid[o_s], {})
        tov = st.get("totalTurnovers", st.get("turnovers"))
        rb = [(sh, kk) for sh, kk in zip(S, k) if sh["oreb"] is not None]
        orb = np.mean([sh["oreb"] for sh, _ in rb]) if rb else None
        xorb = float(np.clip(np.mean([prob(T["oreb"], kk) for _, kk in rb]) * ro, 0, 1)) if rb else None
        out["ff"][s] = {
            "efg": (fgm + 0.5 * tpm) / fga if fga else None,
            "xefg": float(np.sum(p * v / 2.0) / fga) if fga else None,
            "tov": tov / (fga + 0.44 * fta + tov) if tov is not None and fga else None,
            "orb": orb, "xorb": xorb, "ftr": ftm / fga if fga else None,
            "oreb_n": len(rb),
        }
        out["xpts"][s] = float(np.sum(p * v) + ftm)
        # raw counts for team shot ratings (forecast.team_scheme.live): competitive possessions only
        # (garbage time, leverage < 0.15, excluded)
        cm = np.array([not sh.get("gt", False) for sh in S], bool)
        rbc = [(sh, kk) for sh, kk in rb if not sh.get("gt", False)]
        cs = comp_[s] if comp_ else {"fta": fta, "tov": tov}
        out["raw"][s] = {"fga": int(cm.sum()), "fta": cs["fta"], "tov": cs["tov"] if comp_ else tov, "xfgpts": float(np.sum((p * v)[cm])),
                         "orb": float(sum(sh["oreb"] for sh, _ in rbc)), "nreb": len(rbc),
                         "xorb": float(sum(prob(T["oreb"], kk) for _, kk in rbc) * ro)}
        xs_c = (p[cm], v[cm])
        out.setdefault("_simc", {})[s] = xs_c
    # deserved win %: competitive possessions only (garbage-time shots and free throws left out)
    rng = np.random.default_rng(seed)
    sim = {}
    simc = out.pop("_simc")
    for s in ("home", "away"):
        p, v = simc[s]
        made = rng.random((sims, len(p))) < p
        sim[s] = made @ v + (comp_[s]["ftm"] if comp_ else fts[s][0])
    out["dwin"] = float(np.mean(sim["home"] > sim["away"]) + 0.5 * np.mean(sim["home"] == sim["away"]))
    out["pts"] = {s: by[s]["pts"] for s in ("home", "away")}
    # per-player expected points (FGA at xFG + made FTs), keyed by BOOKER player id
    if pid_of is not None:
        px_ = {}
        for s in ("home", "away"):
            p, v = xs[s]
            for sh, pp, vv in zip([sh for sh in shots if sh["side"] == s], p, v):
                k_ = pid_of(sh["aid"], sh["name"])
                px_[k_] = px_.get(k_, 0.0) + pp * vv
        for aid, n in ftm_by.items():
            k_ = pid_of(aid, fnames.get(aid, aid))
            px_[k_] = px_.get(k_, 0.0) + n
        out["pxpts"] = {str(k): round(v, 1) for k, v in px_.items()}
    return out


def season_games(season):
    """{site GAME_ID: summary} for the season's cached ESPN games (needs games_{s}.csv ESPN_ID)."""
    T = load(season)
    g = pd.read_csv(CACHE / f"games_{season}.csv")
    g = g[g.ESPN_ID.notna()]
    e2g = dict(zip(g.ESPN_ID.astype("int64").astype(str), g.GAME_ID.astype(int)))
    date_of = dict(zip(g.ESPN_ID.astype("int64").astype(str), g.DATE))
    out = {}
    if T is None:
        return out
    RF = recal_factors(season, T)
    # player-specific xFG (forecast.player_xfg): committed prior + walk-forward in-season updates
    from . import player_xfg as px
    sys.path.insert(0, str(CACHE.parent / "data_ingest"))
    import fetch_espn_season as fe
    idmap = fe.IdMap(season)
    prior, prm = px.load_prior(season)
    PS = {}
    if prior is not None:
        rows, order = [], []
        for f in glob.glob(str(CACHE / f"espn_games_{season}" / "*.json")):
            eid = Path(f).stem
            if eid not in e2g:
                continue
            _, shots, _ = parse(json.loads(Path(f).read_text()))
            for i, sh in enumerate(shots):
                rows.append((sh["lx"], sh["ly"], int(sh["is3"]), sh["action"], int(sh["made"]),
                             idmap(sh["aid"], sh["name"]), e2g[eid], date_of[eid]))
                order.append((eid, i))
        if rows:
            df = px._frame(season, *zip(*rows), T=T["xfg"])
            pw = px.walk_forward(df, prior, prm["sa"], prm["sd"], use_player=True)
            for (eid, i), p in zip(order, pw):
                PS.setdefault(eid, []).append(p)
    for f in glob.glob(str(CACHE / f"espn_games_{season}" / "*.json")):
        eid = Path(f).stem
        if eid not in e2g:
            continue
        try:
            sm = summarize(json.loads(Path(f).read_text()), T, seed=int(eid) % (2 ** 31), rf=RF.get(date_of.get(eid)),
                           pshot=PS.get(eid), pid_of=idmap)
        except Exception as exc:                      # one bad feed must not kill the export
            print(f"  game_shots: {eid} skipped ({exc})")
            continue
        if sm:
            out[e2g[eid]] = sm
    return out


def validate(season, recal=True):
    T = load(season)
    RF = recal_factors(season, T) if recal else {}
    g = pd.read_csv(CACHE / f"games_{season}.csv"); g = g[g.ESPN_ID.notna()]
    date_of = dict(zip(g.ESPN_ID.astype("int64").astype(str), g.DATE))
    rows = []
    for f in glob.glob(str(CACHE / f"espn_games_{season}" / "*.json")):
        rz, ro = RF.get(date_of.get(Path(f).stem), ({}, 1.0))
        _, shots, _ = parse(json.loads(Path(f).read_text()))
        for sh in shots:
            k = keys(sh["lx"], sh["ly"], sh["is3"], sh["action"])
            rows.append((min(.995, prob(T["xfg"], k) * rz.get(k[1].split("|")[0], 1.0)), sh["made"], sh["is3"],
                         min(1.0, prob(T["oreb"], k) * ro), sh["oreb"], k[1].split("|")[0]))
    d = pd.DataFrame(rows, columns=["p", "y", "is3", "po", "o", "z"])
    print("recalibrated (walk-forward)" if recal else "raw tables")
    ll = lambda p, y: float(-np.mean(y * np.log(p) + (1 - y) * np.log(1 - p)))
    base = d.groupby("is3").y.transform("mean")
    print(f"{season} ESPN shots: {len(d):,} | mean xFG {d.p.mean():.3f} vs actual {d.y.mean():.3f} | "
          f"log-loss {ll(d.p, d.y):.4f} vs 2PT/3PT-average baseline {ll(base, d.y):.4f}")
    d["dec"] = pd.qcut(d.p, 10, labels=False, duplicates="drop")
    print(d.groupby("dec").agg(pred=("p", "mean"), act=("y", "mean"), n=("y", "size")).round(3).T.to_string())
    print(d.groupby("z").agg(pred=("p", "mean"), act=("y", "mean"), n=("y", "size")).round(3).T.to_string())
    m = d[d.o.notna()].copy(); m["o"] = m.o.astype(float)
    print(f"rebounded misses {len(m):,} | mean P(OREB) {m.po.mean():.3f} vs actual {m.o.mean():.3f} | "
          f"log-loss {ll(m.po, m.o):.4f} vs constant {ll(np.full(len(m), m.o.mean()), m.o):.4f}")
    return d


if __name__ == "__main__":
    cmd, s = sys.argv[1], int(sys.argv[2])
    if cmd == "build":
        build(s)
    else:
        validate(s, recal=False); validate(s, recal=True)
