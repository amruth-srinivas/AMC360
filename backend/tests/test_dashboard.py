from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from app.services.dashboard import as_date, due_bucket, today_ist

IST = ZoneInfo("Asia/Kolkata")


def test_today_ist_uses_kolkata_calendar():
    stamp = datetime(2026, 9, 10, 20, 0, tzinfo=ZoneInfo("UTC"))
    assert today_ist(stamp) == date(2026, 9, 11)


def test_as_date_converts_naive_datetime():
    assert as_date(datetime(2026, 9, 10, 18, 30)) == date(2026, 9, 10)
    assert as_date(date(2026, 9, 10)) == date(2026, 9, 10)
    assert as_date(None) is None


def test_due_bucket_splits_overdue_today_soon_and_later():
    today = date(2026, 9, 10)
    assert due_bucket(date(2026, 9, 9), today) == "overdue"
    assert due_bucket(today, today) == "today"
    assert due_bucket(today + timedelta(days=7), today) == "soon"
    assert due_bucket(today + timedelta(days=8), today) == "later"
    assert due_bucket(None, today) == "none"
