"""Corrected re-run of the shot-predictability playoff test.
Plan: docs/preregistrations/2026-12-20-versatility-rerun-and-net-shrink.md (frozen at 5544fb0).
Run:  python versatility_test.py -> docs/research/versatility_test.json
"""
import json
import numpy as np, pandas as pd
from forecast import versatility as vz, shot_quality as sq, uncertainty as unc

RNG = np.random.default_rng(20261220); F = vz.FEATURES


def xfg_fit_apply(reg, po):
    """Expected-make model fitted on the regular season, applied to regular and playoff shots."""
    from sklearn.ensemble import HistGradientBoostingClassifier
    both = pd.concat([reg.assign(_po=0), po.assign(_po=1)], ignore_index=True)
    X = pd.concat([both[["dist", "is3"]], pd.get_dummies(both.bucket, prefix="b"), pd.get_dummies(both.zone, prefix="z")], axis=1).values
    r = (both._po == 0).to_numpy()
    m = HistGradientBoostingClassifier(max_depth=4, max_iter=200, learning_rate=0.06, min_samples_leaf=200, l2_regularization=1.0, random_state=7).fit(X[r], both.made.values[r])
    both["xfg"] = m.predict_proba(X)[:, 1]
    return both[r].copy(), both[~r].copy()


def build():
    fr = []
    for s in range(2016, 2026):
        reg, po = vz._prep(vz.load_shots(s)), vz._prep(vz.load_shots(s, True))
        reg, po = xfg_fit_apply(reg, po)
        cells = pd.MultiIndex.from_product([sorted(reg.zone.unique()), sorted(reg.bucket.unique())])
        rows = []
        for (pid, nm), g in reg.groupby(["PLAYER_ID", "PLAYER_NAME"]):
            if len(g) >= vz.MIN_SHOTS:
                r = vz.player_metrics(g, cells); r.update(season=s, PLAYER_ID=int(pid), player=nm); rows.append(r)
        d = pd.DataFrame(rows); vol = d.self_create * d.shots; d["creator_load"] = (vol - vol.mean()) / vol.std()
        po["oe"] = (po.made - po.xfg) * po.pts_val
        p = po.groupby("PLAYER_ID").oe.agg(po_shots="size", po_pts_oe100=lambda v: v.mean() * 100).reset_index()
        fr.append(d.merge(p[p.po_shots >= 60], on="PLAYER_ID", how="left"))
    v = pd.concat(fr, ignore_index=True)
    v["age"] = unc.attach_attrs(v[["player", "season"]].assign(minutes=1000)).age.values
    return v


def fit(d, y, f, ctrl, w):
    X = np.column_stack([np.ones(len(d)), vz._z(d[f]).values] + [d[c].values for c in ctrl]); W = np.sqrt(d[w].values.astype(float))
    return float(np.linalg.lstsq(X * W[:, None], d[y].values * W, rcond=None)[0][1])


def boot(d, y, f, ctrl, w, n=2000):
    d = d.dropna(subset=[f, y, w] + ctrl).reset_index(drop=True)
    idx = {p: g.index.to_numpy() for p, g in d.groupby("PLAYER_ID")}; ids = np.array(list(idx))
    bs = [fit(d.iloc[np.concatenate([idx[p] for p in RNG.choice(ids, len(ids))])], y, f, ctrl, w) for _ in range(n)]
    return d, [round(fit(d, y, f, ctrl, w), 3), round(float(np.percentile(bs, 5)), 3), round(float(np.percentile(bs, 95)), 3)]


def main():
    v = build(); rel = vz.reliability(v)
    out = {"freeze": "5544fb0", "player_seasons": int(len(v)), "with_playoff_shots": int(v.po_shots.notna().sum()),
           "reliability": {f: [round(r, 2), n] for f, (r, n) in rel.items()}}
    jb = v[v.player == "Jaylen Brown"]; cs = v.dropna(subset=["side_bias"]).groupby("PLAYER_ID").side_bias.mean()
    out["jaylen_brown_side_bias"] = {"career_mean": round(float(jb.side_bias.mean()), 3), "percentile": round(float((cs < jb.side_bias.mean()).mean()), 2)}
    ps = vz.load_playoff_split()
    wavg = lambda g, c: np.average(g[c], weights=g.shots)
    A, B = {}, {}
    v["delta"] = v.po_pts_oe100 - v.pts_oe100
    for f in F:
        ok = v.dropna(subset=[f, "age"])
        car = ok.groupby("PLAYER_ID").apply(lambda g: pd.Series({f: wavg(g, f), "age": wavg(g, "age")}), include_groups=False).reset_index().merge(ps, on="PLAYER_ID")
        d, e = boot(car, "po_diff", f, ["reg10", "age"], "po_games")
        # leave-one-season-out: recompute career averages without that season
        loso = []
        for s in sorted(ok.season.unique()):
            c2 = ok[ok.season != s].groupby("PLAYER_ID").apply(lambda g: pd.Series({f: wavg(g, f), "age": wavg(g, "age")}), include_groups=False).reset_index().merge(ps, on="PLAYER_ID")
            loso.append(np.sign(fit(c2, "po_diff", f, ["reg10", "age"], "po_games")) == np.sign(e[0]))
        A[f] = {"n": int(len(d)), "rating_pts_per_sd": e, "loso_same_sign": f"{int(sum(loso))}/{len(loso)}"}
        d, e = boot(v[v.po_shots.notna()], "delta", f, ["pts_oe100", "age"], "po_shots")
        B[f] = {"n": int(len(d)), "pts_oe100_per_sd": e}
    out["A_career_playoff_rating_gap"] = A; out["B_playoff_shot_making"] = B
    passed = [f for f in F if rel[f][0] >= .4 and (A[f]["rating_pts_per_sd"][1] > 0 or A[f]["rating_pts_per_sd"][2] < 0) and abs(A[f]["rating_pts_per_sd"][0]) >= .5 and A[f]["loso_same_sign"].split("/")[0] == A[f]["loso_same_sign"].split("/")[1]]
    out["decision"] = ("PASS: " + ", ".join(passed)) if passed else "null: no adjustment, no player-page row"
    open("docs/research/versatility_test.json", "w").write(json.dumps(out, indent=1)); print(json.dumps(out, indent=1))


if __name__ == "__main__":
    main()
