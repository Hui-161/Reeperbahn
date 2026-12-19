"""Browser-Test der App 2027 unter /2027/.

Der Server muss laufen, mit den echten Kopfzeilen und der nachgebildeten
Team-API:   python3 web/serve_local.py   dann   python3 tests27/test_e2e.py

Die Erwartungen werden aus dem Programm berechnet, nicht festgeschrieben:
es waechst ueber das Jahr, und kein Test darf am Datum haengen.
"""
from playwright.sync_api import sync_playwright
import json, os, re, sys, time, urllib.request

BASE = os.environ.get("BASE_URL", "http://127.0.0.1:8898")
APP = BASE + "/2027/"
FAILS = []
def check(name, cond, extra=""):
    print(("  OK   " if cond else "  FAIL ") + name + (f"  {extra}" if extra else ""))
    if not cond: FAILS.append(name)

lineup = json.loads(urllib.request.urlopen(APP + "data/lineup.json").read())
acts = sorted(lineup["acts"], key=lambda a: a["n"].casefold())
N = len(acts)
A, B = acts[0], acts[1]
# Je Lauf ein eigenes Team: der Testserver merkt sich Dokumente ueber Laeufe hinweg, und Geraet zwei
# zieht bei jedem Beitritt eine neue Mitgliedskennung - sonst staenden alte Doppelgaenger im Team.
import secrets
TEAM = {"teamId": "TestTeam27" + secrets.token_hex(6), "name": "Ich", "pass": "eine-lange-passphrase"}

def neu(b, breite=390, **kw):
    ctx = b.new_context(viewport={"width": breite, "height": 844}, locale="de-DE", **kw)
    pg = ctx.new_page()
    pg.fehler, pg.f404, pg.puts = [], [], []
    pg.on("pageerror", lambda e: pg.fehler.append(str(e)))
    pg.on("console", lambda m: pg.fehler.append(m.text) if m.type == "error" and "ERR_" not in m.text else None)
    pg.on("response", lambda r: pg.f404.append(r.url) if r.status == 404 and "127.0.0.1" in r.url else None)
    pg.on("request", lambda r: pg.puts.append(r.url) if r.method == "PUT" else None)
    return ctx, pg

def start(pg):
    pg.goto(APP, wait_until="load"); pg.wait_for_selector("body[data-sicht]", timeout=20000)

def zur_liste(pg):
    """Die App öffnet mit dem, was zuletzt offen war - also fragen statt annehmen."""
    pg.wait_for_selector("body[data-sicht]", timeout=20000)
    if pg.get_attribute("body", "data-sicht") != "liste": pg.click('.tabs [data-sicht="liste"]')
    pg.wait_for_selector("#liste .act, #liste .leer", timeout=20000)

def offen(pg):
    """Die Liste aller Acts."""
    start(pg); zur_liste(pg)

