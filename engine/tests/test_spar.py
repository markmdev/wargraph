import html
import http.client
import re
import socket
import subprocess
import urllib.parse

import pytest

from conftest import ENGINE
from wargraph.local import pack_label, start_local


@pytest.fixture(scope="module")
def ws(synthetic_pack):
    station = start_local(synthetic_pack.root)
    yield station
    station.stop()


def get(station, target, host=None, method="GET"):
    port = station.server.server_address[1]
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=30)
    conn.request(method, target, headers={"Host": host or f"127.0.0.1:{port}"})
    res = conn.getresponse()
    body = res.read().decode()
    conn.close()
    return res.status, dict(res.getheaders()), body


def attrs(body, name):
    return re.findall(rf"""{name}=["']([^"']*)["']""", body)


def links(body):
    return [html.unescape(h) for h in re.findall(r"""href=["'](/spar/[0-9]+/[0-9]+[^"']*)["']""", body)]


def first_board(station):
    status, _, body = get(station, "/spar")
    assert status == 200
    return links(body)[0]


def take_link(body, champion):
    for href, key in re.findall(r"""<a [^>]*href=["']([^"']+)["'][^>]*data-take=["']([^"']+)["']""", body):
        if key == champion:
            return html.unescape(href)
    raise AssertionError(f"no take link for {champion}")


def top5(body):
    return attrs(body, "data-policy-pick")


def board_state(body):
    return {"vault": set(attrs(body, "data-vault")), "bans": set(attrs(body, "data-ban")),
            "picked": attrs(body, "data-picked"), "clock": attrs(body, "data-on-clock")}


def walk(station, choose):
    target = first_board(station)
    pages = []
    for _ in range(10):
        status, _, body = get(station, target)
        assert status == 200, body
        pages.append(body)
        target = take_link(body, choose(body))
    status, _, body = get(station, target)
    assert status == 200
    pages.append(body)
    return pages


def test_index_links_the_sparring_view_and_labels_the_synthetic_pack(ws):
    status, headers, body = get(ws, "/")
    assert status == 200 and headers["Cache-Control"] == "no-store"
    assert re.search(r"""href=["']/spar["']""", body)
    assert "Synthetic pack — invented series" in body


def test_spar_entry_lists_late_fearless_games(ws):
    status, headers, body = get(ws, "/spar")
    assert status == 200 and headers["Cache-Control"] == "no-store"
    games = [int(urllib.parse.urlsplit(h).path.split("/")[3]) for h in links(body)]
    assert games and min(games) >= 3
    assert "Synthetic pack — invented series" in body


def test_board_shows_teams_vault_and_fixed_bans(ws):
    target = first_board(ws)
    game = int(target.split("/")[3])
    status, _, body = get(ws, target)
    assert status == 200
    state = board_state(body)
    assert len(state["vault"]) == 10 * (game - 1)
    assert len(state["bans"]) == 10 and not state["bans"] & state["vault"]
    assert state["picked"] == [] and state["clock"] == ["1"]
    assert len(top5(body)) == 5


def test_policy_top5_never_offers_a_vault_banned_or_picked_champion(ws):
    pages = walk(ws, lambda body: attrs(body, "data-take")[-1])
    for k, body in enumerate(pages[:-1]):
        state = board_state(body)
        offered = top5(body)
        probabilities = [float(p) for p in attrs(body, "data-policy-p")]
        assert len(offered) == 5 and len(set(offered)) == 5
        assert not set(offered) & (state["vault"] | state["bans"] | set(state["picked"]))
        assert not set(attrs(body, "data-take")) & (state["vault"] | state["bans"] | set(state["picked"]))
        assert probabilities == sorted(probabilities, reverse=True) and 0 < probabilities[0] <= 1
        assert len(state["picked"]) == k and state["clock"] == [str(k + 1)]


def test_a_legal_pick_advances_the_board(ws):
    target = first_board(ws)
    _, _, body = get(ws, target)
    choice = top5(body)[2]
    status, _, after = get(ws, take_link(body, choice))
    assert status == 200
    assert board_state(after)["picked"] == [choice]
    assert board_state(after)["clock"] == ["2"]
    assert choice not in top5(after)


def test_illegal_picks_are_refused_with_a_reason(ws):
    target = first_board(ws)
    _, _, body = get(ws, target)
    state = board_state(body)
    vaulted, banned = sorted(state["vault"])[0], sorted(state["bans"])[0]
    legal = top5(body)[0]
    cases = ((vaulted, "Fearless"), (banned, "banned"))
    for champion, reason in cases:
        status, _, page = get(ws, f"{target}?picks={urllib.parse.quote(champion)}")
        assert status == 409, page
        assert reason in page and attrs(page, "data-refused") == [champion]
        assert board_state(page)["picked"] == [] and "Traceback" not in page
    status, _, page = get(ws, f"{target}?picks={legal},{legal}")
    assert status == 409 and "already picked" in page
    assert board_state(page)["picked"] == [legal]


def test_unknown_champion_or_overfull_draft_is_a_bad_request(ws):
    target = first_board(ws)
    assert get(ws, f"{target}?picks=not-a-champion")[0] == 400
    pages = walk(ws, lambda body: top5(body)[0])
    full = urllib.parse.parse_qs(urllib.parse.urlsplit(take_link(pages[-2], top5(pages[-2])[0])).query)["picks"][0]
    assert get(ws, f"{target}?picks={full},{full.split(',')[0]}")[0] == 400


def test_unknown_series_or_game_is_404_and_post_stays_refused(ws):
    assert get(ws, "/spar/0/3")[0] == 404
    assert get(ws, "/spar/99999/3")[0] == 404
    assert get(ws, "/spar/1/99")[0] == 404
    assert get(ws, first_board(ws), method="POST")[0] == 501


def test_a_complete_draft_shows_first_dragon_probabilities(ws):
    pages = walk(ws, lambda body: top5(body)[0])
    done = pages[-1]
    assert len(board_state(done)["picked"]) == 10 and board_state(done)["clock"] == []
    model = dict(re.findall(r"""data-dragon-model=["'](\w+)["'] data-p=["']([0-9.]+)["']""", done))
    assert set(model) == {"blue", "red", "neither"}
    assert sum(float(p) for p in model.values()) == pytest.approx(1.0, abs=1e-3)
    assert "First Dragon" in done


def test_host_check_still_guards_the_sparring_view(ws):
    port = ws.server.server_address[1]
    target = first_board(ws)
    for host in ("wargraph.example", "127.0.0.1:abc", f"127.0.0.1:{port + 1}", f"evil.127.0.0.1:{port}"):
        status, _, body = get(ws, target, host=host)
        assert status == 403 and "data-on-clock" not in body, host


def test_only_a_generated_pack_is_labelled_synthetic(synthetic_pack, tmp_path):
    assert pack_label(synthetic_pack.root) == "Synthetic pack — invented series"
    (tmp_path / "lol").mkdir()
    assert pack_label(tmp_path) == "Local pack"


def test_cli_reports_a_busy_port_in_one_line(synthetic_pack):
    with socket.socket() as busy:
        busy.bind(("127.0.0.1", 0))
        busy.listen()
        port = busy.getsockname()[1]
        done = subprocess.run(["uv", "run", "--offline", "wargraph", "local", "--pack", str(synthetic_pack.root),
                               "--port", str(port), "--no-open"], cwd=ENGINE, capture_output=True, text=True, timeout=120)
    assert done.returncode != 0
    assert "Traceback" not in done.stderr
    lines = done.stderr.strip().splitlines()
    assert len(lines) == 1 and str(port) in lines[0] and "in use" in lines[0]
