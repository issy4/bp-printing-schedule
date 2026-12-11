import { NextRequest, NextResponse } from "next/server"
import { requireScheduleApiSession } from "@/lib/schedule/require-api-session"

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// The database RPC checks the ERP session again, restricts manual items,
// validates fields, and commits all related records atomically.
export async function POST(request: NextRequest) {
  const auth = await requireScheduleApiSession(request)
  if (!auth.ok) return auth.response
  const reply = (body: object, status = 200) =>
    NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } })
  const raw = await request.text()
  if (raw.length > 12000) return reply({ success: false, error: "入力内容が長すぎます" }, 413)
  let parsed: unknown
  try { parsed = JSON.parse(raw) } catch {
    return reply({ success: false, error: "入力形式が不正です" }, 400)
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return reply({ success: false, error: "入力形式が不正です" }, 400)
  }
  const { action, itemId, expectedUpdatedAt, payload } = parsed as Record<string, unknown>
  if (typeof action !== "string" || !["create", "edit", "cancel", "link"].includes(action) ||
      typeof itemId !== "string" || !uuid.test(itemId) ||
      !payload || typeof payload !== "object" || Array.isArray(payload) ||
      (action !== "create" && (typeof expectedUpdatedAt !== "string" ||
        expectedUpdatedAt.length > 64 || !Number.isFinite(Date.parse(expectedUpdatedAt))))) {
    return reply({ success: false, error: "入力項目が不正です" }, 400)
  }
  try {
    const { data, error } = await auth.session.client.rpc("manage_manual_print_job", {
      p_action: action, p_item_id: itemId,
      p_expected_updated_at: action === "create" ? null : expectedUpdatedAt,
      p_payload: payload,
    })
    if (error) {
      if (error.code === "42501") return reply({ success: false, error: "ERP認証または権限を確認してください" }, 403)
      if (error.code === "40001") return reply({ success: false, error: "他の担当者が変更しました。表示を更新してください" }, 409)
      if (error.code === "22023") return reply({ success: false, error: error.message }, 400)
      if (["22003","22P02","22007","22008","23514"].includes(error.code ?? "")) {
        return reply({ success: false, error: "入力した数値・日付を確認してください" }, 400)
      }
      if (error.code === "PGRST202" || error.code === "42883") {
        return reply({ success: false, error: "手動案件登録はまだ利用できません" }, 503)
      }
      console.error("manual print job RPC failed", error.code)
      return reply({ success: false, error: "手動案件の保存に失敗しました" }, 500)
    }
    return reply({ success: true, data })
  } catch {
    return reply({ success: false, error: "手動案件の保存に失敗しました" }, 500)
  }
}


 // Exact order-number lookup, using the verified employee's client only.
 // Multiple project names for one order require explicit selection; never guess.
export async function GET(request: NextRequest) {
  const auth = await requireScheduleApiSession(request)
  if (!auth.ok) return auth.response
  const reply = (body: object, status = 200) =>
    NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } })
  const order = (request.nextUrl.searchParams.get("order") ?? "").trim()
  if (!/^\d{1,20}$/.test(order)) return reply({ error: "受注番号は数字1～20桁で入力してください" }, 400)
  try {
    const client = auth.session.client
    const { data: projects, error } = await client.from("projects_legacy")
      .select("id,project_name,customer_id,customer_code")
      .eq("order_code", order).order("id").limit(51)
    if (error) return reply({ error: "受注情報を取得できません" }, 503)
    if (!projects?.length) return reply({ error: "該当する受注番号が見つかりません" }, 404)
    if (projects.length > 50) return reply({ error: "該当案件が多いため担当者に確認してください" }, 409)
    const ids = [...new Set(projects.map(p => p.customer_id).filter((x): x is string => typeof x === "string" && !!x))]
    const codes = [...new Set(projects.filter(p => !p.customer_id).map(p => p.customer_code).filter((x): x is string => typeof x === "string" && !!x))]
    const [byId, byCode] = await Promise.all([
      ids.length ? client.from("customers").select("id,customer_name,customer_code").in("id", ids) : Promise.resolve({data:[],error:null}),
      codes.length ? client.from("customers").select("id,customer_name,customer_code").in("customer_code", codes) : Promise.resolve({data:[],error:null}),
    ])
    if (byId.error || byCode.error) return reply({ error: "得意先情報を取得できません" }, 503)
    const candidates = projects.map(p => {
      const matches = p.customer_id ? (byId.data ?? []).filter(c => c.id === p.customer_id)
        : (byCode.data ?? []).filter(c => c.customer_code === p.customer_code)
      return { id: p.id, name: p.project_name ?? "", customer: matches.length === 1 ? matches[0].customer_name ?? "" : "" }
    })
    const distinct = [...new Map(candidates.map(p => [JSON.stringify([p.name,p.customer]),p])).values()]
    return reply({ order, candidates: distinct })
  } catch {
    return reply({ error: "受注情報の検索に失敗しました" }, 500)
  }
}
