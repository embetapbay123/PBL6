"""Reuse the lifespan-owned bounded client; CLI/tests may supply their own transport."""
from contextlib import asynccontextmanager
import asyncio,ipaddress,logging
import httpx

def client_scope(value):
    """Quota identity of one client: a single customer owns a whole IPv6 /64, so count it as one address."""
    try:address=ipaddress.ip_address(value)
    except ValueError:return value
    if address.version==6 and address.ipv4_mapped:address=address.ipv4_mapped
    return str(ipaddress.ip_network(f'{address}/64',strict=False)) if address.version==6 else str(address)

class CatalogAdmission:
    """Bound fan-out before HTTP pool acquisition; no caching or retries."""
    def __init__(self,limit=16,wait_seconds=1.5):
        self.slots=asyncio.Semaphore(limit);self.wait_seconds=wait_seconds
    @asynccontextmanager
    async def enter(self):
        from .internal_client import InternalError
        try:
            async with asyncio.timeout(self.wait_seconds):await self.slots.acquire()
        except TimeoutError:
            logging.getLogger('pbl6.catalog').warning('CATALOG_ADMISSION_TIMEOUT')
            raise InternalError(503,'DEPENDENCY_UNAVAILABLE','Catalog đang quá tải; vui lòng thử lại.')
        try:yield
        finally:self.slots.release()

class CatalogReads:
    """Share one Catalog read between requests that arrived before it started; keep nothing afterwards."""
    def __init__(self):self.waiting,self.running={},{}
    async def read(self,key,fetch):
        # A running read may predate a price or visibility change this caller must see, so join the next one.
        task=self.waiting.get(key)
        if task is None:
            task=self.waiting[key]=asyncio.create_task(self._run(key,fetch))
            task.add_done_callback(lambda done:done.cancelled() or done.exception()) # Every caller may have left.
        return await asyncio.shield(task)
    async def _run(self,key,fetch):
        if key in self.running:await asyncio.wait({self.running[key]})
        task=self.running[key]=self.waiting.pop(key)
        try:return await fetch()
        finally:
            if self.running.get(key) is task:del self.running[key]

@asynccontextmanager
async def session(client=None,transport=None):
    if client is not None:
        yield client
    else:
        async with httpx.AsyncClient(timeout=1,transport=transport,follow_redirects=False) as temporary:
            yield temporary
