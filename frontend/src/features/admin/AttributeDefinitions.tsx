import {Button as UiButton} from '../../components/ui/Button';
import { Modal } from "../../components/Modal";
import { useConfirm } from "../../components/ConfirmDialog";
import { useUnsavedChanges } from "../../components/useUnsavedChanges";
import { FormEvent, useState } from "react";
import type {
  OperationInputs,
  OperationOutputs,
} from "../../api/operations.generated";
import { callOperation } from "../../api/operations";
import { ApiError } from "../../api/client";
import { ErrorView } from "../../bootstrap/components";
type ProductType = OperationOutputs["listProductTypes"]["items"][number];
type Definition = NonNullable<ProductType["attribute_definitions"]>[number];
type DataType =
  OperationInputs["createAttributeDefinition"]["body"]["data_type"];
export function AttributeDefinitions({
  types,
  reload,
  onSaved,
}: {
  onSaved: (notice:string) => void;
  types: ProductType[];
  reload: () => Promise<void>;
}) {
  const [formOpen, setFormOpen] = useState(false);
  const [typeId, setTypeId] = useState(""),
    [definitionId, setDefinitionId] = useState("");
  const definitions =
      types.find((type) => type.id === typeId)?.attribute_definitions ?? [],
    definition = definitions.find((row) => row.id === definitionId);
  return (
    <section aria-label="Định nghĩa thuộc tính">
      <h4>Thuộc tính loại sản phẩm</h4>
      <label>
        Loại sản phẩm chứa thuộc tính
        <select
          aria-label="Loại sản phẩm chứa thuộc tính"
          value={typeId}
          onChange={(event) => {
            setFormOpen(false);
            setTypeId(event.target.value);
            setDefinitionId("");
          }}
        >
          <option value="">Chọn loại sản phẩm</option>
          {types.map((type) => (
            <option key={type.id} value={type.id}>
              {type.name}
            </option>
          ))}
        </select>
      </label>
      {typeId && (
        <>
          <label>
            Thuộc tính cần sửa
            <select
              aria-label="Thuộc tính cần sửa"
              value={definitionId}
              onChange={(event) => {
                setDefinitionId(event.target.value);
                setFormOpen(false);
              }}
            >
              <option value="">Chọn thuộc tính để xem</option>
              {definitions.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name} ({row.code})
                </option>
              ))}
            </select>
          </label>
          {definition && (
            <dl className="read-only-fields">
              <div>
                <dt>Thuộc tính</dt>
                <dd>
                  {definition.name} · {definition.allowed_values?.join(", ") || "Không giới hạn danh sách"}
                </dd>
              </div>
            </dl>
          )}
          <div className="ui-actions">
            <button
              type="button"
              onClick={() => {
                setDefinitionId("");
                setFormOpen(true);
              }}
            >
              Tạo thuộc tính mới
            </button>
            {definition && (
              <button type="button" onClick={() => setFormOpen(true)}>
                Sửa thuộc tính
              </button>
            )}
          </div>
          {formOpen && (
            <DefinitionForm
              key={
                typeId +
                ":" +
                (definition?.id ?? "new") +
                ":" +
                definition?.version
              }
              typeId={typeId}
              definition={definition}
              reload={reload}
              onSaved={onSaved}
              close={() => setFormOpen(false)}
            />
          )}
        </>
      )}
    </section>
  );
}
function DefinitionForm({
  typeId,
  definition,
  reload,
  onSaved,
  close,
}: {
  onSaved: (notice:string) => void;
  close: () => void;
  typeId: string;
  definition?: Definition;
  reload: () => Promise<void>;
}) {
  const [name, setName] = useState(definition?.name ?? ""),
    [code, setCode] = useState(definition?.code ?? ""),
    [dataType, setDataType] = useState(definition?.data_type ?? "STRING"),
    [required, setRequired] = useState(definition?.required ?? false),
    [axis, setAxis] = useState(definition?.variant_axis ?? false),
    [unit, setUnit] = useState(definition?.unit ?? ""),
    [options, setOptions] = useState(
      definition?.allowed_values?.join("\n") ?? "",
    );
  const { confirm, dialog } = useConfirm();
  const [optionDraft, setOptionDraft] = useState("");
  const invalidCode = !!code && !/^[a-zA-Z][a-zA-Z0-9_]*$/.test(code);
  const dirty = !!optionDraft.trim() ||
    JSON.stringify([name, code, dataType, required, axis, unit, options]) !==
    JSON.stringify([
      definition?.name ?? "",
      definition?.code ?? "",
      definition?.data_type ?? "STRING",
      definition?.required ?? false,
      definition?.variant_axis ?? false,
      definition?.unit ?? "",
      definition?.allowed_values?.join("\n") ?? "",
    ]);
  useUnsavedChanges(dirty);
  async function cancel() {
    if (busy) return;
    if (
      dirty &&
      !(await confirm({
        title: "Bỏ thay đổi thuộc tính?",
        description: "Các thay đổi chưa lưu sẽ bị bỏ.",
        confirmLabel: "Bỏ bản nháp",
      }))
    )
      return;
    close();
  }
  const [busy, setBusy] = useState(false),
    [blocked, setBlocked] = useState(false),
    [error, setError] = useState<unknown>();
  const valuesList = options.split("\n").filter(Boolean);
  const duplicate = valuesList.some(value => value.toLocaleLowerCase("vi") === optionDraft.trim().toLocaleLowerCase("vi"));
  function addOption() {
    if (duplicate || !optionDraft.trim() || valuesList.length >= 100) return;
    setOptions([...valuesList, optionDraft.trim()].join("\n"));
    setOptionDraft("");
  }
  const missingVersion = !!definition && definition.version === undefined;
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || blocked || missingVersion || duplicate) return;
    const removed = definition?.allowed_values?.filter(value => !valuesList.includes(value) && optionDraft.trim() !== value);
    if (removed?.length && !(await confirm({
      title: "Xóa giá trị đang dùng?",
      description: `Bỏ ${removed.join(", ")} có thể khiến các Shop không bán được phân loại tương ứng. Lưu thay đổi?`,
      confirmLabel: "Lưu thay đổi",
    }))) return;
    setBusy(true);
    setError(undefined);
    const values = {
      name: name.trim(),
      data_type: dataType,
      required,
      variant_axis: axis,
      unit: unit.trim(),
      allowed_values: [
        ...new Set(
          (options+"\n"+optionDraft)
            .split("\n")
            .map((value) => value.trim())
            .filter(Boolean),
        ),
      ],
    };
    try {
      if (!["STRING", "TEXT", "NUMBER", "BOOLEAN"].includes(dataType))
        throw new ApiError(
          422,
          "VALIDATION_FAILED",
          "Chọn kiểu dữ liệu được hỗ trợ.",
        );
      if (values.allowed_values.length > 100)
        throw new ApiError(
          422,
          "VALIDATION_FAILED",
          "Tối đa 100 giá trị lựa chọn.",
        );
      if (definition)
        await callOperation("updateAttributeDefinition", {
          path: { id: definition.id },
          body: { ...values, expected_version: definition.version! },
        });
      else
        await callOperation("createAttributeDefinition", {
          body: {
            ...values,
            data_type: dataType as DataType,
            code: code.trim(),
            product_type_id: typeId,
          },
        });
      onSaved((definition ? "Đã sửa thuộc tính " : "Đã tạo thuộc tính ") + name.trim() + ".");
      await reload();
      close();
    } catch (e) {
      setError(e);
      if (e instanceof ApiError && (e.status === 0 || e.status === 409))
        setBlocked(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {dialog}
      <Modal
        label={definition ? "Sửa thuộc tính" : "Tạo thuộc tính mới"}
        busy={busy}
        onClose={() => void cancel()}
      >
        <form onSubmit={submit}>
          <fieldset disabled={busy || blocked || missingVersion}>
            <legend>{definition ? "Sửa thuộc tính" : "Tạo thuộc tính"}</legend>
            <label>
              Tên thuộc tính
              <input
                required
                maxLength={200}
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            <label>
              Mã thuộc tính
              <input
                required
                maxLength={200}
                pattern="[a-zA-Z][a-zA-Z0-9_]*" aria-invalid={invalidCode} aria-describedby="attribute-code-rule"
                readOnly={!!definition}
                value={code}
                onChange={(event) => setCode(event.target.value)}
              />
            </label>
            {!definition && <p id="attribute-code-rule" role={invalidCode ? "alert" : undefined}>
              {invalidCode && "Mã không hợp lệ. "}Bắt đầu bằng chữ Latin không dấu, tiếp theo chỉ dùng chữ không dấu, số hoặc gạch dưới. Ví dụ mau_sac.
            </p>}
            {definition && (
              <p>
                Mã thuộc tính là định danh cố định, không thể đổi sau khi tạo.
              </p>
            )}
            <label>
              Kiểu dữ liệu
              <select
                value={dataType}
                onChange={(event) => setDataType(event.target.value)}
              >
                {["STRING", "TEXT", "NUMBER", "BOOLEAN"].map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
            <label>
              Đơn vị
              <input
                maxLength={200}
                value={unit}
                onChange={(event) => setUnit(event.target.value)}
              />
            </label>
            <label>
              <input
                type="checkbox"
                checked={required}
                onChange={(event) => setRequired(event.target.checked)}
              />
              Bắt buộc nhập
            </label>
            <label>
              <input
                type="checkbox"
                checked={axis}
                onChange={(event) => setAxis(event.target.checked)}
              />
              Phân biệt biến thể
            </label>
            <div className="allowed-values-editor">
              <label>
                Thêm giá trị cho phép
                <input
                  maxLength={200}
                  value={optionDraft}
                  onKeyDown={event => {
                    if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                      event.preventDefault();
                      addOption();
                    }
                  }}
                  onChange={(e) => setOptionDraft(e.target.value)}
                />
              </label>
              <button
                type="button"
                disabled={duplicate || !optionDraft.trim() || valuesList.length >= 100}
                onClick={addOption}
              >
                Thêm giá trị
              </button>
              {duplicate ? <p role="alert">Giá trị này đã có trong danh sách.</p> : optionDraft.trim() && <p>Giá trị sẽ lưu cùng danh sách · {optionDraft.trim()}</p>}
              <ul>
                {options
                  .split("\n")
                  .filter(Boolean)
                  .map((value) => (
                    <li key={value}>
                      <span>{value}</span>
                      <button
                        type="button"
                        aria-label={"Xóa giá trị " + value}
                        onClick={() =>
                          setOptions(
                            options
                              .split("\n")
                              .filter((v) => v !== value)
                              .join("\n"),
                          )
                        }
                      >
                        ×
                      </button>
                    </li>
                  ))}
              </ul>
              <p>Để trống nếu không giới hạn danh sách. Tối đa 100 giá trị.</p>
            </div>
            <button disabled={duplicate || invalidCode || !name.trim() || !code.trim()}>
              {busy
                ? "Đang lưu…"
                : definition
                  ? "Lưu thuộc tính"
                  : "Tạo thuộc tính"}
            </button>
          </fieldset>
          <UiButton
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={() => void cancel()}
          >
            Hủy
          </UiButton>
          {error !== undefined && <ErrorView error={error} />}{" "}
          {(blocked || missingVersion) && (
            <p>
              Hủy bản nháp và tải lại danh mục trước khi sửa tiếp.
            </p>
          )}
        </form>
      </Modal>
    </>
  );
}
