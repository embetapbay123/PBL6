import { useState, useEffect } from "react";
import { request } from "../../api/client";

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
    try {
      const data = await callWalletApi<WalletState>("/me/wallet");
      return data;
    } catch {
      // Fallback local memory for testing if unauthenticated
      return {
        balance_vnd: 0,
        status: "ACTIVE",
        bank_links: [],
        transactions: [],
      };
    }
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
  const [wallet, setWallet] = useState<WalletState>({
    balance_vnd: 0,
    status: "ACTIVE",
    bank_links: [],
    transactions: [],
  });
  const [loading, setLoading] = useState(true);

  const reload = async () => {
    setLoading(true);
    try {
      const w = await walletService.fetchWallet();
      setWallet(w);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void reload();
    const handleUpdate = () => {
      void reload();
    };
    window.addEventListener(WALLET_EVENT, handleUpdate);
    return () => {
      window.removeEventListener(WALLET_EVENT, handleUpdate);
    };
  }, []);

  return {
    ...wallet,
    wallet,
    loading,
    reload,
    createTopupQr: walletService.createTopupQr,
    addBankLink: walletService.addBankLink,
    deleteBankLink: walletService.deleteBankLink,
    withdraw: walletService.withdraw,
    payOrder: walletService.payOrder,
  };
}
