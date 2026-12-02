import html
import http.client
import re
import urllib.parse

import pytest

from wargraph.local import start_local


@pytest.fixture(scope="module")
def ws(synthetic_pack):
    station = start_local(synthetic_pack.root)
    yield station
    station.stop()


def request(station, target, method="GET", body=None, host=None, headers=None):
    port = station.server.server_address[1]
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=30)
    req_headers = {"Host": host or f"127.0.0.1:{port}"}
    if headers:
        req_headers.update(headers)
    if body is not None and "Content-Type" not in req_headers:
        req_headers["Content-Type"] = "application/x-www-form-urlencoded"
    conn.request(method, target, body=body, headers=req_headers)
    res = conn.getresponse()
    payload = res.read().decode()
    resp_headers = dict(res.getheaders())
    conn.close()
    return res.status, resp_headers, payload


def get(station, target, host=None):
    return request(station, target, method="GET", host=host)


def post(station, target, body, host=None, headers=None):
    return request(station, target, method="POST", body=body, host=host, headers=headers)


def attrs(body, name):
    return re.findall(rf"""{name}=["']([^"']*)["']""", body)


def top5(body):
    return attrs(body, "data-policy-pick")


def board_state(body):
    return {
        "vault": set(attrs(body, "data-vault")),
        "bans": set(attrs(body, "data-ban")),
        "picked": attrs(body, "data-picked"),
        "clock": attrs(body, "data-on-clock"),
    }


def take_link(body, champion):
    for href, key in re.findall(r"""<a [^>]*href=["']([^"']+)["'][^>]*data-take=["']([^"']+)["']""", body):
        if key == champion:
            return html.unescape(href)
    raise AssertionError(f"no take link for {champion}")


def spar_game3_board(station):
    status, _, body = get(station, "/spar")
    assert status == 200
    links = [html.unescape(h) for h in re.findall(r"""href=["'](/spar/[0-9]+/3[^"']*)["']""", body)]
    return links[0]


def walk_to_completion(station, start_url):
    target = start_url
    for _ in range(10):
        status, _, body = get(station, target)
        assert status == 200, body
        choice = top5(body)[0]
        target = take_link(body, choice)
    status, _, body = get(station, target)
    assert status == 200
    return target, body


def test_carry_game3_to_game4_vault_growth_policy_exclusion_and_free_bans(ws):
    g3_target = spar_game3_board(ws)
    status, _, g3_initial = get(ws, g3_target)
    assert status == 200
    g3_initial_state = board_state(g3_initial)
    g3_bans = set(g3_initial_state["bans"])
    assert len(g3_bans) == 10
    g3_initial_vault = set(g3_initial_state["vault"])
    assert len(g3_initial_vault) == 20

    final_url, g3_done = walk_to_completion(ws, g3_target)
    g3_picks = board_state(g3_done)["picked"]
    assert len(g3_picks) == 10

    assert "Carry into Game 4" in g3_done
    form_match = re.search(r"""action=["']([^"']+/carry[^"']*)["']""", g3_done)
    assert form_match is not None
    carry_action = html.unescape(form_match.group(1))

    carry_body = urllib.parse.urlencode({"picks": ",".join(g3_picks)})
    post_status, post_headers, post_res = post(ws, carry_action, carry_body)
    assert post_status == 303, post_res
    location = post_headers.get("Location") or post_headers.get("location")
    assert location is not None
    assert "/spar/" in location and "/4" in location

    g4_status, g4_headers, g4_body = get(ws, location)
    assert g4_status == 200
    assert g4_headers["Cache-Control"] == "no-store"
    g4_state = board_state(g4_body)

    assert len(g4_state["vault"]) == 30
    assert set(g3_picks).issubset(g4_state["vault"])
    assert g3_initial_vault.issubset(g4_state["vault"])

    assert len(g4_state["bans"]) == 0
    assert "Recorded game took" not in g4_body

    g4_all_legal = set(attrs(g4_body, "data-take"))
    assert not (set(g3_picks) & g4_all_legal)
    assert g3_bans <= g4_all_legal

    g4_target = location
    for step in range(10):
        status, _, body = get(ws, g4_target)
        assert status == 200
        step_top5 = set(top5(body))
        assert not (step_top5 & set(g3_picks))
        choice = top5(body)[0]
        g4_target = take_link(body, choice)

    status, _, g4_done = get(ws, g4_target)
    assert status == 200
    assert "Carry into Game 5" in g4_done

    g4_picks = board_state(g4_done)["picked"]
    carry5_body = urllib.parse.urlencode({"picks": ",".join(g4_picks)})
    g4_carry_action = re.search(r"""action=["']([^"']+/carry[^"']*)["']""", g4_done).group(1)
    post5_status, post5_headers, _ = post(ws, g4_carry_action, carry5_body)
    assert post5_status == 303
    loc5 = post5_headers.get("Location") or post5_headers.get("location")
    assert "/spar/" in loc5 and "/5" in loc5

    g5_status, _, g5_body = get(ws, loc5)
    assert g5_status == 200
    g5_state = board_state(g5_body)
    assert len(g5_state["vault"]) == 40
    assert set(g3_picks).issubset(g5_state["vault"])
    assert set(g4_picks).issubset(g5_state["vault"])

    _, g5_done = walk_to_completion(ws, loc5)
    assert "Carry into Game" not in g5_done


