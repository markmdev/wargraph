import html
import re
import http.client
import os
import subprocess
import urllib.request

import pytest

from conftest import ENGINE
from wargraph.local import start_local


def git_status():
    return subprocess.run(["git", "status", "--porcelain", "--untracked-files=all", "--", "."], cwd=ENGINE,
                          capture_output=True, text=True, check=True).stdout


@pytest.fixture(scope="module")
def workstation(synthetic_pack):
    before = git_status()
    ws = start_local(synthetic_pack.root)
    yield ws, before
    ws.stop()


def get(url, host=None):
    parsed = urllib.request.urlparse(url)
    conn = http.client.HTTPConnection(parsed.hostname, parsed.port, timeout=30)
    conn.request("GET", parsed.path or "/", headers={"Host": host} if host else {})
    res = conn.getresponse()
    body = res.read().decode()
    conn.close()
    return res.status, dict(res.getheaders()), body


def test_binds_loopback_only(workstation):
    ws, _ = workstation
    assert ws.server.server_address[0] == "127.0.0.1"
    assert ws.url.startswith("http://127.0.0.1:")


def test_index_lists_every_late_series(workstation):
    ws, _ = workstation
    status, headers, body = get(ws.url)
    assert status == 200 and headers["Cache-Control"] == "no-store"
    for i, series in enumerate(ws.server.bench.receipts["series"], start=1):
        assert f"/series/{i}" in body
        assert all(html.escape(team) in body for team in series["teams"])


def test_series_page_shows_draft_receipts_for_each_game(workstation):
    ws, _ = workstation
    status, headers, body = get(ws.url + "series/1")
    assert status == 200 and headers["Cache-Control"] == "no-store"
    games = ws.server.bench.receipts["series"][0]["games"]
    for game in games:
        assert f'data-game="{game["number"]}"' in body
        for step in game["draft"]:
            assert html.escape(step["champion"]) in body
            assert all(html.escape(c) in body for c in step.get("top5", []))
        if game["gold_14m"]:
            assert f'{game["gold_14m"]["blue_minus_red"]:+,.0f}' in body
        for probability in game["model"] or []:
            assert f"{100 * probability:.1f}%" in body


def test_fork_page_shows_exact_local_arm_counts(workstation):
    ws, _ = workstation
    status, _, body = get(ws.url + "fork")
    assert status == 200
    numbers = re.findall(r"\b[0-9]+\b", re.sub("<[^>]+>", " ", body))
    for arm in ws.server.bench.receipts["fork"]["arms"].values():
        for field in ("games", "series", "opponents", "blue_first_dragon"):
            assert str(arm[field]) in numbers


def test_unknown_series_and_paths_are_404(workstation):
    ws, _ = workstation
    assert get(ws.url + "series/999")[0] == 404
    assert get(ws.url + "series/0")[0] == 404
    assert get(ws.url + "api/cards")[0] == 404


def test_a_non_loopback_host_is_refused(workstation):
    ws, _ = workstation
    status, _, body = get(ws.url, host="wargraph.example")
    assert status == 403 and "/series/" not in body


def test_only_the_exact_loopback_authority_is_accepted(workstation):
    ws, _ = workstation
    port = ws.server.server_address[1]
    for host in ("127.0.0.1:abc", f"127.0.0.1:{port + 1}", "127.0.0.1", f"127.0.0.1:{port}:{port}", f"evil.127.0.0.1:{port}"):
        assert get(ws.url, host=host)[0] == 403, host
    assert get(ws.url, host=f"localhost:{port}")[0] == 200


def test_receipts_never_touch_disk_and_stop_leaves_the_repo_untouched(workstation):
    ws, before = workstation
    assert not hasattr(ws, "receipts_dir")
    ws.stop()
    with pytest.raises(OSError):
        get(ws.url)
    assert git_status() == before


def test_cli_help_runs_offline():
    done = subprocess.run(["uv", "run", "--offline", "wargraph", "local", "--help"], cwd=ENGINE, capture_output=True,
                          text=True, timeout=120)
    assert done.returncode == 0, done.stderr
    assert "--pack" in done.stdout


def test_cli_refuses_a_missing_pack_without_traceback(tmp_path):
    done = subprocess.run(["uv", "run", "--offline", "wargraph", "local", "--pack", str(tmp_path), "--no-open"],
                          cwd=ENGINE, capture_output=True, text=True, timeout=120)
    assert done.returncode == 2 and "Traceback" not in done.stderr


def written(tmp):
    return [p.name for p in tmp.iterdir() if not (p.name.startswith("uv-") and p.suffix == ".lock")]


def test_terminating_the_cli_stops_cleanly_and_writes_nothing(synthetic_pack, tmp_path):
    env = {**os.environ, "TMPDIR": str(tmp_path)}
    proc = subprocess.Popen(["uv", "run", "--offline", "wargraph", "local", "--pack", str(synthetic_pack.root),
                             "--no-open"], cwd=ENGINE, env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    try:
        url = proc.stdout.readline().strip()
        assert url.startswith("http://127.0.0.1:")
        assert get(url)[0] == 200
        assert written(tmp_path) == []
    finally:
        proc.terminate()
        _, err = proc.communicate(timeout=60)
    assert proc.returncode == 0 and "Traceback" not in err
    assert written(tmp_path) == []
