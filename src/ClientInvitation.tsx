import { useEffect, useState } from "react";
import { useSession } from "./context";
import { errorMessage, getClientOrders } from "./services";
import type { Order } from "./model";
import InvitationForm from "./InvitationForm";
import { Loading } from "./ui";

// Choose the existing invitation once. Realtime updates must never reset typing.
export default function ClientInvitation() {
  const { user } = useSession();
  const [selection, setSelection] = useState<{ order?: Order } | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!user) return;
    let active = true;
    setSelection(null);
    setError("");
    getClientOrders(user.uid)
      .then((orders) => {
        if (!active) return;
        active = false;
        setSelection({ order: orders[0] });
      })
      .catch((e) => {
        if (active) setError(errorMessage(e));
      });
    return () => {
      active = false;
    };
  }, [user?.uid, attempt]);
  if (error)
    return (
      <div className="client-load-error">
        <p className="error-box" role="alert">
          {error}
        </p>
        <button
          className="button secondary"
          onClick={() => setAttempt((value) => value + 1)}
        >
          Volver a intentar
        </button>
      </div>
    );
  return selection ? (
    <InvitationForm
      key={user!.uid + (selection.order?.id || "new")}
      order={selection.order}
    />
  ) : (
    <Loading />
  );
}
