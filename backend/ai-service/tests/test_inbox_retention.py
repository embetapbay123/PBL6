from app.tracking.inbox_retention import inbox_retention_days, prune_inbox


class FakeDb:
    def __init__(self):
        self.calls = []

    def execute(self, statement, params):
        self.calls.append((str(statement), params))
        return type('Result', (), {'rowcount': 3})()


def test_retention_days_defaults_and_validates():
    assert inbox_retention_days({}) == 30
    assert inbox_retention_days({'INBOX_RETENTION_DAYS': '0'}) == 30
    assert inbox_retention_days({'INBOX_RETENTION_DAYS': 'x'}) == 30
    assert inbox_retention_days({'INBOX_RETENTION_DAYS': '45'}) == 45


def test_prune_inbox_deletes_in_bounded_batches():
    db = FakeDb()
    assert prune_inbox(db, days=10, batch=50) == 3
    sql, params = db.calls[0]
    assert 'DELETE FROM inbox' in sql and 'LIMIT :batch' in sql
    assert params == {'days': 10, 'batch': 50}
