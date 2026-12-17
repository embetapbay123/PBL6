import asyncio
import os
import uuid

import httpx
import pytest
from redis.asyncio import Redis
from redis.exceptions import ConnectionError, ResponseError, TimeoutError as RedisTimeoutError

from app.edge_guard import app, admit, identity, limits, policy, Window


@pytest.mark.parametrize('failure', [ConnectionError, RedisTimeoutError])
def test_transient_transport_failure_retries_same_admission(failure):
    class Flaky:
        calls = []

        async def eval(self, *args):
            self.calls.append(args)
            if len(self.calls) == 1:
                raise failure('transport interrupted')
            return 7

    redis = Flaky()
    retry = asyncio.run(admit(redis, '203.0.113.6', [Window('api', 10, 1)]))
    assert retry == 7
    assert len(redis.calls) == 2 and redis.calls[0] == redis.calls[1]


@pytest.mark.skipif(not os.getenv('REDIS_URL'), reason='Requires a Redis test service')
def test_lost_reply_on_last_slot_does_not_consume_twice_or_reject_original():
    async def run():
        redis = Redis.from_url(os.environ['REDIS_URL'])
        address = '203.0.113.8'
        scope = 'ack-' + uuid.uuid4().hex
        windows = [Window(scope, 10, 1), Window(scope, 60, 2)]
        keys = [f'edge:v1:{identity(address)}:{scope}:{w.seconds}' for w in windows]

        class LoseFirstReply:
            attempts = 0

            async def eval(self, *args):
                self.attempts += 1
                result = await redis.eval(*args)
                if self.attempts == 1:
                    assert result == 0
                    raise RedisTimeoutError('reply lost')
                return result

        proxy = LoseFirstReply()
        try:
            assert await admit(proxy, address, windows) == 0
            assert proxy.attempts == 2
            assert await admit(redis, address, windows) > 0
            assert [await redis.zcard(key) for key in keys] == [1, 1]
        finally:
            await redis.delete(*keys)
            await redis.aclose()

    asyncio.run(run())


def test_redis_script_errors_are_not_retried_or_logged_with_sensitive_data(caplog):
    class Broken:
        attempts = 0

        async def eval(self, *args):
            self.attempts += 1
            raise ResponseError('sensitive-redis-details')

    async def run():
        broken = Broken()
        app.state.redis, app.state.limits = broken, limits()
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url='http://guard') as client:
            response = await client.get('/check', headers={
                'X-Edge-Client-IP': '203.0.113.6', 'X-Edge-Method': 'GET',
                'X-Edge-Uri': '/api/v1/products?q=private-search', 'X-Correlation-Id': 'trace-552',
            })
        assert response.status_code == 503 and broken.attempts == 1
        assert 'trace-552' in caplog.text and 'ResponseError' in caplog.text
        for secret in ['sensitive-redis-details', '203.0.113.6', 'private-search']:
            assert secret not in caplog.text and secret not in response.text

    asyncio.run(run())


def test_path_classification_cannot_reset_by_query_extension_method_or_account():
    settings = limits()
    for uri in ('/api/v1/products?q=one', '/api/v1/products?q=two&page=3'):
        assert [w.scope for w in policy('GET', uri, settings)] == ['api', 'api', 'search', 'search']
    assert policy('GET', '/assets/index.js', settings) == []
    assert policy('GET', '/catalog/product.webp', settings) == []
    assert [w.scope for w in policy('GET', '/api/v1/anything.css', settings)] == ['api', 'api']
    assert [w.scope for w in policy('GET', '/products/a?reload=1', settings)] == ['document', 'document']
    assert [w.limit for w in policy('POST', '/api/v1/auth/login', settings)] == [40, 240, 5, 20]
    for uri in ('/API/v1/AUTH/LOGIN/', '/api/v1/auth/%6cogin', '/assets/../api/v1/auth/login', '/api//v1/auth/login'):
        assert [w.limit for w in policy('POST', uri, settings)] == [40, 240, 5, 20]
    assert policy('POST', '/api/v1/auth/register', settings)[-1] == Window('email', 3600, 10)


def test_ipv6_rotation_and_mapped_ipv4_share_identity():
    assert identity('2001:db8::1') == identity('2001:db8::abc')
    assert identity('2001:db8::1') != identity('2001:db8:0:1::1')
    assert identity('::ffff:203.0.113.5') == identity('203.0.113.5')
    with pytest.raises(ValueError): identity('203.0.113.5, 203.0.113.6')


@pytest.mark.parametrize('value', ['0', '-1', 'NaN', '10001', '1.5'])
def test_configuration_rejects_invalid_limits(monkeypatch, value):
    monkeypatch.setenv('EDGE_API_BURST', value)
    with pytest.raises(ValueError): limits()


