import asyncio,uuid,os
import httpx
import pytest
from app.catalog import LiveCatalog
from app.internal_client import InternalError

@pytest.fixture(autouse=True)
def service_identity(monkeypatch):
    monkeypatch.setenv('M4_INTERNAL_KEY','test-catalog-service-key')

def test_live_catalog_filters_and_preserves_correlation(monkeypatch):
    monkeypatch.setenv('CATALOG_URL','http://catalog')
    store=str(uuid.uuid4());other=str(uuid.uuid4())
    class Identity:
        async def call(self,op,body,correlation):
            assert op=='ActiveStores' and correlation=='flow-test';return {'ids':[store]}
    def product(s,status='ACTIVE'):
        return {'id':str(uuid.uuid4()),'store_id':s,'product_type_id':str(uuid.uuid4()),'title':'Camera','attributes':{},'status':status,'moderation_status':'VISIBLE','variants':[{'sku':'test','variant_values':{},'price_vnd':100,'status':'ACTIVE'}],'version':1}
    items=[product(store),product(other),product(store,'STOPPED')]
    def handler(request):
        assert request.headers['X-Correlation-Id']=='flow-test'
        assert request.headers['x-service-id']=='M4' and request.headers['x-service-key']=='test-catalog-service-key'
        return httpx.Response(200,json={'items':items,'total':3,'page':1,'size':100})
    catalog=LiveCatalog(transport=httpx.MockTransport(handler),internal=Identity())
    assert asyncio.run(catalog.snapshot('flow-test'))==[items[0]]

@pytest.mark.parametrize('status',[404,500])
def test_catalog_business_error_or_unavailable(monkeypatch,status):
    monkeypatch.setenv('CATALOG_URL','http://catalog')
    class Identity:
        async def call(self,*args):return {'ids':[]}
    catalog=LiveCatalog(transport=httpx.MockTransport(lambda r:httpx.Response(status,json={})),internal=Identity())
    with pytest.raises(InternalError) as caught:asyncio.run(catalog.product(str(uuid.uuid4()),'flow'))
    assert caught.value.status==(404 if status==404 else 503)

@pytest.mark.parametrize('in_page',[True,False])
def test_related_context_reuses_verified_page_and_fetches_missing_reference(monkeypatch,in_page):
    monkeypatch.setenv('CATALOG_URL','http://catalog')
    store=str(uuid.uuid4());calls=[]
    reference={'id':str(uuid.uuid4()),'store_id':store,'product_type_id':str(uuid.uuid4()),'title':'Camera','attributes':{},'status':'ACTIVE','moderation_status':'VISIBLE','variants':[{'sku':'camera','variant_values':{},'price_vnd':100,'status':'ACTIVE'}],'version':1}
    hidden={**reference,'id':str(uuid.uuid4()),'moderation_status':'HIDDEN'}
    class Identity:
        async def call(self,op,body,correlation):
            calls.append('stores');assert correlation=='related-flow';return {'ids':[store]}
    def handler(request):
        calls.append(request.url.path);assert request.headers['x-correlation-id']=='related-flow'
        if request.url.path.endswith('/'+reference['id']):return httpx.Response(200,json=reference)
        items=[reference,hidden] if in_page else [hidden]
        return httpx.Response(200,json={'items':items,'total':len(items),'page':1,'size':100})
    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as pool:
            catalog=LiveCatalog(internal=Identity(),http_client=pool)
            product,candidates=await catalog.related_context(reference['id'],'related-flow')
            assert product==reference and candidates==([reference] if in_page else [])
            assert not pool.is_closed
    asyncio.run(run())
    assert calls.count('stores')==0
    assert len(calls)==(1 if in_page else 2)