def test_carry_refuses_invalid_drafts_and_board_refuses_carried_champion(ws):
    g3_target = spar_game3_board(ws)
    status, _, g3_initial = get(ws, g3_target)
    assert status == 200
    g3_initial_state = board_state(g3_initial)
    vault_champ = sorted(g3_initial_state["vault"])[0]
    banned_champ = sorted(g3_initial_state["bans"])[0]

    _, g3_done = walk_to_completion(ws, g3_target)
    legal_picks = board_state(g3_done)["picked"]

    carry_action = re.search(r"""action=["']([^"']+/carry[^"']*)["']""", g3_done).group(1)

    status, _, body = post(ws, carry_action, urllib.parse.urlencode({"picks": ",".join(legal_picks[:9])}))
    assert status == 422
    assert "Traceback" not in body

    corrupted_vault = [vault_champ] + legal_picks[1:]
    status, _, body = post(ws, carry_action, urllib.parse.urlencode({"picks": ",".join(corrupted_vault)}))
    assert status == 422
    assert "Traceback" not in body

    corrupted_banned = [banned_champ] + legal_picks[1:]
    status, _, body = post(ws, carry_action, urllib.parse.urlencode({"picks": ",".join(corrupted_banned)}))
    assert status == 422
    assert "Traceback" not in body

    corrupted_dup = [legal_picks[0]] + legal_picks[:-1]
    status, _, body = post(ws, carry_action, urllib.parse.urlencode({"picks": ",".join(corrupted_dup)}))
    assert status == 422
    assert "Traceback" not in body

    corrupted_unknown = ["invalidchampionkey"] + legal_picks[1:]
    status, _, body = post(ws, carry_action, urllib.parse.urlencode({"picks": ",".join(corrupted_unknown)}))
    assert status == 422
    assert "Traceback" not in body

    post_status, post_headers, _ = post(ws, carry_action, urllib.parse.urlencode({"picks": ",".join(legal_picks)}))
    assert post_status == 303
    loc = post_headers.get("Location") or post_headers.get("location")

    carried_champ = legal_picks[0]
    illegal_url = f"{loc}&picks={urllib.parse.quote(carried_champ)}"
    bad_pick_status, _, bad_pick_body = get(ws, illegal_url)
    assert bad_pick_status == 409
    assert attrs(bad_pick_body, "data-refused") == [carried_champ]
    assert "Fearless" in bad_pick_body


def test_export_brief_attachment_headers_content_and_privacy(ws, synthetic_pack):
    g3_target = spar_game3_board(ws)
    _, g3_done = walk_to_completion(ws, g3_target)

    brief_match = re.search(r"""href=["']([^"']*(?:brief|\.html)[^"']*)["']""", g3_done)
    assert brief_match is not None, "Export brief link not found on complete board"
    brief_href = html.unescape(brief_match.group(1))

    status, headers, body = get(ws, brief_href)
    assert status == 200
    assert headers["Cache-Control"] == "no-store"
    assert "text/html" in headers.get("Content-Type", "")
    disp = headers.get("Content-Disposition") or headers.get("content-disposition")
    assert disp is not None
    assert "attachment" in disp
    assert "wargraph-sparring-brief" in disp
    assert disp.endswith('.html"') or disp.endswith(".html")

    assert "Synthetic pack — invented series" in body
    assert "First Dragon" in body

    for prefix in ("/Users/", "/tmp/", "/private/", str(synthetic_pack.root)):
        assert prefix not in body

    assert "<script" not in body
    assert not re.search(r"""<link [^>]*rel=["']stylesheet["']""", body)


def carried_game4(station):
    g3_target = spar_game3_board(station)
    _, _, g3_initial = get(station, g3_target)
    _, g3_done = walk_to_completion(station, g3_target)
    picks = board_state(g3_done)["picked"]
    action = html.unescape(re.search(r"""action=["']([^"']+/carry[^"']*)["']""", g3_done).group(1))
    status, headers, _ = post(station, action, urllib.parse.urlencode({"picks": ",".join(picks)}))
    assert status == 303
    return g3_target, board_state(g3_initial), picks, action, headers["Location"]


def test_a_carried_link_must_replay_a_legal_game_3_draft(ws):
    _, g3_state, picks, _, location = carried_game4(ws)
    base = location.split("?")[0]
    banned = sorted(g3_state["bans"])[0]
    forged = [banned] + picks[1:]
    status, _, body = get(ws, f"{base}?carried={','.join(urllib.parse.quote(c) for c in forged)}")
    assert status == 400
    assert "data-on-clock" not in body and "Traceback" not in body


def test_the_game_5_brief_carries_nothing_past_the_series(ws):
    _, _, _, _, location = carried_game4(ws)
    target, g4_done = walk_to_completion(ws, location)
    action = html.unescape(re.search(r"""action=["']([^"']+/carry[^"']*)["']""", g4_done).group(1))
    g4_picks = board_state(g4_done)["picked"]
    status, headers, _ = post(ws, action, urllib.parse.urlencode({"picks": ",".join(g4_picks)}))
    assert status == 303
    _, g5_done = walk_to_completion(ws, headers["Location"])
    brief = html.unescape(re.search(r"""href=["']([^"']*/brief[^"']*)["']""", g5_done).group(1))
    status, _, body = get(ws, brief)
    assert status == 200
    assert "Game 6" not in body
    assert "Game 5" in body


def test_carry_post_keeps_the_loopback_guard_and_rejects_bad_bodies(ws):
    _, _, picks, action, _ = carried_game4(ws)
    form = urllib.parse.urlencode({"picks": ",".join(picks)})
    port = ws.server.server_address[1]
    for host in ("wargraph.example", f"127.0.0.1:{port + 1}"):
        status, headers, _ = post(ws, action, form, host=host)
        assert status == 403 and "Location" not in headers, host
    status, _, body = post(ws, action, form, headers={"Content-Length": "many"})
    assert status == 400 and "Traceback" not in body
    status, _, _ = post(ws, action, "", headers={"Content-Length": str(10 ** 9)})
    assert status == 413
