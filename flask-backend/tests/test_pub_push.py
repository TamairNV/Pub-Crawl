"""The 'Next stop' push waits a few seconds, so a ref's stray tap on Next pub (undone at once) buzzes nobody (#55).
Pure unit test: no DB, the SQL helper and the push are stubbed."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))

from app import hunt  # noqa: E402


def _stub(monkeypatch, current):
  sent = []
  monkeypatch.setattr(hunt, '_run', lambda sql, args=None: [{'current_pub_id': current}])
  monkeypatch.setattr(hunt, 'on_pub_change', lambda e, p, by=None: sent.append((e, p, by)))
  return sent


def test_pushes_when_the_crawl_is_still_at_that_pub(monkeypatch):
  sent = _stub(monkeypatch, 'pub-2')
  hunt.push_pub_change_if_current('ev', 'pub-2', 'ref')
  assert sent == [('ev', 'pub-2', 'ref')]


def test_no_push_when_the_ref_moved_back_or_on(monkeypatch):
  sent = _stub(monkeypatch, 'pub-1')
  hunt.push_pub_change_if_current('ev', 'pub-2', 'ref')
  assert sent == []


def test_schedule_runs_after_the_delay(monkeypatch):
  sent = _stub(monkeypatch, 'pub-2')
  t = hunt.schedule_pub_change('ev', 'pub-2', 'ref', delay=0.01)
  t.join(2)
  assert sent == [('ev', 'pub-2', 'ref')]
