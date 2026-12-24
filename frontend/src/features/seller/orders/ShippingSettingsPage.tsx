import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ErrorView, Loading } from "../../../bootstrap/components";
import { ApiError } from "../../../api/client";
import { callOperation } from "../../../api/operations";
import type { OperationOutputs } from "../../../api/operations.generated";
import { useUnsavedChanges } from "../../../components/useUnsavedChanges";
import { SellerPageHeader } from "../../../components/seller/SellerPage";
import { Button } from "../../../components/ui/Button";
import { useCommand, useStoreAccess } from "../../../live/useLiveData";
import { PickupAddress } from "./PrepareDialog";
import { shopSettingKey, useShopSetting } from "./shopSetting";

type Setting = OperationOutputs["getStoreShippingSetting"];

/** "Cài Đặt Vận Chuyển": where and when parcels are collected, and holiday mode. */
export function ShippingSettingsPage() {
  const access = useStoreAccess(), { query, missing } = useShopSetting(access.owner);
  if (!access.owner) return <ErrorView error={new ApiError(403, "FORBIDDEN", "Chỉ chủ Shop được sửa cài đặt vận chuyển.")} />;
  return (
    <section className="ship-settings">
      <SellerPageHeader title="Cài Đặt Vận Chuyển" />
      {missing ? (
        <p className="ship-alert">Hệ thống chưa mở cài đặt vận chuyển.</p>
      ) : query.error ? (
        <ErrorView error={query.error} onRetry={() => void query.refetch()} />
      ) : !query.data ? (
        <Loading />
      ) : (
        <SettingForm key={query.data.version} setting={query.data} />
      )}
    </section>
  );
}

function SettingForm({ setting }: { setting: Setting }) {
  const cache = useQueryClient(), command = useCommand();
  const [from, setFrom] = useState(setting.pickup_from),
    [to, setTo] = useState(setting.pickup_to),
    [paused, setPaused] = useState(setting.paused),
    [note, setNote] = useState(setting.pause_note ?? ""),
    [resume, setResume] = useState(setting.resume_on ?? "");
  const dirty = from !== setting.pickup_from || to !== setting.pickup_to || paused !== setting.paused ||
    (paused && (note !== (setting.pause_note ?? "") || resume !== (setting.resume_on ?? "")));
  useUnsavedChanges(dirty);
  const tomorrow = new Date(Date.now() + 86400000).toLocaleDateString("en-CA", { timeZone: "Asia/Ho_Chi_Minh" });
  const wrongHours = from >= to;
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void command.run(async () => {
          try {
            const saved = await callOperation("saveStoreShippingSetting", {
              body: {
                paused, pickup_from: from, pickup_to: to, expected_version: setting.version,
                ...(paused && note.trim() ? { pause_note: note.trim() } : {}),
                ...(paused && resume ? { resume_on: resume } : {}),
              },
            });
            cache.setQueryData(shopSettingKey, saved);
          } catch (error) {
            if (error instanceof ApiError && error.status === 409) void cache.invalidateQueries({ queryKey: shopSettingKey });
            throw error;
          }
        });
      }}
    >
      <section className="seller-panel" aria-labelledby="ship-set-address">
        <h2 id="ship-set-address">Địa chỉ lấy hàng</h2>
        {setting.locations.length ? (
          <div className="ship-settings-addresses">
            {setting.locations.map((location, index) => (
              <PickupAddress key={location.id} location={location} tag={index === 0 ? <span className="ship-tag is-teal">Mặc định</span> : undefined} />
            ))}
          </div>
        ) : <p className="ship-alert">Shop chưa có địa chỉ lấy hàng hoạt động nên chưa gọi lấy hàng được.</p>}
        <p className="ship-muted">Địa chỉ lấy hàng do quản trị sàn bật. Liên hệ quản trị sàn khi cần đổi.</p>
      </section>
      <section className="seller-panel" aria-labelledby="ship-set-hours">
        <h2 id="ship-set-hours">Khung giờ lấy hàng</h2>
        <div className="ship-settings-hours">
          <label>Từ<input type="time" required value={from} disabled={command.busy} onChange={(event) => setFrom(event.target.value)} /></label>
          <label>Đến<input type="time" required value={to} disabled={command.busy} aria-invalid={wrongHours || undefined} onChange={(event) => setTo(event.target.value)} /></label>
        </div>
        {wrongHours
          ? <p role="alert" className="ship-settings-error">Giờ kết thúc phải sau giờ bắt đầu.</p>
          : <p className="ship-muted">Gọi lấy hàng sau {to} sẽ được xếp từ ngày hôm sau.</p>}
      </section>
      <section className="seller-panel" aria-labelledby="ship-set-pause">
        <div className="ship-settings-switch">
          <div>
            <h2 id="ship-set-pause">Chế độ tạm nghỉ</h2>
            <p className="ship-muted">Người mua xem được sản phẩm nhưng không đặt đơn mới. Đơn đã đặt vẫn phải giao đúng hạn.</p>
          </div>
          <input type="checkbox" role="switch" aria-labelledby="ship-set-pause" checked={paused} disabled={command.busy} onChange={(event) => setPaused(event.target.checked)} />
        </div>
        {paused && (
          <div className="ship-settings-pause">
            <label>Mở lại vào ngày<input type="date" min={tomorrow} value={resume} disabled={command.busy} onChange={(event) => setResume(event.target.value)} /></label>
            <label>Lời nhắn cho người mua<input type="text" maxLength={200} value={note} disabled={command.busy} placeholder="Ví dụ: Shop nghỉ Tết" onChange={(event) => setNote(event.target.value)} /></label>
            {!resume && <p className="ship-muted">Không chọn ngày thì Shop nghỉ đến khi bạn tự tắt.</p>}
          </div>
        )}
      </section>
      {command.error != null && <ErrorView error={command.error} />}
      <footer className="ship-settings-save">
        <Button type="submit" loading={command.busy} disabled={!dirty || wrongHours}>Lưu</Button>
      </footer>
    </form>
  );
}
