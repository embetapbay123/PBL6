import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../../api/auth-context";
import { request } from "../../api/client";

/** Real-money top-up, bank links and withdrawal stay off unless VITE_WALLET_TOPUP_ENABLED=1. The balance then holds refunds only. */
export const WALLET_TOPUP_ENABLED = import.meta.env.VITE_WALLET_TOPUP_ENABLED === "1";

export interface BankLink {
  id: string;
  bank_code: string;
  account_number: string;
  account_holder: string;
  is_default: boolean;
  linked_at: string;
}

export interface WalletTransaction {
  id: string;
  type: "TOPUP" | "REFUND" | "PAYMENT" | "WITHDRAW";
  amount_vnd: number;
  balance_after_vnd: number;
  reference_code: string;
  order_id?: string;
  description: string;
  status: "COMPLETED" | "PENDING" | "FAILED";
  created_at: string;
}

export interface WalletState {
  balance_vnd: number;
  status: string;
  bank_links: BankLink[];
  transactions: WalletTransaction[];
}

export interface TopupQrResponse {
  reference_code: string;
  amount_vnd: number;
  qr_url: string;
  bank_account: string;
  bank_name: string;
  expires_at: string;
  instructions: string;
}

const WALLET_EVENT = "pbl6_wallet_changed";

// Helper for calling custom backend endpoints with current auth session
async function callWalletApi<T>(path: string, options: RequestInit = {}): Promise<T> {
  return request<T>(path, options);
}

export const walletService = {
  async fetchWallet(): Promise<WalletState> {
    const wallet = await callWalletApi<WalletState>("/me/wallet");
    // Checkout and the wallet page do arithmetic on the balance: an unreadable reply
    // must show "Không thể tải ví", not crash the page.
    if (!wallet || !Number.isFinite(wallet.balance_vnd)) throw new Error("WALLET_UNREADABLE");
    return { ...wallet, bank_links: wallet.bank_links ?? [], transactions: wallet.transactions ?? [] };
  },

  async createTopupQr(amountVnd: number): Promise<TopupQrResponse> {
    return callWalletApi<TopupQrResponse>("/me/wallet/topup-qr", {
      method: "POST",
      body: JSON.stringify({ amount_vnd: amountVnd }),
    });
  },

  async addBankLink(link: {
    bank_code: string;
    account_number: string;
    account_holder: string;
    is_default?: boolean;
  }): Promise<BankLink> {
    const created = await callWalletApi<BankLink>("/me/wallet/bank-links", {
      method: "POST",
      body: JSON.stringify(link),
    });
    window.dispatchEvent(new CustomEvent(WALLET_EVENT));
    return created;
  },

  async deleteBankLink(id: string): Promise<void> {
    await callWalletApi(`/me/wallet/bank-links/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    window.dispatchEvent(new CustomEvent(WALLET_EVENT));
  },

  async withdraw(data: {
    amount_vnd: number;
    bank_link_id?: string;
    bank_code?: string;
    account_number?: string;
    account_holder?: string;
  }): Promise<{ success: boolean; new_balance_vnd: number; reference_code: string }> {
    const res = await callWalletApi<{ success: boolean; new_balance_vnd: number; reference_code: string }>(
      "/me/wallet/withdraw",
      {
        method: "POST",
        body: JSON.stringify(data),
      }
    );
    window.dispatchEvent(new CustomEvent(WALLET_EVENT));
    return res;
  },

  async payOrder(orderId: string): Promise<{ success: boolean; new_wallet_balance_vnd: number; message: string }> {
    const res = await callWalletApi<{ success: boolean; new_wallet_balance_vnd: number; message: string }>(
      "/me/wallet/pay-order",
      {
        method: "POST",
        body: JSON.stringify({ order_id: orderId }),
      }
    );
    window.dispatchEvent(new CustomEvent(WALLET_EVENT));
    return res;
  },
};

export function useWallet() {
  const { session } = useAuth();
  const query = useQuery({
    queryKey: ["wallet", session?.context?.user_id],
    queryFn: walletService.fetchWallet,
    enabled: !!session?.context?.user_id,
    retry: false,
  });
  const reload = async (): Promise<boolean> => {
    const res = await query.refetch();
    return !res.isError;
  };
  useEffect(() => {
    const handleUpdate = () => { void query.refetch(); };
    window.addEventListener(WALLET_EVENT, handleUpdate);
    return () => window.removeEventListener(WALLET_EVENT, handleUpdate);
  }, [query.refetch]);
  const wallet = query.data ?? { balance_vnd: 0, status: "UNKNOWN", bank_links: [], transactions: [] };
  return {
    ...wallet,
    wallet,
    loading: query.isFetching,
    hasLoaded: !!query.data,
    error: query.error ? "Không thể tải ví. Hãy làm mới để kiểm tra số dư." : "",
    reload,
    createTopupQr: walletService.createTopupQr,
    addBankLink: walletService.addBankLink,
    deleteBankLink: walletService.deleteBankLink,
    withdraw: walletService.withdraw,
    payOrder: walletService.payOrder,
  };
}
