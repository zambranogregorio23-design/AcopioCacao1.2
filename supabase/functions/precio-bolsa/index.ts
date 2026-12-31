// Cotización del cacao de Nueva York (API Ninjas). Inactiva hasta que exista el secreto API_NINJAS_KEY.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const responder = (cuerpo: unknown, status = 200) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  // solo un administrador con sesión puede gastar consultas
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: admin } = await db.rpc("es_admin");
  if (admin !== true) return responder({ error: "Sin permiso" }, 403);

  const clave = Deno.env.get("API_NINJAS_KEY");
  if (!clave) return responder({ activo: false });

  const r = await fetch("https://api.api-ninjas.com/v1/commodityprice?name=cocoa", { headers: { "X-Api-Key": clave } });
  if (!r.ok) return responder({ activo: true, error: `El servicio de cotizaciones respondió ${r.status}` });
  const d = await r.json();
  const precio = Number(d.price);
  if (!(precio > 0) || (d.currency_unit && d.currency_unit !== "USD") || (d.unit && d.unit !== "metric_ton")) {
    return responder({ activo: true, error: "La cotización llegó en un formato inesperado" });
  }
  return responder({ activo: true, precio });
});
