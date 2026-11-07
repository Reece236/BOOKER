"""Official NBA team logos (cdn.nba.com primary SVGs) -> dashboard/assets/logos/{ABBR}.svg.

Abbreviations follow the site's Basketball-Reference codes (BRK, CHO, PHO). Re-run after a
rebrand: python data_ingest/fetch_team_logos.py
"""
from pathlib import Path
import urllib.request

TEAM_ID = {
    "ATL": 1610612737, "BOS": 1610612738, "BRK": 1610612751, "CHO": 1610612766, "CHI": 1610612741,
    "CLE": 1610612739, "DAL": 1610612742, "DEN": 1610612743, "DET": 1610612765, "GSW": 1610612744,
    "HOU": 1610612745, "IND": 1610612754, "LAC": 1610612746, "LAL": 1610612747, "MEM": 1610612763,
    "MIA": 1610612748, "MIL": 1610612749, "MIN": 1610612750, "NOP": 1610612740, "NYK": 1610612752,
    "OKC": 1610612760, "ORL": 1610612753, "PHI": 1610612755, "PHO": 1610612756, "POR": 1610612757,
    "SAC": 1610612758, "SAS": 1610612759, "TOR": 1610612761, "UTA": 1610612762, "WAS": 1610612764,
}
OUT = Path(__file__).resolve().parent.parent / "dashboard" / "assets" / "logos"


def _sized(svg: bytes) -> bytes:
    """Give the root <svg> explicit width/height (from its viewBox): Firefox will not draw a
    size-less SVG onto a canvas, and the charts use these as point markers."""
    import re
    txt = svg.decode("utf-8")
    m = re.search(r"<svg\b[^>]*>", txt)
    tag = m.group(0)
    if " width=" not in tag:
        vb = re.search(r'viewBox="\s*[-\d.]+[ ,]+[-\d.]+[ ,]+([\d.]+)[ ,]+([\d.]+)', tag)
        w, h = (vb.group(1), vb.group(2)) if vb else ("100", "100")
        txt = txt.replace(tag, tag[:-1] + f' width="{w}" height="{h}">', 1)
    return txt.encode("utf-8")


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for ab, tid in TEAM_ID.items():
        url = f"https://cdn.nba.com/logos/nba/{tid}/primary/L/logo.svg"
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        svg = urllib.request.urlopen(req, timeout=30).read()
        assert svg.lstrip().startswith(b"<"), ab
        svg = _sized(svg)
        (OUT / f"{ab}.svg").write_bytes(svg)
        print(ab, len(svg))


if __name__ == "__main__":
    main()
