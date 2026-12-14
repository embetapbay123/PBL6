"""Add the Customer's "Đã nhận hàng" action for orders the Store delivers itself (BR-43)."""
import copy
import json
from pathlib import Path

root = Path(__file__).resolve().parents[1]
source = root / 'docs/contracts/openapi.json'
api = json.loads(source.read_text(encoding='utf-8'))
api['components']['schemas']['ConfirmOrderReceived'] = {
    'type': 'object', 'additionalProperties': False, 'required': ['expected_version'],
    'properties': {'expected_version': {'type': 'integer', 'minimum': 0, 'maximum': 9007199254740991}},
}
template = api['paths']['/me/orders/{id}/cancel']['post']
name, path = 'confirmOwnOrderReceived', '/me/orders/{id}/received'
operation = copy.deepcopy(template)
operation.update(
    operationId=name,
    summary='Customer xác nhận đã nhận hàng',
    description=(
        'Customer xác nhận đã nhận một Order SHIPPED do Store tự giao; Order chuyển COMPLETED và thời hạn '
        'đổi trả bắt đầu tính. Đơn do hãng vận chuyển giao trả CARRIER_MANAGED_ORDER; đơn chưa thu đủ tiền trả '
        'PAYMENT_NOT_COLLECTED. Order SHIPPED quá ORDER_AUTO_COMPLETE_DAYS được hệ thống tự hoàn tất (BR-43). '
        'Phạm vi dữ liệu: OWN_USER; quyền: CUSTOMER.'
    ),
)
operation['responses']['200']['description'] = 'Thành công: Order đã hoàn tất'
operation['requestBody'] = {
    'required': True,
    'content': {'application/json': {
        'schema': {'$ref': '#/components/schemas/ConfirmOrderReceived'},
        'example': {'expected_version': 5},
    }},
}
api['paths'].setdefault(path, {})['post'] = operation
index_path = root / 'docs/contracts/endpoint-status.json'
index = [record for record in json.loads(index_path.read_text(encoding='utf-8')) if record['operation_id'] != name]
cancel = next(record for record in index if record['operation_id'] == 'cancelOwnOrder')
index.append({**cancel, 'path': path, 'operation_id': name})
source.write_text(json.dumps(api, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
index_path.write_text(json.dumps(index, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print('Added confirmOwnOrderReceived')
