import { Button as UiButton } from "../../components/ui/Button";
import { useUnsavedChanges } from "../../components/useUnsavedChanges";
import { AddressSuggestions } from "../../components/AddressSuggestions";
import { ProductImage } from "../../components/ProductImage";
import { FormEvent, useId, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Store, Pencil } from "lucide-react";
import { callOperation } from "../../api/operations";
import { ApiError, isUncertainMutation } from "../../api/client";
import type { OperationOutputs } from "../../api/operations.generated";
import { ErrorView, Loading } from "../../bootstrap/components";
import { formatMoney, useCommand, useStoreAccess } from "../useLiveData";
import { Modal } from "../../components/Modal";
import { Link } from "react-router-dom";
import { SellerPageHeader } from "../../components/seller/SellerPage";

export function StoreSettings() {
  const access = useStoreAccess();
  const command = useCommand();
  const [round, setRound] = useState(0);
  const state = useQuery({
    queryKey: ["own-store"],
    queryFn: () => callOperation("getOwnStore"),
    enabled: access.owner,
  });
  const reload = async () => {
    if (command.busy || state.isFetching) return;
    const result = await state.refetch();
    if (result.isSuccess) {
      command.setError(undefined);
      command.setNotice(
        "Đã đọc lại thông tin gian hàng. Kiểm tra trước khi sửa tiếp.",
      );
      setRound((n) => n + 1);
    }
  };
  if (!access.owner)
    return (
      <ErrorView
        error={
          new ApiError(
            403,
            "FORBIDDEN",
            "Chỉ chủ Shop được sửa hồ sơ Shop.",
          )
        }
      />
    );
  return (
    <section>
      <SellerPageHeader title="Hồ sơ Shop" actions={<Link className="ui-button ui-button-secondary" to="/seller/storefront">Trang trí Shop</Link>} />
      {state.error ? (
        <ErrorView
          error={state.error}
          onRetry={() => void reload()}
          retryBusy={state.isFetching}
        />
      ) : !state.data ? (
        <Loading />
      ) : (
        <>
          <StoreSettingsForm
            key={state.data.id + ":" + state.data.version + ":" + round}
            store={state.data}
            command={command}
            reading={state.isFetching}
            reload={() => void reload()}
          />
        </>
      )}
    </section>
  );
}

