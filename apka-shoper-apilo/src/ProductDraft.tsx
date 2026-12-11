import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useForm, type DefaultValues, type FieldValues, type UseFormProps } from "react-hook-form";
import { toast } from "react-toastify";
import { DeliveryContext } from "./useDeliveryAutofill";

type Snapshot = { saved: number; values: Record<string, unknown> };
const Draft = createContext<{ key: string; snapshot: Snapshot | null } | null>(null);

function read(key: string): Snapshot | null {
    try {
        const draft = JSON.parse(localStorage.getItem(key) || "null");
        return draft && Number.isFinite(draft.saved) && draft.values && typeof draft.values === "object" && !Array.isArray(draft.values) ? draft : null;
    } catch { return null; }
}

export function ProductDraft({ type, children }: { type: string; children: ReactNode }) {
    const delivery = useContext(DeliveryContext);
    const key = "shopSync.productDraft.v1." + type;
    const [snapshot, setSnapshot] = useState(() => read(key));
    const [ready, setReady] = useState(!snapshot);
    if (delivery) return <>{children}</>;
    if (!ready && snapshot) return <section>
        <h2>Niedokończony formularz</h2>
        <p>Szkic z tego stanowiska: {new Date(snapshot.saved).toLocaleString("pl-PL")}.</p>
        <button type="button" onClick={() => setReady(true)}>Wznów szkic</button>
        <button type="button" onClick={() => {
            try { localStorage.removeItem(key); } catch { toast.error("Nie udało się usunąć szkicu."); return; }
            setSnapshot(null); setReady(true);
        }}>Usuń szkic i zacznij od nowa</button>
    </section>;
    return <Draft.Provider value={{ key, snapshot }}>{children}</Draft.Provider>;
}

export function useProductForm<T extends FieldValues>(options?: UseFormProps<T>) {
    const draft = useContext(Draft);
    const form = useForm<T>({ ...options, defaultValues: draft?.snapshot?.values as DefaultValues<T> ?? options?.defaultValues });
    const { watch, getValues } = form;
    const key = draft?.key;
    const edited = useRef(false);
    useEffect(() => {
        if (!key) return;
        const sub = watch((_, event) => {
            if (event.type === "change" || event.name && form.getFieldState(event.name).isDirty) edited.current = true;
            if (!edited.current) return;
            try {
                localStorage.setItem(key, JSON.stringify({ saved: Date.now(), values: getValues() }, (_, value) =>
                    value instanceof Blob || value instanceof FileList ? undefined : value));
            } catch {
                toast.error("Nie udało się zapisać lokalnego szkicu.", { toastId: "draft-storage-error" });
            }
        });
        return () => sub.unsubscribe();
    }, [key, watch, getValues, form]);
    return form;
}
