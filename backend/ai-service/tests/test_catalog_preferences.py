import asyncio
import uuid

from app.chat.conversation import search_question
from app.chat.retrieval import eligible_products, expand_query
from app.safety import budget
from test_ai_runtime import Catalog, service
from test_consent_tracking import engine


def test_aliases_are_word_bounded():
    assert 'ban phim' in expand_query('Keyboard')
    assert 'dien thoai' in expand_query('Dế yêu')
    assert expand_query('keyboardist') == 'keyboardist'
    assert expand_query('Để yêu thích') == 'Để yêu thích'


def test_switching_topics_resets_price_and_connection():
    history = [{'role': 'USER', 'content': q} for q in (
        'Tìm tai nghe tối đa 500k', 'Loại không dây thì sao?', 'Chuyển sang bàn phím')]
    search = search_question('Mẫu đó có màu gì?', history)
    assert budget(search) is None and 'ban phim' in search
    assert 'tai nghe' not in search and 'wireless' not in search


def test_connection_prefers_explicit_title_and_excludes_unknowns():
    products = [
        {'id': 1, 'title': 'Tai nghe có dây', 'description': 'Không phải loại không dây'},
        {'id': 2, 'title': 'Tai nghe Bluetooth'},
        {'id': 3, 'title': 'Tai nghe', 'attributes': {'connectivity': 'Wireless'}},
        {'id': 4, 'title': 'Tai nghe'},
        {'id': 5, 'title': 'Chuột không dây'},
    ]
    assert [p['id'] for p in eligible_products('tai nghe không dây', products)] == [2, 3]
    assert [p['id'] for p in eligible_products('tai nghe có dây', products)] == [1]


def test_followup_refilters_history_and_live_catalog(engine):
    catalog = Catalog()
    catalog.items = catalog.items[:4]
    for item, (title, amount) in zip(catalog.items, [
        ('Tai nghe có dây', 190000), ('Tai nghe không dây', 500000),
        ('Tai nghe không dây Pro', 620000), ('Chuột không dây', 110000),
    ]):
        item['title'] = title
        item['variants'][0]['price_vnd'] = amount
    user = str(uuid.uuid4())
    runtime = service(engine, catalog)
    session = runtime.create(user, 'preferences')

    def ask(question):
        reply = asyncio.run(runtime.answer(session['id'], user, None, question, 'test'))
        return {card['product_id'] for card in reply['product_cards']}

    wired, wireless = [p['id'] for p in catalog.items[:2]]
    assert ask('Tìm tai nghe tối đa 500.000 đồng') == {wired, wireless}
    assert ask('Loại không dây thì sao?') == {wireless}
    assert ask('Loại có dây thì sao?') == {wired}
    original = catalog.product

    async def changed(product_id, correlation):
        item = await original(product_id, correlation)
        return dict(item, title='Tai nghe có dây')

    catalog.product = changed
    assert not ask('Loại không dây thì sao?')