function StoreSettingsForm({
  store,
  command,
  reading,
  reload,
}: {
  store: OperationOutputs["getOwnStore"];
  command: ReturnType<typeof useCommand>;
  reading: boolean;
  reload: () => void;
}) {
  const cache = useQueryClient();
  const [editing, setEditing] = useState<'all'|'name'|'shipping'|'address'|'logo'|null>(null);
  const feeTitle = useId();
  const [name, setName] = useState(store.name),
    [shipping, setShipping] = useState(String(store.shipping_fee_vnd ?? 0)),
    [logoUrl,setLogoUrl] = useState(store.logo_url ?? '');
  const [returnAddress, setReturnAddress] = useState(
    store.return_address ?? {
      recipient_name: "",
      phone: "",
      line1: "",
      ward: "",
      district: "",
      city: "",
    },
  );
  const dirty =
    name !== store.name ||
    shipping !== String(store.shipping_fee_vnd ?? 0) ||
    logoUrl !== (store.logo_url ?? '') ||
    JSON.stringify(returnAddress) !==
      JSON.stringify(
        store.return_address ?? {
          recipient_name: "",
          phone: "",
          line1: "",
          ward: "",
          district: "",
          city: "",
        },
      );
  useUnsavedChanges(!!editing && (dirty || command.busy));
  const [stale, setStale] = useState(false);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (store.version === undefined || command.busy || stale || reading) return;
    const fee = Number(shipping);
    if ((editing === 'shipping' || editing === 'all') && (!shipping.trim() || !Number.isSafeInteger(fee) || fee < 0)) return;
    void command.run(async () => {
      try {
        const updated = await callOperation("updateOwnStore", {
          body: {
            ...(editing==='all'||editing==='name'?{name}:{}),
            ...(editing==='all'||editing==='shipping'?{shipping_fee_vnd:fee}:{}),
            ...(editing==='logo'?{logo_url:logoUrl.trim()}:{}),
            ...(editing==='all'||editing==='address'?{return_address: returnAddress}:{}),
            expected_version: store.version!,
          },
        });
        cache.setQueriesData<OperationOutputs["getOwnStore"]>(
          { queryKey: ["own-store"] },
          (previous) =>
            previous?.id === updated.id
              ? { ...previous, ...updated, logo_url: updated.logo_url }
              : previous,
        );
        void cache.invalidateQueries({ queryKey: ["own-store"] });
        command.setNotice("Đã cập nhật gian hàng.");
      } catch (e) {
        if (
          (e instanceof ApiError && e.status === 409) ||
          isUncertainMutation(e)
        )
          setStale(true);
        throw e;
      }
    });
  };
  const feeField = (
    <label>
      Phí giao hàng (VND)
      <input
        required min={0} max={Number.MAX_SAFE_INTEGER} step={1} type="number"
        disabled={command.busy || stale || reading}
        value={shipping} onChange={(e) => setShipping(e.target.value)}
      />
    </label>
  );
  const closeFee = () => {
    if (command.busy) return;
    setShipping(String(store.shipping_fee_vnd ?? 0));
    if (!stale) command.setError(undefined);
    setEditing(null);
  };
  if (!editing || editing === 'shipping')
    return (
      <section
        className="boot-card store-settings-form"
        aria-label="Thông tin gian hàng hiện tại"
      >
        <div className="seller-store-identity">{store.logo_url ? <span className="seller-store-avatar"><ProductImage src={store.logo_url} name={store.name} alt={'Ảnh đại diện '+store.name}/></span> : <span className="seller-store-avatar" aria-hidden="true">{store.name.trim().charAt(0).toLocaleUpperCase('vi-VN') || 'S'}</span>}<div><strong>{store.name}</strong><p>Shop của bạn</p><UiButton variant="ghost" size="sm" style={{ justifyContent: 'flex-start', paddingLeft: 0, width: 'auto' }} onClick={()=>setEditing('logo')}>Sửa ảnh đại diện</UiButton></div></div>
        <UiButton variant="secondary" type="button" onClick={() => setEditing('all')}><Pencil size={15} aria-hidden="true" /> Chỉnh sửa gian hàng</UiButton>
        <dl className="read-only-fields">
          <div>
            <dt>Tên Shop</dt>
            <dd>{store.name}</dd>
            <UiButton variant="ghost" size="sm" style={{ justifyContent: 'flex-start', paddingLeft: 0, width: 'auto' }} onClick={()=>setEditing('name')}>Sửa tên gian hàng</UiButton>
          </div>
          <div>
            <dt>Trạng thái</dt>
            <dd><span className={'seller-status '+(store.status==='ACTIVE'?'is-active':'is-inactive')}>{store.status === "ACTIVE" ? "Đang hoạt động" : store.status==='LOCKED'?"Đã khóa":store.status}</span></dd>
          </div>
          <div>
            <dt>Phí giao hàng</dt>
            <dd>
              <strong className="store-fee">{store.shipping_fee_vnd===undefined?'Chưa có dữ liệu':formatMoney(store.shipping_fee_vnd)}</strong>
              <p className="text-xs text-slate-500 m-0 mt-0.5">Phí cố định cho đơn cùng tỉnh với Shop; đơn khác tỉnh cộng thêm phụ phí. Shop cần bàn giao hàng trong 72 giờ sau khi xác nhận đơn.</p>
            </dd>
            <UiButton variant="ghost" size="sm" style={{ justifyContent: 'flex-start', paddingLeft: 0, width: 'auto' }} onClick={()=>setEditing('shipping')}>Sửa phí giao hàng</UiButton>
          </div>
          <div>
            <dt>Địa chỉ nhận hàng trả</dt>
            <dd>
              {store.return_address ? (
                <>
                  <div className="flex items-center gap-2 mb-1">
                    <span className="shopee-done-badge">Địa chỉ hoàn trả mặc định</span>
                  </div>
                  <strong>
                    {store.return_address.recipient_name} ·{" "}
                    {store.return_address.phone}
                  </strong>
                  <br />
                  <span className="text-slate-600">
                    {[
                      store.return_address.line1,
                      store.return_address.ward,
                      store.return_address.district,
                      store.return_address.city,
                    ]
                      .filter(Boolean)
                      .join(", ")}
                  </span>
                  <p className="text-xs text-slate-500 m-0 mt-1">Nơi tiếp nhận các kiện hàng hoàn trả hoặc giao không thành công từ đơn vị vận chuyển.</p>
                </>
              ) : (
                <span className="text-rose-600 font-medium">Chưa hoàn thiện. Cần bổ sung trước khi nhận đơn mới.</span>
              )}
            </dd>
            <UiButton variant="ghost" size="sm" style={{ justifyContent: 'flex-start', paddingLeft: 0, width: 'auto' }} onClick={()=>setEditing('address')}>Sửa địa chỉ nhận trả</UiButton>
          </div>
        </dl>
        {command.notice && <p role="status">{command.notice}</p>}
        {editing === 'shipping' && (
          <Modal labelledBy={feeTitle} onClose={closeFee} busy={command.busy}>
            <form className="store-fee-form" onSubmit={submit}>
              <h2 id={feeTitle}>Sửa phí giao hàng</h2>
              {feeField}
              <div className="ui-actions">
                <UiButton type="submit" loading={command.busy} disabled={stale || reading || store.version === undefined}>Lưu</UiButton>
                <UiButton variant="secondary" disabled={command.busy} onClick={closeFee}>Hủy</UiButton>
              </div>
              {command.error != null && <ErrorView error={command.error} onRetry={reload} retryBusy={command.busy || reading} />}
              {stale && <p>Tải lại thông tin trước khi lưu tiếp.</p>}
            </form>
          </Modal>
        )}
      </section>
    );
  return (
    <form className="boot-card store-settings-form" onSubmit={submit}>
      <h2>{editing==='name'?'Sửa tên gian hàng':editing==='address'?'Sửa địa chỉ nhận hàng trả':editing==='logo'?'Sửa ảnh đại diện':'Chỉnh sửa gian hàng'}</h2>
      {editing==='logo' && <label>Đường dẫn ảnh đại diện<input autoFocus type="url" maxLength={2048} placeholder="https://..." value={logoUrl} disabled={command.busy || stale || reading} onChange={event=>setLogoUrl(event.target.value)} /><small>Nhập đường dẫn ảnh HTTP(S); để trống để gỡ ảnh.</small></label>}
      {(editing==='all'||editing==='name')&&
      <label>
        Tên gian hàng
        <input
          autoFocus
          required
          disabled={command.busy || stale || reading}
          maxLength={200}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      }
      {editing==='all' && feeField}
      {(editing==='all'||editing==='address')&&
      <fieldset disabled={command.busy || stale || reading}>
        {editing==='all' && <legend>Địa chỉ nhận hàng trả</legend>}
        <p>
          {!store.return_address && "Cần thêm địa chỉ trước khi nhận đơn mới. "}Thay đổi địa chỉ này không áp dụng cho đơn đang mở.
        </p>
        {Object.entries({
          recipient_name: "Người nhận",
          phone: "Điện thoại",
          line1: "Địa chỉ",
        }).map(([key, label]) => (
          <label key={key}>
            {label}
            <input
              required
              autoComplete={key === 'recipient_name' ? 'name' : key === 'phone' ? 'tel' : key === 'line1' ? 'street-address' : 'address-level2'}
              maxLength={key === "line1" ? 500 : key === "phone" ? 30 : 200}
              value={returnAddress[key as keyof typeof returnAddress]}
              onChange={(e) =>
                setReturnAddress({ ...returnAddress, [key]: e.target.value })
              }
            />
          </label>
        ))}
        <AddressSuggestions
          city={returnAddress.city}
          ward={returnAddress.ward}
          onCity={(city) =>
            setReturnAddress((current) => ({ ...current, city }))
          }
          onWard={(ward) =>
            setReturnAddress((current) => ({ ...current, ward }))
          }
        />
      </fieldset>
      }
      <div className="ui-actions">
        <button
          disabled={
            command.busy || stale || reading || store.version === undefined
          }
        >
          Lưu thông tin
        </button>
        <UiButton
          type="button"
          variant="secondary"
          disabled={command.busy || stale || reading}
          onClick={() => {
            setName(store.name);
            setShipping(String(store.shipping_fee_vnd ?? 0));
            setLogoUrl(store.logo_url ?? '');
            setReturnAddress(
              store.return_address ?? {
                recipient_name: "",
                phone: "",
                line1: "",
                ward: "",
                district: "",
                city: "",
              },
            );
            setEditing(null);
          }}
        >
          Hủy
        </UiButton>
      </div>
      {command.error != null && (
        <ErrorView
          error={command.error}
          onRetry={reload}
          retryBusy={command.busy || reading}
        />
      )}{" "}
      {command.notice && <p role="status">{command.notice}</p>}
      {stale && (
        <p>
          Làm mới để kiểm tra thay đổi trước khi lưu lại.
        </p>
      )}
    </form>
  );
}