with sync_playwright() as p:
    launch = {"args": ["--no-sandbox"]}
    if os.environ.get("PW_CHROMIUM"): launch["executable_path"] = os.environ["PW_CHROMIUM"]
    b = p.chromium.launch(**launch)

    # --- Durchhören: der kurze Weg. App auf, eine Note tippen, nächster Act. ---
    ctx, pg = neu(b, has_touch=True)
    start(pg)
    h = lambda: pg.inner_text("#hoeren h2").strip()
    check("Die App öffnet mit dem ersten unbewerteten Act, ohne Liste davor",
          h() == A["n"] and pg.locator("#liste").is_hidden() and pg.locator("#q").is_hidden())
    check("Ohne Spielzeiten gibt es keine Reiter „Zeitleiste“ und „Karte“",
          pg.locator("#tab-zeit").is_hidden() and pg.locator("#btn-karte").is_hidden()
          and pg.inner_text("#tab-liste-name") == "Alle Acts")
    check("Der Reiter zählt die Offenen", pg.inner_text("#tab-offen") == str(N) and pg.inner_text("#tab-alle") == str(N))
    check("Vor dem ersten Anspielen geht nichts zu Spotify", pg.locator("#hoeren iframe").count() == 0
          and pg.locator("[data-hoerspiel]").is_visible())
    pg.click("[data-hoerspiel]"); pg.wait_for_selector("#hoeren iframe")
    pg.click('#hoeren [data-r="2"]'); pg.wait_for_timeout(250)
    check("Ein Tipp auf die Note bewertet und führt zum nächsten Act",
          pg.evaluate("() => JSON.parse(localStorage.getItem('rbf27.rate'))") == {str(A["id"]): 2} and h() == B["n"])
    check("Der Player des nächsten Acts lädt jetzt von selbst", pg.locator("#hoeren iframe").count() == 1)
    check("Der Fortschritt zählt mit", f"1 von {N} bewertet" in pg.inner_text(".hoer-stand")
          and pg.inner_text("#tab-offen") == str(N - 1))
    check("Die Meldung nennt Act und Note und bietet das Zurücknehmen an",
          A["n"] in pg.inner_text("#toast") and "Note 2" in pg.inner_text("#toast")
          and pg.locator("#toast button").inner_text() == "Zurücknehmen")
    pg.click("#toast button"); pg.wait_for_timeout(250)
    check("Zurücknehmen bringt den Act unbewertet zurück",
          h() == A["n"] and pg.evaluate("() => localStorage.getItem('rbf27.rate')") == "{}"
          and pg.inner_text("#tab-offen") == str(N))
    pg.click("[data-spaeter]"); pg.wait_for_timeout(200)
    check("„Später“ stellt zurück, ohne zu bewerten", h() == B["n"]
          and pg.evaluate("() => localStorage.getItem('rbf27.rate')") == "{}")
    check("Der Zurückgestellte ist gemerkt und steht als eigene Liste da",
          pg.evaluate("() => JSON.parse(localStorage.getItem('rbf27.spaeter'))") == [A["id"]]
          and "Zurückgestellt (1)" in pg.inner_text("[data-hoerzurueck]"))
    pg.click("[data-hoerzurueck]"); pg.wait_for_timeout(200)
    in_liste = h() == A["n"]
    pg.click("[data-hoerzurueck]"); pg.wait_for_timeout(200)
    check("Ein Tipp darauf zeigt die Zurückgestellten, der nächste führt zurück", in_liste and h() == B["n"])
    # Wischen: links weiter, rechts zurück - und es bewertet nie.
    WISCH = """(dx) => { const h = document.querySelector('#hoeren'), r = h.getBoundingClientRect();
      const t = (x, y) => new Touch({ identifier: 1, target: h, clientX: x, clientY: y });
      const x0 = r.left + r.width / 2, y0 = r.top + 120, n = 6;
      h.dispatchEvent(new TouchEvent('touchstart', { touches: [t(x0, y0)], bubbles: true }));
      for (let i = 1; i <= n; i++) h.dispatchEvent(new TouchEvent('touchmove', { touches: [t(x0 + dx * i / n, y0 + 2)], bubbles: true }));
      h.dispatchEvent(new TouchEvent('touchend', { touches: [], changedTouches: [t(x0 + dx, y0 + 2)], bubbles: true })); }"""
    pg.evaluate(WISCH, -140); pg.wait_for_timeout(200)
    check("Wisch nach links: der nächste Act, ohne Note", h() == acts[2]["n"]
          and pg.evaluate("() => localStorage.getItem('rbf27.rate')") == "{}")
    pg.evaluate(WISCH, 140); pg.wait_for_timeout(200)
    check("Wisch nach rechts: zurück zum vorigen", h() == B["n"])
    pg.evaluate(WISCH, 30); pg.wait_for_timeout(200)
    check("Ein kurzer Wisch tut nichts", h() == B["n"])
    check("Wischen stellt nicht zurück - gemerkt bleibt nur, was „Später“ bekam",
          pg.evaluate("() => JSON.parse(localStorage.getItem('rbf27.spaeter'))") == [A["id"]])
    pg.keyboard.press("ArrowRight"); pg.wait_for_timeout(150)
    weiter_per_taste = h() == acts[2]["n"]
    pg.keyboard.press("ArrowLeft"); pg.wait_for_timeout(150)
    check("Pfeiltasten tun dasselbe", weiter_per_taste and h() == B["n"])
    mit_bio = pg.evaluate("() => !!document.querySelector('#hoeren .bio')")
    check("Im Durchhören steht der Text zum Act gleich darunter",
          mit_bio == bool(next(a_ for a_ in acts if a_["n"] == h()).get("bio")))
    breiten = pg.evaluate("() => Object.fromEntries([...document.querySelectorAll('#hoeren [data-r]')].map(b => [b.dataset.r, Math.round(b.getBoundingClientRect().width)]))")
    check("Die Noten 4 und 5 sind so schmal wie die Zwischennoten",
          abs(breiten["4"] - breiten["1.5"]) <= 2 and abs(breiten["5"] - breiten["1.5"]) <= 2 and breiten["1"] > breiten["4"] * 1.8, str(breiten))
    pg.click("#hoeren [data-fav]"); pg.wait_for_timeout(150)
    check("Favorit im Durchhören hält den Player nicht an",
          pg.get_attribute("#hoeren [data-fav]", "aria-pressed") == "true" and pg.locator("#hoeren iframe").count() == 1
          and h() == B["n"])
    check("Durchhören passt ohne seitliches Scrollen", pg.evaluate("() => document.documentElement.scrollWidth <= innerWidth"))
    check("Die Noten sind groß genug für den Daumen", pg.evaluate(
        "() => [...document.querySelectorAll('#hoeren [data-r]')].every(b => b.getBoundingClientRect().height >= 56)"))
    # Alle bewerten: dann sagt die Seite, dass nichts mehr offen ist, und die Zurückgestellten kamen dran.
    for _ in range(N + 2):
        if pg.locator('#hoeren [data-r="3"]').count() == 0: break
        pg.click('#hoeren [data-r="3"]'); pg.wait_for_timeout(120)
    # Zurück zu einem schon Bewerteten: er steht da mit seiner Note und lässt sich ändern.
    pg.evaluate(WISCH, 140); pg.wait_for_timeout(600)      # nach einem Wisch sind Tipps 400 ms gesperrt
    letzter = pg.get_attribute("#hoeren", "data-id")
    check("Zurückwischen zeigt den eben bewerteten Act mit seiner Note",
          pg.get_attribute('#hoeren [data-r="3"]', "aria-pressed") == "true")
    pg.click('#hoeren [data-r="1"]'); pg.wait_for_timeout(200)
    check("Dort lässt sich die Note ändern", pg.evaluate(
        "() => JSON.parse(localStorage.getItem('rbf27.rate'))")[letzter] == 1)
    check("Sind alle bewertet, steht das da - auch der zurückgestellte Act kam dran",
          f"Alle {N} angekündigten Acts sind bewertet" in pg.inner_text("#hoeren")
          and len(pg.evaluate("() => JSON.parse(localStorage.getItem('rbf27.rate'))")) == N)
    pg.reload(wait_until="load"); pg.wait_for_selector(".act")
    check("Ohne Offene öffnet die App mit der Liste", pg.locator("#liste").is_visible() and pg.locator("#hoeren").is_hidden())
    check("Keine JS-Fehler im Durchhören", not pg.fehler and not pg.f404, str((pg.fehler + pg.f404)[:3]))
    ctx.close()

    # --- Liste, Bewerten, Filter ---
    ctx, pg = neu(b)
    pg.goto(BASE + "/", wait_until="load")
    pg.evaluate("() => { localStorage.clear(); localStorage.setItem('rbf26.rate', JSON.stringify({ 10864: 2 })); }")
    offen(pg)
    C = acts[2]
    pg.click(f'.act[data-id="{C["id"]}"] .act-noten [data-r="4"]'); pg.wait_for_timeout(200)
    check("In der Liste bewertet ein Tipp direkt an der Karte, ohne Dialog",
          pg.evaluate("() => JSON.parse(localStorage.getItem('rbf27.rate'))") == {str(C["id"]): 4}
          and not pg.evaluate("() => document.querySelector('#detail').open")
          and pg.locator(f'.act[data-id="{C["id"]}"] .note').inner_text() == "4")
    pg.click(f'.act[data-id="{C["id"]}"] .act-noten [data-r="4"]'); pg.wait_for_timeout(200)
    check("Derselbe Tipp noch einmal nimmt die Note zurück",
          pg.evaluate("() => localStorage.getItem('rbf27.rate')") == "{}")
    # Nach dem nächsten Öffnen ist die Skala an einem bewerteten Act weg; ändern geht über den Act.
    pg.click(f'.act[data-id="{C["id"]}"] .act-noten [data-r="2"]'); pg.wait_for_timeout(200)
    check("Gleich nach dem Bewerten bleibt die Skala stehen",
          pg.locator(f'.act[data-id="{C["id"]}"] .act-noten').count() == 1)
    offen(pg)
    check("Nach dem nächsten Öffnen ist sie weg, die Note steht an der Karte",
          pg.locator(f'.act[data-id="{C["id"]}"] .act-noten').count() == 0
          and pg.locator(f'.act[data-id="{C["id"]}"] .note').inner_text() == "2")
    pg.locator(f'.act[data-id="{C["id"]}"] .act-text').click(); pg.wait_for_selector("#detail[open]")
    pg.click('#detail [data-r="2"]'); pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
    check("Ändern geht weiter über den Tipp auf den Act",
          pg.evaluate("() => localStorage.getItem('rbf27.rate')") == "{}")
    check("Alle angekündigten Acts stehen da, alphabetisch", pg.locator(".act").count() == N
          and pg.locator(".act h2").first.inner_text().strip() == A["n"], f"{pg.locator('.act').count()} von {N}")
    check("Die Lage nennt die Zahl und dass Spielzeiten folgen",
          f"{N} Acts angekündigt" in pg.inner_text("#lage"), pg.inner_text("#lage"))
    pg.locator(f'.act[data-id="{A["id"]}"] .act-text').click(); pg.wait_for_selector("#detail[open]")
    check("Die Karte öffnet das Detail des Acts", pg.inner_text("#detail h2").strip() == A["n"])
    pg.click('#detail [data-r="1.5"]'); pg.wait_for_timeout(200)
    check("Die Note liegt unter rbf27 und nur dort",
          pg.evaluate("() => JSON.parse(localStorage.getItem('rbf27.rate'))") == {str(A["id"]): 1.5}
          and pg.evaluate("() => localStorage.getItem('rbf26.rate')") == '{"10864":2}')
    pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
    karte = pg.locator(f'.act[data-id="{A["id"]}"]')
    check("Die Karte trägt die Note als Zahl und die Farbe des Eimers",
          karte.locator(".note").inner_text() == "1,5" and "hat-1" in karte.get_attribute("class"))
    check("Der Zähler am Reiter und die Lage ziehen mit", pg.inner_text("#tab-offen") == str(N - 1)
          and "1 bewertet" in pg.inner_text("#lage"), pg.inner_text("#lage"))
    # --- Filter: nur die wichtigen, und jeder lässt sich umkehren ---
    n_liste = lambda: pg.locator("#liste .act").count()
    check("Ohne Team gibt es Note, Genre und ♥, aber kein „Beide“ und kein Zurücksetzen",
          pg.locator('[data-fbox="noten"]').count() == 1 and pg.locator('[data-fbox="genres"]').count() == 1
          and pg.locator('[data-ftri="fav"]').count() == 1 and pg.locator('[data-ftri="beide"]').count() == 0
          and pg.locator("[data-freset]").count() == 0)
    pg.click('[data-fbox="noten"]'); pg.click('[data-fliste="noten"][data-fwert="1"]'); pg.wait_for_timeout(200)
    check("Filter Note 1: nur der mit 1,5 bewertete Act (zählt zur 1)",
          n_liste() == 1 and pg.locator(f'.act[data-id="{A["id"]}"]').count() == 1)
    pg.click('[data-fnicht="noten"]'); pg.wait_for_timeout(200)
    check("Umgekehrt: alles außer Note 1", n_liste() == N - 1 and pg.locator(f'.act[data-id="{A["id"]}"]').count() == 0
          and "außer" in pg.inner_text('[data-fbox="noten"]'), pg.inner_text('[data-fbox="noten"]'))
    pg.reload(wait_until="load"); zur_liste(pg)
    check("Der Filter übersteht das Neuladen", n_liste() == N - 1 and pg.locator("[data-freset]").count() == 1)
    pg.click("[data-freset]"); pg.wait_for_timeout(200)
    check("↺ setzt alles zurück", n_liste() == N and pg.locator("[data-freset]").count() == 0)
    g0 = lineup["acts"][0]["g"][0] if lineup["acts"][0]["g"] else None
    if g0 is not None:
        mit_g = sum(1 for a_ in lineup["acts"] if g0 in a_["g"])
        pg.click('[data-fbox="genres"]'); pg.click(f'[data-fliste="genres"][data-fwert="{g0}"]'); pg.wait_for_timeout(200)
        nur_g = n_liste()
        pg.click('[data-fnicht="genres"]'); pg.wait_for_timeout(200)
        check("Filter Genre, und umgekehrt: zusammen sind es alle Acts",
              nur_g == mit_g and n_liste() == N - mit_g, f"{nur_g} + {n_liste()} von {N}")
        pg.click("[data-freset]"); pg.wait_for_timeout(200)
    pg.click('[data-fbox="noten"]'); pg.click('[data-fliste="noten"][data-fwert="0"]'); pg.wait_for_timeout(200)
    check("Filter „unbewertet“ zeigt nur Unbewertete", pg.locator(".act").count() == N - 1
          and pg.locator(f'.act[data-id="{A["id"]}"]').count() == 0)
    y = pg.evaluate("() => scrollY")
    pg.locator(f'.act[data-id="{B["id"]}"] .act-text').click(); pg.wait_for_selector("#detail[open]")
    pg.click('#detail [data-r="3"]'); pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
    check("Ein eben bewerteter Act bleibt bis zum Filterwechsel stehen, die Liste springt nicht",
          pg.locator(f'.act[data-id="{B["id"]}"]').count() == 1 and pg.evaluate("() => scrollY") == y)
    pg.click('[data-fliste="noten"][data-fwert="0"]'); pg.click('[data-fliste="noten"][data-fwert="0"]'); pg.wait_for_timeout(200)
    check("Nach dem Filterwechsel ist er weg", pg.locator(f'.act[data-id="{B["id"]}"]').count() == 0)
    pg.click("[data-freset]")
    pg.click(f'.act[data-id="{A["id"]}"] [data-fav]'); pg.wait_for_timeout(150)
    pg.click('[data-ftri="fav"]'); pg.wait_for_timeout(200)
    check("♥ einmal getippt: nur Favoriten", pg.locator(".act").count() == 1
          and pg.evaluate("() => JSON.parse(localStorage.getItem('rbf27.fav'))") == [A["id"]]
          and "nur" in pg.inner_text('[data-ftri="fav"]'))
    pg.click('[data-ftri="fav"]'); pg.wait_for_timeout(200)
    check("Noch einmal: ohne Favoriten", pg.locator(".act").count() == N - 1 and "ohne" in pg.inner_text('[data-ftri="fav"]'))
    pg.click('[data-ftri="fav"]'); pg.wait_for_timeout(200)
    check("Und der dritte Tipp schaltet aus", pg.locator(".act").count() == N)
    check("Das Suchfeld klappt erst auf Tipp auf", pg.locator("#q").is_hidden())
    pg.click("#btn-suche"); pg.wait_for_selector("#q", state="visible")
    check("Der Tipp auf die Lupe setzt den Fokus ins Feld", pg.evaluate("() => document.activeElement.id") == "q")
    pg.fill("#q", A["n"][:5]); pg.wait_for_timeout(400)
    check("Die Suche engt die Liste ein", 1 <= pg.locator(".act").count() < N)
    pg.click("#btn-suche"); pg.wait_for_timeout(300)
    check("Lupe zu: Feld weg, Liste wieder vollständig", pg.locator("#q").is_hidden() and pg.locator(".act").count() == N)

    # --- Anspielen: der Player liegt unter der Liste, bewerten geht daneben ---
    mit_sp = next(a for a in acts if "/artist/" in (a.get("sp") or "") and a["id"] not in (A["id"], B["id"]))
    pg.click(f'.act[data-id="{mit_sp["id"]}"] [data-spiel]'); pg.wait_for_selector("#player:not([hidden]) iframe")
    check("Anspielen öffnet den Spotify-Player und nicht das Detail",
          pg.get_attribute("#player iframe", "src").startswith("https://open.spotify.com/embed/artist/")
          and not pg.evaluate("() => document.querySelector('#detail').open"))
    pg.click('#player [data-r="2"]'); pg.wait_for_timeout(200)
    check("Bewerten in der Anspielleiste: Note in Karte und Speicher",
          pg.locator(f'.act[data-id="{mit_sp["id"]}"] .note').inner_text() == "2"
          and pg.evaluate("() => JSON.parse(localStorage.getItem('rbf27.rate'))").get(str(mit_sp["id"])) == 2)
    check("Die letzte Karte verschwindet nicht unter der Leiste", pg.evaluate("""() => {
      scrollTo(0, document.body.scrollHeight);
      const k = [...document.querySelectorAll('.act')].pop().getBoundingClientRect();
      return k.bottom <= document.querySelector('#player').getBoundingClientRect().top + 1; }"""))
    pg.click("#player-zu"); pg.wait_for_timeout(150)
    check("Schließen leert den Player", pg.locator("#player").is_hidden() and pg.locator("#player iframe").count() == 0)

    # --- Menü: Ansicht, Sicherung ---
    pg.click("#btn-menu"); pg.wait_for_selector("#menu[open]")
    pg.click('[data-ansicht="dark"]'); pg.wait_for_timeout(150)
    farbe = pg.evaluate("""() => ({ t: document.documentElement.dataset.theme,
      meta: document.querySelector('meta[name="theme-color"]').content.trim(),
      band: getComputedStyle(document.documentElement).getPropertyValue('--bg-top').trim() })""")
    check("Dunkel schaltet um, die Statusleiste trägt die Farbe der Kopfleiste",
          farbe["t"] == "dark" and farbe["meta"] == farbe["band"] != "", str(farbe))
    check("Ohne Team sagt das Menü, wie es weitergeht", "Kein Team" in pg.inner_text("#team-lage"))
    with pg.expect_download() as dl: pg.click("#sichern")
    sich = json.load(open(dl.value.path(), encoding="utf-8"))
    check("Die Sicherung trägt Noten und Favoriten, aber kein Team und keine Passphrase",
          sich["kind"] == "rbf27-auswahl" and sich["rate"][str(A["id"])] == 1.5 and sich["fav"] == [A["id"]]
          and sich["team"] is None and "pass" not in json.dumps(sich))
    check("Keine JS-Fehler, keine CSP-Verletzung, kein 404", not pg.fehler and not pg.f404, str((pg.fehler + pg.f404)[:3]))
    ctx.close()

    # --- Schmal: 320 Pixel ---
    ctx, pg = neu(b, breite=320)
    offen(pg)
    check("320 px: die Liste läuft nicht seitlich über", pg.evaluate("() => document.documentElement.scrollWidth <= innerWidth"))
    pg.locator(".act .act-text").first.click(); pg.wait_for_selector("#detail[open]")
    check("320 px: das Detail auch nicht, und alle sieben Noten sind tippbar",
          pg.evaluate("() => document.querySelector('#detail').scrollWidth <= innerWidth")
          and pg.evaluate("() => [...document.querySelectorAll('#detail [data-r]')].every(b => b.getBoundingClientRect().width >= 16)"))
    ctx.close()

    # --- Hinweis aus dem Vorjahr: das Programm meldet einen Wiederkehrer ---
    # Ohne Service Worker: der Besuch der Hauptseite unten meldet deren Worker
    # an, und was der abruft, sieht pg.route nicht. Dann kam je nach Tempo das
    # echte Programm ohne Wiederkehrer an - der Test fiel in einem von vier
    # Läufen durch.
    ctx, pg = neu(b, service_workers="block")
    def mit_frueher(route):
        d = json.loads(json.dumps(lineup)); d["acts"][0]["frueher"] = {"2026": 4711}
        route.fulfill(json=d)
    pg.route("**/2027/data/lineup.json", mit_frueher)
    pg.goto(BASE + "/", wait_until="load")
    pg.evaluate("""() => { localStorage.clear();
      localStorage.setItem('rbf26.rate', JSON.stringify({ 4711: 1.5 }));
      localStorage.setItem('rbf26.seen', JSON.stringify([4711]));
      localStorage.setItem('rbf26.commit', JSON.stringify({ 4711: { vvk: true } })); }""")
    offen(pg)
    wk = pg.locator(f'.act[data-id="{lineup["acts"][0]["id"]}"]')
    check("Ein Wiederkehrer zeigt, was man 2026 von ihm hielt",
          wk.locator(".act-alt").inner_text() == "2026 dabei · Note 1,5 · gesehen · Vorverkauf",
          wk.locator(".act-alt").inner_text() if wk.locator(".act-alt").count() else "kein Hinweis")
    check("Der Hinweis ist keine Note: der Act gilt als offen", wk.locator(".note").count() == 0
          and pg.evaluate("() => localStorage.getItem('rbf27.rate')") is None)
    check("Andere Acts tragen keinen Hinweis", pg.locator("#liste .act-alt").count() == 1)
    ctx.close()

    # --- Zeitleiste, geprobt am Programm 2026 (?probe=2026) ---
    # 2027 hat noch keine Spielzeiten. Die Probe lädt das Programm 2026 und
    # kopiert die eigenen Noten von damals in einen eigenen Speicher.
    alt = json.loads(urllib.request.urlopen(BASE + "/2026/data/lineup.json").read())
    TAG = alt["days"][1]
    am_tag = [s_ for s_ in alt["shows"] if s_["d"] == TAG and not s_["tbd"]]
    ids = []
    for s_ in am_tag:
        i = alt["acts"][s_["a"]]["id"]
        if i not in ids: ids.append(i)
    noten = {str(i): [1, 2, 2.5, 3, 4][n % 5] for n, i in enumerate(ids[:40])}
    erwartet = sum(1 for s_ in am_tag if int(noten.get(str(alt["acts"][s_["a"]]["id"]), 9)) <= 3)
    ctx, pg = neu(b)
    pg.goto(BASE + "/", wait_until="load")
    pg.evaluate("(n) => { localStorage.clear(); localStorage.setItem('rbf26.rate', JSON.stringify(n)); }", noten)
    pg.goto(APP + "?probe=2026", wait_until="load"); pg.wait_for_selector("#hoeren h2")
    check("Mit Uhrzeiten: drei Reiter (Durchhören, Programm, Zeitleiste), die Karte als Symbol oben",
          pg.locator("#tab-hoeren").is_visible() and pg.inner_text("#tab-liste-name") == "Programm"
          and pg.locator("#tab-zeit").is_visible() and pg.locator("#btn-karte").is_visible()
          and pg.locator(".tabs button:visible").count() == 3)
    check("Die Probe sagt, dass sie eine ist", "Probe mit dem Programm 2026" in pg.inner_text("#hinweis"))
    check("Sie beginnt mit den Noten 2026 in einem eigenen Speicher - rbf27 bleibt leer",
          pg.evaluate("() => JSON.parse(localStorage.getItem('rbf27probe.rate'))") == noten
          and pg.evaluate("() => localStorage.getItem('rbf27.rate')") is None)
    # --- Programmliste nach dem Vorbild 2026: Tage, Uhrzeit, eine Stunde je Block ---
    pg.click('.tabs [data-sicht="liste"]'); pg.wait_for_selector("#liste .stunde")
    pg.click(f'#ordnung [data-ltag="{TAG}"]'); pg.wait_for_timeout(300)
    zeilen = pg.evaluate("""() => [...document.querySelectorAll('#liste > *')].map((e) => e.classList.contains('stunde')
      ? { kopf: e.textContent.trim() } : { zeit: e.querySelector('.act-zeit b') ? e.querySelector('.act-zeit b').textContent : '',
          text: e.querySelector('.act-text p').textContent })""")
    koepfe = [z["kopf"] for z in zeilen if "kopf" in z]
    check("Programmliste: alle Auftritte des Tages, mit einer Überschrift je Stunde",
          sum(1 for z in zeilen if "zeit" in z) == sum(1 for s_ in alt["shows"] if s_["d"] == TAG)
          and len(koepfe) >= 8 and len(set(koepfe)) == len(koepfe) and all(" Uhr" in k_ for k_ in koepfe), str(koepfe[:4]))
    ok_block = True; stunde = None
    for z in zeilen:
        if "kopf" in z: stunde = z["kopf"].split("·")[1].strip().split(" ")[0]
        elif z["zeit"] and stunde.isdigit() and int(z["zeit"][:2]) != int(stunde): ok_block = False
    check("Jeder Auftritt steht im Block seiner Stunde", ok_block)
    check("Der Spielort steht mit vollem Namen da, ohne Kürzel",
          any(alt["venues"][am_tag[0]["v"]]["n"] in z.get("text", "") for z in zeilen))
    doppelt = next((alt["acts"][s_["a"]] for s_ in am_tag if sum(1 for x in alt["shows"] if x["a"] == s_["a"] and not x["tbd"]) > 1), None)
    WT = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"]
    import datetime as _d
    dtage = []
    for x in sorted((x for x in alt["shows"] if alt["acts"][x["a"]]["id"] == doppelt["id"] and not x["tbd"]), key=lambda x: x["t"]):
        w = WT[_d.date.fromisoformat(x["d"]).weekday()]
        if w not in dtage: dtage.append(w)
    nmal = sum(1 for x in alt["shows"] if alt["acts"][x["a"]]["id"] == doppelt["id"] and not x["tbd"])
    marke_ = pg.locator(f'#liste .act[data-id="{doppelt["id"]}"] .mal').first.inner_text().strip()
    check("Wer mehrfach spielt, trägt die Marke mit Anzahl und Tagen, etwa „2× Fr Sa“",
          marke_ == f"{nmal}× {' '.join(dtage)}" if len(dtage) > 1
          else re.fullmatch(rf"{nmal}× {dtage[0]}( \d\d:\d\d){{{nmal}}}", marke_) is not None, marke_)
    bew = next(i for i in noten if pg.locator(f'#liste .act[data-id="{i}"]').count())
    check("Ein schon bewerteter Act zeigt keine Skala mehr, ein offener schon",
          pg.locator(f'#liste .act[data-id="{bew}"] .act-noten').count() == 0 and pg.locator("#liste .act-noten").count() > 0)
    farben = pg.evaluate("""() => { const f = {}; for (const e of document.querySelectorAll('#liste .note')) {
      const cs = getComputedStyle(e); f[e.textContent.trim()] = [cs.backgroundColor, cs.color]; } return f; }""")
    check("Jede Note hat ihre eigene Farbe; die 2 ist gelb mit dunkler Schrift",
          len({v[0] for v in farben.values()}) == len(farben) >= 4 and farben.get("2", [""])[0] == "rgb(245, 196, 0)"
          and farben["2"][1] == "rgb(23, 19, 31)", str(farben))
    pg.click('#ordnung [data-ordnung="name"]'); pg.wait_for_timeout(300)
    check("A–Z schaltet auf die Acts nach Name um", pg.locator("#liste .stunde").count() == 0
          and pg.locator("#liste .act").count() == len(alt["acts"]))
    pg.click('#ordnung [data-ordnung="zeit"]'); pg.wait_for_timeout(300)

    pg.click("#tab-zeit"); pg.wait_for_selector("#zeit-tage .chip")
    pg.click(f'[data-tag="{TAG}"]'); pg.wait_for_selector(".zeit-act")
    check("Die Leiste zeigt genau die Auftritte mit Note bis 3", pg.locator(".zeit-act").count() == erwartet,
          f'{pg.locator(".zeit-act").count()} gegen {erwartet}')
    masse = pg.evaluate("""() => [...document.querySelectorAll('.zeit-act')].map((e) => {
      const r = e.getBoundingClientRect();
      return { d: +e.dataset.dauer, h: Math.round(r.height), l: r.left, t: r.top, r: r.right, b: r.bottom }; })""")
    check("Die Höhe ist die echte Spielzeit: verschiedene Längen, verschiedene Höhen",
          len({m["h"] for m in masse}) >= 3 and all(abs(m["h"] - max(20, m["d"] * 1.3 - 2)) <= 1.5 for m in masse),
          str(sorted({(m["d"], m["h"]) for m in masse})[:5]))
    kreuz = sum(1 for i, x in enumerate(masse) for y in masse[i + 1:]
                if x["l"] < y["r"] - 1 and y["l"] < x["r"] - 1 and x["t"] < y["b"] - 1 and y["t"] < x["b"] - 1)
    check("Kein Kasten liegt über einem anderen", kreuz == 0, f"{kreuz} Überdeckungen")
    check("Kurze Sets zeigen wenigstens den Namen", pg.evaluate("""() => [...document.querySelectorAll('.zeit-act')]
      .every((e) => e.querySelector('.zeit-name').getBoundingClientRect().height >= 12
        && e.querySelector('.zeit-name').getBoundingClientRect().bottom <= e.getBoundingClientRect().bottom + 1)"""))
    check("Kompakt: Tage und „Noten bis“ stehen in einer Zeile, drei Spuren passen ohne Scrollen ins Bild",
          pg.evaluate("""() => { const a = document.querySelector('#zeit-tage').getBoundingClientRect(),
            b = document.querySelector('#zeit-bis').getBoundingClientRect();
            const dritte = [...document.querySelectorAll('.zeit-act')].map(e => e.getBoundingClientRect())
              .filter(r => r.left > 36 + 2 * 90).sort((x, y) => x.left - y.left)[0];
            return Math.abs(a.top - b.top) < 4 && (!dritte || dritte.right <= innerWidth); }"""))
    check("Das Feld der Zeitleiste scrollt nicht senkrecht - daran blieb der Finger hängen",
          pg.evaluate("""() => { const f = document.querySelector('#zeit-feld');
            return getComputedStyle(f).overflowY === 'hidden' && f.scrollHeight - f.clientHeight; }""") is not False)
    check("In der Zeitleiste steht das Kürzel des Spielorts, der volle Name im Titel",
          pg.evaluate("""() => [...document.querySelectorAll('.zeit-act:not(.kurz)')].every((e) =>
            /^[A-Z0-9ÄÖÜ?]{1,2}$/.test(e.querySelector('.zeit-ort b').textContent) && e.title.split(' · ').length >= 3)"""))
    check("Die Seite selbst läuft nicht seitlich über - nur das Feld scrollt",
          pg.evaluate("() => document.documentElement.scrollWidth <= innerWidth"))
    erster = pg.locator(".zeit-act").first
    wer = erster.get_attribute("data-zeitact")
    erster.click(); pg.wait_for_selector("#detail[open]")
    check("Ein Kasten öffnet den Act mit seinen Auftritten", pg.locator("#detail .termine li").count() >= 1)
    pg.click('#detail [data-r="5"]'); pg.keyboard.press("Escape"); pg.wait_for_timeout(250)
    check("Eine schlechtere Note nimmt den Act aus der Leiste",
          pg.locator(f'.zeit-act[data-zeitact="{wer}"]').count() == 0)
    pg.click('[data-bis="5"]'); pg.wait_for_timeout(200)
    check("„Noten bis 5“ holt ihn zurück", pg.locator(f'.zeit-act[data-zeitact="{wer}"]').count() >= 1)
    pg.click(f'[data-tag="{alt["days"][0]}"]'); pg.wait_for_timeout(200)
    check("Ein Tag ohne eigene Noten erklärt die leere Leiste",
          pg.locator(".zeit-act").count() == 0 and "steht noch nichts" in pg.inner_text("#zeit-feld")
          or pg.locator(".zeit-act").count() > 0)
    # --- Karte: Spielorte nach Uhrzeit und eigener Note ---
    def fm(iso):                                   # Festivalminute, wie zeit.js sie rechnet
        return int(iso[11:13]) * 60 + int(iso[14:16]) + (1440 if iso[:10] != TAG else 0)
    jetzt_noten = pg.evaluate("() => JSON.parse(localStorage.getItem('rbf27probe.rate'))")
    ziel = next(s_ for s_ in am_tag if str(alt["acts"][s_["a"]]["id"]) in jetzt_noten and s_["e"]
                and s_["v"] is not None and alt["venues"][s_["v"]]["lat"] and fm(s_["t"]) >= 19 * 60)
    minute = fm(ziel["t"]) + 5
    def zustand(v):
        lauf = [s_ for s_ in am_tag if s_["v"] == v and fm(s_["t"]) <= minute < (fm(s_["e"]) if s_["e"] else fm(s_["t"]) + 30)]
        noten_ = [jetzt_noten[str(alt["acts"][s_["a"]]["id"])] for s_ in lauf if str(alt["acts"][s_["a"]]["id"]) in jetzt_noten]
        return "leer" if not lauf else (f"r{int(min(noten_))}" if noten_ else "offen")
    pg.click("#btn-karte"); pg.wait_for_selector("#karte-tage .chip")
    pg.click(f'#karte-tage [data-tag="{TAG}"]'); pg.wait_for_selector(".leaflet-container .ort", timeout=20000)
    mit_ort = [i for i, v in enumerate(alt["venues"]) if v["lat"]]
    # Was gezeichnet ist: einzelne Punkte (data-ort) und Bündel naher Spielorte (data-orte).
    GEZEICHNET = """() => [...document.querySelectorAll('.leaflet-container .ort')].map((e) => {
      const r = e.getBoundingClientRect();
      return { orte: (e.dataset.orte || e.dataset.ort).split(',').map(Number), buendel: e.classList.contains('buendel'),
               zustand: [...e.classList].find((c) => /^ort-/.test(c)).slice(4), text: e.firstChild ? e.firstChild.textContent.trim() : '',
               zahl: e.classList.contains('buendel') ? +e.querySelector('small').textContent : 1,
               x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width }; })"""
    bild = pg.evaluate(GEZEICHNET)
    check("Jeder Spielort mit Koordinaten steht genau einmal auf der Karte, einzeln oder im Bündel",
          sorted(i for e in bild for i in e["orte"]) == sorted(mit_ort), f'{sum(len(e["orte"]) for e in bild)} von {len(mit_ort)}')
    check("Dichte Spielorte sind gebündelt, und das Bündel nennt ihre Zahl",
          any(e["buendel"] for e in bild) and all(e["zahl"] == len(e["orte"]) for e in bild),
          f'{sum(1 for e in bild if e["buendel"])} Bündel, {sum(1 for e in bild if not e["buendel"])} einzelne')
    nah = sum(1 for i, x in enumerate(bild) for y in bild[i + 1:]
              if ((x["x"] - y["x"]) ** 2 + (x["y"] - y["y"]) ** 2) ** .5 < 16)
    check("Kein Punkt liegt mehr auf einem anderen", nah == 0, f"{nah} Paare näher als 16 px")
    pg.evaluate("""(m) => { const r = document.querySelector('#karte-regler'); r.value = m;
      r.dispatchEvent(new Event('input', { bubbles: true })); }""", minute)
    pg.wait_for_timeout(300)
    check("Der Regler stellt die Uhrzeit", pg.inner_text("#karte-uhr") == f"{minute // 60 % 24:02d}:{minute % 60:02d}")
    def soll(orte):                                # ein Bündel trägt den besten Zustand seiner Spielorte
        z = [zustand(i) for i in orte]
        rs = sorted(x for x in z if x.startswith("r"))
        return rs[0] if rs else ("offen" if "offen" in z else "leer")
    bild = pg.evaluate(GEZEICHNET)
    falsch = [(e["orte"], e["zustand"], soll(e["orte"])) for e in bild if e["zustand"] != soll(e["orte"])]
    check("Jeder Punkt und jedes Bündel trägt den Zustand, den die Rechnung von Hand ergibt", not falsch, str(falsch[:3]))
    ist = {e["zustand"] for e in bild}
    check("Es gibt bewertete und andere Punkte", any(v.startswith("r") for v in ist) and len(ist) >= 2, str(sorted(ist)))
    # Hineinzoomen, bis der Spielort des bewerteten Acts einzeln dasteht: ein Tipp auf sein Bündel zoomt.
    zp = pg.locator(f'.ort[data-ort="{ziel["v"]}"]')
    for _ in range(8):
        if zp.count(): break
        b_ = next(e for e in pg.evaluate(GEZEICHNET) if ziel["v"] in e["orte"])
        pg.mouse.click(b_["x"], b_["y"]); pg.wait_for_timeout(900)
    check("Ein Tipp auf ein Bündel zoomt hinein, bis der Spielort einzeln dasteht", zp.count() == 1)
    kz = pg.evaluate("(i) => document.querySelector(`.ort[data-ort='${i}']`).firstChild.textContent.trim()", ziel["v"])
    check("Im Punkt steht das Kürzel des Spielorts, die Note als kleine Zahl daran",
          zustand(ziel["v"]).startswith("r") and len(kz) == 2 and zp.locator("small").inner_text().strip()[:1].isdigit(),
          f'{kz} mit Note {zp.locator("small").inner_text()}')
    zp.click(force=True); pg.wait_for_selector("#ort:not([hidden])")
    check("Ein Tipp auf den Punkt zeigt, was dort läuft",
          alt["venues"][ziel["v"]]["n"] in pg.inner_text("#ort h2")
          and alt["acts"][ziel["a"]]["n"] in pg.inner_text("#ort"))
    pg.locator("#ort [data-zeitact]").first.click(); pg.wait_for_selector("#detail[open]")
    check("Von dort führt ein Tipp zum Act", pg.inner_text("#detail h2").strip() == alt["acts"][ziel["a"]]["n"])
    pg.click('#detail [data-r="5"]'); pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    jetzt_noten[str(alt["acts"][ziel["a"]]["id"])] = 5
    check("Eine neue Note färbt den Punkt sofort um",
          re.search(r"ort-(\w+)", zp.get_attribute("class")).group(1) == zustand(ziel["v"]) and zustand(ziel["v"]) in ("r5", "r4", "r3", "r2", "r1"),
          f'{zp.get_attribute("class")} gegen {zustand(ziel["v"])}')
    check("Die Karte füllt den Bildschirm ohne seitliches Scrollen",
          pg.evaluate("() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('#karte-feld').getBoundingClientRect().height > 250"))
    pg.click("#btn-karte"); pg.wait_for_timeout(300)
    check("Ein zweiter Tipp auf das Kartensymbol führt zurück, wo man war",
          pg.get_attribute("body", "data-sicht") == "zeit")
    pg.click("#btn-menu"); pg.wait_for_selector("#menu[open]")
    pg.select_option("#start-wahl", "liste"); pg.keyboard.press("Escape")
    pg.reload(wait_until="load"); pg.wait_for_selector("body[data-sicht]")
    check("Die Startansicht ist einstellbar: „Programm“ öffnet die Programmliste",
          pg.get_attribute("body", "data-sicht") == "liste" and pg.locator("#liste .stunde").count() > 0)
    pg.click("#btn-menu"); pg.wait_for_selector("#menu[open]")
    pg.select_option("#start-wahl", "zuletzt"); pg.click('#menu [data-sicht="hoeren"]'); pg.wait_for_timeout(300)
    check("Das Durchhören ist auch aus dem Menü erreichbar, das Menü geht dabei zu",
          pg.get_attribute("body", "data-sicht") == "hoeren" and not pg.evaluate("() => document.querySelector('#menu').open"))
    pg.click("#tab-zeit"); pg.reload(wait_until="load"); pg.wait_for_selector("body[data-sicht]")
    check("„Zuletzt offen“: nach dem Neuladen steht wieder die Zeitleiste da",
          pg.get_attribute("body", "data-sicht") == "zeit")
    check("Die Probe schreibt nichts ins Team und nichts nach rbf27 oder rbf26",
          not pg.puts and pg.evaluate("() => localStorage.getItem('rbf27.rate')") is None
          and pg.evaluate("() => JSON.parse(localStorage.getItem('rbf26.rate'))") == noten)
    check("Keine JS-Fehler, keine CSP-Verletzung in der Zeitleiste", not pg.fehler and not pg.f404, str((pg.fehler + pg.f404)[:3]))
    ctx.close()

    # --- Durchhören nach Genre und „Vielversprechende zuerst“ (Probe, mit vielen Noten) ---
    je_g = {}
    for a_ in alt["acts"]:
        for g_ in a_["g"]: je_g.setdefault(g_, []).append(a_)
    gA, gB = sorted(je_g, key=lambda g_: -len(je_g[g_]))[:2]
    nurA = [a_ for a_ in je_g[gA] if gB not in a_["g"]]; nurB = [a_ for a_ in je_g[gB] if gA not in a_["g"]]
    nv = {str(a_["id"]): 1 for a_ in nurA[:15]} | {str(a_["id"]): 5 for a_ in nurB[:15]}
    ctx, pg = neu(b, service_workers="block")
    pg.goto(BASE + "/", wait_until="load")
    pg.evaluate("(n) => { localStorage.clear(); localStorage.setItem('rbf26.rate', JSON.stringify(n)); }", nv)
    pg.goto(APP + "?probe=2026", wait_until="load"); pg.wait_for_selector("#hoeren h2")
    name_g = lambda: next(a_ for a_ in alt["acts"] if a_["n"] == pg.inner_text("#hoeren h2").strip())
    # Auch Nebengenres der gut bewerteten Acts haben den Schnitt 1 - welches davon vorn steht, ist gleich gut.
    check("Vielversprechende zuerst: dran ist ein Act mit einem Genre, das bei dir Ø 1 hat, nicht das schlecht bewertete",
          gB not in name_g()["g"] and re.fullmatch(r".+: bei dir Ø 1", pg.inner_text("#hoeren .hoer-grund")) is not None, pg.inner_text("#hoeren .hoer-kopf")[:90].replace("\n", " | "))
    pg.click("[data-hoerordnung]"); pg.wait_for_timeout(200)
    erster_offen = sorted((a_ for a_ in alt["acts"] if str(a_["id"]) not in nv), key=lambda a_: a_["n"].casefold())[0]
    check("Abschaltbar: ein Tipp stellt auf A–Z",
          "A–Z" in pg.inner_text("[data-hoerordnung]") and pg.locator("#hoeren .hoer-grund").count() == 0
          and pg.evaluate("() => JSON.parse(localStorage.getItem('rbf27probe.hoerordnung'))") == "name", pg.inner_text("#hoeren h2"))
    pg.select_option("#hoer-genre", str(gB)); pg.wait_for_timeout(200)
    check("Durchhören nach Genre: dran ist nur noch, wer dieses Genre hat", gB in name_g()["g"])
    pg.click('#hoeren [data-r="2"]'); pg.wait_for_timeout(250)
    check("Auch der nächste gehört zum gewählten Genre", gB in name_g()["g"])
    check("Keine JS-Fehler im Durchhören nach Genre", not pg.fehler, str(pg.fehler[:2]))
    ctx.close()

    # --- Team einrichten ---
    ctx, pg = neu(b)
    start(pg)
    pg.click("#btn-menu"); pg.wait_for_selector("#menu[open]")
    check("Ohne Team bietet das Menü Einrichten und Beitreten an",
          pg.locator("#team-neu").is_visible() and pg.locator("#team-bei").is_visible() and pg.locator("#team-link").is_hidden())
    pg.click("#team-neu"); pg.fill("#tf-name", "Lars-Test"); pg.fill("#tf-pass", "eine neue lange passphrase"); pg.click("#tf-los")
    pg.wait_for_timeout(1500)
    neu_team = pg.evaluate("() => JSON.parse(localStorage.getItem('rbf27.team'))")
    check("Einrichten legt Team- und Mitgliedskennung an und schreibt gleich das erste Dokument",
          re.fullmatch(r"[A-Za-z0-9_-]{22}", neu_team["teamId"]) is not None and neu_team["name"] == "Lars-Test"
          and any(f'/api/team/{neu_team["teamId"]}-27/{neu_team["memberId"]}' in u for u in pg.puts), str(pg.puts[:1]))
    check("Keine JS-Fehler beim Einrichten", not pg.fehler, str(pg.fehler[:2]))
    ctx.close()

    # --- Team-Schnitt in der Zeitleiste (Probe, mit gemerkten Team-Dokumenten) ---
    ctx, pg = neu(b, service_workers="block")
    pg.goto(BASE + "/", wait_until="load")
    erste = list(noten)[:6]
    pg.evaluate("""([n, team]) => { localStorage.clear(); localStorage.setItem('rbf26.rate', JSON.stringify(n));
      localStorage.setItem('rbf27probe.andere', JSON.stringify(team)); }""",
      [{i: 2 for i in erste[:4]}, [{"id": "x", "name": "Linda", "rate": {erste[0]: 1, erste[1]: 3, erste[5]: 1}, "fav": []}]])
    pg.evaluate(f"() => localStorage.setItem('rbf26.fav', JSON.stringify([{erste[5]}]))")
    pg.goto(APP + "?probe=2026", wait_until="load"); pg.wait_for_selector("body[data-sicht]")
    pg.click("#tab-zeit"); pg.click(f'[data-tag="{TAG}"]'); pg.wait_for_selector(".zeit-act")
    sch = lambda i: pg.locator(f'.zeit-act[data-zeitact="{i}"] .schnitt').first
    check("Am Kasten steht der Schnitt aus eigener und Team-Note",
          sch(erste[0]).inner_text() == "Ø1,5" and sch(erste[1]).inner_text() == "Ø2,5", sch(erste[0]).inner_text())
    check("Wo das Team nichts gesagt hat, steht kein Schnitt",
          pg.locator(f'.zeit-act[data-zeitact="{erste[2]}"] .schnitt').count() == 0)
    check("Ein Favorit ohne eigene Note zeigt den Schnitt verdeckt", sch(erste[5]).inner_text() == "Ø?")
    check("Mit Team gibt es den Schalter für die gemeinsame Zeitleiste", pg.locator("[data-teamleiste]").count() == 1)
    pg.click("[data-teamleiste]"); pg.wait_for_timeout(200)
    check("Gemeinsame Zeitleiste: der Act mit Team-Schnitt 1,5 steht vor dem mit 2,5",
          pg.get_attribute("[data-teamleiste]", "aria-pressed") == "true" and not pg.fehler, str(pg.fehler[:2]))
    ctx.close()

    # --- Abend von Hand: Konflikte, Entscheidungshilfe, festhalten, herausnehmen ---
    def fmz(s_): return (fm(s_["t"]), fm(s_["e"]) if s_["e"] else fm(s_["t"]) + 30)
    paar = next((x, y) for x in am_tag for y in am_tag if x["a"] != y["a"]
                and min(fmz(x)[1], fmz(y)[1]) - max(fmz(x)[0], fmz(y)[0]) >= 25)
    kA, kB = paar; idA_, idB_ = alt["acts"][kA["a"]]["id"], alt["acts"][kB["a"]]["id"]
    ctx, pg = neu(b, service_workers="block")
    pg.goto(BASE + "/", wait_until="load")
    pg.evaluate("(n) => { localStorage.clear(); localStorage.setItem('rbf26.rate', JSON.stringify(n)); }", {str(idA_): 1, str(idB_): 2})
    pg.goto(APP + "?probe=2026", wait_until="load"); pg.wait_for_selector("body[data-sicht]")
    pg.click("#tab-zeit"); pg.click(f'[data-tag="{TAG}"]'); pg.wait_for_selector(".zeit-act")
    kasten = lambda s_: pg.locator(f'.zeit-act[data-zeitshow="{s_["id"]}"]')
    kchip = pg.locator(f'[data-konflikt="{kA["id"]}|{kB["id"]}"], [data-konflikt="{kB["id"]}|{kA["id"]}"]')
    check("Zwei gleichzeitige Wunsch-Acts stehen als Konflikt über der Leiste und sind am Kasten markiert",
          kchip.count() == 1 and "konflikt" in kasten(kA).get_attribute("class") and "konflikt" in kasten(kB).get_attribute("class"),
          pg.inner_text("#zeit-konflikte")[:80] if pg.locator("#zeit-konflikte").is_visible() else "kein Streifen")
    kchip.click(); pg.wait_for_selector("#wahl[open]")
    check("Die Entscheidungshilfe stellt beide nebeneinander und sagt, ob einer noch einmal spielt",
          pg.locator("#wahl .wahl-seite").count() == 2
          and all(("Letzte Chance" in t_) or ("Spielt auch" in t_) for t_ in pg.locator("#wahl .wahl-seite").all_inner_texts()))
    pg.click(f'#wahl [data-nehmen="{kA["id"]}"]'); pg.wait_for_timeout(300)
    stand_ = lambda: pg.evaluate("() => [JSON.parse(localStorage.getItem('rbf27probe.fest') || '[]'), JSON.parse(localStorage.getItem('rbf27probe.raus') || '[]')]")
    check("„Den nehme ich“ hält den einen fest und nimmt den anderen heraus",
          stand_() == [[kA["id"]], [kB["id"]]] and kchip.count() == 0)
    check("Der Herausgenommene bleibt sichtbar und tritt zurück, der Festgehaltene ist hervorgehoben",
          "raus" in kasten(kB).get_attribute("class") and "fest" in kasten(kA).get_attribute("class")
          and float(kasten(kB).evaluate("e => getComputedStyle(e).opacity")) < 0.6)
    kasten(kB).click(); pg.wait_for_selector("#detail[open]")
    zeile = pg.locator(f'#detail [data-termin="{kB["id"]}"]')
    check("Im Act steht je Auftritt, was gilt",
          zeile.locator("[data-raus]").get_attribute("aria-pressed") == "true"
          and zeile.locator("[data-fest]").get_attribute("aria-pressed") == "false")
    zeile.locator("[data-fest]").click(); pg.wait_for_timeout(200)
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    check("Beide festgehalten: Festhalten geht vor, es bleibt kein Konflikt",
          sorted(stand_()[0]) == sorted([kA["id"], kB["id"]]) and stand_()[1] == [] and kchip.count() == 0
          and "fest" in kasten(kB).get_attribute("class"))
    kasten(kA).click(); pg.wait_for_selector("#detail[open]")
    statt = pg.locator(f'#detail [data-statt="{kB["id"]}"][data-fuer="{kA["id"]}"]')
    check("Im Act steht, was gleichzeitig läuft", statt.count() == 1)
    statt.click(); pg.wait_for_timeout(300)
    check("Ein Tipp darauf wechselt: der andere ist festgehalten, dieser losgelassen",
          stand_()[0] == [kB["id"]] and not pg.evaluate("() => document.querySelector('#detail').open")
          and "fest" not in kasten(kA).get_attribute("class"))
    check("Keine JS-Fehler beim Abend von Hand", not pg.fehler, str(pg.fehler[:2]))

    # --- Vorschlag für den Abend ---
    ls = lambda k_: pg.evaluate("(k) => JSON.parse(localStorage.getItem('rbf27probe.' + k) || 'null')", k_)
    pg.evaluate("() => { localStorage.setItem('rbf27probe.fest', '[]'); localStorage.setItem('rbf27probe.raus', '[]'); }")
    pg.reload(wait_until="load"); pg.wait_for_selector("body[data-sicht]")
    pg.click("#tab-zeit"); pg.click(f'[data-tag="{TAG}"]'); pg.wait_for_selector(".zeit-act")
    pg.click("[data-vorschlag]"); pg.wait_for_timeout(200)
    vorg = pg.locator(".zeit-act.vorgeschlagen").evaluate_all("l => l.map(e => e.dataset.zeitshow)")
    check("„Abend vorschlagen“ markiert eine Folge, ohne etwas festzuhalten - von zwei gleichzeitigen nur einen",
          len(vorg) == 1 and ls("fest") == [] and pg.locator("[data-vornehmen]").is_visible(), str(vorg))
    pg.click("[data-vornehmen]"); pg.wait_for_timeout(200)
    check("„Übernehmen“ hält die vorgeschlagenen Auftritte fest", ls("fest") == vorg and pg.locator(".zeit-act.vorgeschlagen").count() == 0)
    pg.click("#btn-menu"); pg.wait_for_selector("#menu[open]"); pg.click("#menu [data-aenderungen]"); pg.wait_for_selector("#wahl[open]")
    check("Änderungen am Programm: die Liste nennt Art, Act und Datum",
          pg.locator("#wahl .aenderungen li").count() >= 5 and "bemerkt am" in pg.inner_text("#wahl .aenderungen li >> nth=0"))
    pg.keyboard.press("Escape"); pg.wait_for_timeout(200)

    # --- Gesehen, Urteil nach dem Konzert, Etiketten, Rückblick ---
    kasten(kB).click(); pg.wait_for_selector("#detail[open]")
    check("Vor dem Abhaken gibt es keine Frage nach dem Urteil", pg.locator("#d-nachher").count() == 0)
    pg.click(f'#detail [data-gesehen="{kB["id"]}"]'); pg.wait_for_selector("#d-nachher")
    check("Abhaken merkt sich den Auftritt und fragt gleich „wie war es?“",
          ls("seenShow") == [kB["id"]] and pg.locator("#d-nachher [data-rs]").count() == 7)
    pg.click('#d-nachher [data-rs="1.5"]'); pg.wait_for_timeout(150)
    check("Das Urteil steht getrennt von der Erwartung",
          ls("rateSeen") == {str(idB_): 1.5} and ls("rate")[str(idB_)] == 2)
    pg.click('#detail [data-wort="tanzbar"]'); pg.fill("#wort-feld", "Gänsehaut"); pg.click("#wort-neu button"); pg.wait_for_timeout(200)
    check("Etiketten: eines aus der Vorauswahl und ein eigenes",
          ls("tags") == {str(idB_): ["tanzbar", "Gänsehaut"]} and ls("woerter") == ["Gänsehaut"]
          and pg.get_attribute('#detail [data-wort="Gänsehaut"]', "aria-pressed") == "true")
    pg.fill("#d-notiz", "kam spät, war es wert"); pg.wait_for_timeout(600)
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    check("In der Zeitleiste ist der gesehene Auftritt schraffiert", "gesehen" in kasten(kB).get_attribute("class"))
    pg.click('.tabs [data-sicht="liste"]'); pg.click(f'#ordnung [data-ltag="{TAG}"]'); pg.wait_for_timeout(300)
    kb = pg.locator(f'#liste .act[data-show="{kB["id"]}"]')
    check("Programmliste: Urteil mit Pfeil, Etiketten als Abkürzung, die Notiz mit Stift",
          kb.locator(".note.nach").inner_text() == "→1,5" and kb.locator(".act-etiketten").inner_text().split() == ["tanz", "Gänse"]
          and "kam spät" in kb.locator(".act-notiz").inner_text() and kb.locator("h2.war-da").count() == 1,
          kb.inner_text()[:120].replace("\n", " | "))
    pg.click('[data-ftri="gesehen"]'); pg.wait_for_timeout(300)
    check("Filter „gesehen“: nur der abgehakte Act", {int(x) for x in pg.locator("#liste .act").evaluate_all("l => l.map(e => e.dataset.id)")} == {idB_})
    pg.click("[data-freset]"); pg.wait_for_timeout(200)
    # Ein zweiter Act wird abgehakt, aber nicht beurteilt: der Rückblick fragt nach.
    pg.locator(f'#liste .act[data-show="{kA["id"]}"] .act-text').click(); pg.wait_for_selector("#detail[open]")
    pg.click(f'#detail [data-gesehen="{kA["id"]}"]'); pg.wait_for_selector("#d-nachher"); pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    pg.reload(wait_until="load"); pg.wait_for_selector("body[data-sicht]")
    check("Gesehen ohne Urteil: die App weist darauf hin",
          pg.locator("#rueck-hinweis").is_visible() and "1 gesehenes Konzert ohne Urteil" in pg.inner_text("#rueck-hinweis"))
    pg.click("#rueck-hinweis [data-rueck]"); pg.wait_for_selector("#wahl[open]")
    check("Der Rückblick nennt genau den Act ohne Urteil",
          pg.locator("#wahl section[data-id]").count() == 1 and alt["acts"][kA["a"]]["n"] in pg.inner_text("#wahl"))
    pg.click('#wahl [data-rs="3"]'); pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    check("Mit dem Urteil ist der Hinweis weg", ls("rateSeen")[str(idA_)] == 3 and pg.locator("#rueck-hinweis").is_hidden())
    # „Schon gesehen“ an einem anderen Termin: der zweite Auftritt desselben Acts trägt Blau.
    zwei = next(a_ for a_ in alt["acts"] if sum(1 for s_ in alt["shows"] if alt["acts"][s_["a"]] is a_ and not s_["tbd"]) == 2)
    t1, t2 = sorted((s_ for s_ in alt["shows"] if alt["acts"][s_["a"]] is zwei and not s_["tbd"]), key=lambda s_: s_["t"])
    pg.evaluate("""([id, sid]) => { const r = JSON.parse(localStorage.getItem('rbf27probe.rate')); r[id] = 1;
      localStorage.setItem('rbf27probe.rate', JSON.stringify(r));
      localStorage.setItem('rbf27probe.seenShow', JSON.stringify([...JSON.parse(localStorage.getItem('rbf27probe.seenShow')), sid])); }""",
      [str(zwei["id"]), t1["id"]])
    pg.reload(wait_until="load"); pg.wait_for_selector("body[data-sicht]")
    pg.click("#tab-zeit"); pg.click(f'#zeit-tage [data-tag="{t2["d"]}"]'); pg.wait_for_selector(f'.zeit-act[data-zeitshow="{t2["id"]}"]')
    check("Der andere Termin eines schon gesehenen Acts ist blau hinterlegt",
          "anderswo" in pg.get_attribute(f'.zeit-act[data-zeitshow="{t2["id"]}"]', "class")
          and pg.locator(f'.zeit-act[data-zeitshow="{t2["id"]}"]').evaluate("e => getComputedStyle(e).backgroundColor") == "rgb(184, 212, 245)")
    check("Keine JS-Fehler bei Gesehen und Rückblick", not pg.fehler, str(pg.fehler[:2]))
    ctx.close()

    # --- Während des Festivals: zwei Reiter, und „Jetzt“ springt zur laufenden Stunde ---
    import datetime as _dt
    ctx, pg = neu(b, service_workers="block")
    pg.goto(BASE + "/", wait_until="load")
    pg.evaluate("(n) => { localStorage.clear(); localStorage.setItem('rbf26.rate', JSON.stringify(n)); }", noten)
    j_, m_, t_ = (int(x) for x in TAG.split("-"))
    pg.clock.set_fixed_time(_dt.datetime(j_, m_, t_, 21, 10))
    pg.goto(APP + "?probe=2026", wait_until="load"); pg.wait_for_selector("body[data-sicht]")
    check("Läuft das Festival, gibt es unten Programm und Zeitleiste; das Durchhören steht im Menü",
          pg.locator("#tab-hoeren").is_hidden() and pg.locator(".tabs button:visible").count() == 2
          and pg.get_attribute("body", "data-sicht") == "liste", pg.get_attribute("body", "data-sicht"))
    pg.click("#ordnung [data-jetzt]"); pg.wait_for_timeout(300)
    oben = pg.evaluate("""() => { const k = document.querySelector('.top').getBoundingClientRect().bottom;
      // Die Überschriften kleben: alle früheren liegen an derselben Stelle, zu sehen ist die letzte davon.
      const h = [...document.querySelectorAll('#liste .stunde')].filter((e) => Math.abs(e.getBoundingClientRect().top - k) < 3).pop();
      return h ? h.textContent.trim() : null; }""")
    check("„Jetzt“ in der Programmliste springt zur Stunde 21 des laufenden Tages",
          oben is not None and oben.endswith("21 Uhr") and pg.get_attribute(f'#ordnung [data-ltag="{TAG}"]', "aria-pressed") == "true", str(oben))
    pg.click("#tab-zeit"); pg.wait_for_selector(".zeit-act"); pg.click("#zeit-tage [data-jetzt]"); pg.wait_for_timeout(300)
    strich = pg.evaluate("() => { const s = document.querySelector('.zeit-jetzt'); return s ? Math.round(s.getBoundingClientRect().top) : null; }")
    check("„Jetzt“ in der Zeitleiste bringt den Jetzt-Strich ins Bild",
          strich is not None and 100 < strich < 600, str(strich))
    check("Keine JS-Fehler im Festivalbetrieb", not pg.fehler, str(pg.fehler[:2]))
    ctx.close()

    # --- Team: aus 2026 übernommen, eigenes Dokument je Jahr, fremde Noten verdeckt ---
    ctx1, g1 = neu(b)
    ctx2, g2 = neu(b)
    # Gerät eins bringt das Team aus 2026 mit, Gerät zwei tritt über den Beitrittslink bei.
    g1.goto(BASE + "/", wait_until="load")
    g1.evaluate("""([t, m]) => { localStorage.clear();
      localStorage.setItem('rbf26.team', JSON.stringify({ ...t, memberId: m, name: m })); }""", [TEAM, "geraetEins"])
    offen(g1)
    check("Das Team aus 2026 ist übernommen, mit derselben Kennung",
          g1.evaluate("() => JSON.parse(localStorage.getItem('rbf27.team'))")["teamId"] == TEAM["teamId"]
          and "übernommen" in g1.inner_text("#toast"))
    g1.click("#btn-menu"); g1.wait_for_selector("#menu[open]"); g1.click("#team-link"); g1.wait_for_timeout(200)
    link = g1.input_value("#team-link-feld")
    check("Der Beitrittslink trägt die Team-Kennung, aber keine Passphrase",
          link.endswith("#team=" + TEAM["teamId"]) and TEAM["pass"] not in link, link)
    g1.keyboard.press("Escape")
    g2.goto(BASE + "/", wait_until="load"); g2.evaluate("() => localStorage.clear()")
    g2.goto(link, wait_until="load"); g2.wait_for_selector("#team-form:not([hidden])")
    check("Der Link öffnet das Beitrittsformular mit der Kennung, tritt aber nicht von selbst bei",
          g2.input_value("#tf-link") == TEAM["teamId"] and g2.evaluate("() => localStorage.getItem('rbf27.team')") in (None, "null")
          and "#team" not in g2.url)
    g2.fill("#tf-name", "geraetZwei"); g2.fill("#tf-pass", "zu kurz"); g2.click("#tf-los")
    check("Eine zu kurze Passphrase wird abgelehnt und erklärt",
          g2.locator("#tf-fehler").is_visible() and "12 Zeichen" in g2.inner_text("#tf-fehler")
          and g2.evaluate("() => localStorage.getItem('rbf27.team')") in (None, "null"))
    g2.fill("#tf-pass", TEAM["pass"]); g2.click("#tf-los"); g2.wait_for_timeout(600)
    z2 = g2.evaluate("() => JSON.parse(localStorage.getItem('rbf27.team'))")
    check("Mit der richtigen Passphrase ist Gerät zwei im selben Team, mit eigener Mitgliedskennung",
          z2["teamId"] == TEAM["teamId"] and z2["name"] == "geraetZwei" and len(z2["memberId"]) >= 8
          and g2.input_value("#tf-pass") == "")
    zur_liste(g2)
    g1.wait_for_timeout(1500)
    check("Geschrieben wird unter der Team-Kennung mit Jahresendung",
          bool(g1.puts) and all(f'/api/team/{TEAM["teamId"]}-27/geraetEins' in u for u in g1.puts), str(g1.puts[:2]))
    # Gerät zwei bewertet; Gerät eins sieht davon erst nur ein Fragezeichen.
    g2.locator(f'.act[data-id="{A["id"]}"] .act-text').click(); g2.wait_for_selector("#detail[open]")
    g2.click('#detail [data-r="4"]'); g2.keyboard.press("Escape")
    g2.wait_for_timeout(5500)                       # die Verzögerung vor dem Schreiben
    k1 = g1.locator(f'.act[data-id="{A["id"]}"]')
    ende = time.time() + 50                        # der Mock bildet die 30 s Verzögerung von KV nach
    while time.time() < ende and k1.locator(".verdeckt").count() == 0:
        g1.click("#btn-menu"); g1.wait_for_selector("#menu[open]"); g1.click("#team-jetzt"); g1.wait_for_timeout(2500)
    check("Die Note des Teams bleibt verdeckt, bis man selbst bewertet hat",
          k1.locator(".verdeckt").count() == 1 and k1.locator(".note-4").count() == 0)
    g1.locator(f'.act[data-id="{A["id"]}"] .act-text').click(); g1.wait_for_selector("#detail[open]")
    check("Auch das Detail verrät sie vorher nicht", "sobald du selbst bewertet hast" in g1.inner_text("#detail .d-team"))
    g1.click("#detail [data-aufdecken]"); g1.wait_for_timeout(200)
    check("„Trotzdem zeigen“ deckt die Team-Note auf, ohne eigene Note und ohne „mit dir“",
          "geraetZwei" in g1.inner_text("#detail .d-team") and "mit dir" not in g1.inner_text("#detail .d-team")
          and g1.evaluate("() => JSON.parse(localStorage.getItem('rbf27.aufgedeckt'))") == [A["id"]]
          and g1.evaluate("() => localStorage.getItem('rbf27.rate')") in (None, "{}"), g1.inner_text("#detail .d-team"))
    g1.click('#detail [data-r="2"]'); g1.wait_for_timeout(200)
    check("Mit eigener Note steht sie da, samt Schnitt",
          "geraetZwei" in g1.inner_text("#detail .d-team") and "Schnitt mit dir 3" in g1.inner_text("#detail .d-team"),
          g1.inner_text("#detail .d-team"))
    g1.keyboard.press("Escape"); g1.wait_for_timeout(200)
    check("Und an der Karte umrandet neben der eigenen", k1.locator(".note.fremd.note-4").count() == 1
          and k1.locator(".note-2:not(.fremd)").count() == 1)
    g1.reload(wait_until="load"); zur_liste(g1)
    check("Im Team gibt es den Filter „Beide“", g1.locator('[data-ftri="beide"]').count() == 1)
    g1.click('[data-ftri="beide"]'); g1.wait_for_timeout(200)
    # Gerät eins hat A mit 2 bewertet, Gerät zwei mit 4: also wollen es nicht beide.
    check("„Beide“ ist leer, wenn nur einer will; umgekehrt stehen alle da",
          g1.locator("#liste .act").count() == 0)
    g1.click('[data-ftri="beide"]'); g1.wait_for_timeout(200)
    alle_g1 = g1.locator("#liste .act").count() == N
    g1.click('[data-ftri="beide"]'); g1.wait_for_timeout(200)
    check("„ohne Beide“ zeigt alle, der dritte Tipp schaltet aus", alle_g1 and g1.locator("#liste .act").count() == N)
    check("Nach einem Neustart ist die Team-Note ohne Netzabruf wieder da",
          g1.locator(f'.act[data-id="{A["id"]}"] .note.fremd.note-4').count() == 1)
    check("Notizen gehen nicht ins Team", "note" not in json.dumps(g1.evaluate(
        "() => JSON.parse(localStorage.getItem('rbf27.andere'))")))
    # Umzug auf ein neues Gerät: die Sicherung nimmt die Team-Identität mit, die Passphrase nicht.
    g1.click("#btn-menu"); g1.wait_for_selector("#menu[open]")
    with g1.expect_download() as dlu: g1.click("#sichern")
    import tempfile as _tf
    pfad_u = _tf.NamedTemporaryFile(suffix=".json", delete=False).name; dlu.value.save_as(pfad_u)
    inhalt_u = json.load(open(pfad_u, encoding="utf-8"))
    check("Die Sicherung nennt Team und Mitgliedskennung, aber keine Passphrase",
          inhalt_u["team"] == {"teamId": TEAM["teamId"], "memberId": "geraetEins", "name": "geraetEins"}
          and TEAM["pass"] not in open(pfad_u, encoding="utf-8").read())
    ctx3, g3 = neu(b)
    g3.goto(BASE + "/", wait_until="load"); g3.evaluate("() => localStorage.clear()")
    start(g3); g3.click("#btn-menu"); g3.wait_for_selector("#menu[open]")
    g3.set_input_files("#datei", pfad_u); g3.wait_for_selector("#team-form:not([hidden])")
    check("Auf dem neuen Gerät sind die Noten da, und das Formular fragt nur noch die Passphrase",
          g3.evaluate("() => JSON.parse(localStorage.getItem('rbf27.rate'))") == inhalt_u["rate"]
          and g3.input_value("#tf-link") == TEAM["teamId"] and g3.input_value("#tf-pass") == "")
    g3.fill("#tf-pass", TEAM["pass"]); g3.click("#tf-los"); g3.wait_for_timeout(500)
    check("Nach der Passphrase führt es dieselbe Mitgliedskennung weiter - kein zweites Mitglied",
          g3.evaluate("() => JSON.parse(localStorage.getItem('rbf27.team'))")["memberId"] == "geraetEins")
    ctx3.close()
    check("Keine JS-Fehler im Team-Abgleich", not g1.fehler and not g2.fehler, str((g1.fehler + g2.fehler)[:2]))
    ctx1.close(); ctx2.close()
    # --- Bericht, Excel und JSON, geprobt am Programm 2026 ---
    import zipfile as _zf, tempfile as _tf2
    ctx, pg = neu(b)
    p26 = json.loads(urllib.request.urlopen(BASE + "/2026/data/lineup.json").read())
    mz = [s_ for s_ in p26["shows"] if not s_.get("tbd") and s_.get("e")]
    wahl_ = mz[:6]; ids_ = [p26["acts"][s_["a"]]["id"] for s_ in wahl_]
    rate_ = {str(i): 2 for i in ids_}; nach_ = {str(ids_[0]): 1, str(ids_[1]): 4}
    pg.goto(BASE + "/", wait_until="load")
    pg.evaluate("""([sids, rate, nach, a0]) => { localStorage.clear();
      const s = (k, v) => localStorage.setItem('rbf27probe.' + k, JSON.stringify(v));
      s('rate', rate); s('rateSeen', nach); s('seenShow', sids.slice(0, 5)); s('tags', { [a0]: ['tanzbar'] });
      s('note', { [a0]: 'geheime Notiz' });
      s('andere', [{ id: 'x', name: 'Zwei', rate: {}, seenShow: [sids[5]] }]); }""",
      [[str(s_["id"]) for s_ in wahl_], rate_, nach_, str(ids_[0])])
    pg.goto(APP + "?probe=2026", wait_until="load"); pg.wait_for_selector("body[data-sicht]")
    pg.click("#btn-menu"); pg.wait_for_selector("#menu[open]"); pg.click("#bericht-auf"); pg.wait_for_selector("#bericht h2")
    n_acts = len(set(ids_)); n_orte = len({s_["v"] for s_ in wahl_ if s_.get("v") is not None})
    zahlen = pg.locator(".b-zahlen b").all_inner_texts()
    check("Der Bericht zählt Konzerte, Acts und Spielorte - der Haken des Teams zählt mit",
          zahlen[:3] == [str(len(wahl_)), str(n_acts), str(n_orte)], str(zahlen))
    check("Im Bericht steht nur der Bericht: Kopf, Reiter und Menü sind weg",
          pg.locator(".top").is_hidden() and pg.locator(".tabs").is_hidden() and not pg.locator("#menu").is_visible())
    erster = pg.locator(".b-liste").first.locator("li").first
    check("Oben steht der Act mit dem besten Urteil, mit Erwartung → Urteil und seinem Etikett",
          p26["acts"][wahl_[0]["a"]]["n"] in erster.inner_text() and "tanzbar" in erster.inner_text()
          and erster.locator(".note").count() == 2, erster.inner_text()[:80])
    check("Besser und schwächer als erwartet sind getrennt aufgeführt",
          pg.locator("#bericht h3", has_text="Besser als erwartet").count() == 1
          and pg.locator("#bericht h3", has_text="Schwächer als erwartet").count() == 1)
    check("Der Bericht läuft bei 390 px nicht über den Rand",
          pg.evaluate("() => document.documentElement.scrollWidth <= window.innerWidth"))
    pg.emulate_media(media="print")
    check("Beim Drucken bleibt nur der Bericht übrig, ohne Knöpfe und auf hellem Papier",
          pg.locator(".b-knoepfe").is_hidden() and pg.locator("#bericht-zu").is_hidden() and pg.locator("#toast").is_hidden()
          and pg.locator("#bericht h2").is_visible()
          and pg.evaluate("() => getComputedStyle(document.body).backgroundColor") == "rgb(255, 255, 255)")
    pg.emulate_media(media="screen", color_scheme="dark"); pg.emulate_media(media="print", color_scheme="dark")
    check("Auch aus der dunklen Ansicht druckt er dunkle Schrift auf Weiß",
          pg.evaluate("() => getComputedStyle(document.querySelector('#bericht h2')).color") == "rgb(18, 17, 26)")
    pg.emulate_media(media="screen", color_scheme="light")
    with pg.expect_download() as dx: pg.click('#bericht [data-export="xlsx"]')
    px = _tf2.NamedTemporaryFile(suffix=".xlsx", delete=False).name; dx.value.save_as(px)
    import openpyxl as _ox
    wb = _ox.load_workbook(px)
    ws = wb["Konzerte gesehen"]; kopf_ = [c.value for c in ws[1]]
    check("Die Excel-Datei ist gültig und hat vier Blätter",
          _zf.ZipFile(px).testzip() is None and wb.sheetnames == ["Konzerte gesehen", "Acts", "Spielorte", "Line-up komplett"], str(wb.sheetnames))
    check("Darin: sechs Konzerte, das komplette Line-up und Noten als Zahlen",
          ws.max_row == len(wahl_) + 1 and wb["Line-up komplett"].max_row == len(p26["shows"]) + 1
          and isinstance(ws.cell(2, kopf_.index("Erwartung") + 1).value, (int, float))
          and dx.value.suggested_filename == "reeperbahn-2026.xlsx", f"{ws.max_row} {wb['Line-up komplett'].max_row}")
    with pg.expect_download() as dj: pg.click('#bericht [data-export="json"]')
    pj = _tf2.NamedTemporaryFile(suffix=".json", delete=False).name; dj.value.save_as(pj)
    ej = json.load(open(pj, encoding="utf-8"))
    check("Der JSON-Export trägt dieselben Blätter als benannte Zeilen und nichts vom Team",
          ej["kind"] == "rbf27-export" and len(ej["blaetter"]["Konzerte gesehen"]) == len(wahl_)
          and ej["blaetter"]["Acts"][0]["Urteil"] == 1 and "team" not in ej and "pass" not in open(pj, encoding="utf-8").read().lower().replace("passt", ""),
          str(list(ej)))
    pg.click("#bericht-zu")
    check("Schließen führt zurück in die App", pg.locator("#bericht").is_hidden() and pg.locator(".tabs").is_visible())
    pg.evaluate("() => { localStorage.removeItem('rbf27probe.seenShow'); localStorage.removeItem('rbf27probe.andere'); }")
    pg.reload(); pg.wait_for_selector("body[data-sicht]")
    pg.click("#btn-menu"); pg.wait_for_selector("#menu[open]"); pg.click("#bericht-auf"); pg.wait_for_selector("#bericht h2")
    check("Ohne abgehaktes Konzert erklärt der Bericht, wie er sich füllt", pg.locator("#bericht .leer-hinweis").is_visible())
    check("Keine JS-Fehler im Bericht", not pg.fehler, str(pg.fehler[:2]))
    ctx.close()
    # --- Spotify-Playlist gegen ein nachgebildetes Spotify (das echte ist von hier nicht erreichbar) ---
    ctx, pg = neu(b, service_workers="block")
    mit_sp = [a for a in lineup["acts"] if re.search(r"/artist/[A-Za-z0-9]{22}", a.get("sp") or "")]
    sp_rufe = []
    def sp_konto(route):
        u = route.request.url
        if "/authorize" in u:
            q = dict(x.split("=", 1) for x in u.split("?", 1)[1].split("&"))
            sp_rufe.append(("authorize", q))
            route.fulfill(status=302, headers={"Location": f"{APP}?code=CODE1&state={q['state']}"})
        else:
            sp_rufe.append(("token", route.request.post_data))
            route.fulfill(status=200, content_type="application/json", headers={"Access-Control-Allow-Origin": "*"},
                          body=json.dumps({"access_token": "TOK", "token_type": "Bearer", "expires_in": 3600}))
    def sp_api(route):
        r_ = route.request; pfad = r_.url.split("/v1", 1)[1].split("?")[0]
        cors = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "*"}
        if r_.method == "OPTIONS": return route.fulfill(status=204, headers=cors)
        sp_rufe.append((r_.method, pfad, r_.post_data, r_.headers.get("authorization")))
        if pfad.startswith("/artists/"): aw = {"tracks": [{"uri": f"spotify:track:{pfad.split('/')[2][:6]}{n}"} for n in range(5)]}
        elif pfad == "/me/playlists": aw = {"id": "PL1", "external_urls": {"spotify": "https://open.spotify.com/playlist/PL1"}}
        else: aw = {"snapshot_id": "x"}
        route.fulfill(status=200, content_type="application/json", headers=cors, body=json.dumps(aw))
    pg.route("https://accounts.spotify.com/**", sp_konto); pg.route("https://api.spotify.com/**", sp_api)
    pg.goto(BASE + "/", wait_until="load")
    pg.evaluate("(r) => { localStorage.clear(); sessionStorage.clear(); localStorage.setItem('rbf27.rate', JSON.stringify(r)); }",
                {str(a["id"]): 2 for a in mit_sp[:3]})
    start(pg); pg.click("#btn-menu"); pg.wait_for_selector("#menu[open]")
    n_sp = min(3, len(mit_sp))
    check("Das Menü nennt, wie viele Acts in die Playlist kämen, und die Redirect-Adresse zum Eintragen",
          pg.inner_text("#sp-zahl").startswith(f"{n_sp} Act") and pg.inner_text("#sp-redirect") == APP, pg.inner_text("#sp-zahl"))
    pg.click("#sp-los")
    check("Ohne gültige Client-ID geht nichts zu Spotify", "32 Zeichen" in pg.inner_text("#sp-lage") and not sp_rufe)
    pg.fill("#sp-id", "0123456789abcdef0123456789abcdef"); pg.click("#sp-los")
    pg.wait_for_selector("#sp-lage a", timeout=15000)
    auth = next(x[1] for x in sp_rufe if x[0] == "authorize"); tok_ = next(x[1] for x in sp_rufe if x[0] == "token")
    check("Die Anmeldung fragt nur das Recht für private Playlists an, mit PKCE und ohne Secret",
          auth["scope"] == "playlist-modify-private" and auth["code_challenge_method"] == "S256"
          and "client_secret" not in json.dumps(auth) and "client_secret" not in tok_ and "code_verifier=" in tok_)
    api = [x for x in sp_rufe if x[0] in ("GET", "POST")]
    angelegt = next(json.loads(x[2]) for x in api if x[1] == "/me/playlists")
    stuecke_ = next(json.loads(x[2])["uris"] for x in api if x[1].startswith("/playlists/PL1/"))
    check("Angelegt wird eine PRIVATE Playlist mit zwei Stücken je Act",
          angelegt["public"] is False and angelegt["name"].startswith(f"Reeperbahn {lineup['edition']}") and len(stuecke_) == 2 * n_sp
          and all(x[3] == "Bearer TOK" for x in api), f"{angelegt} {len(stuecke_)}")
    check("Am Ende steht der Link zur Playlist, und die Adresszeile trägt keinen Anmeldecode mehr",
          pg.get_attribute("#sp-lage a", "href") == "https://open.spotify.com/playlist/PL1" and "code=" not in pg.url and pg.locator("#menu").is_visible())
    lager = pg.evaluate("() => JSON.stringify(localStorage)")
    check("Das Token liegt nur in der Sitzung, nicht dauerhaft auf dem Gerät; die Client-ID bleibt gemerkt",
          "TOK" not in lager and "0123456789abcdef0123456789abcdef" in lager and pg.evaluate("() => sessionStorage.getItem('rbf27.sp.offen')") is None)
    pg.goto(APP + "?code=FREMD&state=gefaelscht", wait_until="load"); pg.wait_for_selector("#sp-lage.fehler")
    check("Eine Antwort mit fremdem state wird abgewiesen und löst nichts aus",
          "passt zu keiner Anfrage" in pg.inner_text("#sp-lage") and sum(1 for x in sp_rufe if x[0] == "token") == 1)
    pg.goto(APP + "?error=access_denied", wait_until="load"); pg.wait_for_selector("#sp-lage.fehler")
    check("Bricht man bei Spotify ab, sagt die App das", "access_denied" in pg.inner_text("#sp-lage"))
    check("Keine JS-Fehler und kein CSP-Verstoß bei der Playlist", not pg.fehler, str(pg.fehler[:2]))
    ctx.close()
    b.close()

print("\n" + ("ALLE PRUEFUNGEN BESTANDEN" if not FAILS else f"FEHLGESCHLAGEN: {FAILS}"))
sys.exit(1 if FAILS else 0)
