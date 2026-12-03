"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/db";
import { requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { currentStoreId } from "@/lib/stores";
import { deleteStoreData, eraseCustomer } from "@/lib/privacy";
import type { ActionState } from "./actions";

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : "Something went wrong.");

/** The word that has to be typed before anything is deleted. */
const CONFIRM_WORD = "DELETE";

/**
 * Deletes synced data ("data": orders, customers, products, ad rows, logs) or the
 * whole account ("everything": also connections, channels, API tokens and settings).
 */
export async function deleteDataAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    await requireAdmin();
    if (String(form.get("confirm") ?? "").trim() !== CONFIRM_WORD) return { error: `Type ${CONFIRM_WORD} to confirm.` };
    const everything = form.get("scope") === "everything";
    const storeId = await currentStoreId();
    await deleteStoreData(await getDb(), storeId, { everything });
    await audit(everything ? "data.deleted.everything" : "data.deleted", { storeId });
    revalidatePath("/", "layout");
    return {
      ok: true,
      message: everything
        ? "Everything of this store is deleted: synced data, connections, digest channels, its API tokens and settings."
        : "Synced data of this store is deleted. Connections are kept; the next sync reads the store again.",
    };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

/** Removes one customer after an erasure request: the customer record goes, their orders are unlinked. */
export async function eraseCustomerAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    await requireAdmin();
    const storeId = await currentStoreId();
    const result = await eraseCustomer(await getDb(), storeId, String(form.get("customerId") ?? ""));
    if (!result) return { error: "Enter the Shopify customer ID: the number at the end of the customer's URL in the Shopify admin." };
    await audit("customer.erased", { storeId, detail: result.found ? `${result.orders} orders unlinked` : "nothing stored" });
    revalidatePath("/", "layout");
    return result.found
      ? { ok: true, message: `Erased. ${result.orders} order${result.orders === 1 ? "" : "s"} no longer link to a customer.` }
      : { ok: true, message: "Nothing is stored for that customer." };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}
