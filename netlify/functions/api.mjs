// Backend cho web giao bài tập — chạy trên Netlify Functions, lưu dữ liệu bằng Netlify Blobs.
// Biến môi trường bắt buộc: ADMIN_PASSWORD (mật khẩu quản trị do bạn tự đặt).
import { getStore } from "@netlify/blobs";

const J = (data, status = 200, extra = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra },
  });

const enc = new TextEncoder();
const b64u = (buf) =>
  btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

async function sign(secret, msg) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64u(await crypto.subtle.sign("HMAC", key, enc.encode(msg)));
}
function safeEq(a, b) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
async function makeToken(pw) {
  const exp = Date.now() + 30 * 864e5; // 30 ngày
  return exp + "." + (await sign(pw, "tok:" + exp));
}
async function verifyToken(pw, tok) {
  if (!tok || !pw) return false;
  const [exp, sig] = String(tok).split(".");
  if (!(Number(exp) > Date.now())) return false;
  return safeEq(sig || "", await sign(pw, "tok:" + exp));
}

const ID_RE = /^[a-z0-9][a-z0-9_-]{1,59}$/;
const rand = () => Math.random().toString(36).slice(2, 8);
const clip = (s, n) => String(s ?? "").slice(0, n);

function countUnits(a) {
  let n = 0;
  for (const q of a.questions || []) {
    if (q.type === "reading" || q.type === "listening" || q.type === "passfix") n += (q.items || []).length;
    else if (q.type === "cloze") n += (q.blanks || []).length;
    else n += 1;
  }
  return n;
}
const summary = (a) => ({
  id: a.id, title: a.title, titleEn: a.titleEn || "", level: a.level || "", published: !!a.published,
  order: a.order ?? 0, qCount: countUnits(a), hasNotes: !!(a.notes && a.notes.trim()),
  updatedAt: a.updatedAt, createdAt: a.createdAt,
  instant: !!(a.settings && a.settings.instant), timeLimitMin: (a.settings && a.settings.timeLimitMin) || 0,
});

