import os, asyncio, logging
import httpx
from .internal_client import InternalClient, InternalError
from .runtime_contracts import OPERATIONS, schema_errors
from .safety import price
from .network import session,CatalogReads
from functools import wraps
log=logging.getLogger('pbl6.catalog')

def admitted(fn):
    @wraps(fn)
    async def call(self,*args,**kwargs):
        if self.admission is None:return await fn(self,*args,**kwargs)
        async with self.admission.enter():return await fn(self,*args,**kwargs)
    return call

class LiveCatalog:
    def __init__(self,transport=None,internal=None,http_client=None,admission=None,reads=None):
        self.reads=reads or CatalogReads()
        self.transport,self.http_client=transport,http_client
        self.admission=admission
        self.internal=internal or InternalClient('M4',os.environ['M4_INTERNAL_KEY'],{'M3':os.environ['IDENTITY_URL']},http_client=http_client)
    async def _get(self,path,operation,correlation,params=None):
        try:
            async with session(self.http_client,self.transport) as client:
                response=await client.get(os.environ['CATALOG_URL']+'/api/v1'+path,timeout=1,params=params,follow_redirects=False,headers={'X-Correlation-Id':correlation,'X-Service-Id':'M4','X-Service-Key':os.environ['M4_INTERNAL_KEY']})
            if response.status_code==404:raise InternalError(404,'NOT_FOUND','Không tìm thấy Product.')
            if response.status_code!=200:raise InternalError(503,'DEPENDENCY_UNAVAILABLE','Không xác minh được Catalog.')
            result=response.json()
            if schema_errors(result,OPERATIONS[operation]['responses']['200']):raise ValueError()
            return result
        except httpx.HTTPError:
            log.warning('CATALOG_HTTP_UNAVAILABLE')
            raise InternalError(503,'DEPENDENCY_UNAVAILABLE','Catalog không phản hồi.')
        except ValueError:raise InternalError(503,'DEPENDENCY_CONTRACT_INVALID','Catalog không phản hồi đúng contract.')
    @admitted
    async def snapshot(self,correlation,*,pages=5):
        if not 1<=pages<=50:raise ValueError('Catalog page budget')
        active,first=await asyncio.gather(self.internal.call('ActiveStores',None,correlation),self._get('/products','listProducts',correlation,{'page':1,'size':100}))
        products=list(first['items'])
        # Chat and recommendations read up to 500 products; offline indexing may explicitly fetch more pages.
        # Four at a time, so one snapshot cannot take the whole bounded pool.
        rest=range(2,min(pages,(first['total']+99)//100)+1)
        for start in range(0,len(rest),4):
            for result in await asyncio.gather(*(self._get('/products','listProducts',correlation,{'page':page,'size':100}) for page in rest[start:start+4])):
                products.extend(result['items'])
        products=list({p['id']:p for p in products if p.get('id')}.values()) # A page can shift between reads.
        ids=set(active['ids'])
        return [p for p in products if p.get('id') and p.get('store_id') in ids and p.get('status')=='ACTIVE' and p.get('moderation_status')=='VISIBLE' and price(p) is not None]
    @admitted
    async def product(self,id,correlation):
        product,active=await asyncio.gather(self._get('/products/'+id,'getProduct',correlation),self.internal.call('ActiveStores',None,correlation))
        if product.get('status')!='ACTIVE' or product.get('moderation_status')!='VISIBLE' or product.get('store_id') not in active['ids'] or price(product) is None:
            raise InternalError(404,'NOT_FOUND','Product không còn công khai.')
        return product

    @admitted
    async def _read(self,*args):return await self._get(*args)
    async def related_context(self,id,correlation):
        # M1's public list/detail already resolve live M3 ActiveStores and exclude locked
        # Stores. Use that authoritative read rather than duplicating the same M3 lookup.
        # Concurrent requests share a read that starts after they arrive, never a cached
        # visibility/price decision. The shared read carries the first caller's correlation ID.
        first=await self.reads.read('/products',lambda:self._read('/products','listProducts',correlation,{'page':1,'size':100}))
        product=next((p for p in first['items'] if p['id']==id),None)
        if product is None:product=await self.reads.read('/products/'+id,lambda:self._read('/products/'+id,'getProduct',correlation))
        def eligible(p):return p.get('status')=='ACTIVE' and p.get('moderation_status')=='VISIBLE' and price(p) is not None
        if not eligible(product):raise InternalError(404,'NOT_FOUND','Product không còn công khai.')
        return product,[p for p in first['items'] if eligible(p)]
