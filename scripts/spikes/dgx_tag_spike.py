# /// script
# dependencies = ["httpx", "pillow"]
# ///
"""Spike: can the DGX auto-vision endpoint tag wedding pose photos into a fixed vocab as JSON?"""
import base64, io, json, statistics, sys, time
from pathlib import Path
import httpx
from PIL import Image

HERE = Path(__file__).parent
URL = "https://example-host.example.invalid:8444/v1/chat/completions"
UA = {"User-Agent": "shotpocket-spike/0.1 (homelab)"}
IMAGES = {  # name -> Commons file title (all CC / PD; licenses recorded in README of report)
    "couple": "A_wedding_couple_at_Paltaniemi_beach,_Kajaani.JPG",
    "group": "Wedding_group_photo_Thelwall.jpg",
    "rings": "Placing_a_wedding_ring.jpg",
    "candid": "Mijikenda_Cultural_Dance_During_Pre-Wedding_Blessing.jpg",
}
MOMENT_GLOSS = {  # one-line gloss per moment so the model separates "details" from "ceremony"
    "getting ready": "hair, makeup, dressing, suiting up, people preparing",
    "details": "close-ups of objects (rings, dress, shoes, veil, jewelry, invitation, boutonniere, cufflinks, cake, table decor) with no face visible: any tight crop on hands, rings or objects is details even if a hand is in frame",
    "first look": "the couple's first private reveal before the ceremony",
    "ceremony": "wide or medium shots of the vows, processional, recessional, officiant, aisle",
    "family formals": "posed groups of family, with or without the couple",
    "wedding party": "bridesmaids and groomsmen, posed or playful",
    "couple portraits": "the two of them alone, posed or guided",
    "reception": "dancing, toasts, entrances, cake cutting, guests, send-off",
}
MOMENTS = ["getting ready", "details", "first look", "ceremony", "family formals",
           "wedding party", "couple portraits", "reception"]
LOOKS = ["romantic", "candid/movement", "playful", "editorial", "classic"]

GLOSSES = "\n".join(f"- {m}: {g}" for m, g in MOMENT_GLOSS.items())
PROMPT = f"""You tag wedding photos used as posing references for a photographer.
Moment definitions (pick by what the photo's subject is):
{GLOSSES}
Return ONLY a JSON object, no prose:
{{"moment": <exactly one of {json.dumps(MOMENTS)}>,
 "look": <array of 0 to 3 items from {json.dumps(LOOKS)}>,
 "people_count": <integer count of visible faces/people in the frame; 0 if none>,
 "cue": "<one short posing cue a photographer could say aloud>"}}"""


def fetch(name: str, title: str) -> Path:
    out = HERE / "img" / f"{name}.jpg"
    if not out.exists():
        r = httpx.get("https://commons.wikimedia.org/wiki/Special:FilePath/" + title,
                      params={"width": 1024}, headers=UA, follow_redirects=True, timeout=60)
        r.raise_for_status()
        im = Image.open(io.BytesIO(r.content)).convert("RGB")
        im.thumbnail((1024, 1024))
        im.save(out, "JPEG", quality=85)
    return out


def call(path: Path, use_rf: bool):
    b64 = base64.b64encode(path.read_bytes()).decode()
    body = {"model": "auto-vision", "temperature": 0, "max_tokens": 300,
            "messages": [{"role": "user", "content": [
                {"type": "text", "text": PROMPT},
                {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{b64}"}}]}]}
    if use_rf:
        body["response_format"] = {"type": "json_object"}
    t = time.perf_counter()
    r = httpx.post(URL, json=body, timeout=180)
    return r, time.perf_counter() - t


def validate(txt: str):
    try:
        s = txt.strip()
        if s.startswith("```"):
            s = s.strip("`").removeprefix("json").strip()
        d = json.loads(s)
    except Exception as e:
        return None, f"parse: {e}"
    errs = []
    if d.get("moment") not in MOMENTS: errs.append("moment")
    lk = d.get("look")
    if not (isinstance(lk, list) and len(lk) <= 3 and all(x in LOOKS for x in lk)): errs.append("look")
    if not isinstance(d.get("people_count"), int): errs.append("people_count")
    if not (isinstance(d.get("cue"), str) and d["cue"]): errs.append("cue")
    return d, ",".join(errs) or "ok"


def main():
    paths = {n: fetch(n, t) for n, t in IMAGES.items()}
    # probe response_format once
    r, _ = call(paths["couple"], True)
    use_rf = r.status_code == 200
    print("probe status", r.status_code, "response_format used:", use_rf, r.text[:200] if not use_rf else "")
    if r.status_code == 503:
        sys.exit("503: no vision model resident; stopping")
    if not use_rf:
        r, _ = call(paths["couple"], False)
        if r.status_code != 200: sys.exit(f"status {r.status_code}: {r.text[:300]}")
    lats = []
    for n, p in paths.items():
        outs = []
        for i in range(2):
            r, dt = call(p, use_rf); lats.append(dt)
            j = r.json()
            d, v = validate(j["choices"][0]["message"]["content"])
            outs.append(d)
            print(n, i, r.status_code, j.get("model"), f"{dt:.1f}s", v, json.dumps(d))
        print(n, "stable:", outs[0] == outs[1], "moment/look same:",
              outs[0] and outs[1] and outs[0]["moment"] == outs[1]["moment"] and outs[0]["look"] == outs[1]["look"])
    print(f"median {statistics.median(lats):.1f}s max {max(lats):.1f}s")


main()