export async function handle(req, S) {
  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/api/, "").replace(/\/+$/, "") || "/";
  const m = req.method;
  const seg = path.split("/").filter(Boolean);
  const A = S.store("assignments"), R = S.store("results"), ST = S.store("settings"), IMG = S.store("images");
  const pw = S.env("ADMIN_PASSWORD");

  const bearer = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const isAdmin = await verifyToken(pw, bearer);

  // ---------- Đăng nhập quản trị ----------
  if (m === "POST" && path === "/admin/login") {
    if (!pw) return J({ error: "no_password", message: "Chưa đặt biến môi trường ADMIN_PASSWORD trên Netlify." }, 500);
    let body = {};
    try { body = await req.json(); } catch {}
    const ok = safeEq(await sign("cmp", String(body.password || "")), await sign("cmp", pw));
    if (!ok) { await new Promise((r) => setTimeout(r, 500)); return J({ error: "wrong_password" }, 401); }
    return J({ token: await makeToken(pw) });
  }

  // ---------- API công khai ----------
  if (m === "GET" && path === "/site") {
    return J((await ST.get("site", { type: "json" })) || {}, 200, { "cache-control": "public, max-age=30" });
  }
  if (m === "GET" && path === "/assignments") {
    const { blobs } = await A.list();
    const all = (await Promise.all(blobs.map((b) => A.get(b.key, { type: "json" })))).filter(Boolean);
    const list = all.filter((a) => a.published).map(summary).sort((x, y) => (x.order - y.order) || String(y.updatedAt).localeCompare(String(x.updatedAt)));
    return J(list);
  }
  if (m === "GET" && seg[0] === "assignments" && seg[1]) {
    const a = await A.get(seg[1], { type: "json" });
    if (!a || (!a.published && !isAdmin)) return J({ error: "not_found" }, 404);
    return J(a);
  }
  if (m === "GET" && seg[0] === "img" && seg[1]) {
    const r = await IMG.getWithMetadata(seg[1], { type: "arrayBuffer" });
    if (!r || !r.data) return J({ error: "not_found" }, 404);
    const buf = new Uint8Array(r.data);
    const ct = (r.metadata && r.metadata.contentType) || "image/jpeg";
    const base = { "content-type": ct, "cache-control": "public, max-age=31536000, immutable", "accept-ranges": "bytes" };
    const mm = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") || ""); // Safari cần Range để phát âm thanh
    if (mm && (mm[1] !== "" || mm[2] !== "")) {
      const start = mm[1] === "" ? Math.max(0, buf.length - Number(mm[2])) : Number(mm[1]);
      const end = mm[1] === "" || mm[2] === "" ? buf.length - 1 : Math.min(Number(mm[2]), buf.length - 1);
      if (start > end || start >= buf.length) return new Response(null, { status: 416, headers: { "content-range": `bytes */${buf.length}` } });
      return new Response(buf.slice(start, end + 1), { status: 206, headers: { ...base, "content-range": `bytes ${start}-${end}/${buf.length}` } });
    }
    return new Response(buf, { headers: base });
  }
  if (m === "POST" && path === "/results") {
    const raw = await req.text();
    if (raw.length > 400000) return J({ error: "too_large" }, 413);
    let b; try { b = JSON.parse(raw); } catch { return J({ error: "bad_json" }, 400); }
    if (!ID_RE.test(String(b.assignmentId || ""))) return J({ error: "bad_assignment" }, 400);
    const a = await A.get(b.assignmentId, { type: "json" });
    if (!a || !a.published) return J({ error: "not_found" }, 404);
    const rec = {
      assignmentId: a.id, assignmentTitle: clip(a.title, 200), level: a.level || "",
      name: clip(b.name, 60).trim() || "(không tên)", className: clip(b.className, 40).trim(),
      score: Number(b.score) || 0, total: Number(b.total) || 0,
      percent: Math.round(Number(b.percent) || 0), durationSec: Math.round(Number(b.durationSec) || 0),
      round: Math.min(20, Number(b.round) || 0), redo: !!b.redo,
      details: (Array.isArray(b.details) ? b.details : []).slice(0, 300).map((d) => ({
        id: clip(d.id, 40), no: Number(d.no) || 0, type: clip(d.type, 20), prompt: clip(d.prompt, 600),
        user: clip(d.user, 600), expected: clip(d.expected, 600), ok: !!d.ok,
      })),
      submittedAt: new Date().toISOString(),
    };
    const key = `r/${a.id}/${Date.now()}-${rand()}`;
    await R.setJSON(key, rec);
    return J({ ok: true });
  }

  // ---------- API quản trị (cần token) ----------
  if (seg[0] === "admin") {
    if (!isAdmin) return J({ error: "unauthorized" }, 401);
    const sub = seg[1];

    if (m === "GET" && sub === "ping") return J({ ok: true });

    if (sub === "assignments") {
      const id = seg[2];
      if (m === "GET" && !id) {
        const { blobs } = await A.list();
        const all = (await Promise.all(blobs.map((b) => A.get(b.key, { type: "json" })))).filter(Boolean);
        return J(all.map(summary).sort((x, y) => String(y.updatedAt).localeCompare(String(x.updatedAt))));
      }
      if (!id || !ID_RE.test(id)) return J({ error: "bad_id" }, 400);
      if (m === "GET") { const a = await A.get(id, { type: "json" }); return a ? J(a) : J({ error: "not_found" }, 404); }
      if (m === "DELETE") { await A.delete(id); return J({ ok: true }); }
      if (m === "PUT") {
        const raw = await req.text();
        if (raw.length > 3000000) return J({ error: "too_large" }, 413);
        let b; try { b = JSON.parse(raw); } catch { return J({ error: "bad_json" }, 400); }
        const old = await A.get(id, { type: "json" });
        const now = new Date().toISOString();
        const doc = {
          id, title: clip(b.title, 200) || "Bài tập mới", titleEn: clip(b.titleEn, 200), level: clip(b.level, 40),
          published: !!b.published, order: Number(b.order) || 0, notes: clip(b.notes, 400000),
          settings: b.settings && typeof b.settings === "object" ? b.settings : {},
          questions: Array.isArray(b.questions) ? b.questions.slice(0, 500) : [],
          createdAt: (old && old.createdAt) || now, updatedAt: now,
        };
        await A.setJSON(id, doc);
        return J({ ok: true, updatedAt: now });
      }
    }

    if (m === "GET" && sub === "results") {
      const aid = url.searchParams.get("assignment");
      const limit = Math.min(1000, Number(url.searchParams.get("limit")) || 500);
      const { blobs } = await R.list(aid ? { prefix: `r/${aid}/` } : { prefix: "r/" });
      const tsOf = (k) => k.split("/").pop();
      const keys = blobs.map((b) => b.key).sort((a, b) => tsOf(b).localeCompare(tsOf(a))).slice(0, limit);
      const out = [];
      for (let i = 0; i < keys.length; i += 25) {
        const chunk = await Promise.all(keys.slice(i, i + 25).map(async (k) => { const r = await R.get(k, { type: "json" }); return r ? { key: k, ...r } : null; }));
        out.push(...chunk.filter(Boolean));
      }
      return J(out);
    }
    if (m === "DELETE" && sub === "results") {
      const key = url.searchParams.get("key") || "";
      if (!/^r\/[a-z0-9_-]+\/[0-9]+-[a-z0-9]+$/.test(key)) return J({ error: "bad_key" }, 400);
      await R.delete(key);
      return J({ ok: true });
    }
    if (m === "PUT" && sub === "site") {
      const raw = await req.text();
      if (raw.length > 200000) return J({ error: "too_large" }, 413);
      let b; try { b = JSON.parse(raw); } catch { return J({ error: "bad_json" }, 400); }
      await ST.setJSON("site", b);
      return J({ ok: true });
    }
    if (m === "POST" && sub === "upload") {
      const type = (req.headers.get("content-type") || "").split(";")[0].trim();
      if (!/^(image\/(jpeg|png|webp|gif)|audio\/(mpeg|mp3|mp4|x-m4a|m4a|aac|ogg|wav|x-wav|webm))$/.test(type)) return J({ error: "bad_type" }, 400);
      const isAudio = type.startsWith("audio/");
      const buf = await req.arrayBuffer();
      if (buf.byteLength > (isAudio ? 5 * 1024 * 1024 : 4 * 1024 * 1024)) return J({ error: "too_large", message: isAudio ? "File âm thanh quá lớn (tối đa 5MB). Hãy nén mp3 nhỏ hơn hoặc dùng link Drive." : "Ảnh quá lớn." }, 413);
      const key = (isAudio ? "aud" : "img") + Date.now().toString(36) + rand();
      await IMG.set(key, buf, { metadata: { contentType: type } });
      return J({ url: "/api/img/" + key });
    }
  }
  return J({ error: "not_found" }, 404);
}

export default async (req) => {
  try {
    return await handle(req, {
      store: (name) => getStore({ name, consistency: "strong" }),
      env: (k) => (typeof Netlify !== "undefined" && Netlify.env && Netlify.env.get(k)) || process.env[k],
    });
  } catch (e) {
    console.error(e);
    return J({ error: "server_error", message: String((e && e.message) || e) }, 500);
  }
};

export const config = { path: "/api/*" };
