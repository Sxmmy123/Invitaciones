import { useEffect, useState, type FormEvent } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { motion } from "motion/react";
import {
  Check,
  ChevronRight,
  GraduationCap,
  Palette,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  UserRound,
} from "lucide-react";
import { useSession, useToast } from "./context";
import { errorMessage, updateOrder, watchOrders } from "./services";
import { money, statusLabels, totals, type Order } from "./model";
import { Empty, Loading, Sheet } from "./ui";
import "./admin-orders.css";
import InvitationForm from "./InvitationForm";
import { resolveReception } from "../functions/src/reception-data.js";

function deliveryLabel(value?: string) {
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? value.split("-").reverse().join("/")
    : "Por definir";
}

export function Orders({ adminView = false }: { adminView?: boolean }) {
  const { user, admin, loading, roleLoading } = useSession(),
    [orders, setOrders] = useState<Order[]>([]),
    [loaded, setLoaded] = useState(false),
    [error, setError] = useState(""),
    [search, setSearch] = useState(""),
    [status, setStatus] = useState("all"),
    [selected, setSelected] = useState<string | null>(null),
    [filters, setFilters] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedOrder = searchParams.get("pedido");
  useEffect(() => {
    if (!user || (adminView && !admin)) return;
    setLoaded(false);
    return watchOrders(
      user.uid,
      adminView,
      (set) => {
        setOrders(set);
        setLoaded(true);
      },
      (e) => {
        setError(errorMessage(e));
        setLoaded(true);
      },
    );
  }, [user?.uid, adminView, admin?.uid]);
  useEffect(() => {
    if (
      adminView &&
      loaded &&
      requestedOrder &&
      orders.some((order) => order.id === requestedOrder)
    )
      setSelected(requestedOrder);
  }, [adminView, loaded, requestedOrder, orders]);
  function closeDetails() {
    setSelected(null);
    if (adminView && searchParams.has("pedido")) {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete("pedido");
      nextParams.delete("editar");
      setSearchParams(nextParams, { replace: true });
    }
  }
  if (loading || (adminView && roleLoading)) return <Loading />;
  if (adminView && !admin)
    return (
      <Navigate
        to={user && !user.isAnonymous ? "/admin/sin-acceso" : "/admin/ingresar"}
        replace
      />
    );
  if (!user)
    return (
      <div className="page-top">
        <span className="eyebrow">TUS MOMENTOS ESPECIALES</span>
        <h1>
          Cada pedido,
          <br />
          <em>en un mismo lugar.</em>
        </h1>
        <Empty
          title="Tu próxima celebración empieza aquí."
          text="Crea una invitación o ingresa para consultar tus pedidos."
        >
          <Link to="/nuevo" className="button primary">
            Crear mi invitación
          </Link>
          <Link to="/ingresar" className="button secondary">
            Ingresar
          </Link>
        </Empty>
      </div>
    );
  const filtered = orders.filter(
    (o) =>
      (status === "all" || o.status === status) &&
      `${o.customerName} ${o.code} ${o.details.graduate}`
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  const current = orders.find((o) => o.id === selected);
  return (
    <>
      <div className="page-top page-heading">
        <div>
          {!adminView && (
            <span className="eyebrow">TU HISTORIA, EN MARCHA</span>
          )}
          <h1>{adminView ? "Pedidos" : "Tus momentos especiales."}</h1>
          <p className="page-description">
            {adminView
              ? "Selecciona un pedido para revisar sus datos y programar la entrega."
              : "Acompaña tu pedido y consulta los detalles de tu invitación."}
          </p>
        </div>
        {!adminView && (
          <Link to="/nuevo" className="button primary">
            <Plus size={17} />
            Nueva invitación
          </Link>
        )}
      </div>
      {!adminView && (
        <div className="banner">
          <UserRound size={23} strokeWidth={1.4} />
          <p>
            <strong>Tus pedidos, con tu nombre.</strong> Para consultarlos desde
            otro dispositivo, ingresa con el mismo nombre y apellido.
          </p>
          <Link to="/ingresar" className="text-link">
            Mi cuenta
          </Link>
        </div>
      )}
      <div className="list-toolbar">
        <div className="status-tabs">
          <button
            onClick={() => setStatus("all")}
            className={status === "all" ? "active" : ""}
          >
            Todos
          </button>
          <button
            onClick={() => setStatus("received")}
            className={status === "received" ? "active" : ""}
          >
            Por revisar
          </button>
          <button
            onClick={() => setStatus("production")}
            className={status === "production" ? "active" : ""}
          >
            En producción
          </button>
          <button
            onClick={() => setStatus("ready")}
            className={status === "ready" ? "active" : ""}
          >
            Listos
          </button>
        </div>
        <div className="search-field">
          <Search size={17} />
          <input
            aria-label="Buscar pedido"
            placeholder="Buscar por nombre o código"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <button
          className="icon-button filter-button"
          aria-label="Filtrar pedidos"
          onClick={() => setFilters(true)}
        >
          <SlidersHorizontal size={20} />
        </button>
      </div>
      {error && (
        <p role="alert" className="error-box">
          {error}
        </p>
      )}
      {!loaded ? (
        <Loading />
      ) : filtered.length === 0 ? (
        <Empty
          title={
            orders.length
              ? "No encontramos ese pedido."
              : "Todavía no hay pedidos."
          }
          text={
            orders.length
              ? "Prueba con otro nombre o cambia el filtro."
              : adminView
                ? "Los nuevos formularios aparecerán aquí, en tiempo real. Comparte tu QR para comenzar."
                : "Cuando envíes tu invitación, podrás seguirla desde aquí."
          }
        >
          {adminView ? (
            <Link to="/admin/qr" className="button secondary">
              Ver mi QR
            </Link>
          ) : (
            <Link to="/nuevo" className="button primary">
              Crear una invitación
            </Link>
          )}
        </Empty>
      ) : (
        <div className={"order-grid " + (adminView ? "admin-orders-grid" : "")}>
          {filtered.map((o) => (
            <div className="swipe-container" key={o.id}>
              <span className="swipe-hint">
                Ver detalles
                <ChevronRight size={18} />
              </span>
              <motion.button
                drag="x"
                dragConstraints={{ left: 0, right: 0 }}
                onDragEnd={(_, info) => {
                  if (info.offset.x < -70) setSelected(o.id);
                }}
                onClick={() => setSelected(o.id)}
                className={
                  "order-card " + (adminView ? "admin-order-card" : "")
                }
              >
                {adminView ? (
                  <>
                    <h3>{o.customerName}</h3>
                    <dl className="admin-order-summary">
                      <div>
                        <dt>Cantidad</dt>
                        <dd>
                          {o.confirmedQuantity ?? o.requestedQuantity}{" "}
                          invitaciones
                        </dd>
                      </div>
                      <div>
                        <dt>Fecha de entrega</dt>
                        <dd>
                          {o.deliveryDate ? (
                            <time dateTime={o.deliveryDate}>
                              {deliveryLabel(o.deliveryDate)}
                            </time>
                          ) : (
                            "Por definir"
                          )}
                        </dd>
                      </div>
                    </dl>
                  </>
                ) : (
                  <>
                    <div className="order-card-top">
                      <span className="order-icon">
                        <GraduationCap size={24} strokeWidth={1.3} />
                      </span>
                      <span className={"badge status-" + o.status}>
                        {statusLabels[o.status]}
                      </span>
                    </div>
                    <p className="order-code">{o.code}</p>
                    <h3>{o.details.graduate}</h3>
                    <p>{o.details.school}</p>
                    <div className="order-card-meta">
                      <span>
                        {o.confirmedQuantity ?? o.requestedQuantity}{" "}
                        invitaciones
                      </span>
                      <span>{o.details.eventDate}</span>
                    </div>
                    <div className="order-card-bottom">
                      <span>
                        {o.confirmedQuantity === null
                          ? "Cantidad por confirmar"
                          : totals(o).balance === 0
                            ? "Pago completo"
                            : "Saldo: " + money(totals(o).balance)}
                      </span>
                      <ChevronRight size={17} />
                    </div>
                  </>
                )}
              </motion.button>
              {adminView && (
                <button
                  type="button"
                  className="icon-button admin-order-edit"
                  title="Editar datos del cliente"
                  aria-label={`Editar datos del cliente ${o.customerName}`}
                  onClick={() => {
                    setSelected(o.id);
                    setSearchParams({ pedido: o.id, editar: "1" });
                  }}
                >
                  <Pencil size={18} />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      {current && (
        <OrderDetails
          key={current.id}
          order={current}
          adminView={adminView}
          close={closeDetails}
        />
      )}
      <Sheet open={filters} onOpenChange={setFilters} title="Filtrar pedidos">
        <label>
          Estado del pedido
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="all">Todos los estados</option>
            {Object.entries(statusLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <button
          className="button primary full"
          onClick={() => setFilters(false)}
        >
          Ver resultados
        </button>
      </Sheet>
      {!adminView && (
        <Link to="/nuevo" aria-label="Nueva invitación" className="fab">
          <Plus size={26} />
        </Link>
      )}
    </>
  );
}
function OrderDetails({
  order: o,
  adminView,
  close,
}: {
  order: Order;
  adminView: boolean;
  close: () => void;
}) {
  const toast = useToast(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [editParams, setEditParams] = useSearchParams();
  const editing = adminView && editParams.get("editar") === "1";
  const reception = resolveReception(o.details);
  function editDetails(open: boolean) {
    const params = new URLSearchParams(editParams);
    params.set("pedido", o.id);
    if (open) params.set("editar", "1");
    else params.delete("editar");
    setEditParams(params, { replace: true });
  }
  const [quantity, setQuantity] = useState(
      o.confirmedQuantity ?? o.requestedQuantity,
    ),
    [price, setPrice] = useState(String(o.unitPriceCents / 100)),
    [deposit, setDeposit] = useState(String(o.depositCents / 100)),
    [deliveryDate, setDeliveryDate] = useState(o.deliveryDate || "");
  const previewTotal = Math.round(Number(price) * 100) * quantity,
    previewBalance = previewTotal - Math.round(Number(deposit) * 100);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const data = new FormData(e.currentTarget);
      await updateOrder(o.id, {
        confirmedQuantity: quantity,
        unitPriceCents: Math.round(Number(price) * 100),
        depositCents: Math.round(Number(deposit) * 100),
        status: String(data.get("status")) as Order["status"],
        adminNotes: String(data.get("adminNotes")),
        deliveryDate,
      });
      toast("Cantidad, entrega y pagos actualizados.");
      close();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  if (editing)
    return (
      <Sheet
        open
        onOpenChange={(open) => !open && editDetails(false)}
        title="Editar datos del cliente"
        description={o.customerName + " · " + o.code}
        wide
      >
        <InvitationForm
          key={o.id}
          order={o}
          adminEdit
          onSaved={() => {
            toast("Datos del cliente actualizados.");
            editDetails(false);
          }}
        />
      </Sheet>
    );
  return (
    <Sheet
      open
      onOpenChange={(v) => !v && close()}
      title={o.code}
      description={"Pedido de " + o.customerName}
      wide
    >
      <div className="detail-title">
        <h3>{o.details.graduate}</h3>
        {adminView && (
          <button
            type="button"
            className="icon-button"
            title="Editar datos del cliente"
            aria-label="Editar datos del cliente"
            onClick={() => editDetails(true)}
          >
            <Pencil size={18} />
          </button>
        )}
        <span className={"badge status-" + o.status}>
          {statusLabels[o.status]}
        </span>
      </div>
      <dl className="detail-list">
        <dt>Solicitante</dt>
        <dd>{o.customerName}</dd>
        <dt>Celular</dt>
        <dd>
          <a href={"tel:" + o.phone.replace(/[^+\d]/g, "")}>{o.phone}</a>
        </dd>
        <dt>Cantidad solicitada</dt>
        <dd>{o.requestedQuantity} invitaciones</dd>
        <dt>Padre</dt>
        <dd>{o.details.father || "Sin especificar"}</dd>
        <dt>Madre</dt>
        <dd>{o.details.mother || "Sin especificar"}</dd>
        <dt>Unidad educativa</dt>
        <dd>{o.details.school}</dd>
        <dt>Fecha y hora</dt>
        <dd>
          {o.details.eventDate} · {o.details.eventTime}
        </dd>
        <dt>Lugar</dt>
        <dd>{o.details.venue}</dd>
        <dt>Dirección</dt>
        <dd>
          {o.details.address || "—"}
          {!o.details.address.trim() && (
            <small className="detail-pending">
              Pendiente: falta completar la dirección.
            </small>
          )}
        </dd>
        <dt>Ciudad / promoción</dt>
        <dd>
          {o.details.city || "—"} · {o.details.year}
          {!o.details.city.trim() && (
            <small className="detail-pending">
              Pendiente: falta completar la ciudad.
            </small>
          )}
        </dd>
        {reception.enabled && (
          <>
            <dt>Recepción</dt>
            <dd>
              {reception.samePlace ? "En el mismo lugar" : reception.venue}
            </dd>
            {!reception.samePlace && (
              <>
                <dt>Dirección de la recepción</dt>
                <dd>
                  {reception.address || "—"}
                  {!reception.address && (
                    <small className="detail-pending">
                      Pendiente: falta completar la dirección.
                    </small>
                  )}
                </dd>
              </>
            )}
          </>
        )}
        {o.details.sponsors.map((s, i) => (
          <div className="dl-row" key={i}>
            <dt>Padrino: {s.type}</dt>
            <dd>{s.name}</dd>
          </div>
        ))}
        {o.details.notes && (
          <>
            <dt>Indicaciones</dt>
            <dd className="pre-wrap">{o.details.notes}</dd>
          </>
        )}
      </dl>
      {adminView && (
        <Link
          className="button secondary full apply-design-button"
          to={"/admin/pedidos/" + encodeURIComponent(o.id) + "/diseno"}
        >
          <Palette size={18} />
          Imagen final
        </Link>
      )}
      {adminView ? (
        <form className="finance-form" onSubmit={submit}>
          <div className="form-divider">
            <span>CONFIRMACIÓN Y PAGOS</span>
          </div>
          <div className="form-grid">
            <label>
              Fecha de entrega
              <input
                type="date"
                name="deliveryDate"
                value={deliveryDate}
                onChange={(e) => setDeliveryDate(e.target.value)}
              />
            </label>
            <label>
              Cantidad confirmada
              <input
                type="number"
                min={1}
                max={10000}
                required
                value={quantity}
                onChange={(e) => setQuantity(Number(e.target.value))}
              />
            </label>
            <label>
              Precio por unidad (Bs)
              <input
                type="number"
                min={0}
                max={10000}
                step="0.01"
                required
                value={price}
                onChange={(e) => setPrice(e.target.value)}
              />
            </label>
            <label>
              Adelanto acumulado (Bs)
              <input
                type="number"
                min={0}
                step="0.01"
                required
                value={deposit}
                onChange={(e) => setDeposit(e.target.value)}
              />
            </label>
            <label>
              Estado
              <select name="status" defaultValue={o.status}>
                {Object.entries(statusLabels).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p className="field-hint">
            Registra el total abonado hasta hoy; incluye los pagos anteriores.
          </p>
          <div className="payment-summary">
            <span>
              Total<strong>{money(previewTotal || 0)}</strong>
            </span>
            <span>
              Saldo pendiente
              <strong className={previewBalance < 0 ? "field-error" : ""}>
                {money(previewBalance || 0)}
              </strong>
            </span>
          </div>
          <label>
            Nota para el cliente
            <textarea
              name="adminNotes"
              defaultValue={o.adminNotes}
              maxLength={1500}
              placeholder="Una indicación o actualización del pedido"
              rows={3}
            />
          </label>
          {error && (
            <p role="alert" className="error-box">
              {error}
            </p>
          )}
          <button className="button primary full" disabled={busy} type="submit">
            {busy ? <span className="spinner" /> : <Check size={17} />}Guardar
            cambios
          </button>
        </form>
      ) : (
        <>
          <Link
            to={"/pedidos/" + o.id + "/editar"}
            className="button secondary full"
          >
            Editar invitación
          </Link>
          <div className="payment-summary">
            <span>
              Cantidad confirmada
              <strong>{o.confirmedQuantity ?? "Por confirmar"}</strong>
            </span>
            <span>
              Total
              <strong>
                {o.confirmedQuantity === null
                  ? "Por cotizar"
                  : money(totals(o).total)}
              </strong>
            </span>
            <span>
              Abonado<strong>{money(o.depositCents)}</strong>
            </span>
            <span>
              Saldo pendiente
              <strong>
                {o.confirmedQuantity === null
                  ? "Por cotizar"
                  : money(totals(o).balance)}
              </strong>
            </span>
          </div>
          {o.adminNotes && (
            <div className="info-note pre-wrap">{o.adminNotes}</div>
          )}
        </>
      )}
    </Sheet>
  );
}
