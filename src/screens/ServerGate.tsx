import { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { getLastServerId, listServers } from "../lib/serverStore";

/**
 * The signed-out entry point (/servers): there's no standalone server list
 * any more — saved servers live in the login screen's floating server card — so
 * this just routes to the last-used server's login, or to the login
 * screen's connect step when nothing is saved yet.
 */
export default function ServerGate() {
  const [target, setTarget] = useState<string | null>(null);

  useEffect(() => {
    listServers()
      .then((servers) => {
        if (servers.length === 0) {
          setTarget("/login");
          return;
        }
        const lastId = getLastServerId();
        const pick = servers.find((s) => s.id === lastId) ?? servers[0]!;
        setTarget(`/login/${pick.id}`);
      })
      .catch(() => setTarget("/login"));
  }, []);

  return target ? <Navigate to={target} replace /> : null;
}
