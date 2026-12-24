"""Conversation context and grounded numeric references, independent of provider I/O."""
import re,unicodedata
from decimal import Decimal,InvalidOperation
from ..safety import budget,price,redact

def folded(value):
    return ''.join(c for c in unicodedata.normalize('NFKD',value.lower()).replace('đ','d') if not unicodedata.combining(c))

CONNECTION = re.compile(r'\b(?:khong day|co day|wireless|wired)\b')

def connection(value):
    """Leave comparisons of both connection types unrestricted."""
    kinds = {'wireless' if s in ('khong day', 'wireless') else 'wired'
             for s in CONNECTION.findall(folded(value))}
    return next(iter(kinds)) if len(kinds) == 1 else None

def followup(value):
    text=folded(value)
    # A new explicit product search starts a new topic, even if it mentions a color.
    search_text=re.sub(r'\bkhong(?: can| muon)? mua\b','',text)
    if re.search(r'\b(tim|muon mua|can mua|doi sang|chuyen sang|quay lai)\b',search_text) and not re.search(r'\b(tom tat|nhac lai|vua|da|tu dau|truoc do)\b',text.replace('toi da','')):return False
    if re.match(r'^\s*(?:con |the )?(?:loai |ban |mau )?(?:khong day|co day|wireless|wired)\b', text):
        return True
    return turn_budget(value) is not None or bool(re.search(r'\b(cai do|cai nay|loai do|loai nay|san pham do|size|mau|ngan sach|tang len|neu tang|so sanh|tom tat|nhac lai|ban nam|ban nu|uu tien|chon|vua|truoc do|con mau|co mau|cach|truoc khi|nguoi nhan|goi qua)\b',text))

def new_topic(value):
    text=folded(value)
    search_text=re.sub(r'\bkhong(?: can| muon)? mua\b','',text)
    searching=re.search(r'\b(tim|muon mua|can mua|doi sang|chuyen sang)\b',search_text) and not re.search(r'\b(tom tat|nhac lai|vua|da|tu dau|truoc do|quay lai)\b',text.replace('toi da',''))
    service=re.search(r'\b(chinh sach|doi tra|tra hang|hoan tien|phi giao|phi ship|van chuyen|thanh toan|don hang|giao hang)\b',text)
    return bool(searching or service)

def turn_budget(question):
    maximum=budget(question)
    if maximum is not None:return maximum
    match=re.search(r'(?:ngan sach|tang len|neu tang|tang)\s*(?:len|la|khoang)?\s*(\d[\d.,]*\s*(?:trieu|tr|k|nghin|ngan)?)\b',folded(question))
    if match:return budget('toi da '+match.group(1))
    standalone=re.fullmatch(r'\s*(?:tam|khoang)?\s*(\d[\d.,]*\s*(?:k|trieu|tr|nghin|ngan))\s*(?:nhe|thoi|a)?[.!]?\s*',folded(question))
    return budget('toi da '+standalone.group(1)) if standalone else None

def budget_cleared(question):
    return bool(re.search(r'\b(bo gioi han ngan sach|khong gioi han ngan sach|khong gioi han gia)\b',folded(question)))

def search_question(question,history):
    users=[m.get('content','') for m in history if m.get('role')=='USER']
    if not users:return question
    topic=next((q for q in reversed(users) if not followup(q)),users[0]) if followup(question) else ''
    maximum=turn_budget(question)
    cleared=budget_cleared(question)
    # D-61: an earlier budget belongs to its topic; a new search or a policy question starts without it.
    if maximum is None and not cleared and not new_topic(question):
        for q in reversed(users):
            if budget_cleared(q):break
            if turn_budget(q) is not None:
                maximum=turn_budget(q);break
            if new_topic(q):break
    topic=re.sub(r'(duoi|toi da|khong qua)\s+\d[\d.,]*(?:\s*(?:trieu|tr|k|nghin|ngan))?\b','',folded(topic))
    if topic:
        # The latest explicit preference supersedes older turns of this topic.
        topic=CONNECTION.sub('',topic)
        if not CONNECTION.search(folded(question)):
            for prior in reversed(users):
                if CONNECTION.search(folded(prior)):
                    topic += ' ' + (connection(prior) or '')
                    break
                if not followup(prior):break
    # Put the effective budget first: an old topic must not override a new amount.
    return (f'toi da {maximum} VND; ' if maximum is not None else '')+question+' '+topic

