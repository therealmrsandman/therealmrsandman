// Own-exposure check: where a domain/email the user owns appears in public code on GitHub.
// Returns locations only; text-match fragments are never requested, so no file contents come back.
import { normalizeDomain, fetchJson } from "./net.mjs";

const LOCAL_RE = /^[a-z0-9._%+-]{1,64}$/;

export function normalizeTarget(input) {
  const s = String(input ?? "").trim().toLowerCase();
  try {
    const at = s.lastIndexOf("@");
    if (at === -1) return { target: normalizeDomain(s), type: "domain" };
    const local = s.slice(0, at);
    if (!LOCAL_RE.test(local)) throw new Error();
    return { target: `${local}@${normalizeDomain(s.slice(at + 1))}`, type: "email" };
  } catch {
    throw new Error(`invalid target: ${input}`);
  }
}

export async function codeSearch({ target, token, perPage = 30, fetchImpl, ...net }) {
  const t = normalizeTarget(target);
  if (!token) throw new Error("github_code_search needs a GitHub token: set GITHUB_TOKEN");
  const n = Math.min(Math.max(1, Math.trunc(Number(perPage) || 30)), 50);
  const q = new URLSearchParams({ q: `"${t.target}"`, per_page: String(n) });
  let rate = null;
  let data;
  try {
    ({ data } = await fetchJson(`https://api.github.com/search/code?${q}`, {
      fetchImpl,
      label: "GitHub code search",
      minGapMs: 6000,
      redirect: "error",
      ...net,
      headers: {
        accept: "application/vnd.github+json",
        "x-github-api-version": "2022-11-28",
        authorization: `Bearer ${token}`,
      },
      onResponse: (res) => {
        if (res.status !== 403 && res.status !== 429) return;
        const reset = Number(res.headers.get("x-ratelimit-reset"));
        const retryAfter = Number(res.headers.get("retry-after"));
        if (res.headers.get("x-ratelimit-remaining") === "0") rate = { primary: true, reset: reset > 0 ? reset : null };
        else if (retryAfter > 0) rate = { primary: false, retryAfter };
      },
    }));
  } catch (e) {
    if (rate?.primary)
      throw new Error(rate.reset ? `GitHub rate limit reached; try again after ${new Date(rate.reset * 1000).toISOString()}` : "GitHub rate limit reached");
    if (rate) throw new Error(`GitHub secondary rate limit; try again in ${rate.retryAfter} s`);
    throw new Error(e.message.split(token).join("***")); // messages come from status only; belt and braces
  }
  if (!data || typeof data !== "object") throw new Error("GitHub code search returned unexpected JSON");
  const str = (v) => (typeof v === "string" ? v : null);
  const items = (Array.isArray(data.items) ? data.items : []).map((it) => ({
    repository: str(it?.repository?.full_name),
    path: str(it?.path),
    html_url: str(it?.html_url)?.startsWith("https://github.com/") ? it.html_url : null,
    sha: str(it?.sha),
    score: typeof it?.score === "number" ? it.score : null,
  }));
  const total = Number(data.total_count ?? items.length);
  return { type: t.type, total_count: total, incomplete: !!data.incomplete_results, truncated: total > items.length, items };
}
