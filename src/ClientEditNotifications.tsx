import { useEffect, useRef, useState, type MouseEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Check } from "lucide-react";
import { useSession, useToast } from "./context";
import type { Order } from "./model";
import {
  acknowledgeClientEdit,
  errorMessage,
  watchEditReceipts,
  watchOrders,
} from "./services";
import { Sheet } from "./ui";

type Notice = { adminUid: string; order: Order };

export default function ClientEditNotifications() {
  const { admin } = useSession(),
    toast = useToast(),
    navigate = useNavigate(),
    location = useLocation(),
    uid = admin?.uid;
  const reviewingOrder =
    location.pathname === "/admin" &&
    Boolean(new URLSearchParams(location.search).get("pedido"));
  const [orders, setOrders] = useState<Order[]>([]),
    [receipts, setReceipts] = useState<Record<string, number>>({}),
    [ordersLoaded, setOrdersLoaded] = useState(false),
    [receiptsLoaded, setReceiptsLoaded] = useState(false),
    [current, setCurrent] = useState<Notice | null>(null),
    [busy, setBusy] = useState(false);
  const activeAdmin = useRef(uid);
  activeAdmin.current = uid;

  useEffect(() => {
    setOrders([]);
    setReceipts({});
    setOrdersLoaded(false);
    setReceiptsLoaded(false);
    setCurrent(null);
    setBusy(false);
    if (!uid) return;
    let active = true;
    const stopOrders = watchOrders(
      uid,
      true,
      (next) => {
        if (!active) return;
        setOrders(next);
        setOrdersLoaded(true);
      },
      (error) => {
        if (active)
          toast(
            "No pudimos comprobar los cambios de clientes. " +
              errorMessage(error),
          );
      },
    );
    const stopReceipts = watchEditReceipts(
      uid,
      (next) => {
        if (!active) return;
        setReceipts(next);
        setReceiptsLoaded(true);
      },
      (error) => {
        if (active)
          toast(
            "No pudimos cargar tus avisos pendientes. " + errorMessage(error),
          );
      },
    );
    return () => {
      active = false;
      stopOrders();
      stopReceipts();
    };
  }, [uid, toast]);

  useEffect(() => {
    if (!uid || !ordersLoaded || !receiptsLoaded || current || reviewingOrder)
      return;
    const pending = orders
      .filter(
        (order) => (order.clientRevision ?? 0) > (receipts[order.id] ?? 0),
      )
      .sort(
        (a, b) =>
          (a.clientEditedAt?.seconds ?? 0) - (b.clientEditedAt?.seconds ?? 0),
      );
    // Keep the displayed revision fixed if the client edits this order again.
    if (pending[0]) setCurrent({ adminUid: uid, order: pending[0] });
  }, [
    uid,
    orders,
    receipts,
    ordersLoaded,
    receiptsLoaded,
    current,
    reviewingOrder,
  ]);

  async function acknowledge(viewOrder = false) {
    if (!uid || !current || current.adminUid !== uid || busy) return;
    const displayed = current.order;
    setBusy(true);
    try {
      await acknowledgeClientEdit(uid, displayed);
      if (activeAdmin.current !== uid) return;
      setReceipts((previous) => ({
        ...previous,
        [displayed.id]: Math.max(
          previous[displayed.id] ?? 0,
          displayed.clientRevision ?? 0,
        ),
      }));
      setCurrent(null);
      if (viewOrder)
        navigate("/admin?pedido=" + encodeURIComponent(displayed.id));
    } catch (error) {
      if (activeAdmin.current === uid) toast(errorMessage(error));
    } finally {
      if (activeAdmin.current === uid) setBusy(false);
    }
  }

  if (!uid || !current || current.adminUid !== uid) return null;
  const order = current.order;

  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) void acknowledge();
      }}
      title="Un cliente editó su invitación"
      description={`${order.customerName} actualizó los datos de ${order.code}.`}
    >
      <div className="stack">
        <div
          aria-hidden="true"
          style={{
            display: "grid",
            placeItems: "center",
            width: 70,
            height: 70,
            margin: "4px auto 12px",
            borderRadius: 24,
            color: "white",
            background: "linear-gradient(135deg, #527f79, #a7bda4)",
            boxShadow: "0 12px 30px #527f7926",
          }}
        >
          <Check size={34} strokeWidth={1.7} />
        </div>
        <div className="info-note">
          <p>
            <strong>{order.code}</strong>
            <br />
            Los cambios del cliente están listos para revisar.
          </p>
        </div>
        <Link
          className="button primary full"
          to={"/admin?pedido=" + encodeURIComponent(order.id)}
          aria-disabled={busy}
          onClick={(event: MouseEvent<HTMLAnchorElement>) => {
            event.preventDefault();
            void acknowledge(true);
          }}
        >
          {busy && <span className="spinner" />}
          Ver pedido
        </Link>
        <button
          type="button"
          className="button secondary full"
          disabled={busy}
          onClick={() => void acknowledge()}
        >
          Entendido
        </button>
      </div>
    </Sheet>
  );
}