def test_related_context_fails_closed_when_m1_excludes_a_locked_store(monkeypatch):
    monkeypatch.setenv('CATALOG_URL','http://catalog')
    class Identity:
        async def call(self,*args):raise AssertionError('M1 owns public Store visibility')
    def handler(request):
        if request.url.path=='/api/v1/products':return httpx.Response(200,json={'items':[],'total':0,'page':1,'size':100})
        return httpx.Response(404,json={})
    catalog=LiveCatalog(transport=httpx.MockTransport(handler),internal=Identity())
    with pytest.raises(InternalError) as caught:
        asyncio.run(catalog.related_context(str(uuid.uuid4()),'locked-store'))
    assert caught.value.status==404


def test_snapshot_reads_products_after_the_first_hundred_without_duplicates(monkeypatch):
    monkeypatch.setenv('CATALOG_URL','http://catalog')
    store=str(uuid.uuid4());pages=[]
    items=[{'id':str(uuid.uuid4()),'store_id':store,'product_type_id':str(uuid.uuid4()),'title':'Camera','attributes':{},'status':'ACTIVE','moderation_status':'VISIBLE','variants':[{'sku':'test','variant_values':{},'price_vnd':100,'status':'ACTIVE'}],'version':1} for _ in range(230)]
    class Identity:
        async def call(self,*args):return {'ids':[store]}
    def handler(request):
        page=int(request.url.params['page']);pages.append(page)
        start=(page-1)*100-(1 if page==2 else 0) # One product shifted onto page 2 while reading.
        return httpx.Response(200,json={'items':items[start:page*100][:100],'total':230,'page':page,'size':100})
    result=asyncio.run(LiveCatalog(transport=httpx.MockTransport(handler),internal=Identity()).snapshot('pages'))
    assert sorted(pages)==[1,2,3] and len({p['id'] for p in result})==len(result)==229


def test_related_requests_share_only_reads_started_after_they_arrive(monkeypatch):
    monkeypatch.setenv('CATALOG_URL','http://catalog')
    base={'id':str(uuid.uuid4()),'store_id':str(uuid.uuid4()),'product_type_id':str(uuid.uuid4()),'title':'Camera','attributes':{},'status':'ACTIVE','moderation_status':'VISIBLE','variants':[{'sku':'camera','variant_values':{},'price_vnd':100,'status':'ACTIVE'}],'version':1}
    async def run():
        started,release,seen=asyncio.Event(),asyncio.Event(),[]
        price=[100000]
        async def handler(request):
            body={'items':[{**base,'variants':[{**base['variants'][0],'price_vnd':price[0]}]}],'total':1,'page':1,'size':100}
            seen.append(request.url.path);started.set()
            await release.wait()
            return httpx.Response(200,json=body)
        catalog=LiveCatalog(transport=httpx.MockTransport(handler),internal=object())
        call=lambda:asyncio.create_task(catalog.related_context(base['id'],'burst'))
        early=[call() for _ in range(40)]
        await started.wait()
        price[0]=90000 # Changed while the first read is under way.
        late=[call() for _ in range(40)]
        late[0].cancel()
        await asyncio.sleep(0);release.set()
        first=await asyncio.gather(*early);second=await asyncio.gather(*late[1:])
        assert {p['variants'][0]['price_vnd'] for p,_ in first}=={100000}
        assert {p['variants'][0]['price_vnd'] for p,_ in second}=={90000}
        assert len(seen)==2 and not catalog.reads.waiting and not catalog.reads.running
    asyncio.run(run())


def test_failed_shared_read_reaches_every_caller_and_is_not_kept(monkeypatch):
    monkeypatch.setenv('CATALOG_URL','http://catalog')
    async def run():
        calls=[]
        def handler(request):
            calls.append(request.url.path);return httpx.Response(500,json={})
        catalog=LiveCatalog(transport=httpx.MockTransport(handler),internal=object())
        results=await asyncio.gather(*(catalog.related_context(str(uuid.uuid4()),'down') for _ in range(5)),return_exceptions=True)
        assert [r.status for r in results]==[503]*5 and len(calls)==1
        with pytest.raises(InternalError):await catalog.related_context(str(uuid.uuid4()),'down')
        assert len(calls)==2
    asyncio.run(run())
