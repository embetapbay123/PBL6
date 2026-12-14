"""Bounded cleanup of event dedup keys. Ordering of late duplicates is still protected by entity versions."""
import os
from sqlalchemy import text


def inbox_retention_days(env=os.environ):
    try:
        value = int(env.get('INBOX_RETENTION_DAYS', '30'))
    except ValueError:
        return 30
    return value if value >= 1 else 30


def prune_inbox(db, days=None, batch=5000):
    days = inbox_retention_days() if days is None else days
    return db.execute(text(
        "DELETE FROM inbox WHERE (producer,event_id) IN (SELECT producer,event_id FROM inbox "
        "WHERE received_at<now()-make_interval(days=>:days) LIMIT :batch)"
    ), {'days': days, 'batch': batch}).rowcount
