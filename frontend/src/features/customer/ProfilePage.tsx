import { Button as UiButton } from "../../components/ui/Button";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ApiError } from "../../api/client";
import { callOperation } from "../../api/operations";
import { CustomerSubNav } from "./CustomerSubNav";
import { useQueryClient } from "@tanstack/react-query";
import { useUnsavedChanges } from "../../components/useUnsavedChanges";

interface Profile {
  id: string;
  email: string;
  display_name: string;
  phone: string | null;
}

type ProfileUpdate = {
  display_name?: string;
  phone?: string;
};

const describeError = (error: unknown): string => {
  if (error instanceof ApiError) {
    if (error.status === 401 || error.status === 403) {
      return "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.";
    }
    return error.message || "Không thể xử lý yêu cầu. Vui lòng thử lại.";
  }
  return "Không thể kết nối tới máy chủ. Vui lòng thử lại.";
};

export const ProfilePage: React.FC = () => {
  const cache = useQueryClient();
  const [editing, setEditing] = useState<"all" | "name" | "phone" | null>(null);
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [phone, setPhone] = useState("");

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isSaved, setIsSaved] = useState(false);
  const [original, setOriginal] = useState<{
    displayName: string;
    phone: string;
  }>();
  useUnsavedChanges(
    saving ||
      (!!original &&
        (displayName !== original.displayName || phone !== original.phone)),
  );

  const mounted = useRef(true);
  const savedTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      window.clearTimeout(savedTimer.current);
    };
  }, []);

  const fetchProfile = useCallback(async (): Promise<Profile> => {
    const profile = await callOperation("getProfile", {});
    if (mounted.current) {
      setEmail(profile.email);
      setDisplayName(profile.display_name ?? "");
      setPhone(profile.phone ?? "");
      setOriginal({
        displayName: profile.display_name ?? "",
        phone: profile.phone ?? "",
      });
    }
    return {
      id: profile.user_id,
      email: profile.email,
      display_name: profile.display_name ?? "",
      phone: profile.phone ?? null,
    };
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      await fetchProfile();
    } catch (error) {
      if (mounted.current) setLoadError(describeError(error));
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, [fetchProfile]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (editing !== "phone" && !displayName.trim()) {
      setSaveError("Tên hiển thị không được chỉ chứa khoảng trắng.");
      return;
    }

    setSaving(true);
    setSaveError(null);
    setIsSaved(false);
    window.clearTimeout(savedTimer.current);

    const payload: ProfileUpdate = {};
    const trimmedName = displayName.trim();
    if (editing !== "phone" && trimmedName) {
      payload.display_name = trimmedName;
    }
    if (editing !== "name") payload.phone = phone.trim(); // send string, never null

    try {
      const saved = await callOperation("updateProfile", {
        body: payload,
      });
      if (mounted.current) {
        cache.setQueryData(["profile", saved.user_id], saved);
        setDisplayName(saved.display_name ?? "");
        setPhone(saved.phone ?? "");
        setOriginal({
          displayName: saved.display_name ?? "",
          phone: saved.phone ?? "",
        });
      }
      await cache.invalidateQueries({ queryKey: ["profile"] });
    } catch (error) {
      if (mounted.current) setSaveError(describeError(error));
      if (mounted.current) setSaving(false);
      return;
    }

    try {
      await fetchProfile();
      if (mounted.current) {
        setEditing(null);
        setIsSaved(true);
        savedTimer.current = window.setTimeout(() => setIsSaved(false), 3000);
      }
    } catch (error) {
      if (mounted.current) {
        setSaveError(
          "Đã lưu nhưng không thể tải lại thông tin mới nhất. " +
            describeError(error),
        );
      }
    } finally {
      if (mounted.current) setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="container mx-auto px-4 py-8 max-w-2xl" role="status">
        <p className="text-sm text-gray-600">Đang tải thông tin cá nhân...</p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="container mx-auto px-4 py-8 max-w-2xl">
        <div
          role="alert"
          className="mb-4 p-4 text-sm text-red-700 bg-red-100 rounded-lg"
        >
          {loadError}
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="bg-brand-600 text-white py-2 px-4 rounded-md hover:bg-brand-700 transition"
        >
          Thử lại
        </button>
      </div>
    );
  }

  return (
    <div className="container mx-auto px-4 py-8 max-w-2xl">
      <CustomerSubNav />

      <h1 className="text-2xl font-bold mb-6">Hồ sơ của tôi</h1>
      <p className="account-page-note">Quản lý thông tin hồ sơ để bảo mật tài khoản</p>

      {isSaved && (
        <div
          role="status"
          className="mb-4 p-4 text-sm text-green-700 bg-green-100 rounded-lg"
        >
          Cập nhật thông tin thành công!
        </div>
      )}

      {saveError && (
        <div
          role="alert"
          className="mb-4 p-4 text-sm text-red-700 bg-red-100 rounded-lg"
        >
          {saveError}
        </div>
      )}

      {!editing ? (
        <section
          className="boot-card account-read-view"
          aria-label="Thông tin cá nhân hiện tại"
        >
          <dl className="read-only-fields">
            <div>
              <dt>Tên hiển thị</dt>
              <dd>{original?.displayName || "Chưa có tên hiển thị"}</dd>
              <UiButton
                variant="secondary"
                aria-label="Thay đổi tên"
                size="sm"
                onClick={() => {
                  setSaveError(null);
                  setEditing("name");
                }}
              >
                Thay đổi
              </UiButton>
            </div>
            <div>
              <dt>Email đăng nhập</dt>
              <dd>{email}</dd>
              <small>Email đăng nhập được giữ cố định.</small>
            </div>
            <div>
              <dt>Số điện thoại</dt>
              <dd>{original?.phone || "Chưa bổ sung"}</dd>
              <UiButton
                variant="secondary"
                aria-label="Thay đổi số điện thoại"
                size="sm"
                onClick={() => {
                  setSaveError(null);
                  setEditing("phone");
                }}
              >
                Thay đổi
              </UiButton>
            </div>
          </dl>
          <div className="ui-actions">
            <UiButton
              type="button"
              onClick={() => {
                setSaveError(null);
                setEditing("all");
              }}
            >
              Chỉnh sửa
            </UiButton>
            <Link className="ui-button ui-button-secondary" to="/change-password">Đổi mật khẩu</Link>
          </div>
        </section>
      ) : (
        <form
          onSubmit={handleSubmit}
          className="bg-white shadow rounded-lg p-6 space-y-4"
        >
          <fieldset disabled={saving} className="space-y-4">
            {editing !== "phone" && (
              <div>
                <label
                  htmlFor="profile-display-name"
                  className="block text-sm font-medium text-gray-700 mb-1"
                >
                  Tên hiển thị
                </label>
                <input
                  autoFocus
                  id="profile-display-name"
                  type="text"
                  maxLength={200}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full border rounded-md p-2 focus:ring-brand-500 focus:border-brand-500"
                  required
                />
              </div>
            )}

            <div className="bg-gray-50 border rounded-md p-3 text-sm">
              <span className="text-gray-500 block text-xs">Email đăng nhập</span>
              <strong className="text-gray-900">{email}</strong>
              <p id="profile-email-hint" className="text-xs text-gray-500 mt-1">
                Email không thể thay đổi.
              </p>
            </div>

            {editing !== "name" && (
              <div>
                <label
                  htmlFor="profile-phone"
                  className="block text-sm font-medium text-gray-700 mb-1"
                >
                  Số điện thoại
                </label>
                <input
                  id="profile-phone"
                  autoFocus={editing === "phone"}
                  type="tel"
                  autoComplete="tel"
                  maxLength={20}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full border rounded-md p-2 focus:ring-brand-500 focus:border-brand-500"
                />
              </div>
            )}

            <div className="ui-actions">
              <UiButton
                type="submit"
                disabled={saving}
                loading={saving}
              >
                {saving ? "Đang lưu..." : "Lưu"}
              </UiButton>
              <UiButton
                type="button"
                variant="secondary"
                disabled={saving}
                onClick={() => {
                  setDisplayName(original?.displayName ?? "");
                  setPhone(original?.phone ?? "");
                  setSaveError(null);
                  setEditing(null);
                }}
              >
                Hủy
              </UiButton>
            </div>
          </fieldset>
        </form>
      )}
    </div>
  );
};

export default ProfilePage;