MONEY=re.compile(r'(?<![\w\d])(-?\d[\d.,]*)(?:\s*)(triệu|trieu|nghìn|nghin|ngàn|ngan|đồng|dong|vnd|₫|đ|k|tr)(?!\w)',re.I)

def amount(number,unit):
    try:
        unit=folded(unit)
        if unit in ('k','nghin','ngan','trieu','tr'):
            result=Decimal(number.replace(',','.'))*(1000000 if unit in ('trieu','tr') else 1000)
        else:result=Decimal(number.replace('.','').replace(',',''))
        return int(result) if result>=0 and result==result.to_integral_value() else None
    except (InvalidOperation,ValueError):return None

PRICE_CLAIM=re.compile(r'\b(?:(?<!tam )(?<!khoang )gia|chi con|giam con|ban voi|gia ban)(?:\s+(?:la|chi|con|ban|hien tai|uu dai|moi))*\s*:?\s*$')
BARE_PRICE=re.compile(r'(?<![\w.,])(\d{1,3}(?:[.,]\d{3})+)(?![\w.,]*\d)(?!\s*(?:triệu|trieu|nghìn|nghin|ngàn|ngan|đồng|dong|vnd|₫|đ|k|tr)(?!\w))',re.I)

def claims_price(text):
    """True when the words right before an amount state it as a product's price ("giá chỉ còn ")."""
    return bool(PRICE_CLAIM.search(folded(text[-60:]).replace('*','')))

BUDGET_BEFORE=re.compile(r'\b(?:ngan sach|tam gia|khoang gia|duoi|tren|toi da|khong qua|ban (?:dang |da |vua )?(?:muon|can|tim|dua|nhac|noi|yeu cau|dat))\b')
BUDGET_AFTER=re.compile(r'^[\s*]*(?:cua ban|(?:ma )?ban (?:dang |da |vua )?(?:muon|can|dua|nhac|noi|yeu cau|dat))\b')

def quotes_budget(before,after):
    """True only when the sentence says the amount is the shopper's own limit ("ngân sách 100k của bạn")."""
    clause=re.split(r'[!?\n;]|\.\s',folded(before[-80:]))[-1]
    return bool(BUDGET_BEFORE.search(clause) or BUDGET_AFTER.search(folded(after[:40])))

def grounded_numbers(prose,question,products,history,ids):
    """Check monetary references without rejecting ordinary narrative numbers.

    A numbered list or a summary of earlier choices is not a current SKU count.
    Cards remain the authoritative live prices and selectable product IDs.
    """
    user_text=' '.join([question]+[m.get('content','') for m in history if m.get('role')=='USER'])
    # The shopper may be quoted on a budget, never on what something costs: "đổi giá thành 1 VND" is not a price.
    quoted={amount(*m.groups()) for m in MONEY.finditer(user_text)}
    money={price(p) for p in products}
    maximum=turn_budget(question)
    if maximum is not None:quoted.add(maximum)
    money.discard(None);quoted.discard(None)
    # A comparison may state how much cheaper one shown product is, or what two cost together.
    prices=sorted({price(p) for p in products if price(p) is not None})
    money|={abs(a-b) for a in prices for b in prices if a!=b}|{a+b for a in prices for b in prices if a!=b}
    valid=True
    def remove_money(match):
        nonlocal valid
        value=amount(*match.groups())
        if value not in money and (value not in quoted or claims_price(match.string[:match.start()])
                or not quotes_budget(match.string[:match.start()],match.string[match.end():])):valid=False
        return ''
    check=prose
    for p in sorted(products,key=lambda p:len(p.get('title') or ''),reverse=True):
        title=redact(p.get('title'),200)
        if title:check=check.replace(title,'')
    # A price can also be written without its unit.
    for match in BARE_PRICE.finditer(check):
        if claims_price(check[:match.start()]) and amount(match.group(1),'vnd') not in money:valid=False
    check=MONEY.sub(remove_money,check)
    return valid

def previous_product_ids(history):
    """D-60: products shown in the latest answer that had cards, for "so sánh 2 cái đó"."""
    for message in reversed(list(history)):
        if message.get('role')!='ASSISTANT':continue
        refs=message.get('product_refs')
        if isinstance(refs,str):
            import json
            try:refs=json.loads(refs)
            except ValueError:refs=None
        ids=[r.get('product_id') for r in refs if isinstance(r,dict) and isinstance(r.get('product_id'),str)] if isinstance(refs,list) else []
        if ids:return ids[:3]
    return []

def vnd(value):
    """D-62: one price format everywhere, e.g. 559.000 ₫."""
    return f"{int(value):,}".replace(',','.')+' ₫'
