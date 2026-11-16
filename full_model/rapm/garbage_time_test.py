"""Garbage-time test G1 (docs/preregistrations/2026-11-13-garbage-time.md): do player game devs
without garbage time predict the next game better?"""
import json
import numpy as np
import pandas as pd
from forecast import player_impacts as pi, leverage as lev

CACHE = pi.CACHE


def devs(s):
    bk = pd.read_csv(pi.CACHE.parent / "booker_bookerformer_ratings.csv")
    imp = dict(zip(bk[bk.season == s].PLAYER_ID, bk[bk.season == s].impact_total))
    st = pd.read_csv(CACHE / f"stints_{s}.csv")
    st = st[st.GAME_ID.astype(str).str.startswith("2")].reset_index(drop=True)
    garb = lev.stints_li(st) < lev.GARBAGE_LI
    acc = {}
    for r, gb in zip(st.itertuples(), garb):
        try:
            hl = [int(x) for x in str(r.HOME_LINEUP).split(",")]; al = [int(x) for x in str(r.AWAY_LINEUP).split(",")]
        except ValueError:
            continue
        if len(hl) != 5 or len(al) != 5 or not (r.POSS == r.POSS) or r.POSS <= 0:
            continue
        res = float(r.Y) - (pi.HOME_COURT_ADV + sum(imp.get(p, 0.0) for p in hl) - sum(imp.get(p, 0.0) for p in al))
        for lu, sg in ((hl, 1), (al, -1)):
            for p in lu:
                a = acc.setdefault((int(r.GAME_ID), p), [0.0, 0.0, 0.0, 0.0])
                a[0] += r.POSS; a[1] += r.POSS * sg * res
                if not gb:
                    a[2] += r.POSS; a[3] += r.POSS * sg * res
    d = pd.DataFrame([(g, p, *v) for (g, p), v in acc.items()], columns=["GAME_ID", "PID", "pa", "sa", "pc", "sc"])
    d["dev_all"] = d.sa / d.pa
    d["dev_comp"] = np.where(d.pc > 0, d.sc / d.pc.clip(lower=1e-9), np.nan)
    return d.sort_values(["PID", "GAME_ID"]).reset_index(drop=True)


def rows(d, N=10, MINP=10):
    out = []
    for pid, g in d.groupby("PID", sort=False):
        g = g.reset_index(drop=True)
        for i in range(3, len(g)):
            t = g.iloc[i]
            if t.pa < MINP:
                continue
            h = g.iloc[max(0, i - N):i]
            pa = (h.dev_all * h.pa).sum() / h.pa.sum()
            hc = h[h.pc > 0]
            if not len(hc):
                continue
            pc = (hc.dev_comp * hc.pc).sum() / hc.pc.sum()
            out.append((t.GAME_ID, pa, pc, t.dev_all, t.dev_comp, t.pa, t.pc))
    return pd.DataFrame(out, columns=["GAME_ID", "pred_all", "pred_comp", "y_all", "y_comp", "w_all", "w_comp"])


def boot(num, den, reps=2000, seed=1):
    rng = np.random.default_rng(seed); n = len(num)
    bs = [num[ix].sum() / den[ix].sum() for ix in (rng.integers(0, n, n) for _ in range(reps))]
    return [float(num.sum() / den.sum()), float(np.percentile(bs, 2.5)), float(np.percentile(bs, 97.5))]


if __name__ == "__main__":
    R = pd.concat([rows(devs(s)).assign(season=s) for s in (2025, 2026)], ignore_index=True)
    res = {"n": int(len(R))}
    for tgt, w in (("y_all", "w_all"), ("y_comp", "w_comp")):
        m = R[R[w] > 0] if tgt == "y_comp" else R
        m = m[m[tgt].notna()]
        e = m[w] * ((m[tgt] - m.pred_comp) ** 2 - (m[tgt] - m.pred_all) ** 2)
        key = m.season.astype(str) + "_" + m.GAME_ID.astype(str)
        num = e.groupby(key).sum().values; den = m[w].groupby(key).sum().values
        res[tgt] = {"diff_comp_minus_all": boot(num, den),
                    "mse_all": float((m[w] * (m[tgt] - m.pred_all) ** 2).sum() / m[w].sum()),
                    "mse_comp": float((m[w] * (m[tgt] - m.pred_comp) ** 2).sum() / m[w].sum()), "n": int(len(m))}
    print(json.dumps(res, indent=1))
    json.dump(res, open(CACHE / "garbage_time_g1.json", "w"), indent=1)