def test_http_rejections_are_private_actionable_and_do_not_trust_forwarded_headers():
    class Limiter:
        calls = []
        async def eval(self, script, n, *args):
            self.calls.append(args)
            return 7
    limiter = Limiter()
    async def run():
        app.state.redis, app.state.limits = limiter, limits()
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url='http://guard') as client:
            headers = {'X-Edge-Client-IP': '203.0.113.6', 'X-Edge-Method': 'GET',
                       'X-Edge-Uri': '/api/v1/products', 'X-Forwarded-For': '203.0.113.99', 'CF-Connecting-IP': '203.0.113.99'}
            response = await client.get('/check', headers=headers)
            assert response.status_code == 429 and response.json()['code'] == 'RATE_LIMITED'
            assert response.headers['retry-after'] == '7' and 'no-store' in response.headers['cache-control']
            assert identity('203.0.113.6') in limiter.calls[0][0]
            assert identity('203.0.113.99') not in str(limiter.calls)
            response = await client.get('/check', headers={**headers, 'X-Edge-Uri': '/products/a', 'Accept': 'text/html'})
            assert response.status_code == 429 and 'text/html' in response.headers['content-type']
            assert 'Thử lại' in response.text and '7 giây' in response.text
            assert '<script' not in response.text
            response = await client.get('/check', headers={**headers, 'X-Edge-Client-IP': 'invalid'})
            assert response.status_code == 503
            response = await client.get('/check', headers={**headers, 'X-Edge-Uri': '/assets/index.js'})
            assert response.status_code == 204
            response = await client.get('/check')
            assert response.status_code == 503
    asyncio.run(run())


def test_admission_deadline_returns_503_and_cancels_the_pending_read(monkeypatch):
    class Stalled:
        cancelled = False

        async def eval(self, *args):
            try:
                await asyncio.Event().wait()
            finally:
                self.cancelled = True

    async def run():
        stalled = Stalled()
        monkeypatch.setattr('app.edge_guard.ADMISSION_TIMEOUT', 0.05)
        app.state.redis, app.state.limits = stalled, limits()
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url='http://guard') as client:
            response = await asyncio.wait_for(client.get('/check', headers={
                'X-Edge-Client-IP': '203.0.113.7', 'X-Edge-Method': 'GET', 'X-Edge-Uri': '/api/v1/products',
            }), timeout=1)
        assert response.status_code == 503 and stalled.cancelled
        assert response.json()['code'] == 'DEPENDENCY_UNAVAILABLE'

    asyncio.run(run())


@pytest.mark.skipif(not os.getenv('REDIS_URL'), reason='Requires a Redis test service')
def test_short_pool_contention_waits_for_release():
    async def run():
        async with app.router.lifespan_context(app):
            pool = app.state.redis.connection_pool
            # Exhaust this test client's pool only. Other Redis users stay unaffected.
            pool.max_connections = 1
            held = await pool.get_connection('PING')
            try:
                pending = asyncio.create_task(app.state.redis.ping())
                await asyncio.sleep(0.05)
                assert not pending.done()
            finally:
                await pool.release(held)
            assert await asyncio.wait_for(pending, timeout=1)

    asyncio.run(run())


def test_redis_outage_does_not_allow_requests():
    class Unavailable:
        async def eval(self, *args): raise ConnectionError('offline')
    async def run():
        app.state.redis, app.state.limits = Unavailable(), limits()
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url='http://guard') as client:
            response = await client.get('/check', headers={'X-Edge-Client-IP': '203.0.113.6', 'X-Edge-Method': 'GET', 'X-Edge-Uri': '/api/v1/products'})
            assert response.status_code == 503 and response.json()['code'] == 'DEPENDENCY_UNAVAILABLE'
            assert response.headers['retry-after'] == '5'
    asyncio.run(run())


@pytest.mark.skipif(not os.getenv('REDIS_URL'), reason='Requires an explicitly configured Redis test service')
def test_real_redis_atomic_concurrency_expiry_isolation_and_longer_window():
    async def run():
        redis = Redis.from_url(os.environ['REDIS_URL'])
        address = '2001:db8:' + uuid.uuid4().hex[:4] + '::1'
        scope = 'test-' + uuid.uuid4().hex
        windows = [Window(scope, 1, 3), Window(scope, 60, 4)]
        keys = [f'edge:v1:{identity(address)}:{scope}:{seconds}' for seconds in (1, 60)]
        other = '203.0.113.108'
        other_keys = [f'edge:v1:{identity(other)}:{scope}:{seconds}' for seconds in (1, 60)]
        try:
            results = await asyncio.gather(*(admit(redis, address, windows) for _ in range(12)))
            assert results.count(0) == 3 and all(0 <= value <= 1 for value in results)
            assert await admit(redis, other, windows) == 0
            assert await redis.zcard(keys[1]) == 3
            await asyncio.sleep(1.05)
            assert await admit(redis, address, windows) == 0
            assert await admit(redis, address, windows) >= 58
            assert await redis.zcard(keys[1]) == 4
            assert 0 < await redis.ttl(keys[1]) <= 61
        finally:
            await redis.delete(*keys, *other_keys)
            await redis.aclose()
    asyncio.run(run())
