export type Pin = {
  id: number;
  title: string;
  price: string;
  description: string;
  imageUrl: string;
  category: string;
  stock: number;
};
export type CartItem = Pin & { quantity: number };

const currency = new Intl.NumberFormat("fr-BE", { style: "currency", currency: "EUR" });
export function priced(amount: unknown) {
  return (typeof amount === "number" || (typeof amount === "string" && amount.trim() !== ""))
    && Number.isFinite(Number(amount)) && Number(amount) >= 0 && Number(amount) <= 1_000_000;
}
export const price = (amount: string | number) => priced(amount) ? currency.format(Number(amount)) : "Prix à confirmer";

export function readCart(): CartItem[] {
  try {
    const raw = JSON.parse(localStorage.getItem("cart") || "[]");
    if (Array.isArray(raw)) {
      return raw.filter(item => item && Number.isInteger(item.id) && Number.isSafeInteger(item.quantity)
        && item.quantity > 0 && priced(item.price) && typeof item.title === "string"
        && typeof item.imageUrl === "string" && item.imageUrl.startsWith("/uploads/"));
    }
  } catch { /* An empty basket is safe when storage is disabled. */ }
  return [];
}

export function storeCart(items: CartItem[]) {
  try {
    localStorage.setItem("cart", JSON.stringify(items));
    window.dispatchEvent(new Event("cap:cart"));
    return true;
  } catch {
    return false;
  }
}
