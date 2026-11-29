// Place lookups via Nominatim (OpenStreetMap), within its usage policy: identifying UA, 1 req/s, few results.
import { fetchJson } from "./net.mjs";

export const OSM_ATTRIBUTION = "Data © OpenStreetMap contributors, ODbL 1.0";

export async function geocode({ query, limit = 5, fetchImpl, ...net }) {
  const q = String(query ?? "").trim();
  if (!q || q.length > 300) throw new Error("invalid query");
  const n = Math.min(Math.max(1, Math.trunc(Number(limit) || 5)), 5);
  const params = new URLSearchParams({ q, format: "jsonv2", limit: String(n) });
  const { data, raw } = await fetchJson(`https://nominatim.openstreetmap.org/search?${params}`, {
    fetchImpl,
    label: "nominatim",
    ...net,
  });
  if (!Array.isArray(data)) throw new Error("nominatim returned non-JSON");
  const results = data.map((r) => ({
    display_name: r.display_name,
    lat: Number(r.lat),
    lon: Number(r.lon),
    category: r.category ?? r.class ?? null,
    type: r.type ?? null,
    osm_type: r.osm_type ?? null,
    osm_id: r.osm_id ?? null,
    boundingbox: (r.boundingbox ?? []).map(Number),
  }));
  return { query: q, count: results.length, results, attribution: OSM_ATTRIBUTION, raw };
}
